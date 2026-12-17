import React, { useMemo, useState } from 'react';
import { Fuel, CalendarDays, Tag } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid } from 'recharts';
import { CINZA_GRAFICO } from '../constants.js';
import { brl, compacto, dataBr, monthKey, monthLabel } from '../utils/formatters.js';
import { StatCard } from './StatCard.jsx';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const PRODUTOS = ['Diesel S10', 'Gasolina Comum', 'Gasolina Aditivada', 'Outro'];

// A planilha nao tem coluna de produto separada (vem tudo dentro da
// descricao, ex.: "... Diesel S10 (79,58 L)"). Extrai por palavra-chave.
function extrairProduto(descricao) {
  const d = (descricao || '').toLowerCase();
  if (d.includes('diesel')) return 'Diesel S10';
  if (d.includes('aditiv')) return 'Gasolina Aditivada';
  if (d.includes('gasolina')) return 'Gasolina Comum';
  return 'Outro';
}

const configMensal = { total: { label: 'Gasto', color: CINZA_GRAFICO[0] } };

export default function AbaCombustivel({ docs, planilhas }) {
  const planilha = useMemo(
    () => (planilhas || []).find((p) => (p.nome || '').toLowerCase().includes('posto')),
    [planilhas]
  );

  const notas = useMemo(
    () => docs
      .filter((d) => planilha && d.origem_planilha === planilha.id)
      .map((d) => ({ ...d, produto: extrairProduto(d.descricao) })),
    [docs, planilha]
  );

  const [fMes, setFMes] = useState('todos');
  const [fProduto, setFProduto] = useState('todos');

  const mesesDisponiveis = useMemo(() => {
    const set = new Set(notas.map((d) => monthKey(d.data)).filter((k) => k && k.length === 7));
    return Array.from(set).sort().reverse();
  }, [notas]);

  const filtradas = useMemo(() => notas
    .filter((d) => fMes === 'todos' || monthKey(d.data) === fMes)
    .filter((d) => fProduto === 'todos' || d.produto === fProduto)
    .sort((a, b) => (b.data || '').localeCompare(a.data || '')),
  [notas, fMes, fProduto]);

  const ag = useMemo(() => {
    const total = filtradas.reduce((s, d) => s + (d.valor || 0), 0);
    const qtd = filtradas.length;
    const media = qtd ? total / qtd : 0;
    const porValor = filtradas.slice().sort((a, b) => (b.valor || 0) - (a.valor || 0));
    const maior = porValor[0];
    const menor = porValor[porValor.length - 1];

    const porMes = {};
    for (const d of filtradas) {
      const k = monthKey(d.data);
      if (k) porMes[k] = (porMes[k] || 0) + (d.valor || 0);
    }
    const serieMensal = Object.keys(porMes).sort()
      .map((k) => ({ mes: monthLabel(k), total: Math.round(porMes[k] * 100) / 100 }));

    return { total, qtd, media, maior, menor, serieMensal };
  }, [filtradas]);

  if (!planilha) {
    return (
      <div className="aba">
        <div className="card vazio">
          <Fuel size={26} strokeWidth={1.6} />
          <p className="vazio-titulo">Nenhuma planilha de posto ligada</p>
          <p className="vazio-sub">Ligue em Pendências uma planilha com "Posto" no nome pra essa tela aparecer preenchida.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="aba">
      <div className="combustivel-header">
        <div>
          <h1>Gastos — {planilha.nome}</h1>
          <p>
            Notas fiscais (NFC-e) recebidas por e-mail
            {mesesDisponiveis.length
              ? ` · ${monthLabel(mesesDisponiveis[mesesDisponiveis.length - 1])} a ${monthLabel(mesesDisponiveis[0])}`
              : ''}
          </p>
        </div>
        <div className="combustivel-filtros">
          <Select value={fMes} onValueChange={setFMes}>
            <SelectTrigger size="sm" className="gap-2">
              <CalendarDays size={14} />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os meses</SelectItem>
              {mesesDisponiveis.map((k) => <SelectItem key={k} value={k}>{monthLabel(k)}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={fProduto} onValueChange={setFProduto}>
            <SelectTrigger size="sm" className="gap-2">
              <Tag size={14} />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os produtos</SelectItem>
              {PRODUTOS.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grade-stats">
        <StatCard rotulo="Total no período filtrado" valor={brl(ag.total)} detalhe={`${mesesDisponiveis.length} meses · ${ag.qtd} notas`} />
        <StatCard rotulo="Nº de notas" valor={String(ag.qtd)} detalhe="abastecimentos registrados" />
        <StatCard rotulo="Valor médio por nota" valor={brl(ag.media)} detalhe="média simples no filtro atual" />
        <StatCard
          rotulo="Maior / menor cobrança"
          valor={ag.maior ? `${brl(ag.maior.valor)} / ${brl(ag.menor.valor)}` : '—'}
          detalhe={ag.maior ? `${dataBr(ag.maior.data)} · ${dataBr(ag.menor.data)}` : ''}
        />
      </div>

      {ag.serieMensal.length > 0 && (
        <div className="card grafico">
          <h3>Gasto por mês</h3>
          <ChartContainer config={configMensal} className="aspect-auto h-[220px] w-full">
            <BarChart data={ag.serieMensal} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="mes" axisLine={false} tickLine={false} tickMargin={8} />
              <YAxis tickFormatter={compacto} axisLine={false} tickLine={false} width={42} />
              <ChartTooltip
                cursor={{ fill: 'var(--muted)' }}
                content={
                  <ChartTooltipContent hideIndicator formatter={(v) => (
                    <div className="flex flex-1 items-center justify-between gap-3">
                      <span className="text-muted-foreground">Gasto</span>
                      <span className="mono font-medium">{brl(v)}</span>
                    </div>
                  )} />
                }
              />
              <Bar isAnimationActive={false} dataKey="total" fill="var(--color-total)" radius={[3, 3, 0, 0]} maxBarSize={44} />
            </BarChart>
          </ChartContainer>
        </div>
      )}

      {filtradas.length === 0 ? (
        <div className="card vazio">
          <Fuel size={26} strokeWidth={1.6} />
          <p className="vazio-titulo">Nenhuma nota no filtro atual</p>
          <p className="vazio-sub">Sincronize a planilha em Pendências ou ajuste os filtros acima.</p>
        </div>
      ) : (
        <ul className="lista-despesas">
          {filtradas.map((d) => (
            <li key={d.id} className="card despesa-card">
              <div className="despesa">
                <div className="despesa-info">
                  <span className="despesa-titulo">{d.descricao}</span>
                  <span className="despesa-sub">{d.produto}</span>
                </div>
                <span className="despesa-data mono">{dataBr(d.data)}</span>
                <span className="despesa-valor mono">{brl(d.valor)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
