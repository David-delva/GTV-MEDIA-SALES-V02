import { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/AppError';

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

/**
 * Limiteur en mémoire pour les routes d’authentification du portail.
 *
 * Les limites par adresse e-mail existent déjà en base (codes OTP, mots de
 * passe, liens de réinitialisation). Cette couche protège l’application d’un
 * balayage massif depuis une même adresse réseau sans ajouter d’écriture en
 * base à chaque requête. Elle convient à un déploiement mono-instance ; un
 * déploiement multi-instances devra s’appuyer sur un stockage partagé.
 */
export function portalAuthRateLimit(options: { windowMs?: number; max?: number } = {}) {
  const windowMs = options.windowMs ?? 10 * 60 * 1000;
  const max = options.max ?? 100;

  return (req: Request, res: Response, next: NextFunction): void => {
    if (process.env.NODE_ENV === 'test') return next();

    const now = Date.now();
    if (buckets.size > 2000) {
      for (const [key, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(key);
      }
    }

    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    bucket.count += 1;
    if (bucket.count > max) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
      return next(new AppError(
        'PORTAL_AUTH_RATE_LIMITED',
        'Trop de tentatives de connexion. Réessayez dans quelques minutes.',
        429
      ));
    }
    next();
  };
}
