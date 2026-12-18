import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const chave = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const supabaseConfigurado = Boolean(url && chave);

// So a tela de consentimento do OAuth usa o Supabase. Chave publishable e publica
// por natureza; a service_role nunca vem para o front. Sem persistir a sessao: o
// token vive so enquanto a aba esta aberta.
export const supabase = supabaseConfigurado
  ? createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  : null;
