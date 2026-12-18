import React, { useMemo } from 'react';
import { somarDias, diaDaSemana, urgencia } from '../utils/vencimento.js';

const DIAS = 7;

/**
 * Faixa dos proximos 7 dias com um ponto da cor da urgencia em cada um.
 * `selecionado` e null (todas), 'atrasadas' ou uma data ISO; tocar de novo limpa.
 */
export default function SemanaVencimentos({ lista, hoje, selecionado, onSelecionar }) {
  const { dias, atrasadas } = useMemo(() => {
    const porData = new Map();
    let atras = 0;
    for (const d of lista) {
      if (!d.data) continue;
      if (d.data < hoje) atras += 1;
      porData.set(d.data, (porData.get(d.data) || 0) + 1);
    }
    return {
      atrasadas: atras,
      dias: Array.from({ length: DIAS }, (_, i) => {
        const iso = somarDias(hoje, i);
        return { iso, n: porData.get(iso) || 0 };
      })
    };
  }, [lista, hoje]);

  const alternar = (chave) => onSelecionar(selecionado === chave ? null : chave);

  return (
    <div className="semana-v2" role="group" aria-label="Vencimentos dos próximos 7 dias">
      {atrasadas > 0 && (
        <button
          type="button"
          className="dia-v2 dia-v2-atrasada"
          aria-pressed={selecionado === 'atrasadas'}
          onClick={() => alternar('atrasadas')}
        >
          <span>Atrasadas</span>
          <b>{atrasadas}</b>
          <i className="ponto-tomate" aria-hidden="true" />
        </button>
      )}
      {dias.map(({ iso, n }) => (
        <button
          key={iso}
          type="button"
          className="dia-v2"
          aria-pressed={selecionado === iso}
          aria-label={`${diaDaSemana(iso)}, dia ${Number(iso.slice(8))}, ${n === 1 ? '1 conta' : n + ' contas'}`}
          onClick={() => alternar(iso)}
        >
          <span>{iso === hoje ? 'Hoje' : diaDaSemana(iso)}</span>
          <b>{Number(iso.slice(8))}</b>
          <i className={n ? 'ponto-' + urgencia(iso, hoje) : ''} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
