# Bill Control

Aplicação web para controle de despesas com extração automática de dados por IA. Você envia um boleto, comprovante ou conta (PDF ou imagem), ou descreve o gasto por texto ou áudio, e o sistema identifica valor, data, beneficiário, forma de pagamento e categoria. Os dados ficam centralizados em um banco PostgreSQL, com dashboard, contas a pagar sincronizadas com o Google Sheets e alertas de vencimento.

## O problema

O controle de contas a pagar ficava espalhado entre boletos impressos, e-mails e planilhas. Conferir o que já foi pago, o que vence nos próximos dias e quanto foi gasto no mês tomava horas de organização e confirmação manual de dados. O Bill Control junta tudo em um só lugar: registra o gasto a partir do próprio documento, acompanha as pendências da planilha e avisa o que está perto de vencer.

## Funcionalidades

- **Leitura de documentos com IA:** upload de boletos, comprovantes de PIX, TED e cartão, contas e notas fiscais. A IA extrai os campos, e o usuário revisa antes de salvar.
- **Registro por texto ou áudio:** um chat aceita frases como "paguei 85 reais de luz ontem no PIX". O áudio é transcrito e convertido em lançamento.
- **Dashboard:** gasto do mês e do dia, evolução dos últimos 6 meses e distribuição por forma de pagamento e por categoria.
- **Despesas:** lista com filtros por forma de pagamento, categoria e mês, com exportação para CSV.
- **Pendências:** sincronização com planilhas do Google Sheets, separando contas em aberto das já pagas, com sincronização automática periódica.
- **Notificações:** contas agrupadas por urgência (atrasadas, vencendo hoje, amanhã e em 2 dias).
- **Combustível:** importação automática de notas fiscais (NFC-e) por uma rota protegida por token.
- **Qualidade dos dados:** detecção de despesas duplicadas e chave de deduplicação por número da nota.

## Stack

| Camada | Tecnologias |
|---|---|
| Front-end | React 18, Vite, Tailwind CSS v4, shadcn/ui, Recharts |
| Back-end | Node.js, Express, express-session, express-rate-limit |
| Banco de dados | PostgreSQL (com fallback para SQLite via sql.js) |
| IA | Groq (modelo gpt-oss-120b para extração, Whisper para transcrição de áudio) |
| Integrações | Google Sheets API |
| Infraestrutura | Docker Compose (Nginx, app e banco), deploy em VPS com SSL |
| Testes | Vitest |

## Arquitetura

```
Navegador (React)
      │
    Nginx  ──  proxy reverso e SSL
      │
   Express  ──  API REST, sessão, rate limit, chamadas à IA
      │
  PostgreSQL ──  despesas, categorias, planilhas
      │
 Google Sheets ── sincronização das contas a pagar
```

A chave da IA fica apenas no servidor. O front-end nunca acessa a API da Groq diretamente.

## Como rodar

Pré-requisitos: Node.js 20+ e Docker.

```bash
git clone https://github.com/ArthurMonsores001/bill_control_app.git
cd bill_control_app

cp server/.env.example .env
# preencha GROQ_API_KEY, SESSION_SECRET, LOGIN_PASSWORD e DB_PASSWORD

npm run dev
```

O comando sobe o banco e a API no Docker e abre o front-end com hot reload em http://localhost:5173.

| Comando | O que faz |
|---|---|
| `npm run dev` | Docker (banco e API) e Vite com hot reload |
| `npm start` | Build completo servido pelo Nginx na porta 80 |
| `npm --prefix controle-comprovantes test` | Testes do front-end |
| `npm --prefix server test` | Testes do servidor |

Para publicar em uma VPS, veja o [DEPLOY.md](DEPLOY.md).

## Segurança

- Login com sessão e limite de tentativas.
- Limite de requisições nas rotas de IA.
- A rota de importação automática usa um token próprio, que só permite inserir despesas.
- Segredos ficam no `.env`, que não é versionado.

## Autor

Arthur Monsores · [LinkedIn](https://www.linkedin.com/in/arthur-monsores-5883061a1/) · [Portfólio](https://monsoresport.vercel.app)
