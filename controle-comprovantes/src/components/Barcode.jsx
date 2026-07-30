import React, { useMemo } from 'react';
import { barrasDoSeed } from '../utils/formatters.js';

export default function Barcode({ seed, altura, qtd }) {
  const barras = useMemo(() => barrasDoSeed(seed || 'x', qtd || 22), [seed, qtd]);
  return (
    <span className="barcode" style={{ height: (altura || 18) + 'px' }} aria-hidden="true">
      {barras.map((w, i) => (
        <span key={i} style={{ width: w + 'px' }} />
      ))}
    </span>
  );
}