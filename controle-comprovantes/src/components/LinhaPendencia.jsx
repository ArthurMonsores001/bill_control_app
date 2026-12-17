import React, { useState } from 'react';
import { Check, X } from 'lucide-react';
import { COR } from '../constants.js';
import { brl, dataBr } from '../utils/formatters.js';
import { sheetsMarcarSituacao } from '../services/api.js';
import Badge from './Badge.jsx';
import { buttonVariants } from '@/components/ui/button';

const NOVA = '__nova__';

/**
 * Uma conta a pagar, com categoria e observacao editaveis.
 * Ambos sao campos do app: a sync da planilha nunca os sobrescreve, entao o que
 * voce escrever aqui sobrevive as proximas sincronizacoes.
 */
export default function LinhaPendencia({ d, vencida, categorias, cores, onCriarCategoria, onEditar, planilhaNome, onSincronizado, avisar }) {
  const [criandoCat, setCriandoCat] = useState(false);
  const [novaCat, setNovaCat] = useState('');
  const [obs, setObs] = useState(d.observacao || '');
  const [salvando, setSalvando] = useState(false);

  // O PUT reescreve a linha inteira, entao manda o registro completo com a
  // mudanca por cima. Enviar so o campo alterado zeraria o resto.
  const salvar = async (campos) => {
    setSalvando(true);
    try { await onEditar(d.id, { ...d, ...campos }); }
    finally { setSalvando(false); }
  };

  // Grava "Pago!" na planilha e no banco; a conta sai da lista de pendencias.
  const marcarPaga = async () => {
    setSalvando(true);
    try {
      await sheetsMarcarSituacao(d.id, 'pago');
      avisar?.('Conta marcada como paga na planilha');
      onSincronizado?.();
    } catch (e) {
      avisar?.(e.message);
    } finally {
      setSalvando(false);
    }
  };

  const mudarCategoria = async (e) => {
    const v = e.target.value;
    if (v === NOVA) return setCriandoCat(true);
    salvar({ categoria: v });
  };

  const confirmarNova = async () => {
    const nome = novaCat.trim();
    if (!nome) return setCriandoCat(false);
    const id = await onCriarCategoria(nome); // async: sem await viria a Promise
    setCriandoCat(false);
    setNovaCat('');
    if (id) salvar({ categoria: id });
  };

  const obsMudou = (obs || '') !== (d.observacao || '');

  return (
    <details className="border-b border-[var(--linha)] last:border-0">
      <summary className="flex cursor-pointer list-none items-center gap-3 py-2">
        <span
          className="mono w-24 shrink-0 text-xs"
          style={vencida ? { color: 'var(--erro)', fontWeight: 600 } : { color: 'var(--texto-fraco)' }}
        >
          {dataBr(d.data)}
        </span>
        <span className="min-w-0 flex-1 truncate text-[13px]">
          {d.descricao || d.beneficiario}
          {d.parcela ? <span className="text-muted-foreground"> · {d.parcela}</span> : null}
        </span>
        {planilhaNome && (
          <span className="shrink-0 text-[11px] text-muted-foreground">{planilhaNome}</span>
        )}
        <Badge cor={(cores && cores[d.categoria]) || COR[d.categoria] || COR.pontual}>
          {categorias?.[d.categoria] || '—'}
        </Badge>
        <span className="mono shrink-0 text-[13px] font-medium">{brl(d.valor)}</span>
      </summary>

      <div className="flex flex-col gap-2 pb-3 pl-1 pr-1 sm:pl-24">
        {criandoCat ? (
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={novaCat}
              onChange={(e) => setNovaCat(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); confirmarNova(); }
                if (e.key === 'Escape') setCriandoCat(false);
              }}
              placeholder="Ex.: Manutenção, Peças"
              autoFocus
            />
            <button type="button" className={buttonVariants({ variant: 'outline', size: 'sm' })} onClick={confirmarNova}>
              <Check size={13} /> Criar
            </button>
            <button type="button" className={buttonVariants({ variant: 'ghost', size: 'sm' })} onClick={() => setCriandoCat(false)}>
              <X size={13} />
            </button>
          </div>
        ) : (
          <label className="flex flex-col gap-1 text-xs">
            Categoria
            <select value={d.categoria || ''} onChange={mudarCategoria} disabled={salvando}>
              {Object.keys(categorias || {}).map((k) => (
                <option key={k} value={k}>{categorias[k]}</option>
              ))}
              <option value={NOVA}>+ Nova categoria…</option>
            </select>
          </label>
        )}

        <label className="flex flex-col gap-1 text-xs">
          Observação
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="min-w-0 flex-1 basis-full sm:basis-auto sm:min-w-64"
              value={obs}
              onChange={(e) => setObs(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); salvar({ observacao: obs }); } }}
              placeholder="Anotação sobre esta conta…"
            />
            {obsMudou && (
              <button
                type="button"
                className={buttonVariants({ variant: 'outline', size: 'sm' })}
                onClick={() => salvar({ observacao: obs })}
                disabled={salvando}
              >
                <Check size={13} /> Salvar
              </button>
            )}
          </div>
        </label>

        {d.origem === 'sheets' && (
          <div>
            <button
              type="button"
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
              onClick={marcarPaga}
              disabled={salvando}
            >
              <Check size={13} /> {salvando ? 'Gravando na planilha…' : 'Marcar como paga na planilha'}
            </button>
          </div>
        )}

        <span className="text-xs text-muted-foreground">
          {d.beneficiario} · {d.status === 'pendente' ? 'em aberto' : d.status}
          {d.parcela ? ` · parcela ${d.parcela}` : ''}
        </span>
      </div>
    </details>
  );
}
