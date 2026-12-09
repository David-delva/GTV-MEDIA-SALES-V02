import { Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { createHash } from 'node:crypto';
import { AppError } from '../errors/AppError';

/**
 * Vérifie la session opaque du portail annonceur.
 *
 * En plus de la validité du jeton, la requête exige un contact annonceur
 * toujours actif et, lorsqu’un dossier client est rattaché, au moins un
 * dossier client actif. Une désactivation côté administration coupe donc
 * immédiatement l’accès, même si la révocation de session n’a pas encore
 * été exécutée.
 */
export function authenticateClientPortal(db: Pool) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      return next(new AppError('CLIENT_PORTAL_UNAUTHENTICATED', 'Connectez-vous à votre espace annonceur.', 401));
    }
    const token = header.slice(7);
    if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) {
      return next(new AppError('CLIENT_PORTAL_UNAUTHENTICATED', 'Session annonceur invalide.', 401));
    }
    try {
      const hash = createHash('sha256').update(token).digest('hex');
      const { rows } = await db.query(
        `SELECT s.email,s.auth_method
         FROM client_portal_session s
         WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>NOW()
           AND EXISTS (
             SELECT 1 FROM contact c
             JOIN advertiser a ON a.id=c.advertiser_id
             WHERE lower(c.email)=lower(s.email)
               AND c.deleted_at IS NULL AND a.deleted_at IS NULL AND a.archived_at IS NULL
           )
           AND (
             NOT EXISTS (
               SELECT 1 FROM contact c
               JOIN client cl ON cl.portal_contact_id=c.id
               WHERE lower(c.email)=lower(s.email) AND c.deleted_at IS NULL
             )
             OR EXISTS (
               SELECT 1 FROM contact c
               JOIN client cl ON cl.portal_contact_id=c.id
               WHERE lower(c.email)=lower(s.email)
                 AND c.deleted_at IS NULL AND cl.is_active=TRUE
             )
           )`,
        [hash]
      );
      if (!rows[0]) {
        return next(new AppError('CLIENT_PORTAL_UNAUTHENTICATED', 'Session expirée ou accès désactivé. Reconnectez-vous.', 401));
      }
      req.clientPortalEmail = String(rows[0].email);
      req.clientPortalAuthMethod = rows[0].auth_method === 'PASSWORD' ? 'PASSWORD' : 'OTP';
      await db.query('UPDATE client_portal_session SET last_used_at=NOW() WHERE token_hash=$1', [hash]);
      next();
    } catch (error) {
      next(error);
    }
  };
}
