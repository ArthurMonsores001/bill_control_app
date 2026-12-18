import React, { useState, useEffect, useTransition } from 'react';
import {
  LayoutDashboard, Receipt, Plus, BarChart3, Check, LogOut, Sun, Moon, BellRing, Plug, Ellipsis
} from 'lucide-react';
import { TIMEOUT_TOAST_MS } from './constants.js';
import { useAutoClear } from './hooks/useAutoClear.js';
import { useDados } from './hooks/useDados.js';
import { useIntegracoes } from './hooks/useIntegracoes.js';
import LoginScreen from './components/LoginScreen.jsx';
import AbaDashboard from './components/AbaDashboard.jsx';
import AbaAdicionar from './components/AbaAdicionar.jsx';
import AbaChat from './components/AbaChat.jsx';
import AbaDespesas from './components/AbaDespesas.jsx';
import AbaPendencias from './components/AbaPendencias.jsx';
import AbaNotificacoes from './components/AbaNotificacoes.jsx';
import AbaIntegracoes from './components/AbaIntegracoes.jsx';
import AbaHistorico from './components/AbaHistorico.jsx';
import AbaCombustivel from './components/AbaCombustivel.jsx';
import './app.css';

// 4 destinos na navegacao; cada um agrupa abas relacionadas (sub-abas no cabecalho).
const NAV = [
  { id: 'inicio', rotulo: 'Início', Icone: LayoutDashboard, abas: [{ id: 'dashboard', rotulo: 'Dashboard' }] },
  { id: 'contas', rotulo: 'Contas', Icone: Receipt, abas: [{ id: 'despesas', rotulo: 'Despesas' }, { id: 'pendencias', rotulo: 'Pendências' }] },
  { id: 'adicionar', rotulo: 'Adicionar', Icone: Plus, abas: [{ id: 'adicionar', rotulo: 'Enviar arquivo' }, { id: 'chat', rotulo: 'Conversar' }] },
  { id: 'relatorios', rotulo: 'Relatórios', Icone: BarChart3, abas: [{ id: 'historico', rotulo: 'Histórico' }, { id: 'combustivel', rotulo: 'Combustível' }] }
];

function Carregando() {
  return (
    <div className="skeleton-grid" role="status" aria-label="Carregando seus dados">
      <div className="skeleton" /><div className="skeleton" /><div className="skeleton" /><div className="skeleton" />
      <div className="skeleton skeleton-grande" />
    </div>
  );
}

export default function App() {
  const [autenticado, setAutenticado] = useState(null);
  // abaNav muda na hora (menu e cabecalho reagem ao toque); aba, que monta o
  // conteudo pesado, vem numa transicao que nao trava a tela.
  const [abaNav, setAbaNav] = useState('dashboard');
  const [aba, setAba] = useState('dashboard');
  const [, startTransition] = useTransition();
  const irPara = (id) => {
    setAbaNav(id);
    startTransition(() => setAba(id));
  };
  const [carregando, setCarregando] = useState(true);
  const [toast, setToast] = useAutoClear(TIMEOUT_TOAST_MS);
  const [tema, setTema] = useState(() => localStorage.getItem('tema') || 'dark');
  const dados = useDados(setToast);
  const { carregarDados } = dados;
  const integ = useIntegracoes(autenticado === true);
  // Aviso de conector fora do ar: dispensado vale para aquele conjunto de itens; se mudar, volta.
  const [avisoFechado, setAvisoFechado] = useState('');
  // No celular, tema e sair ficam num menu para o cabecalho nao apertar.
  const [menuAberto, setMenuAberto] = useState(false);

  useEffect(() => {
    if (!menuAberto) return undefined;
    const fechar = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !e.target.closest('.menu-mais-area')) setMenuAberto(false); };
    document.addEventListener('pointerdown', fechar);
    document.addEventListener('keydown', fechar);
    return () => { document.removeEventListener('pointerdown', fechar); document.removeEventListener('keydown', fechar); };
  }, [menuAberto]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', tema === 'dark');
    document.documentElement.style.colorScheme = tema;
    localStorage.setItem('tema', tema);
  }, [tema]);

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

  const fazerLogout = async () => {
    await fetch('/api/logout', { method: 'POST' });
    setAutenticado(false);
    irPara('dashboard');
  };

  if (autenticado === null) return null;
  const alternarTema = () => setTema((t) => (t === 'dark' ? 'light' : 'dark'));

  if (autenticado === false) return <LoginScreen onLogin={aposLogin} tema={tema} onAlternarTema={alternarTema} />;

  const {
    docs, pendencias, planilhas, temDadosLocais, setTemDadosLocais, migrando,
    totalNotificacoes, docsSemCombustivel, categoriasMap, coresCategorias,
    criarCategoria, adicionarDespesa, editarDespesa, excluirDespesa, executarMigracao
  } = dados;

  const grupo = NAV.find((g) => g.abas.some((a) => a.id === abaNav));
  const abaAtual = grupo?.abas.find((a) => a.id === abaNav);
  const titulo = abaAtual?.rotulo || (abaNav === 'integracoes' ? 'Integrações' : 'Notificações');
  const comErro = integ.problemas.filter((p) => p.estado === 'erro').map((p) => p.nome);
  const chaveAviso = comErro.join('|');
  const contagem = { despesas: docs.length, pendencias: pendencias.length };

  return (
    <div className="app">
      <aside className="app-sidebar">
        <div className="sidebar-brand">
          <div className="sidebar-brand-copy">
            <strong>Controle de Despesas</strong>
          </div>
        </div>

        <nav className="tabs" aria-label="Seções">
          {NAV.map(({ id, rotulo, Icone, abas }) => {
            const ativo = grupo?.id === id;
            return (
              <button
                key={id}
                type="button"
                className={'tab' + (ativo ? ' tab-ativa' : '') + (id === 'adicionar' ? ' tab-fab' : '')}
                onClick={() => { if (!ativo) irPara(abas[0].id); }}
                aria-current={ativo ? 'page' : undefined}
              >
                <Icone size={16} aria-hidden="true" /> <span>{rotulo}</span>
                {id === 'contas' && pendencias.length > 0 ? <span className="tab-badge">{pendencias.length}</span> : null}
              </button>
            );
          })}
        </nav>
        <div className="sidebar-spacer" />
      </aside>

      <div className={'app-shell' + (aba === 'chat' ? ' app-shell-chat' : '')}>
        <header className="cabecalho">
          <div className="page-heading">
            {grupo && grupo.abas.length > 1 ? <span className="page-eyebrow">{grupo.rotulo}</span> : null}
            <h1>{titulo}</h1>
          </div>
          <div className="header-meta">
            <button
              type="button"
              className={'header-btn' + (abaNav === 'notificacoes' ? ' header-btn-ativo' : '')}
              onClick={() => irPara('notificacoes')}
              aria-label={totalNotificacoes > 0 ? `Notificações, ${totalNotificacoes} pendentes` : 'Notificações'}
              title="Notificações"
            >
              <BellRing size={15} aria-hidden="true" />
              {totalNotificacoes > 0 ? <span className="header-badge" aria-hidden="true">{totalNotificacoes}</span> : null}
            </button>
            <button
              type="button"
              className={'header-btn' + (abaNav === 'integracoes' ? ' header-btn-ativo' : '')}
              onClick={() => { irPara('integracoes'); integ.verificarAgora(); }}
              aria-label={integ.problemas.length > 0 ? `Integrações, ${integ.problemas.length} com problema` : 'Integrações'}
              title="Integrações"
            >
              <Plug size={15} aria-hidden="true" />
              {integ.problemas.length > 0 ? <span className="header-badge" aria-hidden="true">{integ.problemas.length}</span> : null}
            </button>
            <button
              type="button"
              className="header-btn header-btn-desktop"
              onClick={alternarTema}
              aria-label={tema === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
              title="Alternar tema"
            >
              {tema === 'dark' ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
            </button>
            <button type="button" className="header-btn header-btn-desktop" onClick={fazerLogout} aria-label="Sair" title="Sair">
              <LogOut size={15} aria-hidden="true" />
            </button>
            <div className="menu-mais-area">
              <button
                type="button"
                className="header-btn header-btn-mais"
                onClick={() => setMenuAberto((a) => !a)}
                aria-label="Mais opções"
                aria-haspopup="menu"
                aria-expanded={menuAberto}
              >
                <Ellipsis size={18} aria-hidden="true" />
              </button>
              {menuAberto && (
                <div className="menu-mais" role="menu">
                  <button type="button" role="menuitem" onClick={() => { alternarTema(); setMenuAberto(false); }}>
                    {tema === 'dark' ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
                    {tema === 'dark' ? 'Tema claro' : 'Tema escuro'}
                  </button>
                  <button type="button" role="menuitem" onClick={() => { setMenuAberto(false); fazerLogout(); }}>
                    <LogOut size={16} aria-hidden="true" /> Sair
                  </button>
                </div>
              )}
            </div>
          </div>
          {/* Sub-abas em linha propria: dentro do bloco do titulo elas
              empurravam os botoes do cabecalho para fora da tela no celular. */}
          {grupo && grupo.abas.length > 1 ? (
            <div className="subtabs-linha">
              <div className="subtabs" role="tablist" aria-label={grupo.rotulo}>
                {grupo.abas.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    role="tab"
                    aria-selected={abaNav === a.id}
                    className={'subtab' + (abaNav === a.id ? ' subtab-ativa' : '')}
                    onClick={() => irPara(a.id)}
                  >
                    {a.rotulo}
                    {contagem[a.id] > 0 ? <span className="tab-badge">{contagem[a.id]}</span> : null}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </header>

        {comErro.length > 0 && chaveAviso !== avisoFechado && (
          <div className="migration-banner integracao-banner" role="alert">
            <span>Integração com problema: {comErro.join(', ')}.</span>
            <button type="button" onClick={() => irPara('integracoes')}>Ver</button>
            <button type="button" className="migration-close" onClick={() => setAvisoFechado(chaveAviso)} aria-label="Fechar aviso">×</button>
          </div>
        )}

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
          <main className="conteudo-principal aba"><Carregando /></main>
        ) : (
          <main className="conteudo-principal">
          {aba === 'dashboard' && (
            <AbaDashboard
              docs={docsSemCombustivel}
              pendencias={pendencias}
              irParaAdicionar={() => irPara('adicionar')}
              irParaPendencias={() => irPara('pendencias')}
              onSincronizado={carregarDados}
              avisar={setToast}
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
              docs={docs}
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
          {aba === 'integracoes' && (
            <AbaIntegracoes
              dados={integ.dados}
              falhou={integ.falhou}
              verificando={integ.verificando}
              onVerificar={integ.verificarAgora}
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
