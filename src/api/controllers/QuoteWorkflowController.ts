import { Request, Response, NextFunction } from 'express';
import { QuoteWorkflowRepository, PIPELINE_TRANSITIONS, PipelineStatus } from '../repositories/QuoteWorkflowRepository';
import { AppError, Errors } from '../errors/AppError';
import { buildQuotePdf } from '../../utils/quotePdf';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REFERENCE = /^GTV-\d{4}-[A-Z0-9_-]{8}$/i;
const STATUSES = new Set<PipelineStatus>(Object.keys(PIPELINE_TRANSITIONS) as PipelineStatus[]);

export class QuoteWorkflowController {
  constructor(private readonly repository: QuoteWorkflowRepository) {}

  private async assertAccess(req: Request, reference: string): Promise<void> {
    if (req.user!.role !== 'COMMERCIAL') return;
    const rows = await this.repository.listPipeline({ ownerId: req.user!.id, search: reference });
    if (!rows.some((item) => item.reference === reference)) throw Errors.forbidden('accès à une demande attribuée à un autre commercial');
  }

  private async assertConversationAccess(req: Request, reference: string): Promise<void> {
    if (req.user!.role !== 'COMMERCIAL') return;
    if (!await this.repository.canAccessConversation(reference, req.user!.id)) {
      throw Errors.forbidden('accès à une conversation attribuée à un autre commercial');
    }
  }

  listPipeline = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const status = typeof req.query.status === 'string' && STATUSES.has(req.query.status as PipelineStatus)
        ? req.query.status as PipelineStatus : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 100) : undefined;
      const ownerId = req.user!.role === 'COMMERCIAL' ? req.user!.id : undefined;
      const items = await this.repository.listPipeline({ ownerId, status, search });
      const visibleItems = req.user!.role === 'VIEWER'
        ? items.map(({ fullName: _fullName, email: _email, phone: _phone, city: _city, brief: _brief, plan: _plan, ...summary }) => summary)
        : items;
      res.json({ success: true, data: { items: visibleItems, metrics: {
        total: items.length,
        unassigned: items.filter((item) => !item.assignedTo).length,
        overdueResponses: items.filter((item) => item.responseOverdue).length,
        overdueFollowUps: items.filter((item) => item.followUpOverdue).length,
        activeQuotes: items.filter((item) => ['DEVIS_EN_PREPARATION','DEVIS_ENVOYE','NEGOCIATION'].includes(item.status)).length,
        won: items.filter((item) => item.status === 'ACCEPTE').length,
        lost: items.filter((item) => ['REFUSE','EXPIRE'].includes(item.status)).length,
      }}});
    } catch (error) { next(error); }
  };

  listTargets = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const monthStart = typeof req.query.month === 'string' ? req.query.month : new Date().toISOString().slice(0, 7) + '-01';
      if (!/^\d{4}-\d{2}-01$/.test(monthStart) || !Number.isFinite(Date.parse(monthStart))) {
        return next(Errors.validation({ field: 'month' }));
      }
      const ownerId = req.user!.role === 'COMMERCIAL' ? req.user!.id : undefined;
      res.json({ success: true, data: await this.repository.listTargets(monthStart, ownerId) });
    } catch (error) { next(error); }
  };

  setTarget = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.params.userId;
      const monthStart = req.body?.monthStart;
      const targetWonCount = req.body?.targetWonCount;
      const targetAmountHT = req.body?.targetAmountHT;
      if (!UUID.test(userId) || typeof monthStart !== 'string' || !/^\d{4}-\d{2}-01$/.test(monthStart) ||
          !Number.isInteger(targetWonCount) || targetWonCount < 0 || targetWonCount > 10000 ||
          typeof targetAmountHT !== 'number' || !Number.isFinite(targetAmountHT) || targetAmountHT < 0 || targetAmountHT > 1_000_000_000_000) {
        return next(Errors.validation({ field: 'commercialTarget' }));
      }
      res.json({ success: true, data: await this.repository.setTarget(userId, monthStart, targetWonCount, targetAmountHT, req.user!.id) });
    } catch (error) { next(error); }
  };

  listUsers = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try { res.json({ success: true, data: await this.repository.listUsers() }); }
    catch (error) { next(error); }
  };

  updateStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { reference } = req.params;
      const status = req.body?.status;
      const note = typeof req.body?.note === 'string' ? req.body.note.trim() : undefined;
      if (!REFERENCE.test(reference) || typeof status !== 'string' || !STATUSES.has(status as PipelineStatus)) {
        return next(Errors.validation({ field: 'reference/status' }));
      }
      await this.assertAccess(req, reference);
      const currentRows = await this.repository.listPipeline({ search: reference });
      const current = currentRows.find((item) => item.reference === reference);
      if (!current) return next(Errors.notFound('quote_request', reference));
      if (!PIPELINE_TRANSITIONS[current.status].includes(status as PipelineStatus)) {
        return next(new AppError('PIPELINE_TRANSITION_INVALID', `Transition impossible : ${current.status} → ${status}.`, 409));
      }
      if (status === 'ACCEPTE' && current.latestQuote?.status !== 'ACCEPTED') {
        return next(new AppError(
          'QUOTE_ACCEPTANCE_REQUIRED',
          'Une demande ne peut passer à « acceptée » qu’après acceptation de son devis par le client.',
          409
        ));
      }
      res.json({ success: true, data: await this.repository.updateStatus(reference, status as PipelineStatus, req.user!.id, note) });
    } catch (error) { next(error); }
  };

  assign = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { reference } = req.params;
      const assignedTo = req.body?.assignedTo;
      if (!REFERENCE.test(reference) || typeof assignedTo !== 'string' || !UUID.test(assignedTo)) {
        return next(Errors.validation({ field: 'reference/assignedTo' }));
      }
      if (req.user!.role === 'COMMERCIAL' && assignedTo !== req.user!.id) {
        return next(Errors.forbidden('un commercial ne peut prendre en charge que son propre compte'));
      }
      await this.assertAccess(req, reference);
      res.json({ success: true, data: await this.repository.assign(reference, assignedTo, req.user!.id, req.user!.role === 'ADMIN') });
    } catch (error) { next(error); }
  };

  listActivities = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!REFERENCE.test(req.params.reference)) return next(Errors.validation({ field: 'reference' }));
      await this.assertAccess(req, req.params.reference);
      if (!await this.repository.getRequestId(req.params.reference)) return next(Errors.notFound('quote_request', req.params.reference));
      res.json({ success: true, data: await this.repository.listActivities(req.params.reference) });
    } catch (error) { next(error); }
  };

  listConversations = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json({
        success: true,
        data: await this.repository.listConversations(
          req.user!.id,
          req.user!.role !== 'COMMERCIAL'
        ),
      });
    } catch (error) { next(error); }
  };

  addActivity = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const reference = req.params.reference;
      const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
      if (!REFERENCE.test(reference) || !note || note.length > 2000) return next(Errors.validation({ field: 'reference/note' }));
      await this.assertAccess(req, reference);
      res.status(201).json({ success: true, data: await this.repository.addActivity(reference, req.user!.id, note) });
    } catch (error) { next(error); }
  };

  listFollowUps = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const ownerId = req.user!.role === 'COMMERCIAL' ? req.user!.id : undefined;
      res.json({ success: true, data: await this.repository.listFollowUps(ownerId) });
    } catch (error) { next(error); }
  };

  createFollowUp = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const reference = req.params.reference;
      const dueAt = req.body?.dueAt;
      const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
      if (!REFERENCE.test(reference) || typeof dueAt !== 'string' || !Number.isFinite(Date.parse(dueAt)) || !note || note.length > 1000) {
        return next(Errors.validation({ field: 'followUp' }));
      }
      await this.assertAccess(req, reference);
      res.status(201).json({ success: true, data: await this.repository.createFollowUp(reference, req.user!.id, new Date(dueAt).toISOString(), note) });
    } catch (error) { next(error); }
  };

  completeFollowUp = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!UUID.test(req.params.id)) return next(Errors.validation({ field: 'id' }));
      res.json({ success: true, data: await this.repository.completeFollowUp(req.params.id, req.user!.id, req.user!.role === 'ADMIN') });
    } catch (error) { next(error); }
  };

  listQuoteVersions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const reference = req.params.reference;
      if (!REFERENCE.test(reference)) return next(Errors.validation({ field: 'reference' }));
      await this.assertAccess(req, reference);
      res.json({ success: true, data: await this.repository.listQuoteVersions(reference) });
    } catch (error) { next(error); }
  };

  listQuotes = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const ownerId = req.user!.role === 'COMMERCIAL' ? req.user!.id : undefined;
      res.json({ success: true, data: await this.repository.listQuotes(ownerId) });
    } catch (error) { next(error); }
  };

  createQuote = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const reference = req.params.reference;
      const validityDays = req.body?.validityDays === undefined ? 30 : Number(req.body.validityDays);
      const discounts = req.body?.discounts === undefined ? [] : req.body.discounts;
      const conditions = req.body?.conditions === undefined || req.body.conditions === null
        ? null : typeof req.body.conditions === 'string' ? req.body.conditions.trim() : undefined;
      if (!REFERENCE.test(reference) || !Number.isInteger(validityDays) || validityDays < 1 || validityDays > 90 ||
          !Array.isArray(discounts) || discounts.length > 100 ||
          discounts.some((value: unknown) => typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) ||
          conditions === undefined || (conditions !== null && conditions.length > 2000)) return next(Errors.validation({ field: 'quote' }));
      await this.assertAccess(req, reference);
      const quote = await this.repository.createQuote(reference, req.user!.id, discounts as number[], validityDays, conditions);
      res.status(201).json({ success: true, data: quote });
    } catch (error) { next(error); }
  };

  private async sendPdf(res: Response, quoteId: string, token?: string) {
    const data = await this.repository.getQuotePdfData(quoteId, token);
    const pdf = buildQuotePdf(data);
    await this.repository.storePdfHash(quoteId, pdf.sha256);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', String(pdf.buffer.length));
    res.setHeader('Content-Disposition', `attachment; filename="${data.quoteNumber.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf"`);
    res.send(pdf.buffer);
  }

  downloadPdf = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!UUID.test(req.params.id)) return next(Errors.validation({ field: 'id' }));
      const data = await this.repository.getQuotePdfData(req.params.id);
      await this.assertAccess(req, data.requestReference);
      const pdf = buildQuotePdf(data);
      await this.repository.storePdfHash(req.params.id, pdf.sha256);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Length', String(pdf.buffer.length));
      res.setHeader('Content-Disposition', `attachment; filename="${data.quoteNumber.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf"`);
      res.send(pdf.buffer);
    } catch (error) { next(error); }
  };

  downloadPublicPdf = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!UUID.test(req.params.id) || !/^[A-Za-z0-9_-]{40,60}$/.test(req.params.token)) return next(Errors.validation({ field: 'token/id' }));
      await this.sendPdf(res, req.params.id, req.params.token);
    } catch (error) { next(error); }
  };

  approveQuote = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!UUID.test(req.params.id)) return next(Errors.validation({ field: 'id' }));
      res.json({ success: true, data: await this.repository.approveQuote(req.params.id, req.user!.id) });
    } catch (error) { next(error); }
  };

  sendQuote = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!UUID.test(req.params.id)) return next(Errors.validation({ field: 'id' }));
      const data = await this.repository.getQuotePdfData(req.params.id);
      await this.assertAccess(req, data.requestReference);
      res.json({ success: true, data: await this.repository.sendQuote(req.params.id, req.user!.id) });
    } catch (error) { next(error); }
  };

  publicDecision = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const token = req.params.token;
      const quoteId = req.body?.quoteId;
      const decision = req.body?.decision;
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : null;
      if (!/^[A-Za-z0-9_-]{40,60}$/.test(token) || typeof quoteId !== 'string' || !UUID.test(quoteId) ||
          !['ACCEPTED','REFUSED'].includes(decision) || (reason !== null && reason.length > 1000)) return next(Errors.validation({ field: 'decision' }));
      res.json({ success: true, data: await this.repository.decideQuote(token, quoteId, decision, reason) });
    } catch (error) { next(error); }
  };

  listMessages = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { reference } = req.params;
      if (!REFERENCE.test(reference)) return next(Errors.validation({ field: 'reference' }));
      await this.assertConversationAccess(req, reference);
      if (!await this.repository.getRequestId(reference)) return next(Errors.notFound('quote_request', reference));
      await this.repository.markMessagesRead(reference, req.user!.id);
      res.json({ success: true, data: await this.repository.listMessages(reference) });
    } catch (error) { next(error); }
  };

  addMessage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { reference } = req.params;
      const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
      if (!REFERENCE.test(reference) || !body || body.length > 4000) {
        return next(Errors.validation({ field: 'reference/body', maxLength: 4000 }));
      }
      await this.assertConversationAccess(req, reference);
      res.status(201).json({
        success: true,
        data: await this.repository.addCommercialMessage(reference, req.user!.id, body),
      });
    } catch (error) { next(error); }
  };

}
