import React, { useState, useMemo } from 'react';
import { Plus, Receipt, SlidersHorizontal, CalendarDays, Tag, UserRound, RotateCcw, Wallet, Clock, FileText } from 'lucide-react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, PieChart, Pie, Cell
} from 'recharts';
import { FORMAS, CATEGORIAS, PERFIS, CINZA_GRAFICO } from '../constants.js';
import { buttonVariants } from '@/components/ui/button';
import { brl, compacto, todayIso, monthKey, monthLabel } from '../utils/formatters.js';
import { StatCard } from './StatCard.jsx';
import ResumoMes from './ResumoMes.jsx';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export default function AbaDashboard({ docs, pendencias = [], irParaAdicionar, irParaPendencias, onSincronizado, avisar, categorias, cores }) {
  const cats = categorias || CATEGORIAS;
  const [fMes, setFMes] = useState('todos');
  const [fPerfil, setFPerfil] = useState('todos');
  const [fCategoria, setFCategoria] = useState('todos');

  const mesesDisponiveis = useMemo(() => {
    const set = new Set(docs.map((d) => monthKey(d.data)).filter((k) => k && k.length === 7));
    return Array.from(set).sort().reverse();
  }, [docs]);

  const docsVisiveis = useMemo(() => {
    let lista = fMes === 'todos' ? docs : docs.filter((d) => monthKey(d.data) === fMes);
    if (fPerfil !== 'todos') lista = lista.filter((d) => d.perfil === fPerfil);
    if (fCategoria !== 'todos') lista = lista.filter((d) => d.categoria === fCategoria);
    return lista;
  }, [docs, fMes, fPerfil, fCategoria]);

  const agregados = useMemo(() => {
    const total = docsVisiveis.reduce((s, d) => s + (d.valor || 0), 0);
    const mesAtual = monthKey(todayIso());
    const totalMes = docsVisiveis.filter((d) => monthKey(d.data) === mesAtual).reduce((s, d) => s + (d.valor || 0), 0);

    const hojeIso = todayIso();
    const docsHoje = docsVisiveis.filter((d) => d.data === hojeIso);
    const gastoHoje = docsHoje.reduce((s, d) => s + (d.valor || 0), 0);
    const qtdHoje = docsHoje.length;

    const porMes = {};
    const porForma = {};
    const porCategoria = {};
    for (const k of Object.keys(cats)) porCategoria[k] = 0;

    for (const d of docsVisiveis) {
      const mk = monthKey(d.data) || 'sem-data';
      porMes[mk] = (porMes[mk] || 0) + (d.valor || 0);
      const f = d.forma_pagamento || 'desconhecido';
      porForma[f] = (porForma[f] || 0) + (d.valor || 0);
      const c = Object.prototype.hasOwnProperty.call(porCategoria, d.categoria) ? d.categoria : 'pontual';
      porCategoria[c] += (d.valor || 0);
    }

    const mesesOrdenados = Object.keys(porMes).filter((k) => k !== 'sem-data').sort();
    const serieMensal = mesesOrdenados.slice(-6).map((k) => ({ mes: monthLabel(k), total: Math.round(porMes[k] * 100) / 100 }));
    const mediaMensal = mesesOrdenados.length ? total / mesesOrdenados.length : 0;

    const seriePizza = Object.keys(porForma)
      .filter((k) => porForma[k] > 0)
      .map((k) => ({ chave: k, name: FORMAS[k] || k, value: Math.round(porForma[k] * 100) / 100 }))
      .sort((a, b) => b.value - a.value);

    return { total, totalMes, serieMensal, mediaMensal, gastoHoje, qtdHoje, seriePizza, porCategoria };
  }, [docsVisiveis, cats]);

  // O ChartContainer transforma cada entrada em --color-<chave>, usada nos fills.
  const configMensal = { total: { label: 'Gasto', color: CINZA_GRAFICO[0] } };

  const configFormas = useMemo(() => {
    const cfg = {};
    agregados.seriePizza.forEach((p, i) => {
      cfg[p.chave] = {
        label: FORMAS[p.chave] || p.chave,
        color: CINZA_GRAFICO[i % CINZA_GRAFICO.length]
      };
    });
    return cfg;
  }, [agregados.seriePizza]);

  if (docs.length === 0) {
    return (
      <div className="aba">
        <div className="card vazio">
          <Receipt size={26} strokeWidth={1.6} />
          <p className="vazio-titulo">Sem dados ainda</p>
          <p className="vazio-sub">Envie o primeiro boleto ou comprovante e o dashboard se monta sozinho.</p>
          <button type="button" className={buttonVariants()} onClick={irParaAdicionar}>
            <Plus size={15} /> Adicionar comprovante
          </button>
        </div>
      </div>
    );
  }

  const totalPizza = agregados.seriePizza.reduce((s, p) => s + p.value, 0);
  const maxCategoria = Math.max(...Object.values(agregados.porCategoria), 1);
  const tituloMes = fMes === 'todos' ? monthLabel(monthKey(todayIso())) : monthLabel(fMes);
  const gastoMes = fMes === 'todos' ? agregados.totalMes : agregados.total;

  return (
    <div className="aba">
      <ResumoMes
        docs={docs}
        pendencias={pendencias}
        onSincronizado={onSincronizado}
        avisar={avisar}
        irParaPendencias={irParaPendencias}
      />

      <div className="filtros-dashboard" aria-label="Filtros do dashboard">
        <div className="filtros-dashboard-titulo">
          <SlidersHorizontal size={15} strokeWidth={1.8} />
          <span>Filtros</span>
        </div>
        <div className="filtro-dashboard-chip filtro-dashboard-chip-perfil">
          <UserRound size={14} className="filtro-dashboard-chip-icone" />
          <div className="pills">
            {['todos', ...Object.keys(PERFIS)].map((k) => (
              <button
                key={k}
                type="button"
                className={'pill' + (fPerfil === k ? ' pill-ativa' : '')}
                onClick={() => setFPerfil(k)}
              >
                {k === 'todos' ? 'Todos' : PERFIS[k]}
              </button>
            ))}
          </div>
        </div>
        <div className="filtro-dashboard-campo">
          <span className="filtro-dashboard-rotulo" aria-hidden="true">Mês</span>
          <Select value={fMes} onValueChange={setFMes}>
            <SelectTrigger size="sm" className="gap-2" aria-label="Mês">
              <CalendarDays size={14} />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os meses</SelectItem>
              {mesesDisponiveis.map((k) => <SelectItem key={k} value={k}>{monthLabel(k)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="filtro-dashboard-campo">
          <span className="filtro-dashboard-rotulo" aria-hidden="true">Categoria</span>
          <Select value={fCategoria} onValueChange={setFCategoria}>
            <SelectTrigger size="sm" className="gap-2" aria-label="Categoria">
              <Tag size={14} />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todas as categorias</SelectItem>
              {Object.keys(cats).map((k) => <SelectItem key={k} value={k}>{cats[k]}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {(fPerfil !== 'todos' || fMes !== 'todos' || fCategoria !== 'todos') && (
          <button
            type="button"
            className="filtros-dashboard-limpar"
            onClick={() => { setFPerfil('todos'); setFMes('todos'); setFCategoria('todos'); }}
            aria-label="Limpar filtros"
            title="Limpar filtros"
          >
            <RotateCcw size={14} />
          </button>
        )}
      </div>

      <div className="grade-stats">
        <StatCard destaque Icone={Wallet} rotulo={'Gasto em ' + tituloMes} valor={brl(gastoMes)} />
        <StatCard Icone={Clock} rotulo="Gasto hoje" valor={brl(agregados.gastoHoje)} detalhe={agregados.qtdHoje === 1 ? '1 registro hoje' : agregados.qtdHoje + ' registros hoje'} />
        <StatCard Icone={Receipt} rotulo="Total registrado" valor={brl(agregados.total)} />
        <StatCard Icone={FileText} rotulo="Documentos" valor={String(docsVisiveis.length)} detalhe="comprovantes e contas" />
      </div>

      <div className="grade-graficos">
        <div className="card grafico">
          <h3>Últimos meses</h3>
          {agregados.serieMensal.length ? (
            <ChartContainer config={configMensal} className="aspect-auto h-[230px] w-full">
              <BarChart data={agregados.serieMensal} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="mes" axisLine={false} tickLine={false} tickMargin={8} />
                <YAxis tickFormatter={compacto} axisLine={false} tickLine={false} width={42} />
                <ChartTooltip
                  cursor={{ fill: 'var(--muted)' }}
                  content={
                    <ChartTooltipContent
                      hideIndicator
                      formatter={(valor) => (
                        <div className="flex flex-1 items-center justify-between gap-3">
                          <span className="text-muted-foreground">Gasto</span>
                          <span className="mono font-medium">{brl(valor)}</span>
                        </div>
                      )}
                    />
                  }
                />
                <Bar isAnimationActive={false} dataKey="total" fill="var(--color-total)" radius={[3, 3, 0, 0]} maxBarSize={44} />
              </BarChart>
            </ChartContainer>
          ) : (
            <p className="grafico-vazio">As despesas precisam de data para aparecer aqui.</p>
          )}
        </div>

        <div className="card grafico">
          <h3>Por forma de pagamento</h3>
          <div className="pizza-wrap">
            <div className="pizza-area">
              <ChartContainer config={configFormas} className="aspect-auto h-[200px] w-full">
                <PieChart>
                  <Pie
                    isAnimationActive={false}
                    data={agregados.seriePizza}
                    dataKey="value"
                    nameKey="chave"
                    innerRadius={64}
                    outerRadius={90}
                    paddingAngle={2}
                    stroke="var(--background)"
                    strokeWidth={2}
                  >
                    {agregados.seriePizza.map((p) => (
                      <Cell key={p.chave} fill={`var(--color-${p.chave})`} />
                    ))}
                  </Pie>
                  <ChartTooltip
                    content={
                      <ChartTooltipContent
                        hideLabel
                        nameKey="chave"
                        formatter={(valor, _nome, item) => (
                          <div className="flex flex-1 items-center justify-between gap-3">
                            <span className="flex items-center gap-1.5">
                              <span
                                className="size-2.5 shrink-0 rounded-[2px]"
                                style={{ background: configFormas[item.payload.chave]?.color }}
                              />
                              <span className="text-muted-foreground">{item.payload.name}</span>
                            </span>
                            <span className="mono font-medium">{brl(valor)}</span>
                          </div>
                        )}
                      />
                    }
                  />
                </PieChart>
              </ChartContainer>
              <div className="pizza-centro">
                <span className="pizza-total mono">{brl(agregados.total)}</span>
                <span className="pizza-rotulo">total</span>
              </div>
            </div>
            <ul className="legenda">
              {agregados.seriePizza.map((p, i) => (
                <li key={p.chave}>
                  <span className="ponto" style={{ background: CINZA_GRAFICO[i % CINZA_GRAFICO.length] }} />
                  <span className="legenda-nome">{p.name}</span>
                  <span className="legenda-valor mono">{brl(p.value)}</span>
                  <span className="legenda-pct">{totalPizza ? Math.round((p.value / totalPizza) * 100) + '%' : ''}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <div className="card categorias">
        <h3>Por categoria</h3>
        {Object.keys(cats).map((c, i) => (
          <div key={c} className="linha-categoria">
            <span className="cat-nome">{cats[c]}</span>
            <div className="cat-trilha">
              <div
                className="cat-barra"
                style={{
                  width: Math.max(2, ((agregados.porCategoria[c] || 0) / maxCategoria) * 100) + '%',
                  background: CINZA_GRAFICO[i % CINZA_GRAFICO.length]
                }}
              />
            </div>
            <span className="cat-valor mono">{brl(agregados.porCategoria[c] || 0)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
