import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  LayoutDashboard, Receipt, Plus, MessageCircle, Check, Loader2, LogOut, CalendarClock,
  Sun, Moon, BellRing, History, Fuel
} from 'lucide-react';
import {
  STORAGE_KEY, CATS_KEY, COR, CATEGORIAS, PALETA_CATS, TIMEOUT_TOAST_MS
} from './constants.js';
import { novoId, todayIso } from './utils/formatters.js';
import { obterImagem } from './utils/imagens.js';
import { okFetch, buscarDados, buscarPendencias, listarPlanilhas } from './services/api.js';
import { useAutoClear } from './hooks/useAutoClear.js';
import LoginScreen from './components/LoginScreen.jsx';
import AbaDashboard from './components/AbaDashboard.jsx';
import AbaAdicionar from './components/AbaAdicionar.jsx';
import AbaChat from './components/AbaChat.jsx';
import AbaDespesas from './components/AbaDespesas.jsx';
import AbaPendencias from './components/AbaPendencias.jsx';
import AbaNotificacoes from './components/AbaNotificacoes.jsx';
import AbaHistorico from './components/AbaHistorico.jsx';
import AbaCombustivel from './components/AbaCombustivel.jsx';
import './app.css';

function adicionarMeses(iso, quantidade) {
  const [ano, mes, dia] = iso.split('-').map(Number);
  const data = new Date(Date.UTC(ano, mes - 1 + quantidade, 1));
  const ultimoDia = new Date(Date.UTC(data.getUTCFullYear(), data.getUTCMonth() + 1, 0)).getUTCDate();
  data.setUTCDate(Math.min(dia, ultimoDia));
  return data.toISOString().slice(0, 10);
}

export default function App() {
  const [autenticado, setAutenticado] = useState(null);
  const [temDadosLocais, setTemDadosLocais] = useState(false);
  const [migrando, setMigrando] = useState(false);
  const [aba, setAba] = useState('dashboard');
  const [docs, setDocs] = useState([]);
  const [cats, setCats] = useState([]);
  const [pendencias, setPendencias] = useState([]);
  const [planilhas, setPlanilhas] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [toast, setToast] = useAutoClear(TIMEOUT_TOAST_MS);
  const [tema, setTema] = useState(() => localStorage.getItem('tema') || 'dark');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', tema === 'dark');
    document.documentElement.style.colorScheme = tema;
    localStorage.setItem('tema', tema);
  }, [tema]);

  // Usado no boot (sessao ja valida) e logo apos o login. Sem o segundo caso a
  // tela abre com a lista vazia ate o proximo reload com sessao viva.
  const carregarDados = useCallback(async () => {
    const [{ docs, cats }, pend, plan] = await Promise.all([
      buscarDados(),
      buscarPendencias(),
      listarPlanilhas().catch(() => ({ planilhas: [] }))
    ]);
    setDocs(docs);
    setCats(cats);
    setPendencias(pend);
    setPlanilhas(plan.planilhas || []);

    const dadosLocais = localStorage.getItem(STORAGE_KEY);
    if (dadosLocais) {
      try {
        const parsed = JSON.parse(dadosLocais);
        if (Array.isArray(parsed) && parsed.length > 0) setTemDadosLocais(true);
      } catch {}
    }
  }, []);

  useEffect(() => {
    fetch('/api/auth-check')
      .then(async (r) => {
        if (r.ok) {
          setAutenticado(true);
          await carregarDados();
        } else {
          setAutenticado(false);
        }
      })
      .catch(() => setAutenticado(false))
      .finally(() => setCarregando(false));
  }, [carregarDados]);

  const aposLogin = async () => {
    setAutenticado(true);
    setCarregando(true);
    try {
      await carregarDados();
    } finally {
      setCarregando(false);
    }
  };

  // Contas atrasadas ou vencendo nos proximos 2 dias, para o badge da aba
  // Notificacoes. Mesmo criterio usado dentro de AbaNotificacoes.
  const totalNotificacoes = useMemo(() => {
    const hoje = todayIso();
    return pendencias.filter((d) => {
      if (!d.data) return false;
      const dias = Math.round((new Date(d.data + 'T00:00:00Z') - new Date(hoje + 'T00:00:00Z')) / 86400000);
      return dias <= 2;
    }).length;
  }, [pendencias]);

  // Combustivel tem aba propria (AbaCombustivel) com KPI diferente do resto
  // (boleto). Fica fora do Dashboard principal pra nao diluir aquele numero.
  const docsSemCombustivel = useMemo(() => {
    const planilhaPosto = planilhas.find((p) => (p.nome || '').toLowerCase().includes('posto'));
    if (!planilhaPosto) return docs;
    return docs.filter((d) => d.origem_planilha !== planilhaPosto.id);
  }, [docs, planilhas]);

  const categoriasMap = useMemo(() => {
    const m = { ...CATEGORIAS };
    for (const c of cats) m[c.id] = c.nome;
    return m;
  }, [cats]);

  const coresCategorias = useMemo(() => {
    const m = { mensal: COR.mensal, pontual: COR.pontual, imposto: COR.imposto };
    for (const c of cats) m[c.id] = c.cor;
    return m;
  }, [cats]);

  const criarCategoria = async (nome) => {
    const existente = cats.find((c) => c.nome.toLowerCase() === nome.toLowerCase());
    if (existente) return existente.id;
    const id = 'cat-' + novoId();
    const cor = PALETA_CATS[cats.length % PALETA_CATS.length];
    try {
      await okFetch('/api/categorias', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, nome, cor })
      });
      setCats((prev) => [...prev, { id, nome, cor }]);
    } catch {
      setToast('Erro ao criar categoria');
    }
    return id;
  };

  const adicionarDespesa = async (docIn) => {
    const { imagemBlob, ...doc } = docIn;
    const total = doc.categoria === 'mensal' ? Math.max(1, Math.min(60, Number(doc.repeticoes) || 1)) : 1;
    delete doc.repeticoes;
    const documentos = Array.from({ length: total }, (_, indice) => ({
      ...doc,
      id: indice === 0 ? doc.id : novoId(),
      data: adicionarMeses(doc.data, indice),
      ...(total > 1 ? { parcela: `${indice + 1} de ${total}` } : {})
    }));
    if (imagemBlob) doc.tem_imagem = true;
    try {
      for (const documento of documentos) {
        if (imagemBlob) documento.tem_imagem = true;
        await okFetch('/api/despesas', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(documento)
        });
        if (imagemBlob) {
          const form = new FormData();
          form.append('imagem', imagemBlob, 'imagem.jpg');
          await okFetch(`/api/despesas/${documento.id}/imagem`, { method: 'POST', body: form });
        }
      }
      setDocs((prev) => [...documentos, ...prev]);
    } catch {
      setToast('Erro ao salvar despesa');
    }
  };

  const editarDespesa = async (id, dadosIn) => {
    const { imagemBlob, ...dados } = dadosIn;
    if (imagemBlob) dados.tem_imagem = true;
    try {
      await okFetch(`/api/despesas/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dados)
      });
      if (imagemBlob) {
        const form = new FormData();
        form.append('imagem', imagemBlob, 'imagem.jpg');
        await okFetch(`/api/despesas/${id}/imagem`, { method: 'POST', body: form });
      }
      // atualiza as duas listas: uma pendencia editada continua em `pendencias`
      // ate a proxima carga, e o dashboard le de `docs`
      const aplicar = (prev) => prev.map((d) => d.id === id ? { ...d, ...dados } : d);
      setDocs(aplicar);
      setPendencias(aplicar);
      setToast('Despesa atualizada');
    } catch {
      setToast('Erro ao atualizar despesa');
    }
  };

  const excluirDespesa = async (id) => {
    try {
      await okFetch(`/api/despesas/${id}`, { method: 'DELETE' });
      setDocs((prev) => prev.filter((d) => d.id !== id));
      setToast('Despesa excluída');
    } catch {
      setToast('Erro ao excluir despesa');
    }
  };

  const executarMigracao = async () => {
    setMigrando(true);
    try {
      const rawDocs = localStorage.getItem(STORAGE_KEY);
      const rawCats = localStorage.getItem(CATS_KEY);
      const despesas = rawDocs ? JSON.parse(rawDocs) : [];
      const categorias = rawCats ? JSON.parse(rawCats) : [];

      await okFetch('/api/migrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ despesas, categorias })
      });

      for (const d of despesas) {
        if (!d.tem_imagem) continue;
        try {
          const blob = await obterImagem(d.id);
          if (!blob) continue;
          const form = new FormData();
          form.append('imagem', blob, 'imagem.jpg');
          await fetch(`/api/despesas/${d.id}/imagem`, { method: 'POST', body: form });
        } catch {}
      }

      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(CATS_KEY);
      setTemDadosLocais(false);

      const { docs: novasDespesas, cats: novasCats } = await buscarDados();
      setDocs(novasDespesas);
      setCats(novasCats);
      setToast('Migração concluída com sucesso!');
    } catch {
      setToast('Erro na migração. Tente novamente.');
    } finally {
      setMigrando(false);
    }
  };

  const fazerLogout = async () => {
    await fetch('/api/logout', { method: 'POST' });
    setAutenticado(false);
    setAba('dashboard');
  };

  const ABAS = [
    { id: 'dashboard', rotulo: 'Dashboard', Icone: LayoutDashboard },
    { id: 'adicionar', rotulo: 'Adicionar', Icone: Plus },
    { id: 'chat', rotulo: 'Chat', Icone: MessageCircle },
    { id: 'despesas', rotulo: 'Despesas', Icone: Receipt },
    { id: 'pendencias', rotulo: 'Pendências', Icone: CalendarClock },
    { id: 'notificacoes', rotulo: 'Notificações', Icone: BellRing },
    { id: 'historico', rotulo: 'Histórico', Icone: History },
    { id: 'combustivel', rotulo: 'Combustível', Icone: Fuel }
  ];
  const abaAtual = ABAS.find((item) => item.id === aba) || ABAS[0];

  if (autenticado === null) return null;
  if (autenticado === false) return <LoginScreen onLogin={aposLogin} />;

  return (
    <div className="app">
      <aside className="app-sidebar">
        <div className="sidebar-brand">
          <div className="sidebar-brand-copy">
            <strong>Controle de Despesas</strong>
            <span>workspace financeiro</span>
          </div>
        </div>

        <div className="sidebar-section-label">Workspace</div>
        <nav className="tabs" aria-label="Seções">
          {ABAS.map(({ id, rotulo, Icone }) => (
            <button
              key={id}
              type="button"
              className={'tab' + (aba === id ? ' tab-ativa' : '')}
              onClick={() => setAba(id)}
              aria-current={aba === id ? 'page' : undefined}
            >
              <Icone size={16} /> <span>{rotulo}</span>
              {id === 'despesas' && docs.length > 0 ? <span className="tab-badge">{docs.length}</span> : null}
              {id === 'pendencias' && pendencias.length > 0 ? <span className="tab-badge">{pendencias.length}</span> : null}
              {id === 'notificacoes' && totalNotificacoes > 0 ? <span className="tab-badge">{totalNotificacoes}</span> : null}
            </button>
          ))}
        </nav>

        <div className="sidebar-spacer" />
        <div className="sidebar-footer">
          <div className="sidebar-status"><span className="status-dot" /> Dados sincronizados</div>
          <button type="button" className="sidebar-logout" onClick={fazerLogout} title="Sair">
            <LogOut size={15} /> Sair
          </button>
        </div>
      </aside>

      <div className={'app-shell' + (aba === 'chat' ? ' app-shell-chat' : '')}>
        <header className="cabecalho">
          <div className="page-heading">
            <span className="page-eyebrow">Controle de Despesas / {abaAtual.rotulo}</span>
            <h1>{abaAtual.rotulo}</h1>
            <p className="subtitulo">Boletos, PIX e contas analisados automaticamente, em um lugar só.</p>
          </div>
          <div className="header-meta">
            <button
              type="button"
              className="tema-toggle"
              onClick={() => setTema((t) => (t === 'dark' ? 'light' : 'dark'))}
              aria-label="Alternar tema"
              title="Alternar tema"
            >
              {tema === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <span className="header-dot" /> Operação ativa
          </div>
        </header>

        {temDadosLocais && (
          <div className="migration-banner">
            <span>Você tem dados salvos neste navegador. Migrar para o servidor?</span>
            <button onClick={executarMigracao} disabled={migrando}>
              {migrando ? 'Migrando…' : 'Migrar agora'}
            </button>
            <button type="button" className="migration-close" onClick={() => setTemDadosLocais(false)} aria-label="Fechar aviso">×</button>
          </div>
        )}

        {carregando ? (
          <div className="carregando-app">
            <Loader2 size={17} className="girar" /> Carregando seus dados…
          </div>
        ) : (
          <main className="conteudo-principal">
          {aba === 'dashboard' && (
            <AbaDashboard
              docs={docsSemCombustivel}
              irParaAdicionar={() => setAba('adicionar')}
              categorias={categoriasMap}
              cores={coresCategorias}
            />
          )}
          {aba === 'adicionar' && (
            <AbaAdicionar
              onNovaDespesa={adicionarDespesa}
              avisar={setToast}
              categorias={categoriasMap}
              onCriarCategoria={criarCategoria}
            />
          )}
          {aba === 'chat' && (
            <AbaChat
              onNovaDespesa={adicionarDespesa}
              avisar={setToast}
              categorias={categoriasMap}
              onCriarCategoria={criarCategoria}
              planilhas={planilhas}
              onSincronizado={carregarDados}
            />
          )}
          {aba === 'despesas' && (
            <AbaDespesas
              docs={docs}
              onExcluir={excluirDespesa}
              onEditar={editarDespesa}
              categorias={categoriasMap}
              cores={coresCategorias}
              planilhas={planilhas}
              onCriarCategoria={criarCategoria}
            />
          )}
          {aba === 'pendencias' && (
            <AbaPendencias
              pendencias={pendencias}
              categorias={categoriasMap}
              cores={coresCategorias}
              onCriarCategoria={criarCategoria}
              onEditar={editarDespesa}
              onSincronizado={carregarDados}
              avisar={setToast}
            />
          )}
          {aba === 'notificacoes' && (
            <AbaNotificacoes
              pendencias={pendencias}
              categorias={categoriasMap}
              cores={coresCategorias}
              onCriarCategoria={criarCategoria}
              onEditar={editarDespesa}
            />
          )}
          {aba === 'historico' && (
            <AbaHistorico
              docs={docs}
              categorias={categoriasMap}
              cores={coresCategorias}
              planilhas={planilhas}
            />
          )}
          {aba === 'combustivel' && (
            <AbaCombustivel docs={docs} planilhas={planilhas} />
          )}
          </main>
        )}
      </div>

      {toast ? (
        <div className="toast" role="status">
          <Check size={14} /> {toast}
        </div>
      ) : null}
    </div>
  );
}
