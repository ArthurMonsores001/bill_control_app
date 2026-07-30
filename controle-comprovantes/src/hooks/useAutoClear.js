import { useState, useEffect, useCallback } from 'react';
import { TIMEOUT_TOAST_MS } from '../constants.js';

export function useAutoClear(delay = TIMEOUT_TOAST_MS) {
  const [valor, setValor] = useState('');

  useEffect(() => {
    if (!valor) return;
    const t = setTimeout(() => setValor(''), delay);
    return () => clearTimeout(t);
  }, [valor, delay]);

  const disparar = useCallback((msg) => setValor(msg), []);
  const limpar = useCallback(() => setValor(''), []);

  return [valor, disparar, limpar];
}