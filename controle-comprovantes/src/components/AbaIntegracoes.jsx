import React, { useState } from 'react';
import { Copy, Check, RefreshCw, Sheet, Plug, Cloud } from 'lucide-react';
import { Button } from '@/components/ui/button';

const ESTADOS = {
  ok: { rotulo: 'Conectado' },
  atencao: { rotulo: 'Atenção' },
  erro: { rotulo: 'Com problema' },
  inativo: { rotulo: 'Inativo' }
};

const quando = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : null);

function Estado({ estado }) {
  const chave = ESTADOS[estado] ? estado : 'inativo';
  return <span className={'pilula-int pilula-' + chave}>{ESTADOS[chave].rotulo}</span>;
}

function Linha({ titulo, detalhe, estado, extra }) {
  return (
    <div className="item-int">
      <span className={'ponto-int ponto-' + (ESTADOS[estado] ? estado : 'inativo')} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="item-int-titulo">{titulo}</p>
        <p className="item-int-detalhe">{detalhe}</p>
        {extra ? <p className="item-int-detalhe">{extra}</p> : null}
      </div>
      <Estado estado={estado} />
    </div>
  );
}

function Secao({ titulo, estado, Icone, children }) {
  return (
    <section className={'card cartao-int' + (estado === 'erro' ? ' cartao-int-erro' : '')}>
      <div className="cartao-int-cab">
        <span className="cartao-int-icone"><Icone size={20} aria-hidden="true" /></span>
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

      <Secao titulo="Planilhas Google" estado={planilhas.estado} Icone={Sheet}>
        <p className="item-int-detalhe">{planilhas.detalhe}</p>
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

      <Secao titulo="Conector do Claude (MCP)" estado={mcp.estado} Icone={Plug}>
        <p className="item-int-detalhe">{mcp.detalhe}</p>
        <div className="url-int">
          <code>{mcp.url}</code>
          <Button variant="outline" size="sm" onClick={() => copiar(mcp.url)} aria-label="Copiar endereço do conector">
            {copiado ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copiado ? 'Copiado' : 'Copiar'}
          </Button>
        </div>
        <p className="item-int-detalhe">
          {ultimoAcesso ? `Último acesso do Claude: ${ultimoAcesso}` : 'O Claude ainda não acessou.'}
        </p>
      </Secao>

      <Secao titulo="Serviços do servidor" Icone={Cloud}>
        {servicos.map((s) => (
          <Linha key={s.id} titulo={s.nome} detalhe={s.detalhe} estado={s.estado} />
        ))}
      </Secao>
    </div>
  );
}
