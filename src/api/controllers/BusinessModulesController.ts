import { Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { Errors } from '../errors/AppError';
import { calculateTaxes } from '../../utils/taxCalculator';
import { SalesDocumentRepository } from '../repositories/SalesDocumentRepository';
import { buildSalesDocumentPdf } from '../../utils/salesDocumentPdf';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class BusinessModulesController {
  private readonly documents: SalesDocumentRepository;
  constructor(private readonly db: Pool) {
    this.documents = new SalesDocumentRepository(db);
  }

  listOrders = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const ownerId = req.user?.role === 'COMMERCIAL' ? req.user.id : null;
      const { rows } = await this.db.query(
        `SELECT o.id,o.order_number,o.client_order_number,o.quote_id,o.status,o.amount_ht,o.tva_rate,o.amount_tva,
                o.css_rate,o.amount_css,o.amount_ttc,o.currency,o.created_at,a.company_name,q.quote_number
         FROM sales_order o
         JOIN advertiser a ON a.id=o.advertiser_id
         JOIN quote q ON q.id=o.quote_id
         JOIN quote_request qr ON qr.id=o.quote_request_id
         WHERE ($1::uuid IS NULL OR qr.assigned_to=$1 OR qr.assigned_to IS NULL)
         ORDER BY o.created_at DESC LIMIT 500`, [ownerId]
      );
      res.json({ success: true, data: rows.map((row) => ({
        ...row, id: String(row.id), amount_ht: Number(row.amount_ht), tva_rate: Number(row.tva_rate),
        amount_tva: Number(row.amount_tva), css_rate: Number(row.css_rate), amount_css: Number(row.amount_css),
        amount_ttc: Number(row.amount_ttc), created_at: new Date(row.created_at).toISOString(),
      })) });
    } catch (error) { next(error); }
  };

  clientOrders = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { rows } = await this.db.query(
        `SELECT o.id,o.order_number,o.client_order_number,o.quote_id,o.status,o.amount_ht,o.tva_rate,o.amount_tva,
                o.css_rate,o.amount_css,o.amount_ttc,o.currency,o.created_at,q.quote_number,qr.reference
         FROM sales_order o JOIN quote q ON q.id=o.quote_id
         JOIN quote_request qr ON qr.id=o.quote_request_id
         JOIN contact c ON c.id=qr.contact_id
         WHERE lower(c.email)=lower($1) AND c.deleted_at IS NULL AND qr.deleted_at IS NULL
         ORDER BY o.created_at DESC LIMIT 200`, [req.clientPortalEmail]
      );
      res.json({ success: true, data: rows.map((row) => ({
        ...row, id: String(row.id), amount_ht: Number(row.amount_ht), tva_rate: Number(row.tva_rate),
        amount_tva: Number(row.amount_tva), css_rate: Number(row.css_rate), amount_css: Number(row.amount_css),
        amount_ttc: Number(row.amount_ttc), created_at: new Date(row.created_at).toISOString(),
      })) });
    } catch (error) { next(error); }
  };

  eligibleOrderQuotes = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const ownerId = req.user?.role === 'COMMERCIAL' ? req.user.id : null;
      const { rows } = await this.db.query(
        `SELECT q.id,q.quote_number,q.total_ht,q.total_ttc,q.currency,qr.reference,a.company_name
         FROM quote q JOIN quote_request qr ON qr.id=q.quote_request_id
         JOIN advertiser a ON a.id=qr.advertiser_id
         JOIN contact c ON c.id=qr.contact_id
         WHERE q.status='ACCEPTED' AND qr.deleted_at IS NULL AND c.deleted_at IS NULL
           AND NOT EXISTS(SELECT 1 FROM sales_order o WHERE o.quote_id=q.id)
           AND ($1::uuid IS NULL OR qr.assigned_to=$1 OR qr.assigned_to IS NULL)
         ORDER BY q.client_decision_at DESC NULLS LAST LIMIT 200`, [ownerId]
      );
      res.json({ success: true, data: rows.map((row) => ({
        ...row, id: String(row.id), total_ht: Number(row.total_ht), total_ttc: Number(row.total_ttc),
      })) });
    } catch (error) { next(error); }
  };

  createOrder = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const quoteId = req.body?.quoteId;
      const clientOrderNumber = typeof req.body?.clientOrderNumber === 'string'
        ? req.body.clientOrderNumber.trim() : '';
      if (typeof quoteId !== 'string' || !UUID.test(quoteId) ||
          !clientOrderNumber || clientOrderNumber.length > 80) {
        return next(Errors.validation({ field: 'quoteId/clientOrderNumber' }));
      }
      const ownerId = req.user!.role === 'COMMERCIAL' ? req.user!.id : null;
      const created = await this.createOrderFromAcceptedQuote(
        quoteId, clientOrderNumber, req.user!.email, ownerId
      );
      if (!created) return next(Errors.validation({
        field: 'quoteId', message: 'Ce devis accepté est introuvable ou possède déjà un bon de commande.',
      }));
      res.status(201).json({ success: true, data: created });
    } catch (error) { next(error); }
  };

  downloadOrderPdf = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!UUID.test(req.params.id)) return next(Errors.validation({ field: 'id' }));
      const ownerId = req.user?.role === 'COMMERCIAL' ? req.user.id : null;
      const data = await this.documents.order(req.params.id, { ownerId });
      if (!data) return next(Errors.notFound('sales_order', req.params.id));
      const pdf = buildSalesDocumentPdf(data);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Length', String(pdf.length));
      res.setHeader('Content-Disposition', `attachment; filename="${data.number.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf"`);
      res.send(pdf);
    } catch (error) { next(error); }
  };

  private async createOrderFromAcceptedQuote(
    quoteId: string,
    clientOrderNumber: string,
    createdByEmail: string,
    ownerId: string | null
  ) {
    const { rows } = await this.db.query(
      `SELECT q.id,q.total_ht,q.tva_rate,q.amount_tva,q.css_rate,q.amount_css,q.total_ttc,q.currency,
              qr.id AS request_id,qr.advertiser_id
       FROM quote q JOIN quote_request qr ON qr.id=q.quote_request_id
       JOIN contact c ON c.id=qr.contact_id
       WHERE q.id=$1 AND q.status='ACCEPTED' AND qr.deleted_at IS NULL AND c.deleted_at IS NULL
         AND ($2::uuid IS NULL OR qr.assigned_to=$2 OR qr.assigned_to IS NULL)
         AND NOT EXISTS(SELECT 1 FROM sales_order o WHERE o.quote_id=q.id)`,
      [quoteId, ownerId]
    );
    if (!rows[0]) return null;

    const sequence = await this.db.query("SELECT nextval('sales_order_number_seq') AS n");
    const number = `GTV-BC-${new Date().getFullYear()}-${String(sequence.rows[0].n).padStart(6, '0')}`;
    const { rows: created } = await this.db.query(
      `INSERT INTO sales_order(order_number,client_order_number,quote_id,quote_request_id,
        advertiser_id,created_by_email,amount_ht,tva_rate,amount_tva,css_rate,amount_css,amount_ttc,currency)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       ON CONFLICT(quote_id) DO NOTHING
       RETURNING id,order_number,client_order_number,status,amount_ht,tva_rate,amount_tva,css_rate,
         amount_css,amount_ttc,currency,created_at`,
      [number, clientOrderNumber, rows[0].id, rows[0].request_id, rows[0].advertiser_id,
        createdByEmail, rows[0].total_ht, rows[0].tva_rate, rows[0].amount_tva,
        rows[0].css_rate, rows[0].amount_css, rows[0].total_ttc, rows[0].currency]
    );
    if (!created[0]) return null;
    return {
      ...created[0], id: String(created[0].id), amount_ht: Number(created[0].amount_ht),
      tva_rate: Number(created[0].tva_rate), amount_tva: Number(created[0].amount_tva),
      css_rate: Number(created[0].css_rate), amount_css: Number(created[0].amount_css),
      amount_ttc: Number(created[0].amount_ttc),
    };
  }

  listCreditNotes = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const ownerId = req.user?.role === 'COMMERCIAL' ? req.user.id : null;
      const { rows } = await this.db.query(
        `SELECT n.id,n.credit_note_number,n.invoice_id,n.status,n.amount_ht,n.tva_rate,n.amount_tva,
                n.css_rate,n.amount_css,n.amount_ttc,n.currency,n.reason,n.issued_at,n.created_at,i.invoice_number,a.company_name
         FROM sales_credit_note n JOIN sales_invoice i ON i.id=n.invoice_id
         JOIN advertiser a ON a.id=i.advertiser_id
         JOIN quote_request qr ON qr.id=i.quote_request_id
         WHERE ($1::uuid IS NULL OR qr.assigned_to=$1 OR qr.assigned_to IS NULL)
           AND (NOT $2::boolean OR n.status='ISSUED')
         ORDER BY n.created_at DESC LIMIT 500`, [ownerId, req.user?.role === 'VIEWER']
      );
      res.json({ success: true, data: rows.map((row) => ({
        ...row, id: String(row.id), amount_ht: Number(row.amount_ht), tva_rate: Number(row.tva_rate),
        amount_tva: Number(row.amount_tva), css_rate: Number(row.css_rate),
        amount_css: Number(row.amount_css), amount_ttc: Number(row.amount_ttc),
      })) });
    } catch (error) { next(error); }
  };

  clientCreditNotes = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { rows } = await this.db.query(
        `SELECT n.id,n.credit_note_number,n.status,n.amount_ht,n.tva_rate,n.amount_tva,n.css_rate,n.amount_css,n.amount_ttc,
                n.currency,n.reason,n.issued_at,n.created_at,i.invoice_number
         FROM sales_credit_note n JOIN sales_invoice i ON i.id=n.invoice_id
         JOIN quote_request qr ON qr.id=i.quote_request_id
         JOIN contact c ON c.id=qr.contact_id
         WHERE lower(c.email)=lower($1) AND c.deleted_at IS NULL AND n.status='ISSUED'
         ORDER BY n.created_at DESC LIMIT 200`, [req.clientPortalEmail]
      );
      res.json({ success: true, data: rows.map((row) => ({
        ...row, id: String(row.id), amount_ht: Number(row.amount_ht), tva_rate: Number(row.tva_rate),
        amount_tva: Number(row.amount_tva), css_rate: Number(row.css_rate),
        amount_css: Number(row.amount_css), amount_ttc: Number(row.amount_ttc),
      })) });
    } catch (error) { next(error); }
  };

  createCreditNote = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const client = await this.db.connect();
    let transactionStarted = false;
    try {
      const invoiceId = req.body?.invoiceId;
      const amountHT = req.body?.amountHT;
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
      if (typeof invoiceId !== 'string' || !UUID.test(invoiceId) ||
          typeof amountHT !== 'number' || !Number.isFinite(amountHT) || amountHT <= 0 ||
          amountHT > 1_000_000_000_000 || !reason || reason.length > 1000) {
        return next(Errors.validation({ field: 'invoiceId/amountHT/reason' }));
      }
      await client.query('BEGIN'); transactionStarted = true;
      const { rows } = await client.query(
        `SELECT i.id,i.invoice_number,i.status,i.amount_ht,i.tva_rate,i.css_rate,i.amount_ttc,q.currency,qr.assigned_to
         FROM sales_invoice i JOIN quote_request qr ON qr.id=i.quote_request_id
         JOIN quote q ON q.id=i.quote_id WHERE i.id=$1 FOR UPDATE OF i`, [invoiceId]
      );
      const invoice = rows[0];
      if (!invoice) {
        await client.query('ROLLBACK'); transactionStarted = false;
        return next(Errors.notFound('invoice', invoiceId));
      }
      if (req.user!.role === 'COMMERCIAL' && invoice.assigned_to && String(invoice.assigned_to) !== req.user!.id) {
        await client.query('ROLLBACK'); transactionStarted = false;
        return next(Errors.forbidden('Cette facture ne vous est pas attribuée.'));
      }
      if (!['ISSUED', 'PARTIAL', 'PAID', 'OVERDUE'].includes(String(invoice.status))) {
        await client.query('ROLLBACK'); transactionStarted = false;
        return next(Errors.validation({ field: 'invoice', message: 'Un avoir ne peut être créé que sur une facture émise.' }));
      }
      const existing = await client.query(
        `SELECT COALESCE(SUM(amount_ttc),0) AS total FROM sales_credit_note
         WHERE invoice_id=$1`, [invoiceId]
      );
      const rate = Number(invoice.tva_rate);
      const cssRate = Number(invoice.css_rate);
      const taxes = calculateTaxes(amountHT, rate, cssRate);
      const amountTtc = taxes.totalTTC;
      if (amountTtc > Number(invoice.amount_ttc) - Number(existing.rows[0].total) + 0.01) {
        await client.query('ROLLBACK'); transactionStarted = false;
        return next(Errors.validation({ field: 'amountHT', message: 'Le montant dépasse le solde de la facture non encore crédité.' }));
      }
      const sequence = await client.query("SELECT nextval('sales_credit_note_number_seq') AS n");
      const number = `GTV-AV-${new Date().getFullYear()}-${String(sequence.rows[0].n).padStart(6, '0')}`;
      const { rows: created } = await client.query(
        `INSERT INTO sales_credit_note(credit_note_number,invoice_id,amount_ht,tva_rate,amount_tva,
          css_rate,amount_css,amount_ttc,currency,reason,created_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         RETURNING id,credit_note_number,invoice_id,status,amount_ht,tva_rate,amount_tva,
                   css_rate,amount_css,amount_ttc,currency,reason,created_at`,
        [number, invoiceId, amountHT, rate, taxes.amountTva, cssRate, taxes.amountCss,
          amountTtc, invoice.currency, reason, req.user!.id]
      );
      await client.query('COMMIT'); transactionStarted = false;
      res.status(201).json({ success: true, data: {
        ...created[0], id: String(created[0].id), amount_ht: Number(created[0].amount_ht),
        tva_rate: Number(created[0].tva_rate), amount_tva: Number(created[0].amount_tva),
        css_rate: Number(created[0].css_rate), amount_css: Number(created[0].amount_css),
        amount_ttc: Number(created[0].amount_ttc),
      } });
    } catch (error) {
      if (transactionStarted) await client.query('ROLLBACK').catch(() => undefined);
      next(error);
    } finally { client.release(); }
  };

  issueCreditNote = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const client = await this.db.connect();
    let transactionStarted = false;
    try {
      const id = req.params.id;
      if (!UUID.test(id)) return next(Errors.validation({ field: 'id' }));
      await client.query('BEGIN'); transactionStarted = true;
      const { rows } = await client.query(
        `SELECT n.id,n.credit_note_number,n.status,n.invoice_id,qr.assigned_to
         FROM sales_credit_note n JOIN sales_invoice i ON i.id=n.invoice_id
         JOIN quote_request qr ON qr.id=i.quote_request_id
         WHERE n.id=$1 FOR UPDATE OF n`, [id]
      );
      if (!rows[0]) {
        await client.query('ROLLBACK'); transactionStarted = false;
        return next(Errors.notFound('credit_note', id));
      }
      if (req.user!.role === 'COMMERCIAL' && rows[0].assigned_to && String(rows[0].assigned_to) !== req.user!.id) {
        await client.query('ROLLBACK'); transactionStarted = false;
        return next(Errors.forbidden('Cet avoir concerne une facture qui ne vous est pas attribuée.'));
      }
      const { rows: issued } = await client.query(
        `UPDATE sales_credit_note SET status='ISSUED',issued_by=$2,issued_at=NOW()
         WHERE id=$1 AND status='DRAFT'
         RETURNING id,credit_note_number,status,amount_ht,tva_rate,amount_tva,css_rate,amount_css,amount_ttc,currency,issued_at`,
        [id, req.user!.id]
      );
      if (!issued[0]) {
        await client.query('ROLLBACK'); transactionStarted = false;
        return next(Errors.validation({ field: 'creditNote', message: 'Cet avoir est déjà émis.' }));
      }
      const { rows: settlementRows } = await client.query(
        `SELECT i.amount_ttc,
                COALESCE((SELECT SUM(p.amount) FROM invoice_payment p WHERE p.invoice_id=i.id),0) AS paid_amount,
                COALESCE((SELECT SUM(n.amount_ttc) FROM sales_credit_note n WHERE n.invoice_id=i.id AND n.status='ISSUED'),0) AS credited_amount
         FROM sales_invoice i WHERE i.id=$1 FOR UPDATE`,
        [rows[0].invoice_id]
      );
      if (settlementRows[0]) {
        const totalTtc = Number(settlementRows[0].amount_ttc);
        const paidAmount = Number(settlementRows[0].paid_amount);
        const creditedAmount = Number(settlementRows[0].credited_amount);
        if (paidAmount + creditedAmount >= totalTtc - 0.01) {
          await client.query(
            `UPDATE sales_invoice SET status=$2 WHERE id=$1 AND status <> 'DRAFT'`,
            [rows[0].invoice_id, paidAmount > 0 ? 'PAID' : 'CANCELLED']
          );
        }
      }
      await client.query('COMMIT'); transactionStarted = false;
      res.json({ success: true, data: {
        ...issued[0], id: String(issued[0].id), amount_ht: Number(issued[0].amount_ht),
        tva_rate: Number(issued[0].tva_rate), amount_tva: Number(issued[0].amount_tva),
        css_rate: Number(issued[0].css_rate), amount_css: Number(issued[0].amount_css),
        amount_ttc: Number(issued[0].amount_ttc),
      } });
    } catch (error) {
      if (transactionStarted) await client.query('ROLLBACK').catch(() => undefined);
      next(error);
    } finally { client.release(); }
  };

  getSettings = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { rows } = await this.db.query(
        `SELECT key,value FROM setting WHERE key=ANY($1::text[])`,
        [['tva_rate', 'css_rate', 'business_name', 'business_tax_id', 'business_address']]
      );
      const values = Object.fromEntries(rows.map((row) => [String(row.key), row.value]));
      res.json({ success: true, data: {
        tvaRate: Number(values.tva_rate ?? 0),
        cssRate: Number(values.css_rate ?? 1),
        businessName: String(values.business_name ?? 'Gabon Télévisions'),
        taxId: String(values.business_tax_id ?? ''),
        address: String(values.business_address ?? ''),
      } });
    } catch (error) { next(error); }
  };

  updateSettings = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { tvaRate, cssRate, businessName, taxId, address } = req.body ?? {};
      if (typeof tvaRate !== 'number' || !Number.isFinite(tvaRate) || tvaRate < 0 || tvaRate > 100 ||
          typeof cssRate !== 'number' || !Number.isFinite(cssRate) || cssRate < 0 || cssRate > 100 ||
          typeof businessName !== 'string' || !businessName.trim() || businessName.trim().length > 150 ||
          typeof taxId !== 'string' || taxId.length > 80 ||
          typeof address !== 'string' || address.length > 300) {
        return next(Errors.validation({ field: 'settings' }));
      }
      const values: Array<[string, string, string]> = [
        ['tva_rate', JSON.stringify(tvaRate), 'Taux de taxe (%)'],
        ['css_rate', JSON.stringify(cssRate), 'Taux de CSS (%)'],
        ['sales_default_tva_rate', JSON.stringify(tvaRate), 'Taux de TVA par défaut du module Ventes (%)'],
        ['sales_default_css_rate', JSON.stringify(cssRate), 'Taux de CSS par défaut du module Ventes (%)'],
        ['business_name', JSON.stringify(businessName.trim()), 'Nom de l’émetteur des documents commerciaux'],
        ['business_tax_id', JSON.stringify(taxId.trim()), 'Identifiant fiscal de l’émetteur'],
        ['business_address', JSON.stringify(address.trim()), 'Adresse de l’émetteur'],
      ];
      const client = await this.db.connect();
      try {
        await client.query('BEGIN');
        for (const [key, value, label] of values) {
          await client.query(
            `INSERT INTO setting(key,value,label,updated_by,updated_at)
             VALUES($1,$2::jsonb,$3,$4,NOW())
             ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,label=EXCLUDED.label,
               updated_by=EXCLUDED.updated_by,updated_at=NOW()`,
            [key, value, label, req.user!.id]
          );
        }
        await client.query('COMMIT');
      } catch (error) { await client.query('ROLLBACK').catch(() => undefined); throw error; }
      finally { client.release(); }
      res.json({ success: true, data: { tvaRate, cssRate, businessName: businessName.trim(), taxId: taxId.trim(), address: address.trim() } });
    } catch (error) { next(error); }
  };
}
