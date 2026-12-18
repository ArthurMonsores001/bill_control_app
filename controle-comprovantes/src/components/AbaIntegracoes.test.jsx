import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import AbaIntegracoes from './AbaIntegracoes.jsx';

const dados = {
  verificado_em: '2026-12-18T15:00:00.000Z',
  problemas: 2,
  planilhas: {
    estado: 'atencao',
    detalhe: '1 planilha(s) ligada(s)',
    itens: [{ id: 'p1', nome: 'Controle de Boletos', sincronizado_em: '2026-12-15T09:00:00.000Z', estado: 'atencao', detalhe: 'Sem sincronizar há 3 dia(s)' }]
  },
  mcp: { estado: 'erro', detalhe: 'Login do Supabase não respondeu', url: 'https://exemplo.app/api/mcp', ultimo_acesso: null },
  servicos: [
    { id: 'banco', nome: 'Banco de dados', estado: 'ok', detalhe: 'PostgreSQL' },
    { id: 'groq', nome: 'IA (Groq)', estado: 'inativo', detalhe: 'Sem chave' }
  ]
};

describe('AbaIntegracoes', () => {
  it('mostra carregando enquanto nao ha dados', () => {
    render(<AbaIntegracoes dados={null} falhou={false} verificando onVerificar={() => {}} />);
    expect(screen.getByRole('status')).toHaveTextContent('Verificando integrações');
  });

  it('se o servidor nao respondeu, oferece tentar de novo', () => {
    const onVerificar = vi.fn();
    render(<AbaIntegracoes dados={null} falhou verificando={false} onVerificar={onVerificar} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(onVerificar).toHaveBeenCalled();
  });

  it('mostra as tres secoes com o estado de cada item', () => {
    render(<AbaIntegracoes dados={dados} falhou={false} verificando={false} onVerificar={() => {}} />);
    expect(screen.getByText('Planilhas Google')).toBeInTheDocument();
    expect(screen.getByText('Controle de Boletos')).toBeInTheDocument();
    expect(screen.getByText('Sem sincronizar há 3 dia(s)')).toBeInTheDocument();
    expect(screen.getByText('Conector do Claude (MCP)')).toBeInTheDocument();
    expect(screen.getByText('Com problema')).toBeInTheDocument();
    expect(screen.getByText('Login do Supabase não respondeu')).toBeInTheDocument();
    expect(screen.getByText('O Claude ainda não acessou.')).toBeInTheDocument();
    expect(screen.getByText('PostgreSQL')).toBeInTheDocument();
    expect(screen.getByText('Inativo')).toBeInTheDocument();
  });

  it('copia o endereco do conector', async () => {
    const writeText = vi.fn().mockResolvedValue();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(<AbaIntegracoes dados={dados} falhou={false} verificando={false} onVerificar={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copiar endereço do conector' }));
    expect(writeText).toHaveBeenCalledWith('https://exemplo.app/api/mcp');
    expect(await screen.findByText('Copiado')).toBeInTheDocument();
  });

  it('Verificar agora chama o callback', () => {
    const onVerificar = vi.fn();
    render(<AbaIntegracoes dados={dados} falhou={false} verificando={false} onVerificar={onVerificar} />);
    fireEvent.click(screen.getByRole('button', { name: /Verificar agora/ }));
    expect(onVerificar).toHaveBeenCalled();
  });
});
