import React, { useMemo } from 'react';
import { History } from 'lucide-react';
import { COR, FORMAS } from '../constants.js';
import { brl, dataBr } from '../utils/formatters.js';
import Badge from './Badge.jsx';

// Ordena pelo momento em que o valor mudou de verdade (pago virou pago agora,
// ou foi lancado agora), nao pela data de vencimento/compra.
export default function AbaHistorico({ docs, categorias, cores, planilhas }) {
  const nomePlanilha = useMemo(
    () => Object.fromEntries((planilhas || []).map((p) => [p.id, p.nome])),
    [planilhas]
  );

  const ordenados = useMemo(() => {
    const chave = (d) => d.atualizado_em || d.criado_em || d.data || '';
    return docs.slice().sort((a, b) => chave(b).localeCompare(chave(a)));
  }, [docs]);

  if (docs.length === 0) {
    return (
      <div className="aba">
        <div className="card vazio">
          <History size={26} strokeWidth={1.6} />
          <p className="vazio-titulo">Sem histórico ainda</p>
          <p className="vazio-sub">Assim que você lançar uma despesa ou uma conta virar paga, ela aparece aqui.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="aba">
      <ul className="lista-despesas">
        {ordenados.map((d) => (
          <li key={d.id} className="card despesa-card">
            <div className="despesa">
              <div className="despesa-info">
                <span className="despesa-titulo">{d.descricao || d.beneficiario || 'Despesa'}</span>
                <span className="despesa-sub">
                  {[d.beneficiario && d.descricao ? d.beneficiario : null, nomePlanilha[d.origem_planilha] || 'Lançamento manual']
                    .filter(Boolean).join(' · ')}
                </span>
              </div>
              <div className="despesa-tags">
                <Badge cor={COR[d.forma_pagamento] || COR.desconhecido}>{FORMAS[d.forma_pagamento] || '—'}</Badge>
                <Badge cor={(cores && cores[d.categoria]) || COR[d.categoria] || COR.pontual}>{categorias?.[d.categoria] || '—'}</Badge>
              </div>
              <span className="despesa-data mono">{dataBr((d.atualizado_em || d.criado_em || '').slice(0, 10))}</span>
              <span className="despesa-valor mono">{brl(d.valor)}</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
