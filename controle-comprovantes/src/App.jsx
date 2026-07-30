import React, { useState, useEffect, useMemo } from 'react';
import {
  LayoutDashboard, Receipt, Plus, MessageCircle, Check, Loader2, LogOut
} from 'lucide-react';
import {
  STORAGE_KEY, CATS_KEY, COR, CATEGORIAS, PALETA_CATS, TIMEOUT_TOAST_MS
} from './constants.js';
import { novoId } from './utils/formatters.js';
import { obterImagem } from './utils/imagens.js';
import { okFetch } from './services/api.js';
import { useAutoClear } from './hooks/useAutoClear.js';
import LoginScreen from './components/LoginScreen.jsx';
import Barcode from './components/Barcode.jsx';
import AbaDashboard from './components/AbaDashboard.jsx';
import AbaAdicionar from './components/AbaAdicionar.jsx';
import AbaChat from './components/AbaChat.jsx';
import AbaDespesas from './components/AbaDespesas.jsx';
import './app.css';

export default function App() {
  const [autenticado, setAutenticado] = useState(null);
  const [temDadosLocais, setTemDadosLocais] = useState(false);
  const [migrando, setMigrando] = useState(false);
  const [aba, setAba] = useState('dashboard');
  const [docs, setDocs] = useState([]);
  const [cats, setCats] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [toast, setToast] = useAutoClear(TIMEOUT_TOAST_MS);

  useEffect(() => {
    fetch('/api/auth-check')
      .then(async (r) => {
        if (r.ok) {
          setAutenticado(true);
          const [despesas, categorias] = await Promise.all([
            fetch('/api/despesas').then(r => r.json()).catch(() => []),
            fetch('/api/categorias').then(r => r.json()).catch(() => [])
          ]);
          setDocs(Array.isArray(despesas) ? despesas : []);
          setCats(Array.isArray(categorias) ? categorias : []);
          const dadosLocais = localStorage.getItem(STORAGE_KEY);
          if (dadosLocais) {
            try {
              const parsed = JSON.parse(dadosLocais);
              if (Array.isArray(parsed) && parsed.length > 0) setTemDadosLocais(true);
            } catch {}
          }
        } else {
          setAutenticado(false);
        }
      })
      .catch(() => setAutenticado(false))
      .finally(() => setCarregando(false));
  }, []);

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
    if (imagemBlob) doc.tem_imagem = true;
    try {
      await okFetch('/api/despesas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(doc)
      });
      if (imagemBlob) {
        const form = new FormData();
        form.append('imagem', imagemBlob, 'imagem.jpg');
        await okFetch(`/api/despesas/${doc.id}/imagem`, { method: 'POST', body: form });
      }
      setDocs((prev) => [doc, ...prev]);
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
      setDocs((prev) => prev.map((d) => d.id === id ? { ...d, ...dados } : d));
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

      const [novasDespesas, novasCats] = await Promise.all([
        fetch('/api/despesas').then(r => r.json()).catch(() => []),
        fetch('/api/categorias').then(r => r.json()).catch(() => [])
      ]);
      setDocs(Array.isArray(novasDespesas) ? novasDespesas : []);
      setCats(Array.isArray(novasCats) ? novasCats : []);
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
    { id: 'despesas', rotulo: 'Despesas', Icone: Receipt }
  ];

  if (autenticado === null) return null;
  if (autenticado === false) return <LoginScreen onLogin={() => setAutenticado(true)} />;

  return (
    <div className="app">

      <header className="cabecalho">
        <div className="marca">
          <Barcode seed="controle-comprovantes" altura={30} qtd={26} />
          <div className="titulo-bloco">
            <h1>Controle de Despesas</h1>
            <p className="subtitulo">Boletos, PIX e contas analisados automaticamente, em um lugar só.</p>
          </div>
        </div>
        <button
          onClick={fazerLogout}
          style={{
            background: 'none', border: 'none', cursor: 'pointer',
            color: '#6B7280', fontSize: '13px', display: 'flex',
            alignItems: 'center', gap: '5px', padding: '6px 10px',
            borderRadius: '6px', transition: 'color 0.15s'
          }}
          onMouseEnter={(e) => e.currentTarget.style.color = '#16181D'}
          onMouseLeave={(e) => e.currentTarget.style.color = '#6B7280'}
          title="Sair"
        >
          <LogOut size={15} /> Sair
        </button>
      </header>

      {temDadosLocais && (
        <div style={{
          background: '#FEF3C7', borderBottom: '1px solid #F59E0B',
          padding: '10px 20px', display: 'flex', alignItems: 'center',
          justifyContent: 'center', gap: '12px', fontSize: '13.5px'
        }}>
          <span>Você tem dados salvos neste navegador. Migrar para o servidor?</span>
          <button
            onClick={executarMigracao}
            disabled={migrando}
            style={{
              background: '#D97706', color: '#fff', border: 'none',
              borderRadius: '6px', padding: '5px 14px', fontWeight: 600,
              cursor: migrando ? 'not-allowed' : 'pointer', opacity: migrando ? 0.7 : 1
            }}
          >
            {migrando ? 'Migrando…' : 'Migrar agora'}
          </button>
          <button
            onClick={() => setTemDadosLocais(false)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#92400E', fontSize: '16px' }}
          >
            ×
          </button>
        </div>
      )}

      <nav className="tabs" aria-label="Seções">
        {ABAS.map(({ id, rotulo, Icone }) => (
          <button
            key={id}
            type="button"
            className={'tab' + (aba === id ? ' tab-ativa' : '')}
            onClick={() => setAba(id)}
          >
            <Icone size={15} /> {rotulo}
            {id === 'despesas' && docs.length > 0 ? <span className="tab-badge">{docs.length}</span> : null}
          </button>
        ))}
      </nav>

      {carregando ? (
        <div className="carregando-app">
          <Loader2 size={17} className="girar" /> Carregando seus dados…
        </div>
      ) : (
        <main>
          {aba === 'dashboard' && (
            <AbaDashboard
              docs={docs}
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
            />
          )}
          {aba === 'despesas' && (
            <AbaDespesas
              docs={docs}
              onExcluir={excluirDespesa}
              onEditar={editarDespesa}
              categorias={categoriasMap}
              cores={coresCategorias}
              onCriarCategoria={criarCategoria}
            />
          )}
        </main>
      )}

      {toast ? (
        <div className="toast" role="status">
          <Check size={14} /> {toast}
        </div>
      ) : null}
    </div>
  );
}