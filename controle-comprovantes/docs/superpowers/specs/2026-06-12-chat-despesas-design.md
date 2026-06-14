# Chat de Despesas — Design

Data: 2026-06-12

## Objetivo

Nova aba "Chat" no controle-comprovantes: usuário descreve despesa por texto ou áudio, IA extrai dados estruturados, usuário revisa e confirma inline no chat antes de salvar.

## Decisões (validadas com usuário)

- Revisão inline no chat (reusa `FormRevisao`), não registro automático.
- Histórico efêmero — zera ao recarregar. Despesas confirmadas persistem no storage normal.
- Uma mensagem pode conter várias despesas → um cartão de revisão por despesa.
- Áudio via Groq Whisper (`whisper-large-v3-turbo`), endpoint `/audio/transcriptions`, mesma API key.

## Componentes

- `PROMPT_CHAT`: prompt de extração de despesas a partir de texto livre. Recebe data de hoje para resolver datas relativas ("ontem", "hoje"). Mesmas regras brasileiras de valor/data dos prompts existentes. Responde `{"despesas": [...]}`.
- `analisarTexto(texto)`: chamada Groq chat completions (`json_object`, temperature 0). Retorna `lista.map(normalizarResultado)`.
- `transcreverAudio(blob)`: POST multipart para `https://api.groq.com/openai/v1/audio/transcriptions`, `language=pt`. Retorna texto.
- `AbaChat({ onNovaDespesa, avisar, categorias, onCriarCategoria })`: lista de mensagens + input texto + botão microfone (MediaRecorder, fallback mimeType `audio/webm` → `audio/mp4` para iOS) + enviar. Cartões de despesa dentro de mensagens do bot, cada um com `FormRevisao`; ao salvar vira resumo "Registrada", ao descartar some.

## Fluxo

1. Usuário envia texto (ou grava áudio → Whisper transcreve → vira mensagem do usuário).
2. `analisarTexto` extrai despesas.
3. Bot responde com N cartões `FormRevisao` pendentes.
4. Confirmar → `onNovaDespesa({ id, criado_em, arquivo_nome: '', ...dados })` (mesmo shape da aba Adicionar) + toast.

## Erros

- Nenhuma despesa no texto → bot pede descrição com valor.
- Erro de API/conexão → mensagem de erro do bot; usuário reenvia.
- Microfone negado/indisponível → aviso; segue só texto.

## Mobile

- Texto funciona em qualquer navegador.
- Microfone exige HTTPS (getUserMedia). Em dev via IP local HTTP não funciona; deploy com HTTPS resolve.

## Fora de escopo

- Persistência do histórico de chat, edição de despesas já salvas via chat, deploy.
