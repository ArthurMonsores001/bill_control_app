import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

const oauth = {
  getAuthorizationDetails: vi.fn(),
  approveAuthorization: vi.fn(),
  denyAuthorization: vi.fn()
};
const auth = {
  signInWithPassword: vi.fn(),
  getSession: vi.fn(async () => ({ data: { session: null } })),
  oauth
};

vi.mock('@/lib/supabase', () => ({ supabaseConfigurado: true, supabase: { auth } }));

const assign = vi.fn();

async function abrir(search = '?authorization_id=abc123') {
  vi.resetModules();
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { search, pathname: '/oauth/consent', assign }
  });
  const { default: ConsentScreen } = await import('./ConsentScreen.jsx');
  return render(<ConsentScreen />);
}

const detalhes = {
  authorization_id: 'abc123',
  redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
  client: { name: 'Claude' },
  user: { id: 'u1', email: 'eu@exemplo.com' },
  scope: 'openid'
};

async function logar() {
  fireEvent.change(screen.getByPlaceholderText('E-mail'), { target: { value: 'eu@exemplo.com' } });
  fireEvent.change(screen.getByPlaceholderText('Senha'), { target: { value: 'segredo' } });
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.getSession.mockResolvedValue({ data: { session: null } });
});

describe('ConsentScreen', () => {
  it('sem authorization_id mostra erro e nao pede login', async () => {
    await abrir('');
    expect(screen.getByRole('alert')).toHaveTextContent('Pedido de autorização ausente.');
    expect(screen.queryByPlaceholderText('Senha')).toBeNull();
  });

  it('login ok mostra o cliente e aprovar volta para o redirect_url', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null });
    oauth.getAuthorizationDetails.mockResolvedValue({ data: detalhes, error: null });
    oauth.approveAuthorization.mockResolvedValue({ data: { redirect_url: 'https://claude.ai/api/mcp/auth_callback?code=x' }, error: null });
    await abrir();
    await logar();

    expect(await screen.findByText('Claude')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Aprovar' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://claude.ai/api/mcp/auth_callback?code=x'));
    expect(oauth.approveAuthorization).toHaveBeenCalledWith('abc123', { skipBrowserRedirect: true });
  });

  it('negar chama denyAuthorization', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null });
    oauth.getAuthorizationDetails.mockResolvedValue({ data: detalhes, error: null });
    oauth.denyAuthorization.mockResolvedValue({ data: { redirect_url: 'https://claude.ai/api/mcp/auth_callback?error=access_denied' }, error: null });
    await abrir();
    await logar();
    fireEvent.click(await screen.findByRole('button', { name: 'Negar' }));
    await waitFor(() => expect(oauth.denyAuthorization).toHaveBeenCalled());
    expect(oauth.approveAuthorization).not.toHaveBeenCalled();
  });

  it('senha errada mostra erro e nao busca detalhes', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { message: 'x' } });
    await abrir();
    await logar();
    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha incorretos.');
    expect(oauth.getAuthorizationDetails).not.toHaveBeenCalled();
  });

  it('recusa redirect que nao seja http(s)', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null });
    oauth.getAuthorizationDetails.mockResolvedValue({ data: detalhes, error: null });
    oauth.approveAuthorization.mockResolvedValue({ data: { redirect_url: 'javascript:alert(1)' }, error: null });
    await abrir();
    await logar();
    fireEvent.click(await screen.findByRole('button', { name: 'Aprovar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível concluir');
    expect(assign).not.toHaveBeenCalled();
  });
});
