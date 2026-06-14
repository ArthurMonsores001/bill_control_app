# Design: Separação de Perfil em Despesas

**Data:** 2026-06-13  
**Status:** Aprovado

## Objetivo

Permitir que cada despesa seja associada a um perfil ("Empresa", "Pessoal", "Contas Mensais da Casa"), com filtragem independente no Dashboard e na aba Despesas. Despesas sem perfil permanecem visíveis em "Todos".

## Dados

### Campo novo
```
perfil: 'empresa' | 'pessoal' | 'casa' | null
```

### Constante fixa
```js
const PERFIS = {
  empresa: 'Empresa',
  pessoal: 'Pessoal',
  casa: 'Contas Mensais da Casa'
}
```

- Perfis são fixos — sem criação dinâmica.
- Despesas existentes: `perfil = null` (retrocompatível, aparecem em "Todos").
- IA não detecta perfil — campo é preenchido pelo usuário.
- Chave de storage: `'comprovantes-docs-v1'` — sem migração necessária, campo é opcional.

## Componentes Afetados

### `FormRevisao`
- Novo grupo de pills: "Sem perfil · Pessoal · Empresa · Contas Mensais da Casa"
- Padrão ao criar: `null` (Sem perfil selecionado)
- Posicionado após campo de categoria
- Incluído no estado inicial, payload de salvar e campo de edição inline

### `normalizarResultado`
- Adiciona `perfil: null` ao schema de normalização para garantir que todas as despesas geradas pela IA iniciem sem perfil

### `AbaDashboard`
- Novo filtro `fPerfil` (estado local): `'todos' | 'empresa' | 'pessoal' | 'casa'`
- Pills de perfil acima do select de mês
- Filtra `docsVisiveis` por `fPerfil` antes de calcular todos os agregados
- "Todos" inclui despesas de qualquer perfil (inclusive `null`)
- Perfil individual exclui despesas com `perfil !== chave`

### `AbaDespesas`
- Novo filtro `fPerfil` (estado local), mesmo comportamento
- Pills de perfil no card `.filtros`, abaixo de Categoria
- Badge de perfil exibido no card de despesa (cor distinta por perfil)

## Cores dos Perfis
```js
const COR_PERFIL = {
  empresa: '#0E7490',   // ciano
  pessoal: '#7C3AED',   // roxo
  casa: '#C2410C'       // laranja
}
```

## Exportação CSV
- Adiciona coluna "Perfil" no header e nas linhas (valor: nome legível ou vazio)

## O que NÃO muda
- Storage key, estrutura de IndexedDB, lógica de imagem
- Componentes AbaChat, AbaAdicionar (exceto normalizarResultado)
- Categorias customizadas

## Critérios de Sucesso
1. Campo perfil aparece no FormRevisao (criação e edição inline)
2. Dashboard filtra corretamente por perfil, "Todos" mostra tudo
3. AbaDespesas filtra por perfil, badge visível no card
4. Despesas existentes (perfil null) aparecem em "Todos", não em perfis individuais
5. CSV exportado inclui coluna Perfil
