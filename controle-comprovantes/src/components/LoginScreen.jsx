import React, { useState } from 'react';

export default function LoginScreen({ onLogin }) {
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
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: '#F9FAFB', fontFamily: 'system-ui, sans-serif'
    }}>
      <div style={{
        background: '#fff', border: '1px solid #E5E7EB', borderRadius: '12px',
        padding: '40px', width: '100%', maxWidth: '360px', boxShadow: '0 1px 4px #0001'
      }}>
        <h2 style={{ margin: '0 0 8px', fontSize: '18px', fontWeight: 700, color: '#16181D' }}>
          Controle de Comprovantes
        </h2>
        <p style={{ margin: '0 0 24px', fontSize: '13.5px', color: '#6B7280' }}>
          Digite a senha para continuar.
        </p>
        <form onSubmit={handleSubmit}>
          <input
            type="password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            placeholder="Senha"
            autoFocus
            style={{
              width: '100%', padding: '10px 12px', border: '1px solid #D1D5DB',
              borderRadius: '8px', fontSize: '14px', boxSizing: 'border-box',
              outline: 'none', marginBottom: '12px'
            }}
          />
          {erro && (
            <p style={{ margin: '0 0 12px', fontSize: '13px', color: '#B42318' }}>{erro}</p>
          )}
          <button
            type="submit"
            disabled={carregando || !senha}
            style={{
              width: '100%', padding: '10px', background: '#16181D', color: '#fff',
              border: 'none', borderRadius: '8px', fontSize: '14px', fontWeight: 600,
              cursor: carregando || !senha ? 'not-allowed' : 'pointer',
              opacity: carregando || !senha ? 0.6 : 1
            }}
          >
            {carregando ? 'Entrando…' : 'Entrar'}
          </button>
        </form>
      </div>
    </div>
  );
}