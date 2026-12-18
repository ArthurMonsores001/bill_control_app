import React, { useState } from 'react';
import { Copy, Check, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Badge from './Badge.jsx';

const ESTADOS = {
  ok: { rotulo: 'Conectado', cor: 'var(--sucesso)' },
  atencao: { rotulo: 'Atenção', cor: 'var(--aviso)' },
  erro: { rotulo: 'Com problema', cor: 'var(--erro)' },
  inativo: { rotulo: 'Inativo', cor: 'var(--texto-fraco)' }
};

const quando = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : null);

function Estado({ estado }) {
  const { rotulo, cor } = ESTADOS[estado] || ESTADOS.inativo;
  return <Badge cor={cor}>{rotulo}</Badge>;
}

function Linha({ titulo, detalhe, estado, extra }) {
  return (
    <div className="flex items-start justify-between gap-3 border-t border-border py-2.5 first:border-t-0">
      <div className="min-w-0">
        <p className="text-sm font-medium">{titulo}</p>
        <p className="text-xs" style={{ color: 'var(--texto-fraco)' }}>{detalhe}</p>
        {extra ? <p className="text-xs" style={{ color: 'var(--texto-fraco)' }}>{extra}</p> : null}
      </div>
      <Estado estado={estado} />
    </div>
  );
}

function Secao({ titulo, estado, children }) {
  return (
    <section className="card flex flex-col gap-1">
      <div className="mb-1 flex items-center justify-between gap-3">
        <h3>{titulo}</h3>
        {estado ? <Estado estado={estado} /> : null}
      </div>
      {children}
    </section>
  );
}

export default function AbaIntegracoes({ dados, falhou, verificando, onVerificar }) {
  const [copiado, setCopiado] = useState(false);

  async function copiar(url) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1800);
    } catch { /* sem permissao de area de transferencia: o texto continua selecionavel */ }
  }

  if (!dados) {
    return (
      <div className="aba">
        <div className="card vazio" role="status">
          <p className="vazio-titulo">{falhou ? 'Não foi possível verificar' : 'Verificando integrações…'}</p>
          {falhou ? <p className="vazio-sub">O servidor não respondeu. Tente de novo em instantes.</p> : null}
          {falhou ? <Button variant="outline" onClick={onVerificar}>Tentar de novo</Button> : null}
        </div>
      </div>
    );
  }

  const { planilhas, mcp, servicos } = dados;
  const ultimoAcesso = quando(mcp.ultimo_acesso);

  return (
    <div className="aba">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs" style={{ color: 'var(--texto-fraco)' }}>
          Verificado em {quando(dados.verificado_em)}{falhou ? ' (a última tentativa falhou)' : ''}
        </p>
        <Button variant="outline" size="sm" onClick={onVerificar} disabled={verificando}>
          <RefreshCw size={14} aria-hidden="true" className={verificando ? 'animate-spin' : ''} />
          {verificando ? 'Verificando…' : 'Verificar agora'}
        </Button>
      </div>

      <Secao titulo="Planilhas Google" estado={planilhas.estado}>
        <p className="text-xs" style={{ color: 'var(--texto-fraco)' }}>{planilhas.detalhe}</p>
        {planilhas.itens.map((p) => (
          <Linha
            key={p.id}
            titulo={p.nome}
            detalhe={p.detalhe}
            estado={p.estado}
            extra={quando(p.sincronizado_em) ? `Última sincronização: ${quando(p.sincronizado_em)}` : null}
          />
        ))}
      </Secao>

      <Secao titulo="Conector do Claude (MCP)" estado={mcp.estado}>
        <p className="text-xs" style={{ color: 'var(--texto-fraco)' }}>{mcp.detalhe}</p>
        <div className="mt-2 flex items-center gap-2">
          <code className="min-w-0 flex-1 break-all rounded-md bg-muted px-2 py-1.5 text-xs">{mcp.url}</code>
          <Button variant="outline" size="sm" onClick={() => copiar(mcp.url)} aria-label="Copiar endereço do conector">
            {copiado ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copiado ? 'Copiado' : 'Copiar'}
          </Button>
        </div>
        <p className="mt-1 text-xs" style={{ color: 'var(--texto-fraco)' }}>
          {ultimoAcesso ? `Último acesso do Claude: ${ultimoAcesso}` : 'O Claude ainda não acessou.'}
        </p>
      </Secao>

      <Secao titulo="Serviços do servidor">
        {servicos.map((s) => (
          <Linha key={s.id} titulo={s.nome} detalhe={s.detalhe} estado={s.estado} />
        ))}
      </Secao>
    </div>
  );
}
