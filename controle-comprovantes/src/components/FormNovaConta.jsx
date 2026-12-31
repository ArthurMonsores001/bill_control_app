import React, { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { sheetsAdicionar, sheetsColunas } from '../services/api.js';
import { buttonVariants } from '@/components/ui/button';

const nomes = { data: 'Vencimento', beneficiario: 'Loja', valor: 'Valor', parcela: 'Parcela', descricao: 'Observação', status: 'Situação' };

export default function FormNovaConta({ planilhas, planilhaId, ...props }) {
  const inicial = props.inicial || {};
  const [f, setF] = useState({
    data: inicial.data || '', beneficiario: inicial.beneficiario || '',
    valor: inicial.valor != null ? String(inicial.valor).replace('.', ',') : '',
    parcela: inicial.parcela || '', descricao: [inicial.descricao, inicial.observacao].filter(Boolean).join(' · '),
    status: inicial.status === 'pago' ? 'pago' : 'pendente'
  });
  const [id, selecionar] = useState(planilhaId);
  useEffect(() => selecionar(planilhaId), [planilhaId]);
  const [salvando, setSalvando] = useState(false);
  const planilha = planilhas?.find((p) => p.id === id) || planilhas?.[0];
  return (
    <div className="revisao break-words flex flex-col gap-2">
      {planilhas?.length > 1 && (
        <label className="field">
          <span>Planilha</span>
          <select value={planilha.id} disabled={salvando} onChange={(e) => selecionar(e.target.value)}>
            {planilhas.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
          </select>
        </label>
      )}
      {planilha
        ? <Campos key={planilha.id} f={f} setF={setF} planilha={planilha} salvando={salvando} setSalvando={setSalvando} {...props} />
        : <p>Ligue uma planilha em Contas &gt; Pendências.</p>}
      <button type="button" className={buttonVariants({ variant: 'outline' })} onClick={props.onDescartar} disabled={salvando}>
        Cancelar
      </button>
    </div>
  );
}

function Campos({ f, setF, inicial = {}, planilha, salvando, setSalvando, onSalvo }) {
  const [info, setInfo] = useState(null);
  const [erro, setErro] = useState('');
  const [consulta, consultar] = useState({});
  const [escolha, escolher] = useState({});
  const enviando = useRef(false);
  const dataInput = useRef(null);

  useEffect(() => {
    let ativo = true;
    setInfo(null);
    setErro('');
    sheetsColunas(planilha.id, consulta).then((r) => {
      if (!ativo) return;
      if (r.error) return setErro(r.error);
      escolher({ aba: r.aba, linha: r.linha });
      setInfo(r);
      setF((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => !k.startsWith('extra'))));
    }).catch((e) => { if (ativo) setErro(e.message); });
    return () => { ativo = false; };
  }, [planilha.id, consulta]);

  const falha = erro && <div role="alert" className="erro-form">{planilha.nome}: {erro}</div>;
  if (!info) return erro ? <>{falha}<button type="button" onClick={() => consultar({})}>Tentar novamente</button></>
    : <p role="status">Lendo colunas de {planilha.nome}...</p>;

  const { colunas, versao } = info;
  if (info.confirmar) {
    const mudou = escolha.aba !== info.aba || escolha.linha !== info.linha;
    return (
      <div className="flex flex-col gap-2">
        <p>Confira o cabeçalho de {planilha.nome} antes de adicionar contas.</p>
        <label className="field"><span>Aba</span>
          <select value={escolha.aba} onChange={(e) => escolher({ ...escolha, aba: e.target.value })}>
            {info.abas.map((aba) => <option key={aba}>{aba}</option>)}
          </select>
        </label>
        <label className="field"><span>Linha do cabeçalho</span>
          <input type="number" min="1" value={escolha.linha || ''} onChange={(e) => escolher({ ...escolha, linha: Number(e.target.value) })} />
        </label>
        {!mudou && <p>{colunas.map((c) => c.nome).join(' · ') || 'Sem campos editáveis'}</p>}
        <button type="button" className={buttonVariants()} disabled={!escolha.linha || (!mudou && !colunas.length)}
          onClick={() => consultar({ escolha, confirmar: mudou ? undefined : versao })}>
          {mudou ? 'Conferir colunas' : 'Confirmar cabeçalho'}
        </button>
      </div>
    );
  }

  const tem = (k) => colunas.some((c) => c.campo === k);
  const faltam = ['data', 'valor'].filter((k) => !colunas.some((c) => c.campo === k && !c.extra && f[k].trim()));
  const motivo = faltam.length ? (faltam.length > 1 ? 'faltam ' : 'falta ') + faltam.map((k) => nomes[k]).join(' e ') + ' entre A e H'
    : !info.sincronizavel ? 'o cabeçalho está fora da leitura do app' : '';
  const bloqueio = !motivo && info.temSituacao && (info.situacaoFora || !tem('status'));
  const ausentes = Object.keys(nomes).filter((k) => !tem(k) && (k === 'status' ? inicial.status : f[k]));
  const extras = colunas.filter((c) => c.extra);
  const mudar = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function salvar() {
    if (enviando.current) return;
    const dados = Object.fromEntries(colunas.map(({ campo }) => [campo, (f[campo] || '').trim()]));
    if (dataInput.current?.validity.badInput) return setErro('Vencimento inválido.');
    if (!Object.keys(dados).some((k) => k !== 'status' && dados[k])) return setErro('Preencha pelo menos um campo além da Situação.');
    if (dados.valor) {
      if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$|^\d+\.\d{1,2}$/.test(dados.valor)) return setErro('Valor inválido.');
      if (dados.valor.includes(',') || /\.\d{3}$/.test(dados.valor)) dados.valor = dados.valor.replaceAll('.', '').replace(',', '.');
      if (Number(dados.valor) <= 0) return setErro('Informe um valor maior que zero.');
    }
    enviando.current = true;
    setSalvando(true);
    setErro('');
    try {
      const r = await sheetsAdicionar(planilha.id, { ...dados, versao });
      if (r.error) return setErro(r.error);
      onSalvo({ ...r, dados, mensagem: r.soPlanilha ? 'Conta salva só na planilha porque ' + motivo + '.' : 'Conta adicionada na planilha' });
    } catch (e) {
      setErro(e.message);
    } finally {
      enviando.current = false;
      setSalvando(false);
    }
  }

  return (
    <fieldset disabled={salvando} className="flex min-w-0 flex-col gap-2">
      <div className="grade-form">
        {colunas.map(({ campo, nome, col }) => (
          <label key={col} className="field min-w-0">
            <span>{nome}</span>
            {campo === 'status' ? (
              <select value={f.status} onChange={mudar(campo)}>
                <option value="pendente">Aberto</option>
                <option value="pago">Pago</option>
              </select>
            ) : (
              <input type={campo === 'data' ? 'date' : 'text'} ref={campo === 'data' ? dataInput : null}
                inputMode={campo === 'valor' ? 'decimal' : undefined} value={f[campo] || ''} onChange={mudar(campo)} />
            )}
          </label>
        ))}
      </div>
      {!colunas.length && <p>Sem campos editáveis em {planilha.nome}.</p>}
      {!!ausentes.length && <p>Dados que não serão salvos em {planilha.nome}: {ausentes.map((k) => nomes[k]).join(', ')}.</p>}
      {!!extras.length && <p>Só na planilha: {extras.map((c) => c.nome).join(', ')}. Campos não reconhecidos são salvos como texto. Para o app ler campos reconhecidos, mova-os para A até H.</p>}
      {motivo && <p role="status">Esta conta ficará só na planilha porque {motivo}.</p>}
      {!motivo && !info.temSituacao && <p>Sem coluna Situação, a conta entra como paga.</p>}
      {bloqueio && <p role="alert">Use uma coluna Situação sem fórmula de A até H em {planilha.nome}.</p>}
      {falha}
      {(erro || bloqueio) && <button type="button" onClick={() => consultar({})}>Recarregar colunas</button>}
      <button type="button" className={buttonVariants()} onClick={salvar} disabled={salvando || bloqueio || !colunas.length}>
        <Check size={15} /> Adicionar na planilha
      </button>
    </fieldset>
  );
}
