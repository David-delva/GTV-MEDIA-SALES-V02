import React, { useCallback, useEffect, useState } from 'react';
import { AppShell } from '../components/ui/AppShell';
import { billingApi, downloadProtectedPdf, type EligibleQuoteDto, type InvoiceDto } from '../services/api';
import { downloadXlsx, printTableAsPdf } from '../../utils/exports';

const METHODS = [
  {value:'BANK_TRANSFER',label:'Virement bancaire'},
  {value:'CASH',label:'Espèces'},
  {value:'MOBILE_MONEY',label:'Mobile Money'},
  {value:'CHECK',label:'Chèque'},
  {value:'OTHER',label:'Autre'},
];

export function BillingPage(){
  const [invoices,setInvoices]=useState<InvoiceDto[]>([]);
  const [quotes,setQuotes]=useState<EligibleQuoteDto[]>([]);
  const [quoteId,setQuoteId]=useState('');
  const [dueDate,setDueDate]=useState('');
  const [paymentInvoice,setPaymentInvoice]=useState<InvoiceDto|null>(null);
  const [amount,setAmount]=useState('');
  const [method,setMethod]=useState('BANK_TRANSFER');
  const [reference,setReference]=useState('');
  const [notes,setNotes]=useState('');
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const [notice,setNotice]=useState<string|null>(null);

  const load=useCallback(async()=>{
    setLoading(true);
    try{
      const [invoiceResult,quoteResult]=await Promise.all([billingApi.invoices(),billingApi.eligibleQuotes()]);
      setInvoices(invoiceResult.data);setQuotes(quoteResult.data);setError(null);
    }catch(e){setError(e instanceof Error?e.message:'Impossible de charger les factures.');}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{void load();},[load]);

  const createInvoice=async(event:React.FormEvent)=>{
    event.preventDefault();if(!quoteId)return;
    setSaving(true);setError(null);setNotice(null);
    try{
      const response=await billingApi.createInvoice(quoteId,dueDate||null);
      setNotice(`Facture ${response.data.invoice_number} créée en brouillon.`);
      setQuoteId('');setDueDate('');await load();
    }catch(e){setError(e instanceof Error?e.message:'Création de facture impossible.');}
    finally{setSaving(false);}
  };

  const issueInvoice=async(invoice:InvoiceDto)=>{
    setSaving(true);setError(null);setNotice(null);
    try{await billingApi.issue(invoice.id);setNotice(`La facture ${invoice.invoice_number} a été émise. Un avis e-mail a été mis en file d’envoi.`);await load();}
    catch(e){setError(e instanceof Error?e.message:'Émission de facture impossible.');}
    finally{setSaving(false);}
  };

  const downloadInvoice=async(invoice:InvoiceDto)=>{
    setError(null);
    try{await downloadProtectedPdf(`/billing/invoices/${encodeURIComponent(invoice.id)}/pdf`,`${invoice.invoice_number}.pdf`);}
    catch(e){setError(e instanceof Error?e.message:'Téléchargement de la facture impossible.');}
  };

  const openPayment=(invoice:InvoiceDto)=>{
    setPaymentInvoice(invoice);setAmount(String(invoice.balance));setMethod('BANK_TRANSFER');setReference('');setNotes('');
  };

  const submitPayment=async(event:React.FormEvent)=>{
    event.preventDefault();if(!paymentInvoice)return;
    setSaving(true);setError(null);setNotice(null);
    try{
      await billingApi.addPayment(paymentInvoice.id,{amount:Number(amount),method,reference:reference.trim()||null,notes:notes.trim()||null});
      setNotice('Paiement enregistré. Le solde de la facture a été recalculé.');
      setPaymentInvoice(null);await load();
    }catch(e){setError(e instanceof Error?e.message:'Enregistrement du paiement impossible.');}
    finally{setSaving(false);}
  };

  const totalDue=invoices.reduce((sum,item)=>sum+Math.max(0,item.balance),0);
  const paidTotal=invoices.reduce((sum,item)=>sum+item.paid_amount,0);
  const exportInvoices=(format:'xlsx'|'pdf')=>{
    const headers=['Facture','Client','Devis','Montant TTC','Payé','Avoirs','Solde','Statut'];
    const rows=invoices.map((i)=>[i.invoice_number,i.company_name,i.quote_number,i.amount_ttc,i.paid_amount,i.credited_amount,i.balance,i.status]);
    try {
      if(format==='xlsx')downloadXlsx('factures-gtv.xlsx','Factures',headers,rows);
      else printTableAsPdf('Registre des factures',headers,rows);
    } catch (exportError) {
      setError(exportError instanceof Error?exportError.message:'Export des factures impossible.');
    }
  };

  return(
    <AppShell eyebrow="Finance · Administration et commercial" title="Facturation et paiements">
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-5 lg:px-8">
        <div className="grid gap-3 sm:grid-cols-3">
          <Metric label="Factures" value={invoices.length}/>
          <Metric label="Paiements enregistrés" value={money(paidTotal)}/>
          <Metric label="Solde à recouvrer" value={money(totalDue)}/>
        </div>
        {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {notice&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

        <section className="surface-card p-5 sm:p-6">
          <h2 className="text-lg font-bold text-slate-900">Créer une facture</h2>
          <p className="mt-1 text-sm text-slate-500">Seuls les devis acceptés et non encore facturés sont proposés.</p>
          {quotes.length===0?<p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-500">Aucun devis accepté n’est actuellement disponible pour la facturation.</p>:(
            <form onSubmit={createInvoice} className="mt-4 grid gap-3 md:grid-cols-[1fr_220px_auto] md:items-end">
              <label className="text-xs font-semibold text-slate-600">Devis accepté
                <select required value={quoteId} onChange={e=>setQuoteId(e.target.value)} className="form-control mt-2">
                  <option value="">Sélectionner un devis</option>
                  {quotes.map(q=><option key={q.id} value={q.id}>{q.quote_number} · {q.company_name} · {money(q.total_ttc)}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-600">Échéance (facultatif)
                <input type="date" value={dueDate} onChange={e=>setDueDate(e.target.value)} className="form-control mt-2"/>
              </label>
              <button type="submit" disabled={!quoteId||saving} className="rounded-lg bg-[#0055B8] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{saving?'Création…':'Créer en brouillon'}</button>
            </form>
          )}
        </section>

        <section className="surface-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-4 sm:px-5"><div className="min-w-0"><h2 className="font-bold text-slate-900">Registre des factures</h2><p className="mt-1 text-xs text-slate-500">Factures, montants encaissés, avoirs émis et restes à payer.</p></div><div className="flex flex-wrap gap-2"><button type="button" disabled={!invoices.length} onClick={()=>exportInvoices('xlsx')} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8] disabled:opacity-40">Exporter Excel</button><button type="button" disabled={!invoices.length} onClick={()=>exportInvoices('pdf')} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8] disabled:opacity-40">Exporter PDF</button><button type="button" onClick={()=>void load()} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600">Actualiser</button></div></div>
          {loading?<p className="p-8 text-center text-sm text-slate-500">Chargement…</p>:invoices.length===0?<p className="p-8 text-center text-sm text-slate-500">Aucune facture enregistrée.</p>:(
            <div className="overflow-x-auto"><table className="w-full min-w-[980px] text-left text-sm">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-400"><tr><th className="px-5 py-3">Facture / client</th><th>Devis</th><th>Montant TTC</th><th>Payé</th><th>Avoirs</th><th>Solde</th><th>Échéance</th><th>Statut</th><th>Actions</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{invoices.map(invoice=>(
                <tr key={invoice.id}>
                  <td className="px-5 py-3"><strong className="block text-slate-800">{invoice.invoice_number}</strong><span className="text-xs text-slate-500">{invoice.company_name} · {invoice.email}</span></td>
                  <td>{invoice.quote_number}</td><td>{money(invoice.amount_ttc)}</td><td className="text-emerald-700">{money(invoice.paid_amount)}</td><td>{money(invoice.credited_amount)}</td><td className="font-bold">{money(invoice.balance)}</td>
                  <td className="text-xs text-slate-500">{invoice.due_date??'—'}</td><td><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold">{invoice.status}</span></td>
                  <td><div className="flex gap-2">{invoice.status==='DRAFT'&&<button type="button" disabled={saving} onClick={()=>void issueInvoice(invoice)} className="rounded-md border border-[#0055B8]/20 px-2.5 py-1.5 text-xs font-bold text-[#0055B8]">Émettre</button>}{invoice.status!=='DRAFT'&&invoice.status!=='CANCELLED'&&invoice.balance>0&&<button type="button" onClick={()=>openPayment(invoice)} className="rounded-md bg-[#009A44] px-2.5 py-1.5 text-xs font-bold text-white">Encaisser</button>}<button type="button" onClick={()=>void downloadInvoice(invoice)} className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-600">PDF</button></div></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </section>

        {paymentInvoice&&<div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 p-3 sm:items-center sm:p-4">
          <form onSubmit={submitPayment} className="max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:p-6">
            <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase text-[#009A44]">Encaissement</p><h2 className="mt-1 text-lg font-bold text-slate-900">{paymentInvoice.invoice_number}</h2><p className="mt-1 text-xs text-slate-500">Solde restant : {money(paymentInvoice.balance)}</p></div><button type="button" onClick={()=>setPaymentInvoice(null)} className="text-sm font-bold text-slate-400">Fermer</button></div>
            <div className="mt-5 space-y-3">
              <label className="block text-xs font-semibold text-slate-600">Montant reçu (XAF)<input required type="number" min="1" max={paymentInvoice.balance} step="0.01" value={amount} onChange={e=>setAmount(e.target.value)} className="form-control mt-2"/></label>
              <label className="block text-xs font-semibold text-slate-600">Mode de paiement<select value={method} onChange={e=>setMethod(e.target.value)} className="form-control mt-2">{METHODS.map(item=><option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
              <label className="block text-xs font-semibold text-slate-600">Référence de transaction (facultatif)<input value={reference} onChange={e=>setReference(e.target.value)} className="form-control mt-2" maxLength={120}/></label>
              <label className="block text-xs font-semibold text-slate-600">Note interne (facultatif)<textarea value={notes} onChange={e=>setNotes(e.target.value)} className="form-control mt-2" rows={2} maxLength={1000}/></label>
            </div>
            <button type="submit" disabled={saving||Number(amount)<=0||Number(amount)>paymentInvoice.balance} className="mt-5 w-full rounded-lg bg-[#009A44] px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{saving?'Enregistrement…':'Confirmer le paiement'}</button>
          </form>
        </div>}
      </main>
    </AppShell>
  );
}

function Metric({label,value}:{label:string;value:string|number}){return <div className="surface-card p-4"><p className="text-[10px] font-bold uppercase text-slate-400">{label}</p><p className="mt-2 break-words text-xl font-bold text-slate-900">{value}</p></div>;}
function money(value:number){return new Intl.NumberFormat('fr-FR',{maximumFractionDigits:0}).format(value)+' XAF';}
