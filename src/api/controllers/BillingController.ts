import { Request,Response,NextFunction } from 'express';
import { Pool } from 'pg';
import { Errors } from '../errors/AppError';
import { NotificationService } from '../services/NotificationService';
import { SalesDocumentRepository } from '../repositories/SalesDocumentRepository';
import { buildSalesDocumentPdf } from '../../utils/salesDocumentPdf';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const METHODS=new Set(['BANK_TRANSFER','CASH','MOBILE_MONEY','CHECK','OTHER']);

export class BillingController {
  private readonly notifications:NotificationService;
  private readonly documents:SalesDocumentRepository;
  constructor(private readonly db:Pool){
    this.notifications=new NotificationService(db);
    this.documents=new SalesDocumentRepository(db);
  }

  list=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const ownerId=req.user!.role==='COMMERCIAL'?req.user!.id:null;
      const {rows}=await this.db.query(
        `SELECT i.id,i.invoice_number,i.status,i.amount_ht,i.tva_rate,i.amount_tva,
                i.css_rate,i.amount_css,i.amount_ttc,i.issued_at,i.due_date,
                a.company_name,c.email,q.quote_number,
                COALESCE((SELECT SUM(p.amount) FROM invoice_payment p WHERE p.invoice_id=i.id),0) AS paid_amount,
                COALESCE((SELECT SUM(n.amount_ttc) FROM sales_credit_note n
                  WHERE n.invoice_id=i.id AND n.status='ISSUED'),0) AS credited_amount,
                COALESCE((SELECT json_agg(json_build_object('id',p.id,'amount',p.amount,'method',p.method,
                  'reference',p.reference,'paidAt',p.paid_at) ORDER BY p.paid_at DESC)
                  FROM invoice_payment p WHERE p.invoice_id=i.id),'[]'::json) AS payments
         FROM sales_invoice i JOIN advertiser a ON a.id=i.advertiser_id
         JOIN quote_request qr ON qr.id=i.quote_request_id JOIN contact c ON c.id=qr.contact_id
         JOIN quote q ON q.id=i.quote_id
         WHERE ($1::uuid IS NULL OR qr.assigned_to=$1 OR qr.assigned_to IS NULL)
         ORDER BY i.created_at DESC LIMIT 500`,[ownerId]);
      res.json({success:true,data:rows.map(row=>({...row,id:String(row.id),
        amount_ht:Number(row.amount_ht),tva_rate:Number(row.tva_rate),amount_tva:Number(row.amount_tva),
        css_rate:Number(row.css_rate),amount_css:Number(row.amount_css),amount_ttc:Number(row.amount_ttc),
      paid_amount:Number(row.paid_amount),credited_amount:Number(row.credited_amount),
      balance:row.status==='CANCELLED'?0:Math.max(0,Number(row.amount_ttc)-Number(row.paid_amount)-Number(row.credited_amount))}))});
    }catch(error){next(error);}
  };

  eligibleQuotes=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const ownerId=req.user!.role==='COMMERCIAL'?req.user!.id:null;
      const {rows}=await this.db.query(
        `SELECT q.id,q.quote_number,q.total_ht,q.total_ttc,q.currency,qr.reference,a.company_name
         FROM quote q JOIN quote_request qr ON qr.id=q.quote_request_id
         JOIN advertiser a ON a.id=qr.advertiser_id
         WHERE q.status='ACCEPTED'
           AND NOT EXISTS(SELECT 1 FROM sales_invoice i WHERE i.quote_id=q.id)
           AND ($1::uuid IS NULL OR qr.assigned_to=$1 OR qr.assigned_to IS NULL)
         ORDER BY q.client_decision_at DESC NULLS LAST LIMIT 200`,[ownerId]);
      res.json({success:true,data:rows.map(row=>({...row,id:String(row.id),
        total_ht:Number(row.total_ht),total_ttc:Number(row.total_ttc)}))});
    }catch(error){next(error);}
  };

  create=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const quoteId=req.body?.quoteId,dueDate=req.body?.dueDate??null;
      if(typeof quoteId!=='string'||!UUID.test(quoteId)||
        (dueDate!==null&&(typeof dueDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(dueDate))))
        return next(Errors.validation({field:'quoteId/dueDate'}));
      const {rows}=await this.db.query(
        `SELECT q.id,q.status,q.total_ht,q.tva_rate,q.amount_tva,q.css_rate,q.amount_css,q.total_ttc,
                qr.id AS request_id,qr.advertiser_id,qr.assigned_to
         FROM quote q JOIN quote_request qr ON qr.id=q.quote_request_id WHERE q.id=$1`,[quoteId]);
      if(!rows[0])return next(Errors.notFound('quote',quoteId));
      if(req.user!.role==='COMMERCIAL'&&rows[0].assigned_to&&String(rows[0].assigned_to)!==req.user!.id)
        return next(Errors.forbidden('Ce devis ne vous est pas attribué.'));
      if(rows[0].status!=='ACCEPTED')
        return next(Errors.validation({field:'quote',message:'Seul un devis accepté peut être facturé.'}));
      const numberResult=await this.db.query("SELECT nextval('sales_invoice_number_seq') AS n");
      const invoiceNumber=`GTV-FAC-${new Date().getFullYear()}-${String(numberResult.rows[0].n).padStart(6,'0')}`;
      const {rows:created}=await this.db.query(
        `INSERT INTO sales_invoice(invoice_number,quote_id,quote_request_id,advertiser_id,
          amount_ht,tva_rate,amount_tva,css_rate,amount_css,amount_ttc,created_by,due_date)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT(quote_id) DO NOTHING
         RETURNING id,invoice_number,status`,
        [invoiceNumber,quoteId,rows[0].request_id,rows[0].advertiser_id,
          rows[0].total_ht,rows[0].tva_rate,rows[0].amount_tva,rows[0].css_rate,
          rows[0].amount_css,rows[0].total_ttc,req.user!.id,dueDate]);
      if(!created[0])return next(Errors.validation({field:'quote',message:'Une facture existe déjà pour ce devis.'}));
      res.status(201).json({success:true,data:{...created[0],id:String(created[0].id)}});
    }catch(error){next(error);}
  };

  downloadPdf=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      if(!UUID.test(req.params.id))return next(Errors.validation({field:'id'}));
      const ownerId=req.user!.role==='COMMERCIAL'?req.user!.id:null;
      const data=await this.documents.invoice(req.params.id,{ownerId});
      if(!data)return next(Errors.notFound('invoice',req.params.id));
      const pdf=buildSalesDocumentPdf(data);
      res.setHeader('Content-Type','application/pdf');
      res.setHeader('Content-Length',String(pdf.length));
      res.setHeader('Content-Disposition',`attachment; filename="${data.number.replace(/[^A-Za-z0-9_-]/g,'_')}.pdf"`);
      res.send(pdf);
    }catch(error){next(error);}
  };

  issue=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      if(!UUID.test(req.params.id))return next(Errors.validation({field:'id'}));
      const access=await this.db.query(
        `SELECT qr.assigned_to FROM sales_invoice i JOIN quote_request qr ON qr.id=i.quote_request_id WHERE i.id=$1`,
        [req.params.id]);
      if(!access.rows[0])return next(Errors.notFound('invoice',req.params.id));
      if(req.user!.role==='COMMERCIAL'&&access.rows[0].assigned_to&&String(access.rows[0].assigned_to)!==req.user!.id)
        return next(Errors.forbidden('Cette facture ne vous est pas attribuée.'));
      const {rows}=await this.db.query(
        `UPDATE sales_invoice SET status='ISSUED',issued_at=COALESCE(issued_at,NOW())
         WHERE id=$1 AND status='DRAFT' RETURNING id,invoice_number,amount_ttc,due_date`,
        [req.params.id]);
      if(!rows[0])return next(Errors.validation({field:'invoice',message:'Facture introuvable ou déjà émise.'}));
      try {
        const detail=await this.db.query(
          `SELECT c.email,qr.assigned_to,u.email AS owner_email
           FROM sales_invoice i JOIN quote_request qr ON qr.id=i.quote_request_id
           JOIN contact c ON c.id=qr.contact_id LEFT JOIN "user" u ON u.id=qr.assigned_to WHERE i.id=$1`,
          [req.params.id]);
        if(detail.rows[0]) {
          await this.notifications.enqueueEmail(String(detail.rows[0].email),'INVOICE_ISSUED',
            `Votre facture ${rows[0].invoice_number}`,
            `Votre facture ${rows[0].invoice_number} d'un montant de ${rows[0].amount_ttc} XAF est disponible dans votre espace annonceur.`,
            `invoice-issued-client:${req.params.id}`);
          if(detail.rows[0].assigned_to)await this.notifications.notifyUser(String(detail.rows[0].assigned_to),
            'INVOICE_ISSUED','Facture émise',`La facture ${rows[0].invoice_number} a été émise.`,
            detail.rows[0].owner_email,`invoice-issued:${req.params.id}`);
        }
      } catch (notificationError) {
        console.error('[INVOICE_ISSUED_NOTIFICATION_FAILED]', notificationError);
      }
      res.json({success:true,data:rows[0]});
    }catch(error){next(error);}
  };

  addPayment=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    const client=await this.db.connect();
    let transactionStarted=false;
    try{
      const id=req.params.id,amount=req.body?.amount,method=req.body?.method;
      const reference=typeof req.body?.reference==='string'?req.body.reference.trim().slice(0,120):null;
      const notes=typeof req.body?.notes==='string'?req.body.notes.trim().slice(0,1000):null;
      if(!UUID.test(id)||typeof amount!=='number'||!Number.isFinite(amount)||amount<=0||
        amount>1_000_000_000_000||!METHODS.has(method))
        return next(Errors.validation({field:'payment'}));
      await client.query('BEGIN');transactionStarted=true;
      const {rows}=await client.query(
        `SELECT i.id,i.invoice_number,i.amount_ttc,i.status,qr.assigned_to,
                COALESCE((SELECT SUM(n.amount_ttc) FROM sales_credit_note n
                  WHERE n.invoice_id=i.id AND n.status='ISSUED'),0) AS credited_amount
         FROM sales_invoice i JOIN quote_request qr ON qr.id=i.quote_request_id
         WHERE i.id=$1 FOR UPDATE OF i`,[id]);
      if(!rows[0]){await client.query('ROLLBACK');transactionStarted=false;return next(Errors.notFound('invoice',id));}
      if(req.user!.role==='COMMERCIAL'&&rows[0].assigned_to&&String(rows[0].assigned_to)!==req.user!.id){
        await client.query('ROLLBACK');transactionStarted=false;
        return next(Errors.forbidden('Cette facture ne vous est pas attribuée.'));
      }
      if(rows[0].status==='DRAFT'||rows[0].status==='CANCELLED'){
        await client.query('ROLLBACK');transactionStarted=false;
        return next(Errors.validation({field:'invoice',message:'Cette facture ne peut pas recevoir de paiement.'}));
      }
      const paid=await client.query('SELECT COALESCE(SUM(amount),0) AS total FROM invoice_payment WHERE invoice_id=$1',[id]);
      const nextTotal=Number(paid.rows[0].total)+amount;
      const netAmount = Number(rows[0].amount_ttc)-Number(rows[0].credited_amount);
      if(nextTotal>netAmount+0.01){
        await client.query('ROLLBACK');transactionStarted=false;
        return next(Errors.validation({field:'amount',message:'Le paiement dépasse le solde restant.'}));
      }
      const {rows:payment}=await client.query(
        `INSERT INTO invoice_payment(invoice_id,amount,method,reference,received_by,notes)
         VALUES($1,$2,$3,$4,$5,$6) RETURNING id,amount,method,reference,paid_at`,
        [id,amount,method,reference,req.user!.id,notes]);
      const status=nextTotal>=netAmount-0.01?'PAID':'PARTIAL';
      await client.query('UPDATE sales_invoice SET status=$2 WHERE id=$1',[id,status]);
      await client.query('COMMIT');transactionStarted=false;
      try {
        const detail=await this.db.query(
          `SELECT c.email,qr.assigned_to,u.email AS owner_email
           FROM sales_invoice i JOIN quote_request qr ON qr.id=i.quote_request_id
           JOIN contact c ON c.id=qr.contact_id LEFT JOIN "user" u ON u.id=qr.assigned_to WHERE i.id=$1`,[id]);
        if(detail.rows[0]) {
          await this.notifications.enqueueEmail(String(detail.rows[0].email),'PAYMENT_RECEIVED','Paiement enregistré',
            `Un paiement de ${amount} XAF a été enregistré pour la facture ${rows[0].invoice_number}. Solde restant : ${Math.max(0,netAmount-nextTotal)} XAF.`,
            `payment-client:${payment[0].id}`);
          if(detail.rows[0].assigned_to)await this.notifications.notifyUser(String(detail.rows[0].assigned_to),
            'PAYMENT_RECEIVED','Paiement reçu',`Un paiement a été enregistré pour la facture ${rows[0].invoice_number}.`,
            detail.rows[0].owner_email,`payment-user:${payment[0].id}`);
        }
      } catch (notificationError) {
        console.error('[PAYMENT_NOTIFICATION_FAILED]', notificationError);
      }
      res.status(201).json({success:true,data:{...payment[0],invoiceStatus:status,
        balance:Math.max(0,netAmount-nextTotal)}});
    }catch(error){
      if(transactionStarted)await client.query('ROLLBACK').catch(()=>undefined);
      next(error);
    }finally{client.release();}
  };
}
