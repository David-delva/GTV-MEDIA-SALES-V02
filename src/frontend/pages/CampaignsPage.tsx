import React, { useCallback, useEffect, useState } from 'react';
import { AppShell } from '../components/ui/AppShell';
import { campaignsApi, downloadProtectedPdf, type CampaignDto, type CampaignDetailDto, type CampaignPlacementDto } from '../services/api';

type PlacementEdit = {
  id:string; actualInsertions:number; actualGrp:number|null; actualReachPct:number|null;
  targetAudience:number|null; reachedAudience:number|null; notes:string|null;
};

export function CampaignsPage(){
  const [items,setItems]=useState<CampaignDto[]>([]);
  const [selectedId,setSelectedId]=useState('');
  const [detail,setDetail]=useState<CampaignDetailDto|null>(null);
  const [placements,setPlacements]=useState<PlacementEdit[]>([]);
  const [status,setStatus]=useState<CampaignDto['status']>('PLANNED');
  const [billed,setBilled]=useState('0');
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const [notice,setNotice]=useState<string|null>(null);

  const loadList=useCallback(async()=>{
    setLoading(true);
    try{
      const response=await campaignsApi.list();
      setItems(response.data);
      setError(null);
      if(!selectedId&&response.data[0])setSelectedId(response.data[0].id);
    }catch(e){setError(e instanceof Error?e.message:'Impossible de charger les campagnes.');}
    finally{setLoading(false);}
  },[selectedId]);

  const loadDetail=useCallback(async(id:string)=>{
    if(!id)return;
    try{
      const response=await campaignsApi.detail(id);
      setDetail(response.data);
      setStatus(response.data.status);
      setBilled(String(response.data.billed_budget_ht??0));
      setPlacements((response.data.placements??[]).map((p:CampaignPlacementDto)=>({
        id:p.id,actualInsertions:Number(p.actual_insertions??0),actualGrp:p.actual_grp===null?null:Number(p.actual_grp),
        actualReachPct:p.actual_reach_pct===null?null:Number(p.actual_reach_pct),
        targetAudience:p.target_audience===null?null:Number(p.target_audience),
        reachedAudience:p.reached_audience===null?null:Number(p.reached_audience),notes:p.notes,
      })));
    }catch(e){setError(e instanceof Error?e.message:'Impossible de charger la campagne.');}
  },[]);

  useEffect(()=>{void loadList();},[loadList]);
  useEffect(()=>{if(selectedId)void loadDetail(selectedId);},[selectedId,loadDetail]);

  const updatePlacement=(id:string,key:keyof PlacementEdit,value:unknown)=>{
    setPlacements(current=>current.map(p=>p.id===id?{...p,[key]:value}:p));
  };

  const save=async()=>{
    if(!detail)return;
    setSaving(true);setError(null);setNotice(null);
    try{
      await campaignsApi.update(detail.id,{
        status,billedBudgetHT:Number(billed),
        placements:placements.map(p=>({
          id:p.id,actualInsertions:Number(p.actualInsertions),actualGrp:p.actualGrp===null?null:Number(p.actualGrp),
          actualReachPct:p.actualReachPct===null?null:Number(p.actualReachPct),
          targetAudience:p.targetAudience===null?null:Number(p.targetAudience),
          reachedAudience:p.reachedAudience===null?null:Number(p.reachedAudience),notes:p.notes,
        })),
      });
      setNotice('Les résultats de diffusion ont été enregistrés.');
      await loadDetail(detail.id);await loadList();
    }catch(e){setError(e instanceof Error?e.message:'Enregistrement impossible.');}
    finally{setSaving(false);}
  };

  const download=async()=>{
    if(!detail)return;
    try{await downloadProtectedPdf(`/campaigns/${detail.id}/report.pdf`,`rapport-${detail.reference}.pdf`);}
    catch(e){setError(e instanceof Error?e.message:'Téléchargement du rapport impossible.');}
  };

  return(
    <AppShell eyebrow="Exploitation média · Commercial" title="Suivi des campagnes">
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-5 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-500">Saisissez les diffusions réellement effectuées et comparez-les au plan média accepté.</p>
          <button type="button" onClick={()=>void loadList()} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600">Actualiser</button>
        </div>
        {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {notice&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
        <section className="grid gap-4 lg:grid-cols-[330px_1fr]">
          <aside className="surface-card min-w-0 overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-4"><h2 className="font-bold text-slate-900">Portefeuille des campagnes</h2><p className="mt-1 text-xs text-slate-500">{items.length} campagne(s)</p></div>
            {loading?<p className="p-6 text-center text-sm text-slate-500">Chargement…</p>:items.length===0?<p className="p-6 text-sm text-slate-500">Aucune campagne créée. Une campagne est ouverte automatiquement après acceptation d’un devis.</p>:(
              <div className="max-h-[42vh] divide-y divide-slate-100 overflow-y-auto lg:max-h-[680px]">{items.map(item=>(
                <button key={item.id} type="button" onClick={()=>setSelectedId(item.id)} className={`block w-full px-4 py-4 text-left hover:bg-slate-50 ${selectedId===item.id?'bg-blue-50/70':''}`}>
                  <div className="flex items-center justify-between gap-2"><strong className="min-w-0 break-words text-sm text-slate-900">{item.title}</strong><span className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-[10px] font-bold">{item.status}</span></div>
                  <p className="mt-1 text-xs text-slate-500">{item.advertiser} · {item.reference}</p>
                  <p className="mt-2 text-[11px] text-slate-400">{item.actualInsertions}/{item.plannedInsertions} diffusion(s) · {money(item.billedBudgetHT)} facturé</p>
                </button>
              ))}</div>
            )}
          </aside>
          <section className="surface-card min-w-0 p-5 sm:p-6">
            {!detail?<div className="py-16 text-center text-sm text-slate-500">Sélectionnez une campagne pour consulter ses résultats.</div>:<>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0"><p className="break-words text-xs font-bold uppercase tracking-wide text-[#009A44]">{detail.reference} · {detail.company_name}</p><h2 className="mt-1 break-words text-xl font-bold text-slate-900">{detail.title}</h2><p className="mt-1 text-xs text-slate-500">Prévision HT : {money(Number(detail.planned_budget_ht))}</p></div>
                <button type="button" onClick={()=>void download()} className="rounded-lg border border-[#0055B8]/20 px-3 py-2 text-xs font-bold text-[#0055B8] hover:bg-blue-50">Télécharger le rapport PDF</button>
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-3">
                <Summary label="Diffusions prévues" value={placements.reduce((n,p)=>n+Number(detail.placements.find(x=>x.id===p.id)?.planned_insertions??0),0)} />
                <Summary label="Diffusions réalisées" value={placements.reduce((n,p)=>n+p.actualInsertions,0)} />
                <Summary label="Taux de réalisation" value={`${percent(placements.reduce((n,p)=>n+p.actualInsertions,0),placements.reduce((n,p)=>n+Number(detail.placements.find(x=>x.id===p.id)?.planned_insertions??0),0))} %`} />
              </div>
              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                <label className="text-xs font-semibold text-slate-600">Statut de la campagne
                  <select value={status} onChange={e=>setStatus(e.target.value as CampaignDto['status'])} className="form-control mt-2">
                    <option value="PLANNED">Planifiée</option><option value="IN_PROGRESS">En cours</option><option value="COMPLETED">Terminée</option><option value="CANCELLED">Annulée</option>
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-600">Budget facturé HT (XAF)
                  <input type="number" min="0" value={billed} onChange={e=>setBilled(e.target.value)} className="form-control mt-2" />
                </label>
              </div>
              <div className="mt-6 space-y-4">
                <h3 className="font-bold text-slate-900">Résultats par prestation</h3>
                {placements.map((placement,index)=>{
                  const source=detail.placements.find(x=>x.id===placement.id);
                  return <article key={placement.id} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-wrap justify-between gap-2"><div><strong className="text-sm text-slate-800">{source?.label??'Prestation'}</strong><p className="mt-1 text-xs text-slate-500">{source?.channel} · {source?.daypart} · prévu : {source?.planned_insertions}</p></div><span className="text-xs text-slate-400">Ligne {index+1}</span></div>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      <Field label="Insertions réalisées" type="number" value={placement.actualInsertions} onChange={v=>updatePlacement(placement.id,'actualInsertions',Number(v))}/>
                      <Field label="GRP réel" type="number" step="0.001" value={placement.actualGrp??''} onChange={v=>updatePlacement(placement.id,'actualGrp',v===''?null:Number(v))}/>
                      <Field label="Couverture réelle (%)" type="number" step="0.001" value={placement.actualReachPct??''} onChange={v=>updatePlacement(placement.id,'actualReachPct',v===''?null:Number(v))}/>
                      <Field label="Audience cible (personnes)" type="number" value={placement.targetAudience??''} onChange={v=>updatePlacement(placement.id,'targetAudience',v===''?null:Number(v))}/>
                      <Field label="Audience obtenue (personnes)" type="number" value={placement.reachedAudience??''} onChange={v=>updatePlacement(placement.id,'reachedAudience',v===''?null:Number(v))}/>
                      <Field label="Commentaire / preuve interne" value={placement.notes??''} onChange={v=>updatePlacement(placement.id,'notes',v||null)}/>
                    </div>
                  </article>;
                })}
              </div>
              <div className="mt-6 flex justify-end"><button type="button" onClick={()=>void save()} disabled={saving} className="rounded-lg bg-[#0055B8] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{saving?'Enregistrement…':'Enregistrer les résultats'}</button></div>
              <p className="mt-3 text-xs leading-5 text-slate-400">Les valeurs réelles sont saisies par les équipes GTV. Le rapport distingue les mesures prévues des résultats constatés ; il ne déduit pas une audience réelle à partir du scoring prévisionnel.</p>
            </>}
          </section>
        </section>
      </main>
    </AppShell>
  );
}

function Field({label,value,onChange,type='number',step}:{label:string;value:string|number;onChange:(value:string)=>void;type?:string;step?:string}){
  return <label className="block text-xs font-semibold text-slate-600">{label}<input type={type} step={step} min={type==='number'?0:undefined} value={value} onChange={e=>onChange(e.target.value)} className="form-control mt-2"/></label>;
}
function Summary({label,value}:{label:string;value:string|number}){return <div className="rounded-xl bg-slate-50 p-4"><p className="text-[10px] font-bold uppercase text-slate-400">{label}</p><p className="mt-1 text-xl font-bold text-slate-900">{value}</p></div>;}
function percent(actual:number,planned:number){return planned>0?(actual/planned*100).toFixed(1):'0.0';}
function money(value:number){return new Intl.NumberFormat('fr-FR',{maximumFractionDigits:0}).format(value)+' XAF';}
