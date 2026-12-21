import React, { useState, useEffect, useMemo } from 'react';
import {
  CalendarDays, CreditCard, Download, Image as ImageIcon,
  Layers, ListFilter, PencilLine, Search, Tag, Trash2, UserRound, X
} from 'lucide-react';
import { COR, FORMAS, CATEGORIAS, TIPOS_DOC, PERFIS, COR_PERFIL, TIMEOUT_CONFIRMACAO_MS } from '../constants.js';
import { brl, dataBr, monthKey, monthLabel, normalizarTexto } from '../utils/formatters.js';
import { exportarCsv } from '../services/analise.js';
import Barcode from './Barcode.jsx';
import Badge from './Badge.jsx';
import { buttonVariants } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import FormRevisao from './FormRevisao.jsx';

function VisorComprovante({ docId, titulo, onFechar }) {
  const url = `/api/despesas/${docId}/imagem`;
  const [erro, setErro] = useState('');

  useEffect(() => {
    setErro('');
  }, [docId]);

  return (
    <Dialog open onOpenChange={(aberto) => { if (!aberto) onFechar(); }}>
      <DialogContent titulo={titulo || 'Comprovante'} className="w-[min(92vw,720px)]">
        {erro ? (
          <p className="visor-aviso">{erro}</p>
        ) : (
          <img className="visor-img" src={url} alt="Comprovante da despesa" onError={() => setErro('Imagem não disponível')} />
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function AbaDespesas({ docs, onExcluir, onEditar, categorias, cores, planilhas, onCriarCategoria }) {
  const cats = categorias || CATEGORIAS;
  const [busca, setBusca] = useState('');
  const [fForma, setFForma] = useState('todas');
  const [fCategoria, setFCategoria] = useState('todas');
  const [fMes, setFMes] = useState('todos');
  const [fPerfil, setFPerfil] = useState('todos');
  const [fOrigem, setFOrigem] = useState('todas');

  // id da planilha -> nome, para o badge de origem na linha
  const nomePlanilha = useMemo(
    () => Object.fromEntries((planilhas || []).map((p) => [p.id, p.nome])),
    [planilhas]
  );
  const [confirmando, setConfirmando] = useState(null);
  const [editando, setEditando] = useState(null);
  const [vendo, setVendo] = useState(null);

  useEffect(() => {
    if (!confirmando) return;
    const t = setTimeout(() => setConfirmando(null), TIMEOUT_CONFIRMACAO_MS);
    return () => clearTimeout(t);
  }, [confirmando]);

  const mesesDisponiveis = useMemo(() => {
    const set = new Set(docs.map((d) => monthKey(d.data)).filter((k) => k && k.length === 7));
    return Array.from(set).sort().reverse();
  }, [docs]);

  const filtrados = useMemo(() => {
    const q = normalizarTexto(busca);
    return docs
      .filter((d) => !q || normalizarTexto(`${d.descricao} ${d.beneficiario} ${d.observacao}`).includes(q))
      .filter((d) => fForma === 'todas' || d.forma_pagamento === fForma)
      .filter((d) => fCategoria === 'todas' || d.categoria === fCategoria)
      .filter((d) => fMes === 'todos' || monthKey(d.data) === fMes)
      .filter((d) => fPerfil === 'todos' || d.perfil === fPerfil)
      .filter((d) => fOrigem === 'todas'
        || (fOrigem === 'manual' ? !d.origem_planilha : d.origem_planilha === fOrigem))
      .slice()
      .sort((a, b) => (b.data || '').localeCompare(a.data || ''));
  }, [docs, busca, fForma, fCategoria, fMes, fPerfil, fOrigem]);

  const totalFiltrado = filtrados.reduce((s, d) => s + (d.valor || 0), 0);

  return (
    <div className="aba">
      <div className="card filtros">
        <div className="busca-wrap">
          <Search size={15} className="busca-icone" />
          <input
            type="search"
            className="busca-input"
            placeholder="Buscar por título ou descrição…"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
          {busca && (
            <button type="button" className={cn(buttonVariants({ variant: 'ghost', size: 'icon-sm' }), 'busca-limpar')} onClick={() => setBusca('')}>
              <X size={13} />
            </button>
          )}
        </div>
        <div className="filtros-linha">
          <Select value={fForma} onValueChange={setFForma}>
            <SelectTrigger size="sm" className="gap-2" aria-label="Forma de pagamento">
              <CreditCard size={14} className="text-muted-foreground" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="opcoes-despesas">
              <SelectItem value="todas">Todas as formas</SelectItem>
              {['pix', 'cartao', 'boleto', 'debito', 'dinheiro'].map((k) => (
                <SelectItem key={k} value={k}>{FORMAS[k]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={fCategoria} onValueChange={setFCategoria}>
            <SelectTrigger size="sm" className="gap-2" aria-label="Categoria">
              <Tag size={14} className="text-muted-foreground" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="opcoes-despesas">
              <SelectItem value="todas">Todas as categorias</SelectItem>
              {Object.keys(cats).map((k) => (
                <SelectItem key={k} value={k}>{cats[k]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={fMes} onValueChange={setFMes}>
            <SelectTrigger size="sm" className="gap-2" aria-label="Mês">
              <CalendarDays size={14} className="text-muted-foreground" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="opcoes-despesas">
              <SelectItem value="todos">Todos os meses</SelectItem>
              {mesesDisponiveis.map((k) => (
                <SelectItem key={k} value={k}>{monthLabel(k)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={fPerfil} onValueChange={setFPerfil}>
            <SelectTrigger size="sm" className="gap-2" aria-label="Perfil">
              <UserRound size={14} className="text-muted-foreground" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="opcoes-despesas">
              <SelectItem value="todos">Todos os perfis</SelectItem>
              {Object.keys(PERFIS).map((k) => (
                <SelectItem key={k} value={k}>{PERFIS[k]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {planilhas?.length > 0 && (
            <Select value={fOrigem} onValueChange={setFOrigem}>
              <SelectTrigger size="sm" className="gap-2" aria-label="Planilha">
                <Layers size={14} className="text-muted-foreground" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="opcoes-despesas">
                <SelectItem value="todas">Todas as origens</SelectItem>
                <SelectItem value="manual">Digitadas à mão</SelectItem>
                {planilhas.map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>

      <div className="resumo-filtro">
        <span>{filtrados.length} {filtrados.length === 1 ? 'lançamento' : 'lançamentos'}</span>
        <span className="resumo-total mono">{brl(totalFiltrado)}</span>
        <button
          type="button"
          className={cn(buttonVariants({ variant: 'outline' }), 'btn-exportar')}
          onClick={() => exportarCsv(filtrados, cats)}
          disabled={!filtrados.length}
        >
          <Download size={14} /> Exportar CSV
        </button>
      </div>

      {filtrados.length === 0 ? (
        <div className="card vazio">
          <ListFilter size={24} strokeWidth={1.6} />
          <p className="vazio-titulo">Nada por aqui</p>
          <p className="vazio-sub">
            {docs.length === 0
              ? 'Envie um comprovante na aba Adicionar para começar.'
              : 'Nenhum lançamento corresponde aos filtros escolhidos.'}
          </p>
        </div>
      ) : (
        <ul className="lista-despesas">
          {filtrados.map((d) => (
            <li key={d.id} className={'card despesa-card' + (editando === d.id ? ' despesa-card-aberta' : '')}>
              <div className="despesa">
                <Barcode seed={d.id} altura={26} qtd={14} />
                {/* avatar da categoria: no celular substitui o codigo de barras */}
                <span
                  className="despesa-avatar"
                  style={{ '--cor': (cores && cores[d.categoria]) || COR[d.categoria] || COR.pontual }}
                  aria-hidden="true"
                >
                  {(cats[d.categoria] || d.descricao || '?').charAt(0).toUpperCase()}
                </span>
                <div className="despesa-info">
                  <span className="despesa-titulo">{d.descricao || d.beneficiario || TIPOS_DOC[d.tipo_documento] || 'Despesa'}</span>
                  <span className="despesa-sub">
                    {[d.beneficiario && d.descricao ? d.beneficiario : null, TIPOS_DOC[d.tipo_documento], d.observacao, d.arquivo_nome]
                      .filter(Boolean).join(' · ')}
                  </span>
                </div>
                <div className="despesa-tags">
                  <Badge cor={COR[d.forma_pagamento] || COR.desconhecido}>{FORMAS[d.forma_pagamento] || '—'}</Badge>
                  <Badge cor={(cores && cores[d.categoria]) || COR[d.categoria] || COR.pontual}>{cats[d.categoria] || '—'}</Badge>
                  {d.perfil && <Badge cor={COR_PERFIL[d.perfil] || COR.pontual}>{PERFIS[d.perfil]}</Badge>}
                  {nomePlanilha[d.origem_planilha] && (
                    <Badge cor="var(--texto-fraco)">{nomePlanilha[d.origem_planilha]}</Badge>
                  )}
                </div>
                <select
                  className="perfil-select"
                  aria-label="Perfil da despesa"
                  value={d.perfil || ''}
                  style={d.perfil ? { borderColor: COR_PERFIL[d.perfil], color: COR_PERFIL[d.perfil] } : {}}
                  onChange={(e) => onEditar(d.id, { perfil: e.target.value || null })}
                  onClick={(e) => e.stopPropagation()}
                >
                  <option value="">Sem perfil</option>
                  {Object.entries(PERFIS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
                <span className="despesa-data mono">{dataBr(d.data)}</span>
                <span className="despesa-valor mono">{brl(d.valor)}</span>
                <div className="despesa-acoes">
                  {d.tem_imagem ? (
                    <button
                      type="button"
                      className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })}
                      aria-label={'Ver comprovante de ' + (d.descricao || 'despesa')}
                      onClick={() => setVendo(d)}
                    >
                      <ImageIcon size={15} />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={buttonVariants({ variant: editando === d.id ? 'secondary' : 'ghost', size: 'icon-sm' })}
                    aria-label={'Editar ' + (d.descricao || 'despesa')}
                    onClick={() => { setEditando(editando === d.id ? null : d.id); setConfirmando(null); }}
                  >
                    <PencilLine size={15} />
                  </button>
                  {confirmando === d.id ? (
                    <button
                      type="button"
                      className={buttonVariants({ variant: 'destructive', size: 'sm' })}
                      onClick={() => { onExcluir(d.id); setConfirmando(null); }}
                    >
                      Confirmar
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })}
                      aria-label={'Excluir ' + (d.descricao || 'despesa')}
                      onClick={() => { setConfirmando(d.id); setEditando(null); }}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>
              {editando === d.id && (
                <div className="despesa-edicao">
                  <FormRevisao
                    inicial={d}
                    origem=""
                    categorias={cats}
                    onCriarCategoria={onCriarCategoria}
                    onSalvar={(dados) => { onEditar(d.id, dados); setEditando(null); }}
                    onDescartar={() => setEditando(null)}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {vendo ? (
        <VisorComprovante
          docId={vendo.id}
          titulo={vendo.descricao || vendo.beneficiario || 'Comprovante'}
          onFechar={() => setVendo(null)}
        />
      ) : null}
    </div>
  );
}