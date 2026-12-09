import { Request,Response,NextFunction } from 'express';
import { Pool } from 'pg';
import { createHash,randomInt,randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import { Errors,AppError } from '../errors/AppError';
import { sendVerificationCode } from '../../utils/smtpMailer';
import { QuoteWorkflowRepository } from '../repositories/QuoteWorkflowRepository';
import { buildQuotePdf } from '../../utils/quotePdf';
import { SalesDocumentRepository } from '../repositories/SalesDocumentRepository';
import { buildSalesDocumentPdf } from '../../utils/salesDocumentPdf';
import { SalesWorkspaceRepository } from '../repositories/SalesWorkspaceRepository';
import { DirectMessageRepository } from '../repositories/DirectMessageRepository';
import {
  ClientPortalSalesRepository,
  PortalDocumentType,
  PortalQuoteDecision,
} from '../repositories/ClientPortalSalesRepository';
import {
  buildSalesWorkspacePdfFromDocument,
  salesWorkspacePdfFileName,
} from '../services/SalesWorkspacePdfService';
import { CampaignController } from './CampaignController';
import { NotificationService } from '../services/NotificationService';
import {
  ClientPortalAccessService,
  PortalInvitationPurpose,
} from '../services/ClientPortalAccessService';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REFERENCE=/^GTV-\d{4}-[A-Z0-9_-]{8}$/i;

export class ClientPortalController{
  private notifications:NotificationService;
  private quotes:QuoteWorkflowRepository;
  private campaigns:CampaignController;
  private documents:SalesDocumentRepository;
  private portalSales:ClientPortalSalesRepository;
  private workspace:SalesWorkspaceRepository;
  private directMessages:DirectMessageRepository;
  private access:ClientPortalAccessService;
  constructor(private readonly db:Pool){
    this.notifications=new NotificationService(db);
    this.quotes=new QuoteWorkflowRepository(db);
    this.campaigns=new CampaignController(db);
    this.documents=new SalesDocumentRepository(db);
    this.portalSales=new ClientPortalSalesRepository(db);
    this.workspace=new SalesWorkspaceRepository(db);
    this.directMessages=new DirectMessageRepository(db);
    this.access=new ClientPortalAccessService(db);
  }

  startAuth=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():'';
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>150)
        return next(Errors.validation({field:'email'}));
      const challengeId=randomUUID();
      const code=randomInt(100000,1000000).toString();
      const codeHash=createHash('sha256').update(`${challengeId}:${code}`).digest('hex');
      const hasAccess=await this.access.hasPortalAccess(email);
      const recentAttempts = await this.db.query(
        `SELECT COUNT(*)::int AS count FROM client_portal_otp
         WHERE lower(email)=lower($1) AND created_at>NOW()-INTERVAL '10 minutes'`, [email]
      );
      const canSend = Number(recentAttempts.rows[0]?.count ?? 0) < 3;
      await this.db.query(
        `INSERT INTO client_portal_otp(id,email,code_hash,expires_at,consumed_at)
         VALUES($1,$2,$3,NOW()+INTERVAL '10 minutes',CASE WHEN $4 THEN NULL ELSE NOW() END)`,
        [challengeId,email,codeHash,canSend]
      );
      let emailSent=false;
      if(hasAccess && canSend){
        try{
          await sendVerificationCode(email,code);
          emailSent=true;
        }catch(error){
          console.error('[PORTAL_OTP_EMAIL_FAILED]',error);
          await this.db.query('UPDATE client_portal_otp SET consumed_at=NOW() WHERE id=$1',[challengeId]);
        }
      }
      const debugCode=process.env.PORTAL_AUTH_DEBUG==='true'&&hasAccess&&emailSent?code:undefined;
      res.status(202).json({success:true,data:{
        challengeId,
        message:'Si cette adresse est associée à un annonceur, un code lui a été envoyé.',
        ...(debugCode?{devCode:debugCode}:{}),
      }});
    }catch(error){next(error);}
  };

  verifyAuth=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    const client=await this.db.connect();
    try{
      const challengeId=typeof req.body?.challengeId==='string'?req.body.challengeId:'';
      const code=typeof req.body?.code==='string'?req.body.code.trim():'';
      if(!UUID.test(challengeId)||!/^\d{6}$/.test(code))return next(Errors.validation({field:'challengeId/code'}));
      await client.query('BEGIN');
      const {rows}=await client.query(
        `SELECT id,email,code_hash,attempts FROM client_portal_otp
         WHERE id=$1 AND consumed_at IS NULL AND expires_at>NOW() FOR UPDATE`,[challengeId]);
      if(!rows[0]){await client.query('ROLLBACK');return next(Errors.validation({field:'code',message:'Code invalide ou expiré.'}));}
      const expected=createHash('sha256').update(`${challengeId}:${code}`).digest('hex');
      if(Number(rows[0].attempts)>=5||expected!==String(rows[0].code_hash)){
        await client.query('UPDATE client_portal_otp SET attempts=attempts+1 WHERE id=$1',[challengeId]);
        await client.query('COMMIT');
        return next(Errors.validation({field:'code',message:'Code incorrect ou expiré. Vérifiez votre saisie ou demandez un nouveau code.'}));
      }
      const identity=await this.access.findPortalIdentity(String(rows[0].email),client);
      if(!identity||(identity.clientId&&!identity.clientActive)){
        await client.query('ROLLBACK');
        return next(Errors.validation({field:'code',message:'Aucun espace annonceur actif n’est associé à cette adresse.'}));
      }
      await client.query('UPDATE client_portal_otp SET consumed_at=NOW() WHERE id=$1',[challengeId]);
      const session=await this.access.issueSession(identity.email,'OTP',client);
      await client.query('DELETE FROM client_portal_login_attempt WHERE attempt_key=$1',
        [createHash('sha256').update(identity.email.toLowerCase()).digest('hex')]);
      await client.query('COMMIT');
      res.json({success:true,data:session});
    }catch(error){await client.query('ROLLBACK').catch(()=>undefined);next(error);}
    finally{client.release();}
  };

  passwordAuth=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():'';
      const password=typeof req.body?.password==='string'?req.body.password:'';
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>150||!password||Buffer.byteLength(password,'utf8')>72)
        return next(Errors.validation({field:'email/password'}));
      const attemptKey=createHash('sha256').update(email).digest('hex');
      const blocked=await this.db.query(
        `SELECT 1 FROM client_portal_login_attempt
         WHERE attempt_key=$1 AND expires_at>NOW() AND attempt_count>=5`,[attemptKey]);
      if(blocked.rows[0])return next(new AppError('CLIENT_PORTAL_LOGIN_LIMIT','Trop de tentatives. Réessayez dans 15 minutes.',429));
      const hasAccess=await this.access.hasPortalAccess(email);
      const {rows}=hasAccess?await this.db.query(
        `SELECT p.password_hash FROM client_portal_credential p
         JOIN contact c ON lower(c.email)=lower(p.email)
         JOIN advertiser a ON a.id=c.advertiser_id
         WHERE lower(p.email)=$1 AND c.deleted_at IS NULL AND a.deleted_at IS NULL LIMIT 1`,[email]):{rows:[]};
      const valid=await bcrypt.compare(password,rows[0]?.password_hash??'$2b$10$invalidhashtopreventtimingattack');
      if(!rows[0]||!valid){
        await this.db.query(
          `INSERT INTO client_portal_login_attempt(attempt_key,attempt_count,expires_at)
           VALUES($1,1,NOW()+INTERVAL '15 minutes')
           ON CONFLICT(attempt_key) DO UPDATE SET
             attempt_count=CASE WHEN client_portal_login_attempt.expires_at<=NOW() THEN 1 ELSE client_portal_login_attempt.attempt_count+1 END,
             expires_at=CASE WHEN client_portal_login_attempt.expires_at<=NOW() THEN NOW()+INTERVAL '15 minutes' ELSE client_portal_login_attempt.expires_at END`,
          [attemptKey]);
        return next(new AppError('CLIENT_PORTAL_LOGIN_INVALID','Adresse e-mail ou mot de passe incorrect.',401));
      }
      await this.db.query('DELETE FROM client_portal_login_attempt WHERE attempt_key=$1',[attemptKey]);
      const session=await this.access.issueSession(email,'PASSWORD');
      res.json({success:true,data:session});
    }catch(error){next(error);}
  };

  changePassword=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const currentPassword=typeof req.body?.currentPassword==='string'?req.body.currentPassword:'';
      const newPassword=typeof req.body?.newPassword==='string'?req.body.newPassword:'';
      if(newPassword.length<12||Buffer.byteLength(newPassword,'utf8')>72)
        return next(Errors.validation({field:'newPassword',message:'Le mot de passe doit contenir au moins 12 caractères et 72 octets maximum.'}));
      const email=String(req.clientPortalEmail??'').toLowerCase();
      const {rows}=await this.db.query('SELECT password_hash FROM client_portal_credential WHERE lower(email)=$1 ORDER BY updated_at DESC LIMIT 1',[email]);
      if(rows[0]&&req.clientPortalAuthMethod==='PASSWORD'&&
        (!currentPassword||!await bcrypt.compare(currentPassword,String(rows[0].password_hash))))
        return next(new AppError('CLIENT_PORTAL_CURRENT_PASSWORD_INVALID','Le mot de passe actuel est incorrect.',400));
      const passwordHash=await bcrypt.hash(newPassword,12);
      const token=req.headers.authorization?.slice(7)??'';
      const tokenHash=createHash('sha256').update(token).digest('hex');
      const client=await this.db.connect();
      let transactionStarted=false;
      try{
        await client.query('BEGIN');transactionStarted=true;
        await this.access.savePassword(email,passwordHash,client);
        await client.query(
          `UPDATE client_portal_session SET revoked_at=NOW()
           WHERE lower(email)=lower($1) AND token_hash<>$2 AND revoked_at IS NULL`,[email,tokenHash]);
        await client.query('COMMIT');transactionStarted=false;
      }catch(error){
        if(transactionStarted)await client.query('ROLLBACK').catch(()=>undefined);
        throw error;
      }finally{client.release();}
      res.json({success:true,data:{updated:true}});
    }catch(error){next(error);}
  };

  requestPasswordReset=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():'';
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>150)
        return next(Errors.validation({field:'email'}));
      const result=await this.access.requestPasswordReset(email);
      const debugToken=process.env.PORTAL_AUTH_DEBUG==='true'&&result.invitation
        ?result.invitation.token:undefined;
      res.status(202).json({success:true,data:{
        message:'Si cette adresse est associée à un espace annonceur actif, un lien de réinitialisation lui a été envoyé.',
        ...(debugToken?{devToken:debugToken}:{}),
      }});
    }catch(error){next(error);}
  };

  private consumePortalLink=async(
    req:Request,res:Response,next:NextFunction,purpose:PortalInvitationPurpose
  ):Promise<void>=>{
    try{
      const token=typeof req.body?.token==='string'?req.body.token.trim():'';
      const password=typeof req.body?.password==='string'?req.body.password:'';
      if(!token||token.length>80)
        return next(Errors.validation({field:'token'}));
      if(password.length<12||Buffer.byteLength(password,'utf8')>72)
        return next(Errors.validation({field:'password',message:'Le mot de passe doit contenir au moins 12 caractères et 72 octets maximum.'}));
      const session=await this.access.consumeInvitation(token,purpose,password);
      res.json({success:true,data:session});
    }catch(error){next(error);}
  };

  activateAccount=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    await this.consumePortalLink(req,res,next,'ACTIVATION');
  };

  resetPassword=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    await this.consumePortalLink(req,res,next,'RESET');
  };

  logout=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const header=req.headers.authorization;
      const token=header?.startsWith('Bearer ')?header.slice(7):'';
      if(!/^[A-Za-z0-9_-]{40,60}$/.test(token))
        return next(new AppError('CLIENT_PORTAL_UNAUTHENTICATED','Session annonceur invalide.',401));
      const tokenHash=createHash('sha256').update(token).digest('hex');
      await this.db.query(
        'UPDATE client_portal_session SET revoked_at=NOW() WHERE token_hash=$1 AND revoked_at IS NULL',
        [tokenHash]
      );
      res.json({success:true,data:{loggedOut:true}});
    }catch(error){next(error);}
  };

  me=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const {rows}=await this.db.query(
        `SELECT c.full_name,c.email,c.phone,a.company_name,a.city,a.country
         FROM contact c JOIN advertiser a ON a.id=c.advertiser_id
         WHERE lower(c.email)=lower($1)
           AND c.deleted_at IS NULL AND a.deleted_at IS NULL
         ORDER BY a.company_name`,[req.clientPortalEmail]);
      if(!rows.length)return next(Errors.notFound('client_portal',String(req.clientPortalEmail)));
         const credential=await this.db.query('SELECT 1 FROM client_portal_credential WHERE lower(email)=$1',[req.clientPortalEmail]);
         res.json({success:true,data:{email:req.clientPortalEmail,contacts:rows,
           passwordConfigured:Boolean(credential.rows[0]),authMethod:req.clientPortalAuthMethod??'OTP'}});
    }catch(error){next(error);}
  };


  requestsList=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const {rows}=await this.db.query(
        `SELECT qr.id,qr.reference,qr.status,qr.objective,qr.submitted_at
         FROM quote_request qr JOIN contact c ON c.id=qr.contact_id
         JOIN advertiser a ON a.id=qr.advertiser_id
         WHERE lower(c.email)=lower($1) AND c.advertiser_id=qr.advertiser_id
           AND c.deleted_at IS NULL AND a.deleted_at IS NULL AND qr.deleted_at IS NULL
         ORDER BY qr.submitted_at DESC NULLS LAST LIMIT 200`,
        [req.clientPortalEmail]
      );
      res.json({success:true,data:rows.map(row=>({
        id:String(row.id),reference:String(row.reference),status:String(row.status),
        objective:row.objective as string|null,
        submittedAt:row.submitted_at?new Date(row.submitted_at).toISOString():null
      }))});
    }catch(error){next(error);}
  };

  quotesList=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const {rows}=await this.db.query(
        `SELECT q.id,q.quote_number,q.version,q.status,q.total_ht,q.total_ttc,q.currency,q.valid_until,
                q.created_at,qr.reference,qr.objective
         FROM quote q JOIN quote_request qr ON qr.id=q.quote_request_id
         JOIN contact c ON c.id=qr.contact_id
         WHERE lower(c.email)=lower($1) AND c.deleted_at IS NULL AND qr.deleted_at IS NULL
           AND q.status <> 'DRAFT'
         ORDER BY q.created_at DESC`,[req.clientPortalEmail]);
      res.json({success:true,data:rows.map(row=>({...row,id:String(row.id),total_ht:Number(row.total_ht),total_ttc:Number(row.total_ttc),
        downloadUrl:`/client-portal/quotes/${row.id}/pdf`}))});
    }catch(error){next(error);}
  };

  campaignsList=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const {rows}=await this.db.query(
        `SELECT c.id,c.title,c.status,c.start_date,c.end_date,c.planned_budget_ht,c.billed_budget_ht,
                qr.reference,COALESCE(SUM(cp.planned_insertions),0)::int AS planned_insertions,
                COALESCE(SUM(cp.actual_insertions),0)::int AS actual_insertions
         FROM campaign c JOIN quote_request qr ON qr.id=c.quote_request_id
         JOIN contact ct ON ct.id=qr.contact_id
         LEFT JOIN campaign_placement cp ON cp.campaign_id=c.id
         WHERE lower(ct.email)=lower($1) AND ct.deleted_at IS NULL
         GROUP BY c.id,qr.reference ORDER BY c.created_at DESC`,[req.clientPortalEmail]);
      res.json({success:true,data:rows.map(row=>({...row,id:String(row.id),
        planned_budget_ht:Number(row.planned_budget_ht),billed_budget_ht:Number(row.billed_budget_ht),
        planned_insertions:Number(row.planned_insertions),actual_insertions:Number(row.actual_insertions),
        reportUrl:`/client-portal/campaigns/${row.id}/report.pdf`}))});
    }catch(error){next(error);}
  };

  invoicesList=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const {rows}=await this.db.query(
        `SELECT i.id,i.invoice_number,i.status,i.amount_ht,i.tva_rate,i.amount_tva,i.css_rate,i.amount_css,
                i.amount_ttc,i.issued_at,i.due_date,qr.reference,
                COALESCE(SUM(p.amount),0) AS paid_amount,
                COALESCE((SELECT SUM(n.amount_ttc) FROM sales_credit_note n
                  WHERE n.invoice_id=i.id AND n.status='ISSUED'),0) AS credited_amount,
                COALESCE(json_agg(json_build_object('id',p.id,'amount',p.amount,'method',p.method,'reference',p.reference,'paidAt',p.paid_at))
                  FILTER(WHERE p.id IS NOT NULL),'[]'::json) AS payments
         FROM sales_invoice i JOIN quote_request qr ON qr.id=i.quote_request_id
         JOIN contact c ON c.id=qr.contact_id LEFT JOIN invoice_payment p ON p.invoice_id=i.id
         WHERE lower(c.email)=lower($1) AND c.deleted_at IS NULL AND qr.deleted_at IS NULL
           AND i.status <> 'DRAFT'
         GROUP BY i.id,qr.reference ORDER BY i.created_at DESC`,[req.clientPortalEmail]);
      res.json({success:true,data:rows.map(row=>({...row,id:String(row.id),amount_ht:Number(row.amount_ht),
        tva_rate:Number(row.tva_rate),amount_tva:Number(row.amount_tva),css_rate:Number(row.css_rate),
        amount_css:Number(row.amount_css),amount_ttc:Number(row.amount_ttc),
        paid_amount:Number(row.paid_amount),credited_amount:Number(row.credited_amount),
        balance:Math.max(0,Number(row.amount_ttc)-Number(row.paid_amount)-Number(row.credited_amount))}))});
    }catch(error){next(error);}
  };

  documentsList=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const {rows}=await this.db.query(
        `SELECT d.id,d.owner_type,d.owner_id,d.kind,d.mime,d.size_bytes,d.version,d.sha256,d.created_at,qr.reference
         FROM document d
         JOIN quote_request qr ON
           (d.owner_type='quote_request' AND d.owner_id=qr.id) OR
           (d.owner_type='quote' AND d.owner_id IN(SELECT q.id FROM quote q WHERE q.quote_request_id=qr.id))
         JOIN contact c ON c.id=qr.contact_id
         WHERE lower(c.email)=lower($1) AND c.deleted_at IS NULL
         ORDER BY d.created_at DESC`,[req.clientPortalEmail]);
      res.json({success:true,data:rows.map(row=>({...row,id:String(row.id),downloadUrl:null}))});
    }catch(error){next(error);}
  };

  messagesList=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const {rows}=await this.db.query(
        `SELECT m.id,m.quote_request_id,m.author_type,m.body,m.created_at,m.read_at,qr.reference
         FROM message m JOIN quote_request qr ON qr.id=m.quote_request_id
         JOIN contact c ON c.id=qr.contact_id
         JOIN advertiser a ON a.id=qr.advertiser_id
         WHERE lower(c.email)=lower($1) AND c.advertiser_id=qr.advertiser_id
           AND c.deleted_at IS NULL AND a.deleted_at IS NULL
           AND qr.deleted_at IS NULL AND m.is_internal=FALSE
         ORDER BY m.created_at ASC LIMIT 500`,[req.clientPortalEmail]);
      res.json({success:true,data:rows});
    }catch(error){next(error);}
  };

  notificationsList=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const {rows}=await this.db.query(
        `SELECT * FROM (
           SELECT m.id,m.body,m.created_at,qr.reference::text AS reference
           FROM message m JOIN quote_request qr ON qr.id=m.quote_request_id
           JOIN contact c ON c.id=qr.contact_id JOIN advertiser a ON a.id=qr.advertiser_id
           WHERE lower(c.email)=lower($1) AND c.advertiser_id=qr.advertiser_id
             AND c.deleted_at IS NULL AND a.deleted_at IS NULL
             AND qr.deleted_at IS NULL AND m.is_internal=FALSE
             AND m.author_type='SALES' AND m.read_at IS NULL
           UNION ALL
           SELECT m.id,m.body,m.created_at,'DIRECT'::text AS reference
           FROM client_direct_message m
           WHERE m.author_type='SALES' AND m.read_at IS NULL
             AND EXISTS (
               SELECT 1 FROM contact c JOIN advertiser a ON a.id=c.advertiser_id
               WHERE c.advertiser_id=m.advertiser_id AND lower(c.email)=lower($1)
                 AND c.deleted_at IS NULL AND a.deleted_at IS NULL
             )
         ) notifications
         ORDER BY created_at DESC LIMIT 50`,[req.clientPortalEmail]);
      res.json({success:true,data:rows.map((row)=>({
        id:String(row.id),title:'Nouveau message de GTV Media Sales',body:String(row.body),
        created_at:new Date(row.created_at).toISOString(),read_at:null,reference:String(row.reference),
      }))});
    }catch(error){next(error);}
  };

  markMessagesRead=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const reference=req.params.reference;
      if(!REFERENCE.test(reference))return next(Errors.validation({field:'reference'}));
      const owned=await this.db.query(
        `SELECT qr.id FROM quote_request qr
         JOIN contact c ON c.id=qr.contact_id JOIN advertiser a ON a.id=qr.advertiser_id
         WHERE qr.reference=$1 AND lower(c.email)=lower($2) AND c.advertiser_id=qr.advertiser_id
           AND c.deleted_at IS NULL
           AND a.deleted_at IS NULL AND qr.deleted_at IS NULL LIMIT 1`,
        [reference,req.clientPortalEmail]
      );
      if(!owned.rows[0])return next(Errors.notFound('quote_request',reference));
      await this.db.query(
        `UPDATE message SET read_at=COALESCE(read_at,NOW())
         WHERE quote_request_id=$1 AND author_type='SALES' AND is_internal=FALSE`,
        [owned.rows[0].id]
      );
      res.json({success:true,data:{reference,read:true}});
    }catch(error){next(error);}
  };

  sendMessage=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const requestId=req.body?.quoteRequestId,body=typeof req.body?.body==='string'?req.body.body.trim():'';
      if(typeof requestId!=='string'||!UUID.test(requestId)||!body||body.length>4000)
        return next(Errors.validation({field:'message'}));
      const ownerResult=await this.db.query(
        `SELECT qr.assigned_to,qr.reference,u.email,u.role,u.is_active FROM quote_request qr
         JOIN contact c ON c.id=qr.contact_id JOIN advertiser a ON a.id=qr.advertiser_id
         LEFT JOIN "user" u ON u.id=qr.assigned_to
         WHERE qr.id=$1 AND lower(c.email)=lower($2) AND c.advertiser_id=qr.advertiser_id
           AND c.deleted_at IS NULL AND a.deleted_at IS NULL AND qr.deleted_at IS NULL`,
        [requestId,req.clientPortalEmail]);
      const owner=ownerResult.rows[0];
      if(!owner)return next(Errors.notFound('quote_request',requestId));
      if(owner.assigned_to && (owner.role!=='COMMERCIAL' || !owner.is_active)) {
        return next(new AppError(
          'CLIENT_MESSAGE_COMMERCIAL_REQUIRED',
          'Cette demande doit être attribuée à un commercial actif avant de pouvoir envoyer un message.',
          409
        ));
      }
      const {rows}=await this.db.query(
        `INSERT INTO message(quote_request_id,author_type,body,is_internal)
         SELECT qr.id,'PROSPECT',$3,FALSE FROM quote_request qr
         JOIN contact c ON c.id=qr.contact_id JOIN advertiser a ON a.id=qr.advertiser_id
         WHERE qr.id=$1 AND lower(c.email)=lower($2) AND c.advertiser_id=qr.advertiser_id
           AND c.deleted_at IS NULL
           AND a.deleted_at IS NULL AND qr.deleted_at IS NULL
         RETURNING id,quote_request_id,author_type,body,created_at`,
        [requestId,req.clientPortalEmail,body]);
      if(!rows[0])return next(Errors.notFound('quote_request',requestId));
      try {
        if(owner.assigned_to) {
          await this.notifications.notifyUser(
            String(owner.assigned_to),'CLIENT_MESSAGE','Nouveau message client',
            `Un client a envoyé un message sur la demande ${owner.reference}.`,owner.email,
            `client-message:${rows[0].id}`,{reference:String(owner.reference)});
        } else {
          await this.notifications.notifyActiveCommercials(
            'CLIENT_MESSAGE','Nouveau message client',
            `Un client a envoyé un message sur la demande ${owner.reference}.`,
            `client-message:${rows[0].id}`,String(owner.reference));
        }
      } catch (notificationError) {
        console.error('[CLIENT_MESSAGE_NOTIFICATION_FAILED]', notificationError);
      }
      res.status(201).json({success:true,data:{
        ...rows[0],read_at:null,reference:String(owner.reference),
      }});
    }catch(error){next(error);}
  };

  /**
   * Conversation directe du portail : un seul fil par annonceur, sans lien
   * avec une demande de devis. Le client peut donc écrire librement.
   */
  directMessagesList=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const identity=await this.access.findPortalIdentity(req.clientPortalEmail!);
      if(!identity)return next(Errors.notFound('advertiser',req.clientPortalEmail!));
      res.json({success:true,data:await this.directMessages.listMessages(identity.advertiserId)});
    }catch(error){next(error);}
  };

  sendDirectMessage=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const body=typeof req.body?.body==='string'?req.body.body.trim():'';
      if(!body||body.length>4000)return next(Errors.validation({field:'message',maxLength:4000}));
      const identity=await this.access.findPortalIdentity(req.clientPortalEmail!);
      if(!identity)return next(Errors.notFound('advertiser',req.clientPortalEmail!));
      const message=await this.directMessages.addMessage(identity.advertiserId,'CLIENT',null,body);
      if(!message)return next(Errors.notFound('advertiser',identity.advertiserId));
      try{
        const assigned=await this.directMessages.findAssignedCommercial(identity.advertiserId);
        if(assigned){
          await this.notifications.notifyUser(
            assigned.userId,'DIRECT_CLIENT_MESSAGE','Nouveau message client',
            `${identity.companyName} vous a envoyé un message direct.`,assigned.email,
            `direct-client-message:${message.id}`,{reference:identity.advertiserId});
        }else{
          await this.notifications.notifyActiveCommercials(
            'DIRECT_CLIENT_MESSAGE','Nouveau message client',
            `${identity.companyName} vous a envoyé un message direct.`,
            `direct-client-message:${message.id}`,identity.advertiserId);
        }
      }catch(notificationError){
        console.error('[DIRECT_CLIENT_MESSAGE_NOTIFICATION_FAILED]',notificationError);
      }
      res.status(201).json({success:true,data:message});
    }catch(error){next(error);}
  };

  markDirectMessagesRead=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const identity=await this.access.findPortalIdentity(req.clientPortalEmail!);
      if(!identity)return next(Errors.notFound('advertiser',req.clientPortalEmail!));
      const count=await this.directMessages.markSalesMessagesRead(identity.advertiserId);
      res.json({success:true,data:{read:true,count}});
    }catch(error){next(error);}
  };

  quotePdf=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const id=req.params.id;
      if(!UUID.test(id))return next(Errors.validation({field:'id'}));
      const {rows}=await this.db.query(
        `SELECT 1 FROM quote q JOIN quote_request qr ON qr.id=q.quote_request_id
         JOIN contact c ON c.id=qr.contact_id
        WHERE q.id=$1 AND lower(c.email)=lower($2) AND qr.deleted_at IS NULL
          AND q.status <> 'DRAFT'`,[id,req.clientPortalEmail]);
      if(!rows[0])return next(Errors.notFound('quote',id));
      const data=await this.quotes.getQuotePdfData(id);
      const pdf=buildQuotePdf(data);
      res.setHeader('Content-Type','application/pdf');
      res.setHeader('Content-Disposition',`attachment; filename="${data.quoteNumber}.pdf"`);
      res.send(pdf.buffer);
    }catch(error){next(error);}
  };

  invoicePdf=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      if(!UUID.test(req.params.id))return next(Errors.validation({field:'id'}));
      const data=await this.documents.invoice(req.params.id,{clientEmail:req.clientPortalEmail!});
      if(!data)return next(Errors.notFound('invoice',req.params.id));
      const pdf=buildSalesDocumentPdf(data);
      res.setHeader('Content-Type','application/pdf');
      res.setHeader('Content-Length',String(pdf.length));
      res.setHeader('Content-Disposition',`attachment; filename="${data.number.replace(/[^A-Za-z0-9_-]/g,'_')}.pdf"`);
      res.send(pdf);
    }catch(error){next(error);}
  };

  orderPdf=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      if(!UUID.test(req.params.id))return next(Errors.validation({field:'id'}));
      const data=await this.documents.order(req.params.id,{clientEmail:req.clientPortalEmail!});
      if(!data)return next(Errors.notFound('sales_order',req.params.id));
      const pdf=buildSalesDocumentPdf(data);
      res.setHeader('Content-Type','application/pdf');
      res.setHeader('Content-Length',String(pdf.length));
      res.setHeader('Content-Disposition',`attachment; filename="${data.number.replace(/[^A-Za-z0-9_-]/g,'_')}.pdf"`);
      res.send(pdf);
    }catch(error){next(error);}
  };

  campaignPdf=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const id=req.params.id;
      if(!UUID.test(id))return next(Errors.validation({field:'id'}));
      const {rows}=await this.db.query(
        `SELECT 1 FROM campaign ca JOIN quote_request qr ON qr.id=ca.quote_request_id
         JOIN contact c ON c.id=qr.contact_id
         WHERE ca.id=$1 AND lower(c.email)=lower($2)`,[id,req.clientPortalEmail]);
      if(!rows[0])return next(Errors.notFound('campaign',id));
      await this.campaigns.reportPdf(req,res,next);
    }catch(error){next(error);}
  };

  // ── Portail : documents commerciaux du module Ventes et historique ──────────

  salesSummary=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const data=await this.portalSales.summary(String(req.clientPortalEmail??''));
      res.json({success:true,data});
    }catch(error){next(error);}
  };

  salesDocumentsList=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const rawType=typeof req.query.type==='string'?req.query.type.toUpperCase():'';
      const allowed:PortalDocumentType[]=['DEVIS','BON_COMMANDE','FACTURE','AVOIR'];
      if(rawType&&!allowed.includes(rawType as PortalDocumentType))
        return next(Errors.validation({field:'type'}));
      const data=await this.portalSales.listDocuments(
        String(req.clientPortalEmail??''),
        rawType?rawType as PortalDocumentType:null
      );
      res.json({success:true,data});
    }catch(error){next(error);}
  };

  salesDocumentDetail=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const id=req.params.id;
      if(!UUID.test(id))return next(Errors.validation({field:'id'}));
      const data=await this.portalSales.detail(String(req.clientPortalEmail??''),id);
      if(!data)return next(Errors.notFound('sales_document',id));
      res.json({success:true,data});
    }catch(error){next(error);}
  };

  salesQuoteDecision=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const id=req.params.id;
      if(!UUID.test(id))return next(Errors.validation({field:'id'}));
      const decision=req.body?.decision;
      if(decision!=='ACCEPTE'&&decision!=='REFUSE')
        return next(Errors.validation({field:'decision',message:'Réponse attendue : ACCEPTE ou REFUSE.'}));
      const reason=typeof req.body?.reason==='string'?req.body.reason.trim():'';
      if(reason.length>1000)return next(Errors.validation({field:'reason'}));
      const result=await this.portalSales.decideQuote(
        String(req.clientPortalEmail??''),id,decision as PortalQuoteDecision,reason||null
      );
      if(!result)return next(Errors.notFound('sales_document',id));
      try{
        await this.notifications.notifyActiveCommercialTeam(
          'CLIENT_QUOTE_DECISION',
          result.status==='ACCEPTE'?'Devis accepté par le client':'Devis refusé par le client',
          `Le client a ${result.status==='ACCEPTE'?'accepté':'refusé'} le devis ${result.number??'sans numéro'} depuis son espace client.`,
          `sales-quote-decision:${result.id}`
        );
      }catch(notificationError){
        console.error('[SALES_QUOTE_DECISION_NOTIFICATION_FAILED]',notificationError);
      }
      res.json({success:true,data:result});
    }catch(error){next(error);}
  };

  salesDocumentPdf=async(req:Request,res:Response,next:NextFunction):Promise<void>=>{
    try{
      const id=req.params.id;
      if(!UUID.test(id))return next(Errors.validation({field:'id'}));
      const visible=await this.portalSales.findVisibleDocument(String(req.clientPortalEmail??''),id);
      if(!visible||visible.source!=='SALES')return next(Errors.notFound('sales_document',id));
      const [document,settings]=await Promise.all([
        this.workspace.getDocument(id),
        this.workspace.getSettings(),
      ]);
      if(!document)return next(Errors.notFound('sales_document',id));
      const pdf=buildSalesWorkspacePdfFromDocument(document,settings);
      res.setHeader('Content-Type','application/pdf');
      res.setHeader('Content-Disposition',`attachment; filename="${salesWorkspacePdfFileName(document)}"`);
      res.setHeader('Content-Length',String(pdf.length));
      res.end(pdf);
    }catch(error){next(error);}
  };
}
