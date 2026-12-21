import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Moon, Sun } from 'lucide-react';

export default function LoginScreen({ onLogin, tema, onAlternarTema }) {
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setErro('');
    setCarregando(true);
    try {
      const resp = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: senha })
      });
      if (resp.ok) {
        onLogin();
      } else {
        setErro('Senha incorreta.');
      }
    } catch {
      setErro('Erro de conexão. Tente novamente.');
    } finally {
      setCarregando(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-sm [--card-spacing:--spacing(6)]">
        <CardHeader>
          <CardTitle>Controle de Comprovantes</CardTitle>
          <CardDescription>Digite a senha para continuar.</CardDescription>
          {onAlternarTema ? (
            <CardAction>
              <button
                type="button"
                className="header-btn login-tema"
                onClick={onAlternarTema}
                aria-label={tema === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
                title="Alternar tema"
              >
                {tema === 'dark' ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
              </button>
            </CardAction>
          ) : null}
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <Label htmlFor="senha" className="sr-only">Senha</Label>
            <Input
              id="senha"
              type="password"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              placeholder="Senha"
              autoFocus
              aria-invalid={erro ? true : undefined}
              aria-describedby={erro ? 'senha-erro' : undefined}
              className="h-11 text-base"
            />
            {erro && (
              <p id="senha-erro" role="alert" className="text-sm text-destructive">{erro}</p>
            )}
            {/* Desabilitado: cor solida legivel em vez de opacidade 50% sobre o fundo. */}
            <Button
              type="submit"
              size="lg"
              disabled={carregando || !senha}
              className="min-h-[44px] text-base font-semibold disabled:opacity-100 disabled:bg-muted disabled:text-muted-foreground"
            >
              {carregando ? 'Entrando…' : 'Entrar'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
