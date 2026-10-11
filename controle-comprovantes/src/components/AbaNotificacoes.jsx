import React, { useMemo } from 'react';
import { BellRing } from 'lucide-react';
import { brl, todayIso } from '../utils/formatters.js';
import LinhaPendencia from './LinhaPendencia.jsx';

// Dias entre duas datas ISO (positivo = `iso` no futuro em relacao a `hoje`).
const diasAte = (iso, hoje) =>
  Math.round((new Date(iso + 'T00:00:00Z') - new Date(hoje + 'T00:00:00Z')) / 86400000);

const SECOES_URGENCIA = [
  { chave: 'atrasada', titulo: 'Atrasada', cor: 'var(--erro)' },
  { chave: 'hoje', titulo: 'Vence hoje', cor: 'var(--aviso)' },
  { chave: 'amanha', titulo: 'Vence amanhã', cor: 'var(--texto-fraco)' },
  { chave: 'depois', titulo: 'Vence em 2 dias', cor: 'var(--texto-fraco)' }
];

export default function AbaNotificacoes({ pendencias, categorias, cores, onCriarCategoria, onEditar }) {
  // Radar de vencimento: cruza TODAS as planilhas ligadas, porque atraso de
  // conta nao espera voce trocar de aba. `pendencias` ja vem filtrada por
  // status='pendente' (Aberto/Em aberto).
  const grupos = useMemo(() => {
    const hoje = todayIso();
    const g = { atrasada: [], hoje: [], amanha: [], depois: [] };
    for (const d of pendencias) {
      if (!d.data) continue;
      const dias = diasAte(d.data, hoje);
      if (dias < 0) g.atrasada.push(d);
      else if (dias === 0) g.hoje.push(d);
      else if (dias === 1) g.amanha.push(d);
      else if (dias === 2) g.depois.push(d);
    }
    for (const lista of Object.values(g)) lista.sort((a, b) => (a.data || '').localeCompare(b.data || ''));
    return g;
  }, [pendencias]);

  const total = SECOES_URGENCIA.reduce((s, { chave }) => s + grupos[chave].length, 0);

  return (
    <div className="aba">
      {total === 0 ? (
        <div className="card vazio">
          <BellRing size={26} strokeWidth={1.6} />
          <p className="vazio-titulo">Nada vencendo</p>
          <p className="vazio-sub">Nenhuma conta em aberto vence nos próximos 2 dias, nem está atrasada.</p>
        </div>
      ) : (
        SECOES_URGENCIA.filter(({ chave }) => grupos[chave].length > 0).map(({ chave, titulo, cor }) => (
          <div key={chave} className="card flex flex-col gap-1.5">
            <h3 style={{ color: cor }}>
              {titulo} <span className="opacity-70">({grupos[chave].length} · {brl(grupos[chave].reduce((s, d) => s + (d.valor || 0), 0))})</span>
            </h3>
            {grupos[chave].map((d) => (
              <LinhaPendencia
                key={d.id}
                d={d}
                vencida={chave === 'atrasada'}
                categorias={categorias}
                cores={cores}
                onCriarCategoria={onCriarCategoria}
                onEditar={onEditar}
              />
            ))}
          </div>
        ))
      )}
    </div>
  );
}
