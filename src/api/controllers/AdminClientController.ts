import { Request, Response, NextFunction } from 'express';
import { AppError, Errors } from '../errors/AppError';
import { AdminClientRepository } from '../repositories/AdminClientRepository';
import { ClientPortalAccessService } from '../services/ClientPortalAccessService';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class AdminClientController {
  constructor(
    private readonly repository: AdminClientRepository,
    private readonly portalAccess?: ClientPortalAccessService
  ) {}

  list = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json({ success: true, data: await this.repository.findAll() });
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const input = parseClient(req.body);
      if (!input) return next(Errors.validation({ fields: ['name', 'sector', 'contactName', 'email', 'phone'] }));
      res.status(201).json({ success: true, data: await this.repository.create(input) });
    } catch (error) {
      next(error);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      if (!UUID_PATTERN.test(id)) return next(Errors.validation({ field: 'id' }));
      const input = parseClient(req.body);
      if (!input) return next(Errors.validation({ fields: ['name', 'sector', 'contactName', 'email', 'phone'] }));
      const client = await this.repository.update(id, input);
      if (!client) return next(Errors.notFound('client', id));
      res.json({ success: true, data: client });
    } catch (error) {
      next(error);
    }
  };

  setActive = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      if (!UUID_PATTERN.test(id)) return next(Errors.validation({ field: 'id' }));
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) ||
          typeof req.body.isActive !== 'boolean') {
        return next(Errors.validation({ field: 'isActive' }));
      }
      const updated = await this.repository.setActive(id, req.body.isActive);
      if (!updated) return next(Errors.notFound('client', id));
      res.json({ success: true, data: { id, isActive: req.body.isActive } });
    } catch (error) {
      next(error);
    }
  };

  invite = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      if (!UUID_PATTERN.test(id)) return next(Errors.validation({ field: 'id' }));
      const client = await this.repository.findById(id);
      if (!client) return next(Errors.notFound('client', id));
      if (!client.email) {
        return next(new AppError(
          'CLIENT_PORTAL_EMAIL_MISSING',
          'Ce client n’a pas d’adresse e-mail de connexion.',
          409
        ));
      }
      if (!client.isActive) {
        return next(new AppError(
          'CLIENT_PORTAL_CLIENT_INACTIVE',
          'Réactivez le client avant de lui envoyer un accès au portail.',
          409
        ));
      }
      if (!this.portalAccess) {
        return next(new AppError(
          'CLIENT_PORTAL_INVITATION_UNAVAILABLE',
          'Le service d’invitation est momentanément indisponible.',
          503
        ));
      }
      const invitation = await this.portalAccess.createInvitation(
        client.email,
        'ACTIVATION',
        req.user?.id ?? null
      );
      if (!invitation) {
        return next(new AppError(
          'CLIENT_PORTAL_INVITATION_UNAVAILABLE',
          'Aucun contact actif n’est associé à ce client.',
          409
        ));
      }
      const emailSent = await this.portalAccess.sendInvitation(invitation);
      res.status(201).json({
        success: true,
        data: {
          email: invitation.email,
          expiresAt: invitation.expiresAt,
          invitationUrl: this.portalAccess.invitationUrl(invitation),
          emailSent,
        },
      });
    } catch (error) {
      next(error);
    }
  };
}

function parseClient(body: unknown): {
  name: string;
  sector: string | null;
  contactName: string;
  email: string;
  phone: string | null;
} | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const input = body as Record<string, unknown>;
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > 150) return null;
  if (input.sector !== undefined && input.sector !== null && typeof input.sector !== 'string') return null;
  const sector = typeof input.sector === 'string' ? input.sector.trim() : '';
  if (sector.length > 50) return null;
  const contactName = typeof input.contactName === 'string' ? input.contactName.trim() : '';
  if (!contactName || contactName.length > 150) return null;
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 150) return null;
  if (input.phone !== undefined && input.phone !== null && typeof input.phone !== 'string') return null;
  const phone = typeof input.phone === 'string' ? input.phone.trim() : '';
  const phoneDigits = phone.replace(/\D/g, '');
  if (phone && (!/^[+0-9().\s-]{7,30}$/.test(phone) || phoneDigits.length < 7 || phoneDigits.length > 15)) return null;
  return { name, sector: sector || null, contactName, email, phone: phone || null };
}
