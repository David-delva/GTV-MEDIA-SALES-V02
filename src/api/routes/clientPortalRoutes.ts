import { Router } from 'express';
import type { Pool } from 'pg';
import { ClientPortalController } from '../controllers/ClientPortalController';
import { BusinessModulesController } from '../controllers/BusinessModulesController';
import { PublicVisitorController } from '../controllers/PublicVisitorController';
import { authenticateClientPortal } from '../middleware/authenticateClientPortal';
import { portalAuthRateLimit } from '../middleware/portalAuthRateLimit';

/**
 * Routes publiques du portail annonceur.
 * Le routeur est monté sous /api/client-portal par le routeur principal.
 */
export function createClientPortalRouter(
  db: Pool,
  controllers: {
    portal: ClientPortalController;
    business: BusinessModulesController;
    visitor: PublicVisitorController;
  }
): Router {
  const router = Router();
  const auth = authenticateClientPortal(db);
  const authThrottle = portalAuthRateLimit();
  const { portal, business, visitor } = controllers;

  // Authentification et session.
  router.post('/auth/start', authThrottle, portal.startAuth);
  router.post('/auth/verify', authThrottle, portal.verifyAuth);
  router.post('/auth/password', authThrottle, portal.passwordAuth);
  router.post('/auth/request-reset', authThrottle, portal.requestPasswordReset);
  router.post('/auth/activate', authThrottle, portal.activateAccount);
  router.post('/auth/reset', authThrottle, portal.resetPassword);
  router.post('/auth/logout', auth, portal.logout);
  router.put('/password', auth, portal.changePassword);

  // Profil et demandes.
  router.get('/me', auth, portal.me);
  router.get('/requests', auth, portal.requestsList);
  router.post('/quote-requests', auth, visitor.submitRequest);

  // Documents commerciaux : vue unifiée Ventes + historique.
  router.get('/sales/summary', auth, portal.salesSummary);
  router.get('/sales/documents', auth, portal.salesDocumentsList);
  router.get('/sales/documents/:id', auth, portal.salesDocumentDetail);
  router.get('/sales/documents/:id/pdf', auth, portal.salesDocumentPdf);
  router.post('/sales/documents/:id/decision', auth, portal.salesQuoteDecision);

  // Devis, commandes, factures et avoirs historiques.
  router.get('/quotes', auth, portal.quotesList);
  router.get('/quotes/:id/pdf', auth, portal.quotePdf);
  router.get('/orders', auth, business.clientOrders);
  router.get('/orders/:id/pdf', auth, portal.orderPdf);
  router.get('/invoices', auth, portal.invoicesList);
  router.get('/invoices/:id/pdf', auth, portal.invoicePdf);
  router.get('/credit-notes', auth, business.clientCreditNotes);

  // Campagnes, fichiers et messagerie.
  router.get('/campaigns', auth, portal.campaignsList);
  router.get('/campaigns/:id/report.pdf', auth, portal.campaignPdf);
  router.get('/documents', auth, portal.documentsList);
  router.get('/messages', auth, portal.messagesList);
  router.post('/messages', auth, portal.sendMessage);
  router.patch('/messages/:reference/read', auth, portal.markMessagesRead);
  router.get('/direct-messages', auth, portal.directMessagesList);
  router.post('/direct-messages', auth, portal.sendDirectMessage);
  router.patch('/direct-messages/read', auth, portal.markDirectMessagesRead);
  router.get('/notifications', auth, portal.notificationsList);

  return router;
}
