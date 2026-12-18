import { createRemoteJWKSet, jwtVerify } from 'jose';
import { requireBearerAuth } from '@modelcontextprotocol/express';
import { OAuthError, OAuthErrorCode } from '@modelcontextprotocol/server';

const producao = () => process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

const BASE = process.env.MCP_BASE_URL || 'https://bill-control-app-omega.vercel.app';
export const MCP_URL = `${BASE}/api/mcp`;
export const METADATA_PATH = '/.well-known/oauth-protected-resource/api/mcp';
const METADATA_URL = `${BASE}${METADATA_PATH}`;

const emissor = () => `${process.env.SUPABASE_URL}/auth/v1`;

// Lazy: sem SUPABASE_URL (dev/teste) o modulo carrega, e a verificacao falha fechada.
let jwks;
const chaves = () => (jwks ??= createRemoteJWKSet(new URL(`${emissor()}/.well-known/jwks.json`)));

const verificador = {
  async verifyAccessToken(token) {
    try {
      const usuario = process.env.MCP_USUARIO_ID;
      if (!usuario || !process.env.SUPABASE_URL) throw new Error('nao configurado');
      const { payload } = await jwtVerify(token, chaves(), { issuer: emissor() });
      if (payload.sub !== usuario || !payload.client_id) throw new Error('fora');
      return {
        token,
        clientId: payload.client_id,
        scopes: String(payload.scope || '').split(' ').filter(Boolean),
        expiresAt: payload.exp
      };
    } catch {
      throw new OAuthError(OAuthErrorCode.InvalidToken, 'Token inválido');
    }
  }
};

const exigirToken = requireBearerAuth({ verifier: verificador, resourceMetadataUrl: METADATA_URL });

// Pular a checagem so com opt-in explicito (MCP_DEV_SEM_AUTH=1) e nunca em producao.
export const requireMcpAuth = (req, res, next) =>
  !producao() && process.env.MCP_DEV_SEM_AUTH === '1' ? next() : exigirToken(req, res, next);

export const metadataRecurso = (_req, res) => {
  res.json({
    resource: MCP_URL,
    authorization_servers: [emissor()],
    bearer_methods_supported: ['header'],
    resource_name: 'Bill Control'
  });
};
