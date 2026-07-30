import React from 'react';
import { brl } from '../utils/formatters.js';

export function StatCard({ rotulo, valor, detalhe }) {
  return (
    <div className="card stat">
      <span className="stat-rotulo">{rotulo}</span>
      <span className="stat-valor mono">{valor}</span>
      {detalhe ? <span className="stat-detalhe">{detalhe}</span> : null}
    </div>
  );
}

export function TooltipGrafico({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="tooltip-graf">
      <div className="tooltip-rotulo">{label || payload[0].name}</div>
      <div className="tooltip-valor mono">{brl(payload[0].value)}</div>
    </div>
  );
}