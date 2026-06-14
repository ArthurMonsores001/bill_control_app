# Perfil de Despesas — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adicionar campo `perfil` em cada despesa, com filtro no Dashboard e AbaDespesas, badge no card, e coluna no CSV exportado.

**Architecture:** Campo `perfil: 'empresa'|'pessoal'|'casa'|null` adicionado ao schema. Filtro local `fPerfil` em AbaDashboard e AbaDespesas. Tudo em um único arquivo `src/App.jsx`.

**Tech Stack:** React 18, localStorage, lucide-react

---

### Task 1: Constantes PERFIS e COR_PERFIL

**Files:**
- Modify: `controle-comprovantes/src/App.jsx` (após linha 69, após `PALETA_CATS`)

- [ ] **Step 1: Adicionar constantes** após a linha `const PALETA_CATS = [...]`

```js
const PERFIS = {
  empresa: 'Empresa',
  pessoal: 'Pessoal',
  casa: 'Contas Mensais da Casa'
};

const COR_PERFIL = {
  empresa: '#0E7490',
  pessoal: '#7C3AED',
  casa: '#C2410C'
};
```

- [ ] **Step 2: Verificar build**
Run: `npx vite build` em `controle-comprovantes/`
Expected: `✓ built in`

---

### Task 2: `normalizarResultado` — adicionar `perfil: null`

**Files:**
- Modify: `controle-comprovantes/src/App.jsx:296-306`

- [ ] **Step 1: Adicionar campo ao return**

Localizar o `return {` de `normalizarResultado` (linha ~296) e adicionar `perfil: null` após `observacao`:

```js
  return {
    tipo_documento: tipo,
    forma_pagamento: forma,
    categoria: cat,
    valor,
    data,
    beneficiario: typeof obj.beneficiario === 'string' ? obj.beneficiario : '',
    descricao: typeof obj.descricao === 'string' ? obj.descricao : '',
    observacao: typeof obj.observacao === 'string' ? obj.observacao : '',
    perfil: null,
    confianca: ['alta', 'media', 'baixa'].includes(obj.confianca) ? obj.confianca : 'media'
  };
```

- [ ] **Step 2: Build**
Run: `npx vite build`
Expected: `✓ built`

---

### Task 3: `exportarCsv` — coluna Perfil

**Files:**
- Modify: `controle-comprovantes/src/App.jsx:618-644`

- [ ] **Step 1: Adicionar "perfil" ao header e às linhas**

```js
function exportarCsv(docs, categorias) {
  const cats = categorias || CATEGORIAS;
  const header = ['data', 'descricao', 'beneficiario', 'tipo_documento', 'forma_pagamento', 'categoria', 'valor', 'observacao', 'perfil'];
  const linhas = docs.map((d) => [
    d.data || '',
    d.descricao || '',
    d.beneficiario || '',
    TIPOS_DOC[d.tipo_documento] || d.tipo_documento || '',
    FORMAS[d.forma_pagamento] || d.forma_pagamento || '',
    cats[d.categoria] || d.categoria || '',
    typeof d.valor === 'number' ? String(d.valor.toFixed(2)).replace('.', ',') : '',
    d.observacao || '',
    PERFIS[d.perfil] || ''
  ]);
  const csv = [header].concat(linhas)
    .map((row) => row.map((c) => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"').join(';'))
    .join('\n');

  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'despesas-' + todayIso() + '.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
```

- [ ] **Step 2: Build**
Run: `npx vite build`
Expected: `✓ built`

---

### Task 4: `FormRevisao` — campo perfil

**Files:**
- Modify: `controle-comprovantes/src/App.jsx:689-760`

- [ ] **Step 1: Adicionar `perfil` ao estado inicial**

No `useState` de `f` (linha ~691), adicionar:
```js
perfil: inicial.perfil || null,
```

- [ ] **Step 2: Adicionar `perfil` ao payload de `salvar`**

No objeto `dados` dentro de `salvar` (linha ~733), adicionar:
```js
perfil: f.perfil || null,
```

- [ ] **Step 3: Adicionar pills de perfil no JSX**

Após o grupo de categoria no JSX do FormRevisao, adicionar:
```jsx
<div className="form-grupo">
  <span className="form-rotulo">Perfil</span>
  <div className="pills">
    <button
      type="button"
      className={'pill' + (!f.perfil ? ' pill-ativa' : '')}
      onClick={() => setF((p) => ({ ...p, perfil: null }))}
    >Sem perfil</button>
    {Object.entries(PERFIS).map(([k, v]) => (
      <button
        key={k}
        type="button"
        className={'pill' + (f.perfil === k ? ' pill-ativa' : '')}
        style={f.perfil === k ? { background: COR_PERFIL[k], borderColor: COR_PERFIL[k], color: '#fff' } : {}}
        onClick={() => setF((p) => ({ ...p, perfil: k }))}
      >{v}</button>
    ))}
  </div>
</div>
```

- [ ] **Step 4: Build**
Run: `npx vite build`
Expected: `✓ built`

---

### Task 5: `AbaDashboard` — filtro de perfil

**Files:**
- Modify: `controle-comprovantes/src/App.jsx` (função AbaDashboard, linha ~1332)

- [ ] **Step 1: Adicionar estado `fPerfil`**

Após `const [fMes, setFMes] = useState('todos');`:
```js
const [fPerfil, setFPerfil] = useState('todos');
```

- [ ] **Step 2: Aplicar filtro de perfil em `docsVisiveis`**

Substituir o useMemo de `docsVisiveis`:
```js
const docsVisiveis = useMemo(
  () => {
    let lista = fMes === 'todos' ? docs : docs.filter((d) => monthKey(d.data) === fMes);
    if (fPerfil !== 'todos') lista = lista.filter((d) => d.perfil === fPerfil);
    return lista;
  },
  [docs, fMes, fPerfil]
);
```

- [ ] **Step 3: Adicionar pills de perfil no JSX do dashboard**

No return do AbaDashboard, antes do filtro de mês existente, adicionar:
```jsx
<div className="filtro-dash">
  <span className="filtro-rotulo">Perfil</span>
  <div className="pills">
    {['todos', ...Object.keys(PERFIS)].map((k) => (
      <button
        key={k}
        type="button"
        className={'pill' + (fPerfil === k ? ' pill-ativa' : '')}
        style={fPerfil === k && k !== 'todos' ? { background: COR_PERFIL[k], borderColor: COR_PERFIL[k], color: '#fff' } : {}}
        onClick={() => setFPerfil(k)}
      >
        {k === 'todos' ? 'Todos' : PERFIS[k]}
      </button>
    ))}
  </div>
</div>
```

- [ ] **Step 4: Build**
Run: `npx vite build`
Expected: `✓ built`

---

### Task 6: `AbaDespesas` — filtro de perfil + badge no card

**Files:**
- Modify: `controle-comprovantes/src/App.jsx` (função AbaDespesas, linha ~1510)

- [ ] **Step 1: Adicionar estado `fPerfil`**

Após `const [fMes, setFMes] = useState('todos');`:
```js
const [fPerfil, setFPerfil] = useState('todos');
```

- [ ] **Step 2: Aplicar filtro em `filtrados`**

No useMemo de `filtrados`, adicionar após os outros `.filter()`:
```js
.filter((d) => fPerfil === 'todos' || d.perfil === fPerfil)
```

Atualizar deps: `[docs, busca, fForma, fCategoria, fMes, fPerfil]`

- [ ] **Step 3: Adicionar pills de perfil no card `.filtros`**

Na `filtros-linha`, após o grupo de Categoria:
```jsx
<div className="grupo-filtro">
  <span className="filtro-rotulo">Perfil</span>
  <div className="pills">
    {['todos', ...Object.keys(PERFIS)].map((k) => (
      <button
        key={k}
        type="button"
        className={'pill' + (fPerfil === k ? ' pill-ativa' : '')}
        style={fPerfil === k && k !== 'todos' ? { background: COR_PERFIL[k], borderColor: COR_PERFIL[k], color: '#fff' } : {}}
        onClick={() => setFPerfil(k)}
      >
        {k === 'todos' ? 'Todos' : PERFIS[k]}
      </button>
    ))}
  </div>
</div>
```

- [ ] **Step 4: Adicionar badge de perfil no card de despesa**

No `div.despesa-tags` de cada item, após os dois `<Badge>` existentes, adicionar:
```jsx
{d.perfil && (
  <Badge cor={COR_PERFIL[d.perfil] || '#667085'}>{PERFIS[d.perfil]}</Badge>
)}
```

- [ ] **Step 5: Build + commit final**
Run: `npx vite build`
Expected: `✓ built`

```bash
git add controle-comprovantes/src/App.jsx
git commit -m "feat: campo perfil em despesas com filtro no dashboard e lista"
```
