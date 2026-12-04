// =============================================================================
// GTV Media Sales — Routeur principal (version complète Phase 4)
// =============================================================================

import { Router } from 'express';
import { Pool } from 'pg';
import { authenticate } from '../middleware/authenticate';
import { authorize } from '../middleware/authorize';
import { RateCardRepository } from '../repositories/RateCardRepository';
import { AudienceRepository } from '../repositories/AudienceRepository';
import { ProjectRepository } from '../repositories/ProjectRepository';
import { RateCardController } from '../controllers/RateCardController';
import { ScoringController } from '../controllers/ScoringController';
import { ProjectController } from '../controllers/ProjectController';
import { AudienceController } from '../controllers/AudienceController';
import { AuthController } from '../controllers/AuthController';
import { PublicVisitorController } from '../controllers/PublicVisitorController';
import { PublicVisitorRepository } from '../repositories/PublicVisitorRepository';
import { AdminUserController } from '../controllers/AdminUserController';
import { AdminUserRepository } from '../repositories/AdminUserRepository';
import { AdminClientController } from '../controllers/AdminClientController';
import { AdminClientRepository } from '../repositories/AdminClientRepository';
import { InventoryController } from '../controllers/InventoryController';
import { InventoryRepository } from '../repositories/InventoryRepository';
import { ExecutiveDashboardController } from '../controllers/ExecutiveDashboardController';
import { ExecutiveDashboardRepository } from '../repositories/ExecutiveDashboardRepository';
import { QuoteWorkflowRepository } from '../repositories/QuoteWorkflowRepository';
import { QuoteWorkflowController } from '../controllers/QuoteWorkflowController';
import { NotificationService } from '../services/NotificationService';
import { AudienceManagementController } from '../controllers/AudienceManagementController';
import { CampaignController } from '../controllers/CampaignController';
import { BillingController } from '../controllers/BillingController';
import { ClientPortalController } from '../controllers/ClientPortalController';
import { NotificationController } from '../controllers/NotificationController';
import { authenticateClientPortal } from '../middleware/authenticateClientPortal';
import { BusinessModulesController } from '../controllers/BusinessModulesController';

export function buildRouter(db: Pool): Router {
  const router = Router();

  // Repositories
  const rateCardRepo = new RateCardRepository(db);
  const audienceRepo = new AudienceRepository(db);
  const projectRepo  = new ProjectRepository(db);

  // Controllers
  const authCtrl     = new AuthController(db);
  const rateCardCtrl = new RateCardController(rateCardRepo);
  const scoringCtrl  = new ScoringController(rateCardRepo, audienceRepo);
  const projectCtrl  = new ProjectController(projectRepo, rateCardRepo);
  const audienceCtrl = new AudienceController(audienceRepo);
  const visitorCtrl = new PublicVisitorController(new PublicVisitorRepository(db), new NotificationService(db));
  const adminUserCtrl = new AdminUserController(new AdminUserRepository(db));
  const adminClientCtrl = new AdminClientController(new AdminClientRepository(db));
  const inventoryCtrl = new InventoryController(new InventoryRepository(db));
  const executiveDashboardCtrl = new ExecutiveDashboardController(new ExecutiveDashboardRepository(db));
  const quoteWorkflowCtrl = new QuoteWorkflowController(new QuoteWorkflowRepository(db));
  const audienceManagementCtrl = new AudienceManagementController(db);
  const campaignCtrl = new CampaignController(db);
  const billingCtrl = new BillingController(db);
  const clientPortalCtrl = new ClientPortalController(db);
  const notificationCtrl = new NotificationController(db);
  const businessModulesCtrl = new BusinessModulesController(db);
  const clientPortalAuth = authenticateClientPortal(db);

  // ── Auth (public) ────────────────────────────────────────────────────────────
  router.post('/auth/login', authCtrl.login);

  // ── Administration ──────────────────────────────────────────────────────────
  router.get('/admin/users', authenticate(db), authorize('ADMIN'), adminUserCtrl.list);
  router.post('/admin/users', authenticate(db), authorize('ADMIN'), adminUserCtrl.create);
  router.patch('/admin/users/:id/active', authenticate(db), authorize('ADMIN'), adminUserCtrl.setActive);
  router.patch('/admin/users/:id/role', authenticate(db), authorize('ADMIN'), adminUserCtrl.setRole);
  router.patch('/admin/users/:id/password', authenticate(db), authorize('ADMIN'), adminUserCtrl.resetPassword);
  router.get('/admin/clients', authenticate(db), authorize('ADMIN'), adminClientCtrl.list);
  router.post('/admin/clients', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), adminClientCtrl.create);
  router.patch('/admin/clients/:id', authenticate(db), authorize('ADMIN'), adminClientCtrl.update);
  router.patch('/admin/clients/:id/active', authenticate(db), authorize('ADMIN'), adminClientCtrl.setActive);
  router.get('/admin/rate-cards', authenticate(db), authorize('ADMIN'), rateCardCtrl.listAll);
  router.get('/admin/commercial-settings', authenticate(db), authorize('ADMIN'), businessModulesCtrl.getSettings);
  router.put('/admin/commercial-settings', authenticate(db), authorize('ADMIN'), businessModulesCtrl.updateSettings);
  router.post('/admin/rate-cards/:id/lines', authenticate(db), authorize('ADMIN'), rateCardCtrl.addLine);
  router.patch('/admin/rate-cards/:id/lines/:lineId', authenticate(db), authorize('ADMIN'), rateCardCtrl.updateLine);
  router.delete('/admin/rate-cards/:id/lines/:lineId', authenticate(db), authorize('ADMIN'), rateCardCtrl.deleteLine);

  // ── Inventaire publicitaire ──────────────────────────────────────────────────
  router.get('/inventory/reference-data', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), inventoryCtrl.referenceData);
  router.get('/inventory/slots', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), inventoryCtrl.listSlots);
  router.post('/inventory/slots', authenticate(db), authorize('ADMIN'), inventoryCtrl.createSlot);
  router.patch('/inventory/slots/:id', authenticate(db), authorize('ADMIN'), inventoryCtrl.updateSlot);
  router.get('/inventory/reservations', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), inventoryCtrl.listReservations);
  router.post('/inventory/slots/:id/reservations', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), inventoryCtrl.createReservation);
  router.patch('/inventory/reservations/:id', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), inventoryCtrl.updateReservation);

  // ── Pipeline commercial et devis PDF ─────────────────────────────────────────
  router.get('/commercial/pipeline', authenticate(db), authorize('ADMIN', 'COMMERCIAL', 'VIEWER'), quoteWorkflowCtrl.listPipeline);
  router.get('/commercial/conversations', authenticate(db), authorize('COMMERCIAL'), quoteWorkflowCtrl.listConversations);
  router.get('/commercial/pipeline/users', authenticate(db), authorize('ADMIN'), quoteWorkflowCtrl.listUsers);
  router.get('/commercial/pipeline/targets', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), quoteWorkflowCtrl.listTargets);
  router.put('/commercial/pipeline/targets/:userId', authenticate(db), authorize('ADMIN'), quoteWorkflowCtrl.setTarget);
  router.patch('/commercial/pipeline/:reference/status', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), quoteWorkflowCtrl.updateStatus);
  router.patch('/commercial/pipeline/:reference/assignment', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), quoteWorkflowCtrl.assign);
  router.get('/commercial/pipeline/:reference/activities', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), quoteWorkflowCtrl.listActivities);
  router.get('/commercial/pipeline/:reference/messages', authenticate(db), authorize('COMMERCIAL'), quoteWorkflowCtrl.listMessages);
  router.post('/commercial/pipeline/:reference/messages', authenticate(db), authorize('COMMERCIAL'), quoteWorkflowCtrl.addMessage);
  router.post('/commercial/pipeline/:reference/activities', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), quoteWorkflowCtrl.addActivity);
  router.get('/commercial/follow-ups', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), quoteWorkflowCtrl.listFollowUps);
  router.post('/commercial/pipeline/:reference/follow-ups', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), quoteWorkflowCtrl.createFollowUp);
  router.patch('/commercial/follow-ups/:id/complete', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), quoteWorkflowCtrl.completeFollowUp);
  router.get('/commercial/pipeline/:reference/quotes', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), quoteWorkflowCtrl.listQuoteVersions);
  router.post('/commercial/pipeline/:reference/quotes', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), quoteWorkflowCtrl.createQuote);
  router.get('/commercial/quotes', authenticate(db), authorize('ADMIN', 'COMMERCIAL', 'VIEWER'), quoteWorkflowCtrl.listQuotes);
  router.get('/commercial/quotes/:id/pdf', authenticate(db), authorize('ADMIN', 'COMMERCIAL', 'VIEWER'), quoteWorkflowCtrl.downloadPdf);
  router.post('/commercial/quotes/:id/approve', authenticate(db), authorize('ADMIN'), quoteWorkflowCtrl.approveQuote);
  router.post('/commercial/quotes/:id/send', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), quoteWorkflowCtrl.sendQuote);
  router.post('/public/quotes/:token/decision', quoteWorkflowCtrl.publicDecision);
  router.get('/public/quotes/:token/:id/pdf', quoteWorkflowCtrl.downloadPublicPdf);

  // ── Pilotage direction ───────────────────────────────────────────────────────
  router.get('/executive-dashboard/overview', authenticate(db), authorize('ADMIN', 'VIEWER'), executiveDashboardCtrl.overview);
  router.get('/sales-orders', authenticate(db), authorize('ADMIN', 'COMMERCIAL', 'VIEWER'), businessModulesCtrl.listOrders);
  router.get('/sales-orders/eligible-quotes', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), businessModulesCtrl.eligibleOrderQuotes);
  router.post('/sales-orders', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), businessModulesCtrl.createOrder);
  router.get('/sales-orders/:id/pdf', authenticate(db), authorize('ADMIN', 'COMMERCIAL', 'VIEWER'), businessModulesCtrl.downloadOrderPdf);
  router.get('/sales-credit-notes', authenticate(db), authorize('ADMIN', 'COMMERCIAL', 'VIEWER'), businessModulesCtrl.listCreditNotes);
  router.post('/sales-credit-notes', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), businessModulesCtrl.createCreditNote);
  router.patch('/sales-credit-notes/:id/issue', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), businessModulesCtrl.issueCreditNote);

  // ── Espace visiteur (public, sans compte obligatoire) ────────────────────────
  router.get('/public/catalog', visitorCtrl.catalog);
  router.post('/public/email/start', visitorCtrl.startEmailVerification);
  router.post('/public/email/verify', visitorCtrl.verifyEmailCode);
  router.post('/public/scoring/batch', visitorCtrl.score);
  router.post('/public/quote-requests', visitorCtrl.submitRequest);
  router.get('/public/quote-requests/:token', visitorCtrl.trackRequest);

  // Boîte de réception des demandes publiques pour l'équipe commerciale
  router.get(
    '/visitor/quote-requests',
    authenticate(db),
    authorize('COMMERCIAL', 'ADMIN'),
    visitorCtrl.inbox
  );
  router.patch(
    '/visitor/quote-requests/:reference/status',
    authenticate(db),
    authorize('COMMERCIAL', 'ADMIN'),
    visitorCtrl.updateStatus
  );

  // ── Formats (lecture seule, tous rôles) ──────────────────────────────────────
  router.get('/formats', authenticate(db), authorize('ADMIN', 'COMMERCIAL', 'VIEWER'), async (_req, res, next) => {
    try {
      const { rows } = await db.query(
        `SELECT id, code, label, category, duration_sec FROM format WHERE is_active = true ORDER BY category, label`
      );
      res.json({ success: true, data: rows.map((r) => ({
        id: r.id, code: r.code, label: r.label,
        category: r.category, durationSec: r.duration_sec,
      }))});
    } catch (err) { next(err); }
  });

  // ── Rate Cards ───────────────────────────────────────────────────────────────
  router.get('/rate-cards/active',         authenticate(db), authorize('ADMIN', 'COMMERCIAL', 'VIEWER'), rateCardCtrl.getActive);
  router.post('/rate-cards',               authenticate(db), authorize('ADMIN'), rateCardCtrl.create);
  router.patch('/rate-cards/:id/activate', authenticate(db), authorize('ADMIN'), rateCardCtrl.activate);
  router.patch('/rate-cards/:id/default', authenticate(db), authorize('ADMIN'), rateCardCtrl.setDefault);
  router.patch('/rate-cards/:id/unpublish', authenticate(db), authorize('ADMIN'), rateCardCtrl.unpublish);
  router.patch('/rate-cards/:id/archive', authenticate(db), authorize('ADMIN'), rateCardCtrl.archive);

  // ── Audience ─────────────────────────────────────────────────────────────────
  router.get('/audience/segments/all', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), audienceCtrl.allSegments);

  // ── Scoring ──────────────────────────────────────────────────────────────────
  router.post('/scoring',       authenticate(db), authorize('COMMERCIAL', 'ADMIN'), scoringCtrl.score);
  router.post('/scoring/batch', authenticate(db), authorize('COMMERCIAL', 'ADMIN'), scoringCtrl.scoreBatch);

  // ── Suivi commercial des projets ─────────────────────────────────────────────
  router.get('/projects/follow-ups', authenticate(db), authorize('COMMERCIAL', 'ADMIN'), projectCtrl.listFollowUps);

  // ── Clients ──────────────────────────────────────────────────────────────────
  router.get('/clients', authenticate(db), authorize('ADMIN', 'COMMERCIAL', 'VIEWER'), async (_req, res, next) => {
    try {
      const { rows } = await db.query(
        `SELECT cl.id,cl.name,cl.sector,ct.full_name AS contact_name,ct.email,ct.phone
         FROM client cl
         LEFT JOIN contact ct ON ct.id=cl.portal_contact_id
         WHERE cl.is_active=TRUE
         ORDER BY cl.name`
      );
      res.json({
        success: true,
        data: rows.map((row) => ({
          id: row.id as string,
          name: row.name as string,
          sector: row.sector as string | null,
          contactName: row.contact_name as string | null,
          email: row.email as string | null,
          phone: row.phone as string | null,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // ── Projects ─────────────────────────────────────────────────────────────────
  router.get('/projects',             authenticate(db), authorize('ADMIN', 'COMMERCIAL'), projectCtrl.list);
  router.get('/projects/:id/follow-ups', authenticate(db), authorize('COMMERCIAL', 'ADMIN'), projectCtrl.listProjectFollowUps);
  router.post('/projects/:id/follow-ups', authenticate(db), authorize('COMMERCIAL', 'ADMIN'), projectCtrl.createFollowUp);
  router.patch('/projects/:id/follow-ups/:followUpId', authenticate(db), authorize('COMMERCIAL', 'ADMIN'), projectCtrl.setFollowUpCompletion);
  router.get('/projects/:id',         authenticate(db), authorize('ADMIN', 'COMMERCIAL'), projectCtrl.getOne);
  router.post('/projects',            authenticate(db), authorize('COMMERCIAL', 'ADMIN'), projectCtrl.create);
  router.patch('/projects/:id',       authenticate(db), authorize('COMMERCIAL', 'ADMIN'), projectCtrl.update);
  router.post('/projects/:id/submit', authenticate(db), authorize('COMMERCIAL', 'ADMIN'), projectCtrl.submit);
  router.patch('/projects/:id/status', authenticate(db), authorize('ADMIN'), projectCtrl.updateStatus);


  // ── Données d'audience : imports, validation, versions et historique ─────────
  router.get('/admin/audience/datasets', authenticate(db), authorize('ADMIN'), audienceManagementCtrl.datasets);
  router.get('/admin/audience/imports', authenticate(db), authorize('ADMIN'), audienceManagementCtrl.history);
  router.post('/admin/audience/imports/preview', authenticate(db), authorize('ADMIN'), audienceManagementCtrl.preview);
  router.post('/admin/audience/imports/:id/activate', authenticate(db), authorize('ADMIN'), audienceManagementCtrl.activate);

  // ── Exécution et rapports des campagnes ──────────────────────────────────────
  router.get('/campaigns', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), campaignCtrl.list);
  router.get('/campaigns/:id', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), campaignCtrl.detail);
  router.patch('/campaigns/:id', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), campaignCtrl.update);
  router.get('/campaigns/:id/report.pdf', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), campaignCtrl.reportPdf);

  // ── Facturation nécessaire au portail annonceur ──────────────────────────────
  router.get('/billing/invoices', authenticate(db), authorize('ADMIN', 'COMMERCIAL', 'VIEWER'), billingCtrl.list);
  router.get('/billing/invoices/:id/pdf', authenticate(db), authorize('ADMIN', 'COMMERCIAL', 'VIEWER'), billingCtrl.downloadPdf);
  router.get('/billing/eligible-quotes', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), billingCtrl.eligibleQuotes);
  router.post('/billing/invoices', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), billingCtrl.create);
  router.patch('/billing/invoices/:id/issue', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), billingCtrl.issue);
  router.post('/billing/invoices/:id/payments', authenticate(db), authorize('ADMIN', 'COMMERCIAL'), billingCtrl.addPayment);

  // ── Portail annonceur : accès OTP et espace personnel ────────────────────────
  router.post('/client-portal/auth/start', clientPortalCtrl.startAuth);
  router.post('/client-portal/auth/verify', clientPortalCtrl.verifyAuth);
  router.post('/client-portal/auth/password', clientPortalCtrl.passwordAuth);
  router.put('/client-portal/password', clientPortalAuth, clientPortalCtrl.changePassword);
  router.post('/client-portal/auth/logout', clientPortalAuth, clientPortalCtrl.logout);
  router.get('/client-portal/me', clientPortalAuth, clientPortalCtrl.me);
  router.get('/client-portal/requests', clientPortalAuth, clientPortalCtrl.requestsList);
  router.get('/client-portal/quotes', clientPortalAuth, clientPortalCtrl.quotesList);
  router.get('/client-portal/orders', clientPortalAuth, businessModulesCtrl.clientOrders);
  router.get('/client-portal/orders/:id/pdf', clientPortalAuth, clientPortalCtrl.orderPdf);
  router.get('/client-portal/credit-notes', clientPortalAuth, businessModulesCtrl.clientCreditNotes);
  router.get('/client-portal/quotes/:id/pdf', clientPortalAuth, clientPortalCtrl.quotePdf);
  router.get('/client-portal/campaigns', clientPortalAuth, clientPortalCtrl.campaignsList);
  router.get('/client-portal/campaigns/:id/report.pdf', clientPortalAuth, clientPortalCtrl.campaignPdf);
  router.get('/client-portal/invoices', clientPortalAuth, clientPortalCtrl.invoicesList);
  router.get('/client-portal/invoices/:id/pdf', clientPortalAuth, clientPortalCtrl.invoicePdf);
  router.get('/client-portal/documents', clientPortalAuth, clientPortalCtrl.documentsList);
  router.get('/client-portal/messages', clientPortalAuth, clientPortalCtrl.messagesList);
  router.post('/client-portal/messages', clientPortalAuth, clientPortalCtrl.sendMessage);
  router.get('/client-portal/notifications', clientPortalAuth, clientPortalCtrl.notificationsList);
  router.patch('/client-portal/messages/:reference/read', clientPortalAuth, clientPortalCtrl.markMessagesRead);

  // ── Centre de notifications des collaborateurs ──────────────────────────────
  router.get('/notifications', authenticate(db), notificationCtrl.list);
  router.get('/notifications/unread-count', authenticate(db), notificationCtrl.unreadCount);
  router.patch('/notifications/:id/read', authenticate(db), notificationCtrl.markRead);

  return router;
}
