# Bill Control

Controle de despesas com leitura automática de documentos por IA. Envie um boleto ou comprovante (PDF ou imagem), ou descreva o gasto por texto ou áudio, e o app extrai valor, data, beneficiário, forma de pagamento e categoria.

## Por que existe

Contas a pagar espalhadas entre boletos impressos, e-mails e planilhas tomavam horas de conferência manual. O Bill Control registra o gasto a partir do próprio documento, sincroniza as pendências com o Google Sheets e avisa o que está perto de vencer.

## Funcionalidades

| Área | O que faz |
|---|---|
| **Leitura com IA** | Boletos, PIX, TED, cartão, contas e notas fiscais. A IA extrai os campos e você revisa antes de salvar. |
| **Chat** | Aceita frases como "paguei 85 reais de luz ontem no PIX", por texto ou áudio. |
| **Dashboard** | Gasto do dia e do mês, últimos 6 meses, por forma de pagamento e por categoria. |
| **Despesas** | Lista com filtros por forma de pagamento, categoria e mês. Exporta CSV. |
| **Pendências** | Contas em aberto e pagas vindas do Google Sheets, com sincronização periódica. |
| **Notificações** | Atrasadas, vencendo hoje, amanhã e em 2 dias. |
| **Combustível** | Importação de NFC-e por rota protegida por token. |
| **Qualidade** | Detecção de duplicadas e deduplicação por número da nota. |

## Stack

| Camada | Tecnologias |
|---|---|
| Front-end | React 18, Vite, Tailwind CSS v4, shadcn/ui, Recharts |
| Back-end | Node.js, Express |
| Banco | PostgreSQL (fallback SQLite via sql.js) |
| IA | Groq: gpt-oss-120b (extração) e Whisper (áudio) |
| Integração | Google Sheets API |
| Infra | Vercel + Supabase (produção) ou Docker Compose (Nginx, app, banco) |
| PWA | vite-plugin-pwa (instala no celular) |
| Testes | Vitest |

## Arquitetura

```
Navegador (React)
      │
    Nginx         proxy reverso e SSL
      │
   Express        API REST, sessão, rate limit, IA
      │
  PostgreSQL      despesas, categorias, planilhas
      │
 Google Sheets    contas a pagar
```

A chave da IA fica só no servidor. O front-end nunca chama a Groq diretamente.

## Começando

**Requisitos:** Node.js 20+ e Docker.

```bash
git clone https://github.com/ArthurMonsores001/bill_control_app.git
cd bill_control_app
npm --prefix controle-comprovantes install

cp server/.env.example .env
```

Edite o `.env` e preencha `GROQ_API_KEY`, `SESSION_SECRET`, `LOGIN_PASSWORD` e `DB_PASSWORD`. Depois:

```bash
npm run dev
```

O banco e a API sobem no Docker, e o front abre com hot reload em http://localhost:5173.

## Comandos

| Comando | O que faz |
|---|---|
| `npm run dev` | Docker (banco e API) e Vite com hot reload |
| `npm start` | Build completo servido pelo Nginx na porta 80 |
| `npm run down` | Para os containers |
| `npm run logs` | Logs da API |
| `npm --prefix controle-comprovantes test` | Testes do front-end |
| `npm --prefix server test` | Testes do servidor |

## Estrutura

```
controle-comprovantes/   front-end (React + Vite)
server/                  API Express, banco e integração com Sheets
nginx/                   configuração do proxy e SSL
scripts/                 utilitários de inicialização
docker-compose.yml       banco, app e Nginx
```

## Deploy

Vercel + Supabase (recomendado) ou VPS com Docker: veja o [DEPLOY.md](DEPLOY.md).

## Segurança

- Login com sessão e limite de tentativas.
- Rate limit nas rotas de IA.
- A rota de importação usa token próprio, que só permite inserir despesas.
- Segredos ficam no `.env`, que não é versionado.

## Autor

Arthur Monsores · [LinkedIn](https://www.linkedin.com/in/arthur-monsores-5883061a1/) · [Portfólio](https://monsoresport.vercel.app)
