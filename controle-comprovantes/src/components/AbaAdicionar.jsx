import React, { useState, useRef } from 'react';
import { Upload, Camera, FileText, Image as ImageIcon, X, PencilLine, Loader2, AlertTriangle, RotateCcw, Plus } from 'lucide-react';
import { TIPOS_ACEITOS, ehPlanilha, LIMITE_PDF_MB, LIMITE_IMAGEM_MB, LIMITE_PLANILHA_MB } from '../constants.js';
import { buttonVariants } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { todayIso, novoId } from '../utils/formatters.js';
import { pdfParaBase64, comprimirImagem } from '../utils/imagens.js';
import { analisarArquivo, analisarPlanilha } from '../services/analise.js';
import FormRevisao from './FormRevisao.jsx';

export default function AbaAdicionar({ onNovaDespesa, avisar, categorias, onCriarCategoria }) {
  const [fila, setFila] = useState([]);
  const [arrastando, setArrastando] = useState(false);
  const [pendente, setPendente] = useState(null);
  const inputRef = useRef(null);
  const cameraRef = useRef(null);
  const processandoRef = useRef(false);

  const descartarPendente = () => {
    if (pendente) URL.revokeObjectURL(pendente.url);
    setPendente(null);
  };

  const confirmarPendente = () => {
    if (!pendente) return;
    const file = pendente.file;
    URL.revokeObjectURL(pendente.url);
    setPendente(null);
    enfileirar([file]);
  };

  const atualizarItem = (id, mudancas) =>
    setFila((prev) => prev.map((it) => (it.id === id ? { ...it, ...mudancas } : it)));

  const removerItem = (id) => setFila((prev) => prev.filter((it) => it.id !== id));

  const processar = async (item) => {
    atualizarItem(item.id, { status: 'analisando', erro: '' });
    try {
      if (item.file && ehPlanilha(item.file)) {
        const resultados = await analisarPlanilha(item.file);
        const novos = resultados.map((r, i) => ({
          id: novoId(), file: item.file,
          nome: item.nome + ' · item ' + (i + 1) + ' de ' + resultados.length,
          tipoArquivo: item.tipoArquivo,
          status: 'revisao', erro: '', resultado: r
        }));
        setFila((prev) => {
          const idx = prev.findIndex((it) => it.id === item.id);
          if (idx === -1) return prev;
          return [...prev.slice(0, idx), ...novos, ...prev.slice(idx + 1)];
        });
        return;
      }
      const resultado = await analisarArquivo(item.file);
      atualizarItem(item.id, { status: 'revisao', resultado });
    } catch (e) {
      atualizarItem(item.id, { status: 'erro', erro: e.message || 'Falha na análise' });
    }
  };

  const enfileirar = async (lista) => {
    const novos = [];
    for (const file of lista) {
      if (!TIPOS_ACEITOS.includes(file.type) && !ehPlanilha(file)) {
        novos.push({
          id: novoId(), file, nome: file.name, tipoArquivo: file.type,
          status: 'erro', erro: 'Formato não suportado. Use PDF, JPG, PNG, WEBP, GIF, CSV ou Excel.', resultado: null
        });
        continue;
      }
      const limite = file.type === 'application/pdf' ? LIMITE_PDF_MB * 1024 * 1024
        : ehPlanilha(file) ? LIMITE_PLANILHA_MB * 1024 * 1024
        : LIMITE_IMAGEM_MB * 1024 * 1024;
      if (file.size > limite) {
        const limTxt = file.type === 'application/pdf' ? LIMITE_PDF_MB + ' MB' : ehPlanilha(file) ? LIMITE_PLANILHA_MB + ' MB' : LIMITE_IMAGEM_MB + ' MB';
        novos.push({
          id: novoId(), file, nome: file.name, tipoArquivo: file.type,
          status: 'erro', erro: 'Arquivo muito grande (máx. ' + limTxt + ').', resultado: null
        });
        continue;
      }
      novos.push({
        id: novoId(), file, nome: file.name, tipoArquivo: file.type,
        status: 'aguardando', erro: '', resultado: null
      });
    }
    setFila((prev) => [...novos, ...prev]);

    if (processandoRef.current) return;
    processandoRef.current = true;
    for (const item of novos) {
      if (item.status === 'aguardando') {
        await processar(item);
      }
    }
    processandoRef.current = false;
  };

  const aoSelecionar = (e) => {
    const arquivos = Array.from(e.target.files || []);
    e.target.value = '';
    if (!arquivos.length) return;
    if (arquivos.length === 1 && arquivos[0].type.startsWith('image/')) {
      setPendente({ file: arquivos[0], url: URL.createObjectURL(arquivos[0]) });
    } else {
      enfileirar(arquivos);
    }
  };

  const aoSoltar = (e) => {
    e.preventDefault();
    setArrastando(false);
    const arquivos = Array.from(e.dataTransfer.files || []);
    if (!arquivos.length) return;
    if (arquivos.length === 1 && arquivos[0].type.startsWith('image/')) {
      setPendente({ file: arquivos[0], url: URL.createObjectURL(arquivos[0]) });
    } else {
      enfileirar(arquivos);
    }
  };

  const adicionarManual = () => {
    setFila((prev) => [
      {
        id: novoId(), file: null, nome: 'Lançamento manual', tipoArquivo: '',
        status: 'revisao', erro: '',
        resultado: {
          tipo_documento: 'outro', forma_pagamento: 'desconhecido', categoria: 'pontual',
          valor: null, data: todayIso(), beneficiario: '', descricao: '', confianca: 'alta'
        }
      },
      ...prev
    ]);
  };

  const salvarItem = (item) => async (dados) => {
    let imagemBlob = dados.imagemBlob || null;
    if (!imagemBlob && item.file) {
      try {
        if ((item.tipoArquivo || '').startsWith('image/')) {
          imagemBlob = await comprimirImagem(item.file);
        } else if (item.tipoArquivo === 'application/pdf') {
          const b64 = await pdfParaBase64(item.file);
          const jpg = await (await fetch('data:image/jpeg;base64,' + b64)).blob();
          imagemBlob = await comprimirImagem(jpg);
        }
      } catch (e) {
        // sem anexo se a conversão falhar; despesa salva mesmo assim
      }
    }
    onNovaDespesa({
      id: novoId(),
      criado_em: new Date().toISOString(),
      arquivo_nome: item.file ? item.nome : '',
      ...dados,
      ...(imagemBlob ? { imagemBlob } : {})
    });
    removerItem(item.id);
    avisar('Despesa salva');
  };

  return (
    <div className="aba">
      <div
        className={'drop' + (arrastando ? ' drop-ativa' : '')}
        onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
        onDragLeave={() => setArrastando(false)}
        onDrop={aoSoltar}
      >
        <Upload size={26} strokeWidth={1.6} />
        <p className="drop-titulo">Arraste boletos, comprovantes, contas ou planilhas</p>
        <p className="drop-sub">PDF, JPG, PNG, WEBP, GIF, CSV ou Excel · a análise identifica valor, data, forma de pagamento e categoria</p>
        <p className="drop-titulo-mobile">Como quer lançar?</p>
        <div className="drop-acoes">
          {/* so aparece no celular: o sistema oferece camera ou galeria */}
          <button type="button" className={buttonVariants() + ' acao-add acao-camera'} onClick={() => cameraRef.current && cameraRef.current.click()}>
            <Camera size={15} /> <span>Inserir comprovante<small>A IA lê valor, data e categoria</small></span>
          </button>
          <button type="button" className={buttonVariants() + ' acao-add'} onClick={() => inputRef.current && inputRef.current.click()}>
            <Upload size={15} /> <span>Escolher arquivos<small>PDF, imagem ou planilha</small></span>
          </button>
          <button type="button" className={buttonVariants({ variant: 'outline' }) + ' acao-add'} onClick={adicionarManual}>
            <PencilLine size={15} /> <span>Lançar sem arquivo<small>Digitar à mão</small></span>
          </button>
        </div>
        <input
          ref={cameraRef}
          type="file"
          accept="image/*,application/pdf"
          onChange={aoSelecionar}
          style={{ display: 'none' }}
        />
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="application/pdf,image/jpeg,image/png,image/webp,image/gif,.csv,.xlsx,.xls"
          onChange={aoSelecionar}
          style={{ display: 'none' }}
        />
      </div>

      {fila.length > 0 && (
        <div className="fila">
          {fila.map((item) => (
            <div key={item.id} className="card item-fila">
              <div className="item-fila-topo">
                <span className="icone-arquivo">
                  {item.tipoArquivo === 'application/pdf' || (item.file && ehPlanilha(item.file))
                    ? <FileText size={16} />
                    : item.file ? <ImageIcon size={16} /> : <PencilLine size={16} />}
                </span>
                <span className="nome-arquivo" title={item.nome}>{item.nome}</span>

                {item.status === 'analisando' && (
                  <span className="status status-analisando">
                    <Loader2 size={13} className="girar" /> Analisando…
                  </span>
                )}
                {item.status === 'aguardando' && <span className="status">Na fila</span>}
                {item.status === 'revisao' && <span className="status status-ok">Pronto para revisão</span>}
                {item.status === 'erro' && (
                  <span className="status status-erro"><AlertTriangle size={13} /> Erro</span>
                )}

                <button type="button" className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })} aria-label="Remover da fila" onClick={() => removerItem(item.id)}>
                  <X size={15} />
                </button>
              </div>

              {item.status === 'erro' && (
                <div className="item-erro">
                  <p>{item.erro}</p>
                  <div className="acoes-erro">
                    {item.file && (TIPOS_ACEITOS.includes(item.tipoArquivo) || ehPlanilha(item.file)) && (
                      <button type="button" className={buttonVariants({ variant: 'outline', size: 'sm' })} onClick={() => processar(item)}>
                        <RotateCcw size={13} /> Tentar de novo
                      </button>
                    )}
                    <button
                      type="button"
                      className={buttonVariants({ variant: 'outline', size: 'sm' })}
                      onClick={() => atualizarItem(item.id, {
                        status: 'revisao',
                        resultado: {
                          tipo_documento: 'outro', forma_pagamento: 'desconhecido', categoria: 'pontual',
                          valor: null, data: todayIso(), beneficiario: '', descricao: '', confianca: 'alta'
                        }
                      })}
                    >
                      <PencilLine size={13} /> Preencher manualmente
                    </button>
                  </div>
                </div>
              )}

              {item.status === 'revisao' && item.resultado && (
                <FormRevisao
                  inicial={item.resultado}
                  origem={item.file ? 'Extraído de: ' + item.nome : ''}
                  categorias={categorias}
                  onCriarCategoria={onCriarCategoria}
                  onSalvar={salvarItem(item)}
                  onDescartar={() => removerItem(item.id)}
                />
              )}
            </div>
          ))}
        </div>
      )}

      <p className="nota-rodape">
        A análise lê o arquivo apenas para extrair os dados. Ao salvar, uma cópia comprimida da imagem do comprovante fica guardada no servidor, para você consultar depois em Contas.
      </p>

      <Dialog open={!!pendente} onOpenChange={(aberto) => { if (!aberto) descartarPendente(); }}>
        {pendente && (
          <DialogContent titulo="Usar esta imagem?">
            <img src={pendente.url} alt={'Prévia de ' + pendente.file.name} className="preview-popup-img" />
            <p className="preview-popup-nome">{pendente.file.name}</p>
            <div className="preview-popup-acoes">
              <button type="button" className={buttonVariants({ variant: 'outline' })} onClick={descartarPendente}>Cancelar</button>
              <button type="button" className={buttonVariants()} onClick={confirmarPendente}>
                <Upload size={14} /> Analisar com IA
              </button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}