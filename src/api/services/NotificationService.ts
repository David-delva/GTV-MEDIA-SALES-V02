import { Pool } from 'pg';
import { sendNotificationEmail } from '../../utils/smtpMailer';

export class NotificationService {
  constructor(private readonly db: Pool) {}

  async enqueueInternal(
    userId: string,
    eventCode: string,
    title: string,
    body: string,
    dedupeKey?: string,
    metadata: { reference?: string } = {}
  ) {
    await this.db.query(
      `INSERT INTO notification(channel,template_code,recipient,payload,status,sent_at,
         recipient_user_id,title,body,event_code,dedupe_key)
       VALUES('internal',$2,$1::text,$3::jsonb,'SENT',NOW(),$1::uuid,$4,$5,$2,$6)
       ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
      [userId,eventCode,JSON.stringify({eventCode,...metadata}),title,body,dedupeKey ?? null]
    );
  }

  async enqueueEmail(email: string, eventCode: string, title: string, body: string, dedupeKey?: string) {
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
    await this.db.query(
      `INSERT INTO notification(channel,template_code,recipient,payload,status,title,body,event_code,dedupe_key)
       VALUES('email',$2,$1,$3::jsonb,'PENDING',$4,$5,$2,$6)
       ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
      [email,eventCode,JSON.stringify({subject:title,body}),title,body,dedupeKey ?? null]
    );
  }

  async notifyUser(
    userId: string,
    eventCode: string,
    title: string,
    body: string,
    email?: string | null,
    dedupeKey?: string,
    metadata: { reference?: string } = {}
  ) {
    await this.enqueueInternal(userId,eventCode,title,body,dedupeKey ? `${dedupeKey}:internal` : undefined,metadata);
    if(email) await this.enqueueEmail(email,eventCode,title,body,dedupeKey ? `${dedupeKey}:email` : undefined);
  }

  async notifyActiveCommercials(eventCode: string,title: string,body: string,dedupeKey: string,reference: string) {
    const { rows } = await this.db.query(
      `SELECT id,email FROM "user" WHERE is_active=TRUE AND role='COMMERCIAL'`
    );
    for(const user of rows) {
      await this.notifyUser(
        String(user.id),eventCode,title,body,String(user.email),`${dedupeKey}:${user.id}`,{reference}
      );
    }
  }

  async notifyActiveCommercialTeam(eventCode: string,title: string,body: string,dedupeKey: string) {
    const { rows } = await this.db.query(
      `SELECT id,email FROM "user" WHERE is_active=TRUE AND role IN ('ADMIN','COMMERCIAL')`
    );
    for(const user of rows) await this.notifyUser(String(user.id),eventCode,title,body,String(user.email),`${dedupeKey}:${user.id}`);
  }

  async dispatchPending(limit=10): Promise<void> {
    const client=await this.db.connect();
    let claimed: Array<{id:string;recipient:string;title:string|null;body:string|null;payload:Record<string,unknown>;attempts:number}>= [];
    try {
      await client.query('BEGIN');
      const result=await client.query(
        `SELECT id,recipient,title,body,payload,attempts FROM notification
         WHERE channel='email' AND status='PENDING'
           AND (next_attempt_at IS NULL OR next_attempt_at<=NOW())
         ORDER BY created_at LIMIT $1 FOR UPDATE SKIP LOCKED`,[limit]
      );
      claimed=result.rows;
      if(claimed.length) await client.query(
        `UPDATE notification SET status='SENDING',attempts=attempts+1 WHERE id=ANY($1::uuid[])`,
        [claimed.map(row=>row.id)]
      );
      await client.query('COMMIT');
    } catch(error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }

    for(const item of claimed) {
      try {
        const payload=item.payload ?? {};
        await sendNotificationEmail(item.recipient,item.title ?? String(payload.subject ?? 'Notification GTV Media Sales'),
          item.body ?? String(payload.body ?? 'Une nouvelle activité est disponible dans GTV Media Sales.'));
        await this.db.query(`UPDATE notification SET status='SENT',sent_at=NOW(),error=NULL WHERE id=$1`,[item.id]);
      } catch(error) {
        const attempts=Number(item.attempts ?? 0)+1;
        const retryable=attempts<3;
        await this.db.query(
          `UPDATE notification SET status=$2,error=$3,
             next_attempt_at=CASE WHEN $2='PENDING' THEN NOW()+INTERVAL '5 minutes' ELSE NULL END
           WHERE id=$1`,
          [item.id,retryable?'PENDING':'FAILED',(error instanceof Error?error.message:'Échec SMTP').slice(0,1000)]
        );
      }
    }
  }

  async scheduleReminders(): Promise<void> {
    const { rows: campaigns } = await this.db.query(
      `SELECT c.id,c.title,c.start_date,qr.assigned_to,u.email AS owner_email,
              c.id::text AS campaign_id
       FROM campaign c JOIN quote_request qr ON qr.id=c.quote_request_id
       LEFT JOIN "user" u ON u.id=qr.assigned_to
       WHERE c.status IN ('PLANNED','IN_PROGRESS')
         AND c.start_date=CURRENT_DATE+1 AND qr.assigned_to IS NOT NULL`
    );
    for(const item of campaigns) {
      await this.notifyUser(String(item.assigned_to),'CAMPAIGN_START_REMINDER',
        'Campagne à diffuser demain',`${item.title} commence le ${item.start_date}.`,
        item.owner_email,`campaign-start:${item.campaign_id}`);
    }
    const { rows: invoices } = await this.db.query(
      `SELECT i.id,i.invoice_number,i.due_date,c.email,qr.assigned_to,u.email AS owner_email
       FROM sales_invoice i JOIN quote_request qr ON qr.id=i.quote_request_id
       JOIN contact c ON c.id=qr.contact_id
       LEFT JOIN "user" u ON u.id=qr.assigned_to
       WHERE i.status IN ('ISSUED','PARTIAL','OVERDUE') AND i.due_date<CURRENT_DATE
         AND (
           i.amount_ttc
           - COALESCE((SELECT SUM(p.amount) FROM invoice_payment p WHERE p.invoice_id=i.id),0)
           - COALESCE((SELECT SUM(n.amount_ttc) FROM sales_credit_note n WHERE n.invoice_id=i.id AND n.status='ISSUED'),0)
         ) > 0.01`
    );
    for(const invoice of invoices) {
      await this.db.query(`UPDATE sales_invoice SET status='OVERDUE' WHERE id=$1 AND status<>'OVERDUE'`,[invoice.id]);
      if(invoice.assigned_to) await this.notifyUser(String(invoice.assigned_to),'INVOICE_OVERDUE',
        'Facture en retard',`La facture ${invoice.invoice_number} a dépassé son échéance.`,
        invoice.owner_email,`invoice-overdue:${invoice.id}`);
      await this.enqueueEmail(String(invoice.email),'INVOICE_OVERDUE',
        'Rappel : facture arrivée à échéance',`Votre facture ${invoice.invoice_number} est arrivée à échéance. Merci de contacter GTV Media Sales pour le règlement.`,
        `invoice-overdue-client:${invoice.id}`);
    }
  }
}
