import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase, supabaseConfigurado } from '@/lib/supabase';

// Tela de consentimento do servidor OAuth do Supabase (conector do Claude).
// O Supabase redireciona para /oauth/consent?authorization_id=...
const authorizationId = new URLSearchParams(window.location.search).get('authorization_id');

// So volta para o cliente por http(s): bloqueia javascript: e afins.
// Devolve false (sem navegar) se a URL nao servir.
function voltarParaCliente(redirectUrl) {
  try {
    const u = new URL(redirectUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    window.location.assign(u.toString());
    return true;
  } catch {
    return false;
  }
}

export default function ConsentScreen() {
  // 'login' | 'carregando' | 'consent' | 'erro'
  const [etapa, setEtapa] = useState(authorizationId && supabaseConfigurado ? 'login' : 'erro');
  const [detalhes, setDetalhes] = useState(null);
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState(
    !supabaseConfigurado ? 'Supabase não configurado neste ambiente.'
      : !authorizationId ? 'Pedido de autorização ausente.' : ''
  );
  const [ocupado, setOcupado] = useState(false);

  async function carregarDetalhes() {
    setEtapa('carregando');
    const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
    if (error || !data) {
      setErro('Pedido de autorização inválido ou expirado.');
      setEtapa('erro');
    } else if ('redirect_url' in data) {
      if (!voltarParaCliente(data.redirect_url)) { // ja consentido antes
        setErro('Endereço de retorno inválido.');
        setEtapa('erro');
      }
    } else {
      setDetalhes(data);
      setEtapa('consent');
    }
  }

  // Sessao ja aberta nesta aba (ex.: recarregou depois do login).
  useEffect(() => {
    if (etapa !== 'login') return;
    supabase.auth.getSession().then(({ data }) => { if (data.session) carregarDetalhes(); });
  }, []);

  async function entrar(e) {
    e.preventDefault();
    setErro('');
    setOcupado(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password: senha });
    setOcupado(false);
    if (error) return setErro('E-mail ou senha incorretos.');
    carregarDetalhes();
  }

  async function decidir(aprovar) {
    setErro('');
    setOcupado(true);
    const acao = aprovar ? supabase.auth.oauth.approveAuthorization : supabase.auth.oauth.denyAuthorization;
    const { data, error } = await acao.call(supabase.auth.oauth, authorizationId, { skipBrowserRedirect: true });
    if (error || !data?.redirect_url || !voltarParaCliente(data.redirect_url)) {
      setOcupado(false);
      setErro('Não foi possível concluir. Tente de novo.');
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-sm [--card-spacing:--spacing(6)]">
        <CardHeader>
          <CardTitle>Bill Control</CardTitle>
          <CardDescription>
            {etapa === 'consent' ? 'Um aplicativo pede acesso às suas contas.'
              : etapa === 'erro' ? 'Não foi possível continuar.' : 'Entre para autorizar o acesso.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {etapa === 'login' && (
            <form onSubmit={entrar} className="flex flex-col gap-3">
              <Label htmlFor="email" className="sr-only">E-mail</Label>
              <Input id="email" type="email" autoComplete="username" value={email}
                onChange={(e) => setEmail(e.target.value)} placeholder="E-mail" autoFocus className="h-11 text-base" />
              <Label htmlFor="senha" className="sr-only">Senha</Label>
              <Input id="senha" type="password" autoComplete="current-password" value={senha}
                onChange={(e) => setSenha(e.target.value)} placeholder="Senha" className="h-11 text-base" />
              <Button type="submit" size="lg" disabled={ocupado || !email || !senha}
                className="h-11 text-base font-semibold disabled:opacity-100 disabled:bg-muted disabled:text-muted-foreground">
                {ocupado ? 'Entrando…' : 'Entrar'}
              </Button>
            </form>
          )}

          {etapa === 'carregando' && <p className="text-sm text-muted-foreground">Carregando…</p>}

          {etapa === 'consent' && detalhes && (
            <div className="flex flex-col gap-4">
              <div className="text-sm">
                <p className="font-semibold">{detalhes.client?.name || 'Aplicativo desconhecido'}</p>
                <p className="break-all text-muted-foreground">Volta para: {detalhes.redirect_uri}</p>
              </div>
              <p className="text-sm">
                Vai poder ler suas contas a pagar e registrar quais já foram avisadas.
                Não paga nem apaga nada. Conta: {detalhes.user?.email}.
              </p>
              <div className="flex gap-2">
                <Button variant="outline" size="lg" className="h-11 flex-1" disabled={ocupado} onClick={() => decidir(false)}>
                  Negar
                </Button>
                <Button size="lg" className="h-11 flex-1 font-semibold" disabled={ocupado} onClick={() => decidir(true)}>
                  Aprovar
                </Button>
              </div>
            </div>
          )}

          {erro && <p role="alert" className="mt-3 text-sm text-destructive">{erro}</p>}
        </CardContent>
      </Card>
    </div>
  );
}
