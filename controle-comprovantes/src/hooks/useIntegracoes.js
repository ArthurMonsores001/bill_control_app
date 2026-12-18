import { useState, useEffect, useCallback, useMemo } from 'react';
import { buscarIntegracoes } from '../services/api.js';

const A_CADA_MS = 5 * 60_000;

// Itens que contam como problema: cai em { nome, estado } para o menu e o aviso.
function problemasDe(dados) {
  if (!dados) return [];
  const grupos = [
    { nome: 'Planilhas Google', estado: dados.planilhas.estado },
    { nome: 'Conector do Claude', estado: dados.mcp.estado },
    ...dados.servicos.map((s) => ({ nome: s.nome, estado: s.estado }))
  ];
  return grupos.filter((g) => g.estado === 'erro' || g.estado === 'atencao');
}

/** Status das integracoes: carrega ao entrar e confere de novo a cada 5 min. */
export function useIntegracoes(ativo) {
  const [dados, setDados] = useState(null);
  const [falhou, setFalhou] = useState(false);
  const [verificando, setVerificando] = useState(false);

  const carregar = useCallback(async (forcar = false) => {
    setVerificando(true);
    try {
      setDados(await buscarIntegracoes(forcar));
      setFalhou(false);
    } catch {
      setFalhou(true);
    } finally {
      setVerificando(false);
    }
  }, []);

  useEffect(() => {
    if (!ativo) return undefined;
    carregar();
    const t = setInterval(carregar, A_CADA_MS);
    return () => clearInterval(t);
  }, [ativo, carregar]);

  const problemas = useMemo(() => problemasDe(dados), [dados]);
  return { dados, falhou, verificando, problemas, verificarAgora: () => carregar(true) };
}
