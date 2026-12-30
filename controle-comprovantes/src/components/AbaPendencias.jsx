import React, { useState, useMemo, useEffect } from 'react';
import { AlertTriangle, CalendarClock, Plus } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid } from 'recharts';
import { CINZA_GRAFICO, PERFIS } from '../constants.js';
import { brl, compacto, dataBr, todayIso, monthKey, monthLabel } from '../utils/formatters.js';
import { listarPlanilhas, criarPlanilha } from '../services/api.js';
import { StatCard } from './StatCard.jsx';
import PainelPlanilha from './PainelPlanilha.jsx';
import FormNovaConta from './FormNovaConta.jsx';
import LinhaPendencia from './LinhaPendencia.jsx';
import SemanaVencimentos from './SemanaVencimentos.jsx';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { buttonVariants } from '@/components/ui/button';

const configGrafico = { total: { label: 'A pagar', color: CINZA_GRAFICO[0] } };

function FormNovaPlanilha({ categorias, onCriada, onCancelar }) {
  const [f, setF] = useState({ nome: '', sheet_id: '', perfil: 'empresa', categoria: 'pontual' });
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  async function salvar(e) {
    e.preventDefault();
    setSalvando(true);
    setErro('');
    try {
      await criarPlanilha(f);
      onCriada();
    } catch (err) {
      setErro(err.message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={salvar} className="card flex flex-col gap-3">
      <span className="text-sm font-medium">Ligar uma planilha</span>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs">
          Nome
          <input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })}
            placeholder="Empresa" required />
        </label>
        <label className="flex min-w-0 flex-1 basis-full flex-col gap-1 text-xs sm:basis-auto sm:min-w-64">
          ID da planilha (o pedaço entre /d/ e /edit na URL)
          <input value={f.sheet_id} onChange={(e) => setF({ ...f, sheet_id: e.target.value })}
            placeholder="1kgMBzKm_aIE..." required />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          Perfil
          <select value={f.perfil} onChange={(e) => setF({ ...f, perfil: e.target.value })}>
            {Object.keys(PERFIS).map((k) => <option key={k} value={k}>{PERFIS[k]}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs">
          Categoria
          <select value={f.categoria} onChange={(e) => setF({ ...f, categoria: e.target.value })}>
            {Object.keys(categorias || {}).map((k) => <option key={k} value={k}>{categorias[k]}</option>)}
          </select>
        </label>
        <button type="submit" className={buttonVariants()} disabled={salvando}>Ligar</button>
        <button type="button" className={buttonVariants({ variant: 'outline' })} onClick={onCancelar}>Cancelar</button>
      </div>
      <span className="text-xs text-muted-foreground">
        Não esqueça de compartilhar a planilha (como editor, para poder marcar contas como pagas) com o e-mail da conta de serviço.
      </span>
      {erro && <span className="text-xs" style={{ color: 'var(--erro)' }}>{erro}</span>}
    </form>
  );
}

export default function AbaPendencias({ pendencias, docs = [], categorias, cores, onCriarCategoria, onEditar, onSincronizado, avisar }) {
  const [estado, setEstado] = useState({ carregando: true, configurado: false, planilhas: [] });
  const [ativa, setAtiva] = useState(null);
  const [criando, setCriando] = useState(false);
  const [novaConta, setNovaConta] = useState(false);
  const [fCategoria, setFCategoria] = useState('todos');
  // null: todas; 'atrasadas'; ou uma data ISO da faixa de 7 dias
  const [fDia, setFDia] = useState(null);

  const carregar = React.useCallback(async () => {
    try {
      const r = await listarPlanilhas();
      setEstado({ carregando: false, configurado: r.configurado, planilhas: r.planilhas || [] });
      setAtiva((a) => a || r.planilhas?.[0]?.id || null);
    } catch {
      setEstado({ carregando: false, configurado: false, planilhas: [] });
    }
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  const planilhaAtiva = estado.planilhas.find((p) => p.id === ativa) || null;

  // Pendencias da planilha selecionada. Sem planilha ligada, mostra as que nao
  // vieram de nenhuma (digitadas a mao).
  const doEscopo = useMemo(() => {
    const daPlanilha = !estado.planilhas.length
      ? pendencias
      : pendencias.filter((d) => d.origem_planilha === ativa);
    return fCategoria === 'todos'
      ? daPlanilha
      : daPlanilha.filter((d) => d.categoria === fCategoria);
  }, [pendencias, ativa, estado.planilhas.length, fCategoria]);

  // Planilha so de contas pagas (ex.: pagamento ja feito, nota fiscal): sem
  // pendencia, o painel mostra as pagas no mesmo formato em vez de "Nada em aberto".
  const pagasDoEscopo = useMemo(() => {
    if (!ativa) return [];
    return docs.filter((d) => d.origem_planilha === ativa && (fCategoria === 'todos' || d.categoria === fCategoria));
  }, [docs, ativa, fCategoria]);
  const modoPago = doEscopo.length === 0 && pagasDoEscopo.length > 0;
  const lista = modoPago ? pagasDoEscopo : doEscopo;

  const ag = useMemo(() => {
    const hoje = todayIso();
    const mesAtual = monthKey(hoje);
    const vencidas = lista.filter((d) => d.data && d.data < hoje);
    const doMes = lista.filter((d) => monthKey(d.data) === mesAtual);

    const porMes = {};
    for (const d of lista) {
      const k = monthKey(d.data);
      if (k) porMes[k] = (porMes[k] || 0) + (d.valor || 0);
    }

    return {
      total: lista.reduce((s, d) => s + (d.valor || 0), 0),
      vencido: vencidas.reduce((s, d) => s + (d.valor || 0), 0),
      qtdVencidas: vencidas.length,
      totalMes: doMes.reduce((s, d) => s + (d.valor || 0), 0),
      qtdMes: doMes.length,
      serie: Object.keys(porMes).sort().map((k) => ({ mes: monthLabel(k), total: Math.round(porMes[k] * 100) / 100 })),
      ordenadas: lista.slice().sort((a, b) => (a.data || '').localeCompare(b.data || '') * (modoPago ? -1 : 1)),
      hoje
    };
  }, [lista, modoPago]);

  const visiveis = useMemo(() => {
    if (modoPago || !fDia) return ag.ordenadas;
    if (fDia === 'atrasadas') return ag.ordenadas.filter((d) => d.data && d.data < ag.hoje);
    return ag.ordenadas.filter((d) => d.data === fDia);
  }, [ag, modoPago, fDia]);
  const somaVisiveis = visiveis.reduce((s, d) => s + (d.valor || 0), 0);

  const aposMudanca = () => { carregar(); onSincronizado(); };

  if (estado.carregando) return <div className="aba" />;

  if (!estado.configurado) {
    return (
      <div className="aba">
        <div className="card vazio">
          <AlertTriangle size={26} strokeWidth={1.6} />
          <p className="vazio-titulo">Credencial não configurada</p>
          <p className="vazio-sub">
            Defina <code>GOOGLE_SHEETS_CREDENCIAL</code> no servidor. As planilhas
            em si você liga aqui pela tela, sem mexer em arquivo.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="aba">
      <div className="flex flex-wrap items-end gap-3">
        <div className="acoes-planilhas flex flex-wrap items-center gap-2">
          {estado.planilhas.map((p) => (
            <button
              key={p.id}
              type="button"
              className={buttonVariants({ variant: p.id === ativa ? 'default' : 'outline', size: 'sm' })}
              onClick={() => setAtiva(p.id)}
            >
              {p.nome}
              <span className="ml-1 opacity-70">
                {pendencias.filter((d) => d.origem_planilha === p.id).length ||
                  docs.filter((d) => d.origem_planilha === p.id).length}
              </span>
            </button>
          ))}
          {!criando && (
            <button type="button" className={buttonVariants({ variant: 'ghost', size: 'sm' })} onClick={() => setCriando(true)}>
              <Plus size={14} /> Ligar planilha
            </button>
          )}
          {planilhaAtiva && !novaConta && (
            <button type="button" className={buttonVariants({ size: 'sm' })} onClick={() => setNovaConta(true)}>
              <Plus size={14} /> Nova conta
            </button>
          )}
        </div>
        <label className="filtro-dash">
          <span className="filtro-rotulo">Categoria</span>
          <select value={fCategoria} onChange={(e) => setFCategoria(e.target.value)}>
            <option value="todos">Todas as categorias</option>
            {Object.keys(categorias || {}).map((k) => (
              <option key={k} value={k}>{categorias[k]}</option>
            ))}
          </select>
        </label>
      </div>

      {criando && (
        <FormNovaPlanilha
          categorias={categorias}
          onCriada={() => { setCriando(false); carregar(); }}
          onCancelar={() => setCriando(false)}
        />
      )}

      {novaConta && planilhaAtiva && (
        <div className="card flex flex-col gap-3">
          <span className="text-sm font-medium">Nova conta{estado.planilhas.length === 1 && ' em ' + planilhaAtiva.nome}</span>
          <FormNovaConta
            key={planilhaAtiva.id}
            planilhas={estado.planilhas}
            planilhaId={planilhaAtiva.id}
            onSalvo={({ mensagem }) => { setNovaConta(false); avisar(mensagem); aposMudanca(); }}
            onDescartar={() => setNovaConta(false)}
          />
        </div>
      )}

      {planilhaAtiva && (
        <PainelPlanilha
          key={planilhaAtiva.id}
          planilha={planilhaAtiva}
          categorias={categorias}
          onAplicado={aposMudanca}
          avisar={avisar}
        />
      )}

      {lista.length === 0 ? (
        <div className="card vazio">
          <CalendarClock size={26} strokeWidth={1.6} />
          <p className="vazio-titulo">Nada em aberto</p>
          <p className="vazio-sub">
            {estado.planilhas.length ? 'Sincronize esta planilha para trazer as contas a pagar.' : 'Ligue uma planilha para começar.'}
          </p>
        </div>
      ) : (
        <>
          <div className="grade-stats">
            <StatCard rotulo={modoPago ? 'Total pago' : 'Total a pagar'} valor={brl(ag.total)} detalhe={`${lista.length} contas`} />
            <StatCard rotulo={modoPago ? 'Pago este mês' : 'Vence este mês'} valor={brl(ag.totalMes)}
              detalhe={ag.qtdMes === 1 ? '1 conta' : `${ag.qtdMes} contas`} />
            {modoPago ? (
              <StatCard rotulo="Média por mês" valor={brl(ag.serie.length ? ag.total / ag.serie.length : 0)}
                detalhe={ag.serie.length === 1 ? '1 mês' : `${ag.serie.length} meses`} />
            ) : (
              <StatCard rotulo="Vencido" valor={brl(ag.vencido)}
                detalhe={ag.qtdVencidas === 1 ? '1 conta atrasada' : `${ag.qtdVencidas} contas atrasadas`} />
            )}
          </div>

          {ag.serie.length > 0 && (
            <div className="card grafico">
              <h3>{modoPago ? 'Pago por mês' : 'A pagar por mês'}</h3>
              <ChartContainer config={configGrafico} className="aspect-auto h-[220px] w-full">
                <BarChart data={ag.serie} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="mes" axisLine={false} tickLine={false} tickMargin={8} />
                  <YAxis tickFormatter={compacto} axisLine={false} tickLine={false} width={42} />
                  <ChartTooltip
                    cursor={{ fill: 'var(--muted)' }}
                    content={
                      <ChartTooltipContent hideIndicator formatter={(v) => (
                        <div className="flex flex-1 items-center justify-between gap-3">
                          <span className="text-muted-foreground">{modoPago ? 'Pago' : 'A pagar'}</span>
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

          {!modoPago && (
            <SemanaVencimentos lista={ag.ordenadas} hoje={ag.hoje} selecionado={fDia} onSelecionar={setFDia} />
          )}

          <div className="card flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <h3>{modoPago ? 'Pagamentos' : 'Próximos vencimentos'}</h3>
              {fDia ? <span className="mono text-sm font-semibold">{brl(somaVisiveis)}</span> : null}
            </div>
            {!modoPago && visiveis.length === 0 ? (
              <p className="resumo-vazio">Nenhuma conta neste dia. Toque no dia de novo para ver todas.</p>
            ) : null}
            {visiveis.map((d) => modoPago ? (
              <div key={d.id} className="flex items-center gap-3 py-1.5 text-sm">
                <span className="mono text-xs text-muted-foreground">{dataBr(d.data)}</span>
                <span className="flex-1 truncate">{d.beneficiario || d.descricao || planilhaAtiva?.nome}</span>
                {d.parcela && <span className="text-xs text-muted-foreground">{d.parcela}</span>}
                <span className="mono font-medium">{brl(d.valor)}</span>
              </div>
            ) : (
              <LinhaPendencia
                key={d.id}
                d={d}
                vencida={Boolean(d.data && d.data < ag.hoje)}
                categorias={categorias}
                cores={cores}
                onCriarCategoria={onCriarCategoria}
                onEditar={onEditar}
                onSincronizado={onSincronizado}
                avisar={avisar}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
