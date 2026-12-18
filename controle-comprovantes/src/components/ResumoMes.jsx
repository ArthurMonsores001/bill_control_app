import React, { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { brl, todayIso, monthKey } from '../utils/formatters.js';
import { urgencia, rotuloVencimento, inicial } from '../utils/vencimento.js';
import { sheetsMarcarSituacao } from '../services/api.js';

const RAIO = 88;
const CIRC = 2 * Math.PI * RAIO;
const MAX_PROXIMAS = 4;

const NOME_MES = (iso) => {
  const t = new Date(iso + 'T12:00:00Z').toLocaleDateString('pt-BR', { month: 'long', timeZone: 'UTC' });
  return t.charAt(0).toLocaleUpperCase('pt-BR') + t.slice(1);
};

const inteiro = (v) => 'R$ ' + Math.round(v).toLocaleString('pt-BR');

/** Quanto do mes ja foi pago, quanto falta e quais contas vencem primeiro. */
export function calcularResumo(docs, pendencias, hoje) {
  const mes = monthKey(hoje);
  const pago = docs.filter((d) => monthKey(d.data) === mes).reduce((s, d) => s + (d.valor || 0), 0);
  // falta pagar: o que vence neste mes ou ja venceu e segue em aberto
  const abertas = pendencias.filter((d) => d.data && d.data.slice(0, 7) <= mes);
  const falta = abertas.reduce((s, d) => s + (d.valor || 0), 0);
  const atrasado = pendencias
    .filter((d) => d.data && d.data < hoje)
    .reduce((s, d) => s + (d.valor || 0), 0);
  const total = pago + falta;
  return {
    pago, falta, atrasado,
    fracao: total > 0 ? pago / total : 0,
    proximas: pendencias
      .filter((d) => d.data)
      .sort((a, b) => a.data.localeCompare(b.data))
      .slice(0, MAX_PROXIMAS)
  };
}

function ContaProxima({ d, hoje, onPaga }) {
  const [confirmando, setConfirmando] = useState(false);
  const [gravando, setGravando] = useState(false);
  const cor = urgencia(d.data, hoje);
  const nome = d.descricao || d.beneficiario || 'Conta';
  // So contas vindas de planilha podem ser baixadas por aqui: e la que "Pago!" e gravado.
  const baixavel = d.origem === 'sheets';

  const confirmar = async () => {
    setGravando(true);
    try { await onPaga(d); } finally { setGravando(false); setConfirmando(false); }
  };

  return (
    <li className="conta-v2">
      {baixavel ? (
        <button
          type="button"
          className={'marca-v2 marca-' + cor}
          onClick={() => setConfirmando((c) => !c)}
          aria-label={`Marcar ${nome} como paga`}
          aria-expanded={confirmando}
        >
          {confirmando ? <Check size={22} aria-hidden="true" /> : <span aria-hidden="true">{inicial(nome)}</span>}
        </button>
      ) : (
        <span className={'marca-v2 marca-' + cor} aria-hidden="true">{inicial(nome)}</span>
      )}
      <div className="conta-v2-texto">
        <strong>{nome}</strong>
        <span className={cor === 'ok' ? '' : 'tag-' + cor}>{rotuloVencimento(d.data, hoje)}</span>
        {confirmando && (
          <span className="conta-v2-confirma">
            <button type="button" onClick={confirmar} disabled={gravando}>
              {gravando ? 'Gravando na planilha…' : 'Marcar como paga na planilha'}
            </button>
            <button type="button" className="conta-v2-cancela" onClick={() => setConfirmando(false)} disabled={gravando}>
              Cancelar
            </button>
          </span>
        )}
      </div>
      <span className="conta-v2-valor mono">{brl(d.valor)}</span>
    </li>
  );
}

export default function ResumoMes({ docs, pendencias = [], onSincronizado, avisar, irParaPendencias }) {
  const hoje = todayIso();
  const r = useMemo(() => calcularResumo(docs, pendencias, hoje), [docs, pendencias, hoje]);
  const pct = Math.round(r.fracao * 100);
  const tudoPago = r.falta === 0 && r.pago > 0;

  const marcarPaga = async (d) => {
    try {
      await sheetsMarcarSituacao(d.id, 'pago');
      avisar?.('Conta marcada como paga na planilha');
      onSincronizado?.();
    } catch (e) {
      avisar?.(e.message);
    }
  };

  return (
    <section className="resumo-mes" aria-label="Resumo do mês">
      <div className="resumo-hero">
        <h2 className="resumo-hero-mes">{NOME_MES(hoje)}</h2>
        <div
          className="anel"
          role="img"
          aria-label={tudoPago ? 'Mês todo pago' : `${pct}% do mês pago, faltam ${brl(r.falta)}`}
        >
          <svg viewBox="0 0 200 200" aria-hidden="true">
            <circle className="anel-trilho" cx="100" cy="100" r={RAIO} fill="none" />
            <circle
              className="anel-prog" cx="100" cy="100" r={RAIO} fill="none"
              strokeDasharray={CIRC} strokeDashoffset={CIRC * (1 - r.fracao)}
            />
          </svg>
          <div className="anel-centro">
            <small>{tudoPago ? 'Tudo certo' : 'Falta pagar'}</small>
            <strong className="mono">{tudoPago ? 'Em dia' : inteiro(r.falta)}</strong>
            <span>{pct}% do mês pago</span>
          </div>
        </div>
        <div className="duplas">
          <div className="dupla"><small>Já pago</small><b className="mono">{inteiro(r.pago)}</b></div>
          <div className={'dupla' + (r.atrasado > 0 ? ' dupla-alerta' : '')}>
            <small>Atrasado</small>
            <b className="mono">{r.atrasado > 0 ? brl(r.atrasado) : 'Nada'}</b>
          </div>
        </div>
      </div>

      <div className="resumo-folha">
        <div className="resumo-folha-cab">
          <h3>Próximas contas</h3>
          {irParaPendencias ? <button type="button" onClick={irParaPendencias}>Ver todas</button> : null}
        </div>
        {r.proximas.length === 0 ? (
          <p className="resumo-vazio">Nenhuma conta em aberto. Sincronize uma planilha para trazer as próximas.</p>
        ) : (
          <ul className="lista-v2">
            {r.proximas.map((d) => <ContaProxima key={d.id} d={d} hoje={hoje} onPaga={marcarPaga} />)}
          </ul>
        )}
      </div>
    </section>
  );
}
