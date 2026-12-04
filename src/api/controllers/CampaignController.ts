import { Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { Errors } from '../errors/AppError';
import { NotificationService } from '../services/NotificationService';
import { buildCampaignReportPdf, CampaignReportData } from '../../utils/campaignReportPdf';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATUSES=new Set(['PLANNED','IN_PROGRESS','COMPLETED','CANCELLED']);

export class CampaignController {
  private notifications:NotificationService;
  constructor(private readonly db:Pool){this.notifications=new NotificationService(db);}

  private async loadReport(campaignId:string):Promise<CampaignReportData|null>{
    const {rows}=await this.db.query(
      `SELECT c.id,c.title,c.status,c.start_date,c.end_date,c.planned_budget_ht,c.billed_budget_ht,
              qr.reference,a.company_name,COALESCE((SELECT value #>> '{}' FROM setting WHERE key='currency'),'XAF') AS currency
       FROM campaign c JOIN quote_request qr ON qr.id=c.quote_request_id
       JOIN advertiser a ON a.id=c.advertiser_id WHERE c.id=$1`,[campaignId]
    );
    if(!rows[0])return null;
    const {rows:placements}=await this.db.query(
      `SELECT label,channel,daypart,planned_insertions,actual_insertions,estimated_grp,actual_grp,
              estimated_reach_pct,actual_reach_pct,target_audience,reached_audience
       FROM campaign_placement WHERE campaign_id=$1 ORDER BY label,channel,daypart`,[campaignId]
    );
    const sum=(key:string)=>placements.reduce((total,row)=>total+Number(row[key]??0),0);
    const weighted=(key:string,weight:string)=>{const total=placements.reduce((n,r)=>n+Number(r[weight]??0),0);return total>0?placements.reduce((n,r)=>n+Number(r[key]??0)*Number(r[weight]??0),0)/total:null;};
    return {
      reference:String(rows[0].reference),title:String(rows[0].title),advertiser:String(rows[0].company_name),
      status:String(rows[0].status),startDate:rows[0].start_date?String(rows[0].start_date).slice(0,10):null,
      endDate:rows[0].end_date?String(rows[0].end_date).slice(0,10):null,currency:String(rows[0].currency),
      plannedBudgetHT:Number(rows[0].planned_budget_ht),billedBudgetHT:Number(rows[0].billed_budget_ht),
      plannedInsertions:sum('planned_insertions'),actualInsertions:sum('actual_insertions'),
      estimatedGrp:weighted('estimated_grp','planned_insertions'),actualGrp:weighted('actual_grp','actual_insertions'),
      estimatedReachPct:weighted('estimated_reach_pct','planned_insertions'),actualReachPct:weighted('actual_reach_pct','actual_insertions'),
      targetAudience:sum('target_audience')||null,reachedAudience:sum('reached_audience')||null,
      placements:placements.map(row=>({label:String(row.label),channel:String(row.channel),daypart:String(row.daypart),
        planned:Number(row.planned_insertions),actual:Number(row.actual_insertions),
        grp:row.actual_grp===null?null:Number(row.actual_grp),
        reach:row.actual_reach_pct===null?null:Number(row.actual_reach_pct)}))
    };
  }

  list=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const ownerFilter=req.user!.role==='COMMERCIAL'?'AND (qr.assigned_to=$1 OR qr.assigned_to IS NULL)':'';
      const params=req.user!.role==='COMMERCIAL'?[req.user!.id]:[];
      const {rows}=await this.db.query(
        `SELECT c.id,c.title,c.status,c.start_date,c.end_date,c.planned_budget_ht,c.billed_budget_ht,
                qr.reference,a.company_name,ct.email,qr.assigned_to,u.name AS commercial_name,
                COALESCE(SUM(cp.planned_insertions),0)::int AS planned_insertions,
                COALESCE(SUM(cp.actual_insertions),0)::int AS actual_insertions,
                COUNT(cp.id)::int AS placements_count
         FROM campaign c JOIN quote_request qr ON qr.id=c.quote_request_id
         JOIN advertiser a ON a.id=c.advertiser_id JOIN contact ct ON ct.id=qr.contact_id
         LEFT JOIN "user" u ON u.id=qr.assigned_to
         LEFT JOIN campaign_placement cp ON cp.campaign_id=c.id
         WHERE 1=1 ${ownerFilter}
         GROUP BY c.id,qr.reference,a.company_name,ct.email,qr.assigned_to,u.name
         ORDER BY c.start_date DESC NULLS LAST,c.created_at DESC LIMIT 300`,params
      );
      res.json({success:true,data:rows.map(row=>({
        id:String(row.id),title:String(row.title),status:String(row.status),reference:String(row.reference),
        advertiser:String(row.company_name),contactEmail:String(row.email),commercialName:row.commercial_name,
        assignedTo:row.assigned_to?String(row.assigned_to):null,startDate:row.start_date?String(row.start_date).slice(0,10):null,
        endDate:row.end_date?String(row.end_date).slice(0,10):null,plannedBudgetHT:Number(row.planned_budget_ht),
        billedBudgetHT:Number(row.billed_budget_ht),plannedInsertions:Number(row.planned_insertions),
        actualInsertions:Number(row.actual_insertions),placementsCount:Number(row.placements_count)
      }))});
    }catch(error){next(error);}
  };

  detail=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      if(!UUID.test(req.params.id))return next(Errors.validation({field:'id'}));
      const {rows}=await this.db.query(
        `SELECT c.*,qr.reference,qr.assigned_to,a.company_name
         FROM campaign c JOIN quote_request qr ON qr.id=c.quote_request_id
         JOIN advertiser a ON a.id=c.advertiser_id WHERE c.id=$1`,[req.params.id]);
      if(!rows[0])return next(Errors.notFound('campaign',req.params.id));
      if(req.user!.role==='COMMERCIAL'&&rows[0].assigned_to&&String(rows[0].assigned_to)!==req.user!.id)
        return next(Errors.forbidden('accès à une campagne attribuée à un autre commercial'));
      const {rows:placements}=await this.db.query(
        `SELECT id,label,channel,daypart,planned_insertions,actual_insertions,estimated_grp,actual_grp,
                estimated_reach_pct,actual_reach_pct,target_audience,reached_audience,
                scheduled_start,scheduled_end,notes
         FROM campaign_placement WHERE campaign_id=$1 ORDER BY label`,[req.params.id]);
      res.json({success:true,data:{...rows[0],id:String(rows[0].id),placements}});
    }catch(error){next(error);}
  };

  update=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    const client=await this.db.connect();
    try{
      const id=req.params.id;
      if(!UUID.test(id))return next(Errors.validation({field:'id'}));
      const status=req.body?.status;
      const billed=req.body?.billedBudgetHT;
      const placements=req.body?.placements;
      if(status!==undefined&&!STATUSES.has(status))return next(Errors.validation({field:'status'}));
      if(billed!==undefined&&(typeof billed!=='number'||!Number.isFinite(billed)||billed<0||billed>1_000_000_000_000))
        return next(Errors.validation({field:'billedBudgetHT'}));
      if(placements!==undefined&&(!Array.isArray(placements)||placements.length>100))
        return next(Errors.validation({field:'placements'}));
      await client.query('BEGIN');
      const found=await client.query(
        `SELECT c.status,qr.assigned_to,c.title,c.quote_request_id,ct.email
         FROM campaign c JOIN quote_request qr ON qr.id=c.quote_request_id
         JOIN contact ct ON ct.id=qr.contact_id WHERE c.id=$1 FOR UPDATE OF c`,[id]);
      if(!found.rows[0]){await client.query('ROLLBACK');return next(Errors.notFound('campaign',id));}
      if(req.user!.role==='COMMERCIAL'&&found.rows[0].assigned_to&&String(found.rows[0].assigned_to)!==req.user!.id){
        await client.query('ROLLBACK');return next(Errors.forbidden('accès à une campagne attribuée à un autre commercial'));
      }
      const finalStatus=status??found.rows[0].status;
      await client.query(
        `UPDATE campaign SET status=$2,billed_budget_ht=COALESCE($3,billed_budget_ht),
          completed_at=CASE WHEN $2='COMPLETED' THEN COALESCE(completed_at,NOW()) ELSE NULL END,
          updated_at=NOW() WHERE id=$1`,[id,finalStatus,billed??null]);
      if(Array.isArray(placements)){
        for(const p of placements){
          if(!p||!UUID.test(String(p.id))||
            !Number.isInteger(p.actualInsertions)||p.actualInsertions<0||
            (p.actualGrp!==null&&p.actualGrp!==undefined&&(typeof p.actualGrp!=='number'||p.actualGrp<0))||
            (p.actualReachPct!==null&&p.actualReachPct!==undefined&&(typeof p.actualReachPct!=='number'||p.actualReachPct<0||p.actualReachPct>100))||
            (p.targetAudience!==null&&p.targetAudience!==undefined&&(!Number.isInteger(p.targetAudience)||p.targetAudience<0))||
            (p.reachedAudience!==null&&p.reachedAudience!==undefined&&(!Number.isInteger(p.reachedAudience)||p.reachedAudience<0)))
            throw new Error('Une mesure de diffusion contient une valeur invalide.');
          const update=await client.query(
            `UPDATE campaign_placement SET actual_insertions=$3,actual_grp=$4,actual_reach_pct=$5,
              target_audience=$6,reached_audience=$7,notes=$8,updated_at=NOW()
             WHERE id=$1 AND campaign_id=$2`,
            [p.id,id,p.actualInsertions,p.actualGrp??null,p.actualReachPct??null,
             p.targetAudience??null,p.reachedAudience??null,typeof p.notes==='string'?p.notes.slice(0,2000):null]);
          if(!update.rowCount)throw new Error('Une ligne de diffusion est introuvable pour cette campagne.');
        }
      }
      await client.query('COMMIT');
      if(finalStatus==='COMPLETED'&&found.rows[0].status!=='COMPLETED'){
        try {
          await this.notifications.notifyActiveCommercialTeam('CAMPAIGN_COMPLETED','Campagne terminée',
            `La campagne ${found.rows[0].title} est marquée comme terminée.`,`campaign-complete:${id}`);
          await this.notifications.enqueueEmail(String(found.rows[0].email),'CAMPAIGN_COMPLETED',
            'Votre campagne publicitaire est terminée',`La campagne ${found.rows[0].title} est terminée. Votre rapport de performance est disponible dans votre espace client.`,
            `campaign-complete-client:${id}`);
        } catch (notificationError) {
          console.error('[CAMPAIGN_COMPLETION_NOTIFICATION_FAILED]', notificationError);
        }
      }
      res.json({success:true,data:{id,status:finalStatus}});
    }catch(error){await client.query('ROLLBACK').catch(()=>undefined);next(error);}
    finally{client.release();}
  };

  reportPdf=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      if(!UUID.test(req.params.id))return next(Errors.validation({field:'id'}));
      const access=await this.db.query(
        `SELECT qr.assigned_to FROM campaign c JOIN quote_request qr ON qr.id=c.quote_request_id WHERE c.id=$1`,
        [req.params.id]
      );
      if(!access.rows[0])return next(Errors.notFound('campaign',req.params.id));
      if(req.user?.role==='COMMERCIAL'&&access.rows[0].assigned_to&&String(access.rows[0].assigned_to)!==req.user.id)
        return next(Errors.forbidden('Cette campagne ne vous est pas attribuée.'));
      const data=await this.loadReport(req.params.id);
      if(!data)return next(Errors.notFound('campaign',req.params.id));
      const pdf=buildCampaignReportPdf(data);
      res.setHeader('Content-Type','application/pdf');
      res.setHeader('Content-Length',String(pdf.buffer.length));
      res.setHeader('Content-Disposition',`attachment; filename="rapport-${data.reference}.pdf"`);
      res.send(pdf.buffer);
    }catch(error){next(error);}
  };
}
