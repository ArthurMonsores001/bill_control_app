import React, { useState, useEffect, useMemo } from 'react';
import { AlertTriangle, Check, X } from 'lucide-react';
import { parseValorParaFloat } from '../services/groqClient.js';
import { buttonVariants } from '@/components/ui/button';
import { CATEGORIAS, FORMAS, TIPOS_DOC, PERFIS, COR_PERFIL } from '../constants.js';
import { todayIso } from '../utils/formatters.js';
import { comprimirImagem } from '../utils/imagens.js';

export default function FormRevisao({ inicial, origem, categorias, onCriarCategoria, onSalvar, onDescartar }) {
  const cats = categorias || CATEGORIAS;
  const [f, setF] = useState({
    tipo_documento: inicial.tipo_documento || 'outro',
    forma_pagamento: inicial.forma_pagamento || 'desconhecido',
    categoria: inicial.categoria || 'pontual',
    perfil: inicial.perfil || null,
    valor: inicial.valor != null ? String(inicial.valor) : '',
    data: inicial.data || todayIso(),
    repeticoes: inicial.repeticoes || 1,
    beneficiario: inicial.beneficiario || '',
    descricao: inicial.descricao || '',
    observacao: inicial.observacao || ''
  });
  const [erro, setErro] = useState('');
  const [criandoCat, setCriandoCat] = useState(false);
  const [novaCat, setNovaCat] = useState('');
  const [imagemNova, setImagemNova] = useState(null);

  const urlPrevia = useMemo(
    () => (imagemNova ? URL.createObjectURL(imagemNova) : ''),
    [imagemNova]
  );
  useEffect(() => () => { if (urlPrevia) URL.revokeObjectURL(urlPrevia); }, [urlPrevia]);

  const criarCategoria = async () => {
    const nome = novaCat.trim();
    if (!nome || !onCriarCategoria) return;
    // onCriarCategoria e async: sem await, `id` seria a Promise e a despesa
    // salvaria a categoria como objeto vazio.
    const id = await onCriarCategoria(nome);
    setF((prev) => ({ ...prev, categoria: id }));
    setCriandoCat(false);
    setNovaCat('');
  };

  const mudar = (campo) => (e) => setF((prev) => ({ ...prev, [campo]: e.target.value }));

  const salvar = async () => {
    const valorNum = parseValorParaFloat(f.valor);
    if (isNaN(valorNum) || valorNum <= 0) {
      setErro('Informe um valor maior que zero.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.data)) {
      setErro('Informe uma data válida.');
      return;
    }
    const repeticoes = Number(f.repeticoes);
    if (f.categoria === 'mensal' && (!Number.isInteger(repeticoes) || repeticoes < 1 || repeticoes > 60)) {
      setErro('Informe uma quantidade de meses entre 1 e 60.');
      return;
    }
    const dados = {
      tipo_documento: f.tipo_documento,
      forma_pagamento: f.forma_pagamento,
      categoria: f.categoria,
      perfil: f.perfil || null,
      valor: Math.round(valorNum * 100) / 100,
      data: f.data,
      ...(f.categoria === 'mensal' ? { repeticoes } : {}),
      beneficiario: f.beneficiario.trim(),
      descricao: f.descricao.trim(),
      observacao: f.observacao.trim()
    };
    if (imagemNova) {
      try {
        dados.imagemBlob = await comprimirImagem(imagemNova);
      } catch (e) {
        setErro('Não consegui processar a imagem anexada. Tente outro arquivo.');
        return;
      }
    }
    setErro('');
    onSalvar(dados);
  };

  return (
    <div className="revisao">
      {inicial.confianca === 'baixa' && (
        <div className="aviso-confianca">
          <AlertTriangle size={14} />
          A análise teve baixa confiança neste documento — confira os dados antes de salvar.
        </div>
      )}
      <div className="grade-form">
        <label className="field">
          <span>Descrição</span>
          <input type="text" value={f.descricao} onChange={mudar('descricao')} placeholder="Ex.: Conta de luz — Light" />
        </label>
        <label className="field">
          <span>Beneficiário</span>
          <input type="text" value={f.beneficiario} onChange={mudar('beneficiario')} placeholder="Quem recebe" />
        </label>
        <label className="field">
          <span>Valor (R$)</span>
          <input type="text" inputMode="decimal" className="mono" value={f.valor} onChange={mudar('valor')} placeholder="0,00" />
        </label>
        <label className="field">
          <span>Data</span>
          <input type="date" value={f.data} onChange={mudar('data')} />
        </label>
        <label className="field">
          <span>Tipo de documento</span>
          <select value={f.tipo_documento} onChange={mudar('tipo_documento')}>
            {Object.keys(TIPOS_DOC).map((k) => (
              <option key={k} value={k}>{TIPOS_DOC[k]}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Forma de pagamento</span>
          <select value={f.forma_pagamento} onChange={mudar('forma_pagamento')}>
            {Object.keys(FORMAS).map((k) => (
              <option key={k} value={k}>{FORMAS[k]}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Categoria</span>
          <select
            value={criandoCat ? '__nova__' : f.categoria}
            onChange={(e) => {
              if (e.target.value === '__nova__') {
                setCriandoCat(true);
              } else {
                setCriandoCat(false);
                const v = e.target.value;
                setF((prev) => ({ ...prev, categoria: v }));
              }
            }}
          >
            {Object.keys(cats).map((k) => (
              <option key={k} value={k}>{cats[k]}</option>
            ))}
            {onCriarCategoria ? <option value="__nova__">+ Nova categoria…</option> : null}
          </select>
        </label>
        {f.categoria === 'mensal' && (
          <label className="field">
            <span>Repetir por (meses)</span>
            <input
              type="number"
              min="1"
              max="60"
              step="1"
              value={f.repeticoes}
              onChange={mudar('repeticoes')}
            />
          </label>
        )}
        {criandoCat && (
          <label className="field">
            <span>Nome da nova categoria</span>
            <div className="nova-cat">
              <input
                type="text"
                value={novaCat}
                onChange={(e) => setNovaCat(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); criarCategoria(); } }}
                placeholder="Ex.: Saúde, Educação"
                autoFocus
              />
              <button type="button" className={buttonVariants({ variant: 'outline', size: 'sm' })} onClick={criarCategoria}>
                <Check size={13} /> Criar
              </button>
            </div>
          </label>
        )}
        <div className="field field-cheio">
          <span>Perfil</span>
          <div className="pills">
            <button
              type="button"
              className={'pill' + (!f.perfil ? ' pill-ativa' : '')}
              onClick={() => setF((p) => ({ ...p, perfil: null }))}
            >Sem perfil</button>
            {Object.entries(PERFIS).map(([k, v]) => (
              <button
                key={k}
                type="button"
                className={'pill' + (f.perfil === k ? ' pill-ativa' : '')}
                style={f.perfil === k ? { background: COR_PERFIL[k], borderColor: COR_PERFIL[k], color: 'var(--ink-contra)' } : {}}
                onClick={() => setF((p) => ({ ...p, perfil: k }))}
              >{v}</button>
            ))}
          </div>
        </div>
        <label className="field field-cheio">
          <span>Observação (opcional)</span>
          <input
            type="text"
            value={f.observacao}
            onChange={mudar('observacao')}
            placeholder="Ex.: boleto único, parcela 2 de 5"
          />
        </label>
        <label className="field field-cheio">
          <span>Comprovante (opcional)</span>
          {imagemNova ? (
            <div className="anexo-linha">
              <img className="anexo-thumb" src={urlPrevia} alt="Prévia do comprovante" />
              <button type="button" className={buttonVariants({ variant: 'outline', size: 'sm' })} onClick={() => setImagemNova(null)}>
                <X size={13} /> Remover
              </button>
            </div>
          ) : (
            <div className="anexo-linha">
              {inicial.tem_imagem ? (
                <span className="anexo-ok"><Check size={13} /> Já anexado — escolha um arquivo para trocar:</span>
              ) : null}
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setImagemNova(e.target.files && e.target.files[0] ? e.target.files[0] : null)}
              />
            </div>
          )}
        </label>
      </div>
      {erro ? <div className="erro-form">{erro}</div> : null}
      <div className="acoes-revisao">
        <button type="button" className={buttonVariants()} onClick={salvar}>
          <Check size={15} /> Salvar despesa
        </button>
        <button type="button" className={buttonVariants({ variant: 'outline' })} onClick={onDescartar}>
          Descartar
        </button>
        {origem ? <span className="origem-arquivo">{origem}</span> : null}
      </div>
    </div>
  );
}
