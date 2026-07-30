import React, { useState, useEffect, useRef } from 'react';
import { Check, Loader2, Mic, Send, Square } from 'lucide-react';
import { brl, novoId } from '../utils/formatters.js';
import { analisarTexto, transcreverAudio } from '../services/analise.js';
import FormRevisao from './FormRevisao.jsx';

export default function AbaChat({ onNovaDespesa, avisar, categorias, onCriarCategoria }) {
  const [mensagens, setMensagens] = useState([{
    id: novoId(),
    autor: 'bot',
    texto: 'Oi! Descreva um gasto por texto ou áudio que eu registro. Ex.: "paguei 85 reais de luz ontem no PIX".'
  }]);
  const [entrada, setEntrada] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [gravando, setGravando] = useState(false);
  const recorderRef = useRef(null);
  const fimRef = useRef(null);

  useEffect(() => {
    if (fimRef.current) fimRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [mensagens, ocupado]);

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
      const blob = new Blob(pedacos, { type: rec.mimeType || mime || 'audio/webm' });
      if (blob.size < 1000) return;
      setOcupado(true);
      try {
        const texto = await transcreverAudio(blob);
        setOcupado(false);
        processarTexto(texto);
      } catch (e) {
        setOcupado(false);
        addMsg({ autor: 'bot', texto: 'Deu erro na transcrição: ' + e.message });
      }
    };
    recorderRef.current = rec;
    rec.start();
    setGravando(true);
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
    <div className="aba">
      <div className="chat-caixa">
        <div className="chat-rolagem">
          {mensagens.map((m) => (
            <div key={m.id} className={'msg ' + (m.autor === 'user' ? 'msg-user' : 'msg-bot')}>
              {m.texto ? <p>{m.texto}</p> : null}
              {(m.despesas || []).map((d) => (
                d.status === 'pendente' ? (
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
                    <Check size={14} /> Registrada: {d.dados.descricao || 'despesa'} — {brl(d.dados.valor)}
                  </div>
                ) : (
                  <div key={d.id} className="chat-cartao chat-cartao-off">Despesa descartada.</div>
                )
              ))}
            </div>
          ))}
          {ocupado && (
            <div className="msg msg-bot">
              <p className="chat-pensando"><Loader2 size={14} className="girar" /> Analisando…</p>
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
            className={'btn btn-mic' + (gravando ? ' gravando' : '')}
            onClick={gravando ? pararGravacao : iniciarGravacao}
            disabled={ocupado}
            aria-label={gravando ? 'Parar gravação' : 'Gravar áudio'}
          >
            {gravando ? <Square size={16} /> : <Mic size={16} />}
          </button>
          <button type="button" className="btn btn-primary" onClick={enviar} disabled={ocupado || !entrada.trim()} aria-label="Enviar">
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