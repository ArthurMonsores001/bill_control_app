import { useState, useMemo, useCallback } from 'react';
import { STORAGE_KEY, CATS_KEY, COR, CATEGORIAS, PALETA_CATS } from '../constants.js';
import { novoId, todayIso } from '../utils/formatters.js';
import { obterImagem } from '../utils/imagens.js';
import { okFetch, buscarDados, buscarPendencias, listarPlanilhas } from '../services/api.js';

function adicionarMeses(iso, quantidade) {
  const [ano, mes, dia] = iso.split('-').map(Number);
  const data = new Date(Date.UTC(ano, mes - 1 + quantidade, 1));
  const ultimoDia = new Date(Date.UTC(data.getUTCFullYear(), data.getUTCMonth() + 1, 0)).getUTCDate();
  data.setUTCDate(Math.min(dia, ultimoDia));
  return data.toISOString().slice(0, 10);
}

/* Estado e operacoes de dados do app (despesas, categorias, pendencias,
   planilhas). Fica fora do App.jsx para ele cuidar so de auth, tema e layout. */
export function useDados(setToast) {
  const [temDadosLocais, setTemDadosLocais] = useState(false);
  const [migrando, setMigrando] = useState(false);
  const [docs, setDocs] = useState([]);
  const [cats, setCats] = useState([]);
  const [pendencias, setPendencias] = useState([]);
  const [planilhas, setPlanilhas] = useState([]);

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

  return {
    docs, cats, pendencias, planilhas,
    temDadosLocais, setTemDadosLocais, migrando,
    totalNotificacoes, docsSemCombustivel, categoriasMap, coresCategorias,
    carregarDados, criarCategoria, adicionarDespesa, editarDespesa, excluirDespesa, executarMigracao
  };
}
