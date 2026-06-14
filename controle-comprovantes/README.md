# Controle de Comprovantes

Sistema de gerenciamento de despesas com análise automática de documentos por IA. Você envia boletos, comprovantes (PIX, cartão, TED) e contas em PDF ou imagem; o app extrai valor, data, beneficiário, forma de pagamento e categoria, e monta um dashboard com filtros.

## Requisitos

- Node.js 18 ou superior
- Uma chave da API da Anthropic (https://console.anthropic.com/settings/keys)

## Como rodar

```bash
# 1. Instalar dependências
npm install

# 2. Configurar a chave da API
cp .env.example .env
# Abra o .env e preencha VITE_ANTHROPIC_API_KEY com a sua chave

# 3. Subir o servidor de desenvolvimento
npm run dev
```

Abra http://localhost:5173 no navegador.

> Se você editar o `.env` com o servidor rodando, reinicie o `npm run dev` para a mudança valer.

## Funcionalidades

- **Adicionar**: arraste PDFs/imagens (JPG, PNG, WEBP, GIF). Cada arquivo é analisado pela API do Claude, que classifica tipo de documento (boleto, comprovante, conta, nota fiscal), forma de pagamento (PIX, cartão, boleto, débito, dinheiro) e categoria (mensal, pontual, imposto), além de extrair valor, data, beneficiário e descrição. Você revisa e edita antes de salvar. Também dá para lançar despesas manualmente, sem arquivo.
- **Dashboard**: gasto do mês, média mensal, total registrado, gráfico dos últimos 6 meses, distribuição por forma de pagamento e por categoria.
- **Despesas**: lista com filtros por forma de pagamento, categoria e mês, com total do recorte e exportação para CSV (separador `;`, compatível com Excel em português).

## Onde os dados ficam

Os lançamentos são salvos no `localStorage` do navegador — funcionam offline e persistem entre sessões, mas:

- Limpar os dados de navegação do site apaga os lançamentos.
- Os dados não sincronizam entre navegadores/máquinas.
- O arquivo enviado **não** é armazenado; só os dados extraídos dele.

Use o botão **Exportar CSV** periodicamente como backup.

## Modelo e custos

O modelo padrão é `claude-sonnet-4-6`. Para gastar menos por análise, troque no `.env` para `claude-haiku-4-5-20251001` — para extração de campos de boletos e comprovantes, costuma dar conta bem. Cada análise consome poucos milhares de tokens (a imagem/PDF + a resposta JSON). Preços por modelo: https://docs.claude.com/en/docs/about-claude/pricing

## ⚠️ Aviso de segurança

A chave da API é embutida no bundle do frontend (padrão "bring your own key", habilitado pelo header `anthropic-dangerous-direct-browser-access`). Isso é aceitável para **uso local, na sua máquina**.

**Não publique este projeto como está** na sua VPS ou em qualquer URL pública — qualquer pessoa que acessar a página consegue extrair sua chave e gastar seus créditos. Se quiser hospedar, crie um pequeno backend (Node/Express, ou até um workflow no n8n) que guarde a chave e faça proxy das chamadas para `https://api.anthropic.com/v1/messages`, e aponte o `fetch` do `src/App.jsx` para esse endpoint.

Dica extra: no console da Anthropic, defina um limite de gasto (spend limit) na sua organização.

## Estrutura

```
controle-comprovantes/
├── index.html          # entrada do Vite
├── package.json
├── vite.config.js
├── .env.example        # modelo de configuração (copie para .env)
└── src/
    ├── main.jsx        # bootstrap do React
    └── App.jsx         # todo o app (UI, análise, storage, gráficos)
```

## Build de produção (opcional)

```bash
npm run build    # gera a pasta dist/
npm run preview  # serve o build localmente para testar
```
