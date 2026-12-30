import React, { useState, useEffect, useRef } from 'react';
import { Check, Loader2, Mic, Send, Square } from 'lucide-react';
import { brl, novoId } from '../utils/formatters.js';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { analisarTexto, transcreverAudio } from '../services/analise.js';
import FormRevisao from './FormRevisao.jsx';
import FormNovaConta from './FormNovaConta.jsx';

export default function AbaChat({ onNovaDespesa, avisar, categorias, onCriarCategoria, planilhas, onSincronizado }) {
  const [mensagens, setMensagens] = useState([{
    id: novoId(),
    autor: 'bot',
    texto: 'Oi! Descreva um gasto por texto ou áudio que eu registro. Ex.: "paguei 85 reais de luz ontem no PIX".'
  }]);
  const [entrada, setEntrada] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [gravando, setGravando] = useState(false);
  const [aoVivo, setAoVivo] = useState('');
  const recorderRef = useRef(null);
  const reconhecedorRef = useRef(null);
  const fimRef = useRef(null);

  useEffect(() => {
    if (fimRef.current) fimRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [mensagens, ocupado, aoVivo, gravando]);

  // Trocar de aba no meio da gravacao nao pode deixar o microfone aberto.
  useEffect(() => () => {
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') rec.stop();
    pararReconhecimento();
  }, []);

  // Texto ao vivo enquanto fala (Web Speech API, so Chrome/Edge/Safari). E so
  // previa: o texto que vale continua sendo o do Whisper, depois de parar.
  const iniciarReconhecimento = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    const r = new SR();
    r.lang = 'pt-BR';
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      setAoVivo(Array.from(e.results).map((x) => x[0].transcript).join(' ').trim());
    };
    // o navegador encerra sozinho apos um silencio: religa enquanto grava
    r.onend = () => {
      if (reconhecedorRef.current === r) { try { r.start(); } catch {} }
    };
    r.onerror = () => {};
    reconhecedorRef.current = r;
    try { r.start(); } catch {}
  };

  const pararReconhecimento = () => {
    const r = reconhecedorRef.current;
    reconhecedorRef.current = null;
    if (r) { try { r.stop(); } catch {} }
  };

  const addMsg = (msg) => setMensagens((prev) => [...prev, { id: novoId(), ...msg }]);

  const processarTexto = async (texto) => {
    addMsg({ autor: 'user', texto });
    setOcupado(true);
    try {
      const despesas = await analisarTexto(texto);
      if (!despesas.length) {
        addMsg({ autor: 'bot', texto: 'Não identifiquei nenhuma despesa aí. Diga o que pagou e quanto custou — ex.: "mercado, 230 reais".' });
      } else {
        addMsg({
          autor: 'bot',
          texto: despesas.length === 1 ? 'Encontrei esta despesa. Confira e salve:' : `Encontrei ${despesas.length} despesas. Confira e salve cada uma:`,
          despesas: despesas.map((d) => ({ id: novoId(), dados: d, status: 'pendente' }))
        });
      }
    } catch (e) {
      addMsg({ autor: 'bot', texto: 'Deu erro: ' + e.message + ' Tente mandar de novo.' });
    } finally {
      setOcupado(false);
    }
  };

  const enviar = () => {
    const texto = entrada.trim();
    if (!texto || ocupado) return;
    setEntrada('');
    processarTexto(texto);
  };

  const iniciarGravacao = async () => {
    if (!navigator.mediaDevices || !window.MediaRecorder) {
      addMsg({ autor: 'bot', texto: 'Este navegador não suporta gravação de áudio. Use o campo de texto.' });
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      addMsg({ autor: 'bot', texto: 'Sem acesso ao microfone. Libere a permissão no navegador ou use o campo de texto. (Em celular, o site precisa estar em HTTPS.)' });
      return;
    }
    const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm'
      : MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : '';
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const pedacos = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) pedacos.push(e.data); };
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      setGravando(false);
      pararReconhecimento();
      const blob = new Blob(pedacos, { type: rec.mimeType || mime || 'audio/webm' });
      if (blob.size < 1000) { setAoVivo(''); return; }
      setOcupado(true);
      // a previa ao vivo fica na tela ate o Whisper responder, sem "piscar"
      try {
        const texto = await transcreverAudio(blob);
        setAoVivo('');
        setOcupado(false);
        processarTexto(texto);
      } catch (e) {
        setAoVivo('');
        setOcupado(false);
        addMsg({ autor: 'bot', texto: 'Deu erro na transcrição: ' + e.message });
      }
    };
    recorderRef.current = rec;
    rec.start();
    setGravando(true);
    setAoVivo('');
    iniciarReconhecimento();
  };

  const pararGravacao = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
  };

  const atualizarDespesa = (msgId, despId, patch) => {
    setMensagens((prev) => prev.map((m) => m.id !== msgId ? m : {
      ...m,
      despesas: m.despesas.map((d) => d.id === despId ? { ...d, ...patch } : d)
    }));
  };

  const salvarDespesa = (msgId, desp) => (dados) => {
    onNovaDespesa({
      id: novoId(),
      criado_em: new Date().toISOString(),
      arquivo_nome: '',
      ...dados
    });
    atualizarDespesa(msgId, desp.id, { status: 'salva', dados: { ...desp.dados, ...dados } });
    avisar('Despesa salva');
  };

  return (
    <div className="aba aba-chat">
      <div className="chat-caixa">
        <div className="chat-rolagem">
          {mensagens.map((m) => (
            <div key={m.id} className={'msg ' + (m.autor === 'user' ? 'msg-user' : 'msg-bot') + (m.despesas?.length ? ' msg-cartao' : '')}>
              {m.texto ? <p>{m.texto}</p> : null}
              {(m.despesas || []).map((d) => (
                d.status === 'pendente' && d.dados.status === 'pendente' ? (
                  // conta em aberto: nao e gasto feito, vai para a planilha
                  <div key={d.id} className="chat-cartao">
                    <FormNovaConta
                      inicial={d.dados}
                      planilhas={planilhas}
                      onSalvo={({ mensagem, soPlanilha, dados }) => {
                        const { descricao, beneficiario, valor } = dados;
                        atualizarDespesa(m.id, d.id, {
                          status: 'salva',
                          dados: { descricao, beneficiario, valor: valor ? Number(valor) : null, noPlanilha: true, soPlanilha }
                        });
                        avisar(mensagem);
                        onSincronizado();
                      }}
                      onDescartar={() => atualizarDespesa(m.id, d.id, { status: 'descartada' })}
                    />
                  </div>
                ) : d.status === 'pendente' ? (
                  <div key={d.id} className="chat-cartao">
                    <FormRevisao
                      inicial={d.dados}
                      origem=""
                      categorias={categorias}
                      onCriarCategoria={onCriarCategoria}
                      onSalvar={salvarDespesa(m.id, d)}
                      onDescartar={() => atualizarDespesa(m.id, d.id, { status: 'descartada' })}
                    />
                  </div>
                ) : d.status === 'salva' ? (
                  <div key={d.id} className="chat-cartao chat-cartao-ok">
                    <Check size={14} /> {d.dados.soPlanilha ? 'Salva só na planilha' : d.dados.noPlanilha ? 'Adicionada na planilha' : 'Registrada'}: {d.dados.descricao || d.dados.beneficiario || 'despesa'}{d.dados.valor != null && ' · ' + brl(d.dados.valor)}
                  </div>
                ) : (
                  <div key={d.id} className="chat-cartao chat-cartao-off">Despesa descartada.</div>
                )
              ))}
            </div>
          ))}
          {(gravando || aoVivo) && (
            <div className="msg msg-user msg-ao-vivo">
              <p>{aoVivo || 'Ouvindo…'}</p>
            </div>
          )}
          {ocupado && (
            <div className="msg msg-bot">
              <p className="chat-pensando">
                <Loader2 size={14} className="girar" /> {aoVivo ? 'Transcrevendo…' : 'Analisando…'}
              </p>
            </div>
          )}
          <div ref={fimRef} />
        </div>
        <div className="chat-input">
          <input
            type="text"
            value={entrada}
            onChange={(e) => setEntrada(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); enviar(); } }}
            placeholder={gravando ? 'Gravando… fale a despesa' : 'Ex.: paguei 50 de farmácia hoje no cartão'}
            disabled={ocupado}
          />
          <button
            type="button"
            className={cn(buttonVariants({ variant: 'outline', size: 'icon' }), 'btn-mic', gravando && 'gravando')}
            onClick={gravando ? pararGravacao : iniciarGravacao}
            disabled={ocupado}
            aria-label={gravando ? 'Parar gravação' : 'Gravar áudio'}
          >
            {gravando ? <Square size={16} /> : <Mic size={16} />}
          </button>
          <button type="button" className={buttonVariants()} onClick={enviar} disabled={ocupado || !entrada.trim()} aria-label="Enviar">
            <Send size={15} />
          </button>
        </div>
      </div>
      <p className="nota-rodape">
        O texto (ou áudio transcrito) é enviado para análise apenas para extrair os dados da despesa. O histórico do chat não fica salvo.
      </p>
    </div>
  );
}