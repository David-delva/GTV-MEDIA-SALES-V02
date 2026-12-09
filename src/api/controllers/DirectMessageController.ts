import { Request, Response, NextFunction } from 'express';
import { DirectMessageRepository } from '../repositories/DirectMessageRepository';
import { NotificationService } from '../services/NotificationService';
import { Errors } from '../errors/AppError';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Messagerie directe côté commercial.
 * Les conversations sont rattachées à un annonceur, sans passer par une
 * demande de devis. Le client dispose du même fil dans son espace annonceur.
 */
export class DirectMessageController {
  constructor(
    private readonly repository: DirectMessageRepository,
    private readonly notifications: NotificationService
  ) {}

  listConversations = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json({ success: true, data: await this.repository.listConversations() });
    } catch (error) { next(error); }
  };

  listMessages = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { advertiserId } = req.params;
      if (!UUID.test(advertiserId)) return next(Errors.validation({ field: 'advertiserId' }));
      const advertiser = await this.repository.findAdvertiser(advertiserId);
      if (!advertiser) return next(Errors.notFound('advertiser', advertiserId));
      await this.repository.markClientMessagesRead(advertiserId);
      await this.repository.markClientMessageNotificationsRead(req.user!.id, advertiserId);
      res.json({ success: true, data: await this.repository.listMessages(advertiserId) });
    } catch (error) { next(error); }
  };

  sendMessage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { advertiserId } = req.params;
      const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
      if (!UUID.test(advertiserId) || !body || body.length > 4000) {
        return next(Errors.validation({ field: 'advertiserId/body', maxLength: 4000 }));
      }
      const advertiser = await this.repository.findAdvertiser(advertiserId);
      if (!advertiser) return next(Errors.notFound('advertiser', advertiserId));
      const message = await this.repository.addMessage(advertiserId, 'SALES', req.user!.id, body);
      if (!message) return next(Errors.notFound('advertiser', advertiserId));
      if (advertiser.contactEmail) {
        await this.notifications.enqueueEmail(
          advertiser.contactEmail,
          'COMMERCIAL_DIRECT_MESSAGE',
          'Votre interlocuteur GTV Media Sales vous a répondu',
          `Un nouveau message concernant ${advertiser.companyName} est disponible dans votre espace annonceur.`,
          `commercial-direct-message:${message.id}`
        );
      }
      res.status(201).json({ success: true, data: message });
    } catch (error) { next(error); }
  };
}
