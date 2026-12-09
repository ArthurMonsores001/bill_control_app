import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { parseValorParaFloat } from '../services/groqClient.js';
import { sheetsAdicionar } from '../services/api.js';
import { buttonVariants } from '@/components/ui/button';
import { todayIso } from '../utils/formatters.js';

// Cria uma conta direto na planilha. O servidor escolhe a linha pela data de
// vencimento; aqui so coleta e valida o que o usuario digitou (ou a IA leu).
export default function FormNovaConta({ inicial = {}, planilhas, planilhaId, onSalvo, onDescartar }) {
  const [f, setF] = useState({
    planilha: planilhaId || planilhas?.[0]?.id || '',
    data: inicial.data || todayIso(),
    beneficiario: inicial.beneficiario || '',
    valor: inicial.valor != null ? String(inicial.valor).replace('.', ',') : '',
    parcela: '',
    descricao: inicial.descricao || '',
    status: inicial.status === 'pago' ? 'pago' : 'pendente'
  });
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  const mudar = (campo) => (e) => setF((prev) => ({ ...prev, [campo]: e.target.value }));

  const salvar = async () => {
    const valor = parseValorParaFloat(f.valor);
    if (!f.planilha) return setErro('Nenhuma planilha ligada. Ligue uma em Contas > Pendências.');
    if (!f.beneficiario.trim()) return setErro('Informe a loja.');
    if (isNaN(valor) || valor <= 0) return setErro('Informe um valor maior que zero.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.data)) return setErro('Informe um vencimento válido.');

    setErro('');
    setSalvando(true);
    try {
      const r = await sheetsAdicionar(f.planilha, {
        data: f.data,
        beneficiario: f.beneficiario.trim(),
        valor: Math.round(valor * 100) / 100,
        parcela: f.parcela.trim(),
        descricao: f.descricao.trim(),
        status: f.status
      });
      // jsonOuErro nao lanca em 409 (a tela de sync usa esse status): trata aqui
      if (r.status === 409) return setErro(r.error);
      onSalvo(r);
    } catch (e) {
      setErro(e.message);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="revisao">
      <div className="grade-form">
        <label className="field">
          <span>Vencimento</span>
          <input type="date" value={f.data} onChange={mudar('data')} />
        </label>
        <label className="field">
          <span>Loja</span>
          <input type="text" value={f.beneficiario} onChange={mudar('beneficiario')} placeholder="Ex.: Autopeças Silva" />
        </label>
        <label className="field">
          <span>Valor (R$)</span>
          <input type="text" inputMode="decimal" className="mono" value={f.valor} onChange={mudar('valor')} placeholder="0,00" />
        </label>
        <label className="field">
          <span>Parcela (opcional)</span>
          <input type="text" value={f.parcela} onChange={mudar('parcela')} placeholder="Ex.: 1/3" />
        </label>
        <label className="field">
          <span>Situação</span>
          <select value={f.status} onChange={mudar('status')}>
            <option value="pendente">Aberto</option>
            <option value="pago">Pago</option>
          </select>
        </label>
        {planilhas?.length > 1 && (
          <label className="field">
            <span>Planilha</span>
            <select value={f.planilha} onChange={mudar('planilha')}>
              {planilhas.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
            </select>
          </label>
        )}
        <label className="field field-cheio">
          <span>Observação (opcional)</span>
          <input type="text" value={f.descricao} onChange={mudar('descricao')} placeholder="Ex.: Boleto peça do motor" />
        </label>
      </div>
      {erro ? <div className="erro-form">{erro}</div> : null}
      <div className="acoes-revisao">
        <button type="button" className={buttonVariants()} onClick={salvar} disabled={salvando}>
          <Check size={15} /> Adicionar na planilha
        </button>
        <button type="button" className={buttonVariants({ variant: 'outline' })} onClick={onDescartar} disabled={salvando}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
