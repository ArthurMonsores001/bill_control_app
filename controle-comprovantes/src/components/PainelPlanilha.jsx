import React, { useState } from 'react';
import { RefreshCw, Loader2, Sparkles, Trash2, Settings2 } from 'lucide-react';
import { PERFIS } from '../constants.js';
import { brl, dataBr } from '../utils/formatters.js';
import {
  sheetsPreview, sheetsAnalisar, sheetsSync, removerPlanilha, editarPlanilha, excluirDespesasDaPlanilha
} from '../services/api.js';
import { buttonVariants } from '@/components/ui/button';

/** Sincronizacao de UMA planilha: previa, suspeitas, atribuicao e aplicacao. */
export default function PainelPlanilha({ planilha, categorias, onAplicado, avisar }) {
  const [carregando, setCarregando] = useState(false);
  const [previa, setPrevia] = useState(null);
  const [erro, setErro] = useState('');
  const [config, setConfig] = useState(false);
  const [novoSheetId, setNovoSheetId] = useState(planilha.sheet_id || '');
  // vazio = herda o padrao da planilha; porLinha sobrescreve caso a caso
  const [lote, setLote] = useState({ perfil: '', categoria: '' });
  const [porLinha, setPorLinha] = useState({});

  async function rodar(acao) {
    setCarregando(true);
    setErro('');
    try { return await acao(); }
    catch (e) { setErro(e.message || 'Falha ao falar com a planilha'); return null; }
    finally { setCarregando(false); }
  }

  const verPrevia = () => rodar(async () => {
    setPorLinha({});
    setPrevia(await sheetsPreview(planilha.id));
  });

  const analisarIA = () => rodar(async () => {
    const r = await sheetsAnalisar(planilha.id);
    setPrevia((p) => {
      if (!p) return p;
      const chave = (s) => s.nova.origem_chave + '|' + s.existente.id;
      const julgadas = new Map(r.suspeitas.map((s) => [chave(s), s]));
      return { ...p, suspeitas: p.suspeitas.map((s) => julgadas.get(chave(s)) || s) };
    });
  });

  const aplicar = () => rodar(async () => {
    const r = await sheetsSync(planilha.id, (previa?.removidas?.length || 0) > 0, lote, porLinha);
    if (r.status === 409) {
      setPrevia((p) => ({ ...p, ...r }));
      setErro('Há linhas a remover. Confira abaixo e aplique de novo para confirmar.');
      return;
    }
    setPrevia(null);
    avisar(`${planilha.nome}: ${r.resumo.novas} novas, ${r.resumo.atualizadas} atualizadas`);
    onAplicado();
  });

  const salvarConfig = (campos) => rodar(async () => {
    const r = await editarPlanilha(planilha.id, { ...planilha, ...campos });
    if (r.status === 409) { setErro(r.error); return; }
    setConfig(false);
    onAplicado();
  });

  const desligar = () => rodar(async () => {
    if (!confirm(`Desligar "${planilha.nome}"?\n\nAs despesas dela viram manuais e continuam no app — nada é apagado.`)) return;
    await removerPlanilha(planilha.id);
    avisar(`${planilha.nome} desligada`);
    onAplicado();
  });

  const excluirImportadas = () => rodar(async () => {
    if (!confirm(
      `Apagar TODAS as despesas importadas de "${planilha.nome}"?\n\n` +
      'A planilha continua ligada. Use antes de ressincronizar depois de uma mudança que precise reimportar tudo do zero. Não dá pra desfazer.'
    )) return;
    const r = await excluirDespesasDaPlanilha(planilha.id);
    avisar(`${r.removidas} despesa(s) de "${planilha.nome}" excluída(s)`);
    onAplicado();
  });

  const opcoesPerfil = Object.keys(PERFIS);
  const opcoesCat = Object.keys(categorias || {});

  return (
    <div className="flex flex-col gap-3">
      <div className="card flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <span className="text-sm font-medium">{planilha.nome}</span>
          <span className="text-xs text-muted-foreground">
            Entra como {PERFIS[planilha.perfil] || planilha.perfil} ·{' '}
            {categorias?.[planilha.categoria] || planilha.categoria}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })}
            onClick={() => setConfig((v) => !v)} title="Configurar">
            <Settings2 size={15} />
          </button>
          <button type="button" className={buttonVariants({ variant: 'outline' })} onClick={verPrevia} disabled={carregando}>
            {carregando ? <Loader2 size={15} className="girar" /> : <RefreshCw size={15} />}
            Conferir
          </button>
          {previa && (
            <button type="button" className={buttonVariants()} onClick={aplicar} disabled={carregando}>
              Aplicar
            </button>
          )}
        </div>
      </div>

      {config && (
        <div className="card flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs">
            Perfil padrão
            <select value={planilha.perfil} onChange={(e) => salvarConfig({ perfil: e.target.value })}>
              {opcoesPerfil.map((k) => <option key={k} value={k}>{PERFIS[k]}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs">
            Categoria padrão
            <select value={planilha.categoria} onChange={(e) => salvarConfig({ categoria: e.target.value })}>
              {opcoesCat.map((k) => <option key={k} value={k}>{categorias[k]}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs">
            ID da planilha (Google Sheets)
            <div className="flex gap-1">
              <input value={novoSheetId} onChange={(e) => setNovoSheetId(e.target.value)} className="min-w-0" />
              <button type="button" className={buttonVariants({ variant: 'outline', size: 'sm' })}
                disabled={carregando || !novoSheetId.trim() || novoSheetId.trim() === planilha.sheet_id}
                onClick={() => salvarConfig({ sheet_id: novoSheetId })}>
                Salvar ID
              </button>
            </div>
          </label>
          <button type="button" className={buttonVariants({ variant: 'destructive', size: 'sm' })} onClick={excluirImportadas}>
            <Trash2 size={13} /> Excluir despesas importadas
          </button>
          <button type="button" className={buttonVariants({ variant: 'destructive', size: 'sm' })} onClick={desligar}>
            <Trash2 size={13} /> Desligar planilha
          </button>
        </div>
      )}

      {erro && (
        <div className="card text-[13px] break-words whitespace-pre-wrap" style={{ color: 'var(--erro)' }}>{erro}</div>
      )}

      {previa && (
        <div className="card flex flex-col gap-3">
          <span className="text-sm font-medium">
            {previa.resumo.novas} novas · {previa.resumo.atualizadas} atualizadas ·{' '}
            {previa.resumo.adotadas} adotadas · {previa.resumo.removidas} a remover ·{' '}
            {previa.resumo.inalteradas} sem mudança
          </span>
          {previa.abas?.length ? (
            <span className="text-xs text-muted-foreground">Abas: {previa.abas.join(', ')}</span>
          ) : null}

          {previa.novas?.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-end gap-3">
                <span className="text-xs font-medium">Jogar as {previa.novas.length} novas em:</span>
                <label className="flex flex-col gap-1 text-xs">
                  Perfil
                  <select value={lote.perfil} onChange={(e) => setLote((l) => ({ ...l, perfil: e.target.value }))}>
                    <option value="">Padrão ({PERFIS[planilha.perfil] || planilha.perfil})</option>
                    {opcoesPerfil.map((k) => <option key={k} value={k}>{PERFIS[k]}</option>)}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  Categoria
                  <select value={lote.categoria} onChange={(e) => setLote((l) => ({ ...l, categoria: e.target.value }))}>
                    <option value="">Padrão ({categorias?.[planilha.categoria] || planilha.categoria})</option>
                    {opcoesCat.map((k) => <option key={k} value={k}>{categorias[k]}</option>)}
                  </select>
                </label>
              </div>

              <details className="text-xs">
                <summary className="cursor-pointer text-muted-foreground">
                  Mandar alguma para outro lugar ({Object.keys(porLinha).length} exceção(ões))
                </summary>
                <div className="mt-2 flex flex-col gap-1">
                  {previa.novas.map((n) => (
                    <div key={n.origem_chave} className="flex flex-wrap items-center gap-2 border-b border-[var(--linha)] py-1 last:border-0">
                      <span className="mono w-20 shrink-0 text-muted-foreground">{dataBr(n.data)}</span>
                      <span className="min-w-0 flex-1 truncate">{n.descricao || n.beneficiario}</span>
                      <span className="mono shrink-0">{brl(n.valor)}</span>
                      <select
                        value={porLinha[n.origem_chave]?.perfil || ''}
                        onChange={(e) => setPorLinha((p) => ({
                          ...p,
                          [n.origem_chave]: { ...p[n.origem_chave], perfil: e.target.value || undefined }
                        }))}
                      >
                        <option value="">— usar o do lote —</option>
                        {opcoesPerfil.map((k) => <option key={k} value={k}>{PERFIS[k]}</option>)}
                      </select>
                    </div>
                  ))}
                </div>
              </details>
            </div>
          )}

          {previa.removidas?.length ? (
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium" style={{ color: 'var(--erro)' }}>
                Serão removidas (sumiram desta planilha):
              </span>
              {previa.removidas.map((d) => (
                <span key={d.id} className="text-xs text-muted-foreground">
                  {dataBr(d.data)} · {d.beneficiario} · {brl(d.valor)}
                </span>
              ))}
            </div>
          ) : null}

          {previa.suspeitas?.length ? (
            <div className="flex flex-col gap-2 rounded-lg p-2.5"
              style={{ background: 'color-mix(in srgb, var(--aviso-base) 10%, transparent)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium" style={{ color: 'var(--aviso)' }}>
                  {previa.suspeitas.length} possível(is) duplicata(s)
                </span>
                {previa.suspeitas.some((s) => s.confianca === 'baixa') && (
                  <button type="button" className={buttonVariants({ variant: 'outline', size: 'sm' })}
                    onClick={analisarIA} disabled={carregando}>
                    <Sparkles size={13} /> Analisar com IA
                  </button>
                )}
              </div>
              {previa.suspeitas.map((s, i) => (
                <div key={i} className="flex flex-col gap-0.5 border-l-2 pl-2" style={{ borderColor: 'var(--aviso-base)' }}>
                  <span className="text-xs"><b>Planilha:</b> {dataBr(s.nova.data)} · {s.nova.beneficiario} · {brl(s.nova.valor)}</span>
                  <span className="text-xs text-muted-foreground"><b>Já tem:</b> {dataBr(s.existente.data)} · {s.existente.beneficiario} · {brl(s.existente.valor)}</span>
                  <span className="text-xs text-muted-foreground">{s.motivos.join(' · ')}</span>
                  {s.ia && (
                    <span className="text-xs" style={{ color: s.ia.mesma ? 'var(--erro)' : 'var(--sucesso)' }}>
                      IA: {s.ia.mesma ? 'é a mesma conta' : 'são contas diferentes'} ({s.ia.confianca}) — {s.ia.motivo}
                    </span>
                  )}
                </div>
              ))}
            </div>
          ) : null}

          {previa.avisos?.length ? (
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium" style={{ color: 'var(--aviso)' }}>Linhas puladas:</span>
              {previa.avisos.map((a, i) => (
                <span key={i} className="text-xs text-muted-foreground">{a}</span>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
