// =============================================================================
// GTV Media Sales — Controller : Auth
// Authentification JWT — POST /api/auth/login
// POURQUOI bcrypt : les mots de passe ne sont jamais stockés en clair.
// =============================================================================

import { Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { createHash } from 'node:crypto';
import { AppError, Errors } from '../errors/AppError';
import type { ApiResponse, AuthUser } from '../types';

export class AuthController {
  constructor(private readonly db: Pool) {}

  login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { email, password } = req.body as { email?: string; password?: string };

      if (!email || !password) {
        return next(Errors.validation({ required: ['email', 'password'] }));
      }

      const normalizedEmail = email.trim().toLowerCase();
      const identityKey = createHash('sha256').update(`identity:${req.ip}:${normalizedEmail}`).digest('hex');
      const identityAttempts = await this.incrementLoginAttempts(identityKey);
      if (identityAttempts > 10) {
        return next(new AppError('LOGIN_RATE_LIMITED', 'Trop de tentatives. Réessayez dans quelques minutes.', 429));
      }

      const { rows } = await this.db.query(
        `SELECT id, email, name, role, password_hash, password_version
         FROM "user" WHERE lower(email) = $1 AND is_active = TRUE LIMIT 1`,
        [normalizedEmail]
      );

      const user = rows[0];

      // Comparaison en temps constant pour éviter les timing attacks
      const passwordMatch = user
        ? await bcrypt.compare(password, user.password_hash)
        : await bcrypt.compare(password, '$2b$10$invalidhashtopreventtimingattack'); // dummy

      if (!user || !passwordMatch) {
        return next(new AppError(
          'INVALID_CREDENTIALS', 'Email ou mot de passe incorrect', 401
        ));
      }

      await this.db.query('DELETE FROM auth_login_attempt WHERE attempt_key = $1', [identityKey]);

      const JWT_SECRET = process.env.JWT_SECRET;
      if (!JWT_SECRET) throw new Error('JWT_SECRET non configuré');

      const payload: AuthUser = {
        id:    user.id,
        email: user.email,
        name:  user.name,
        role:  user.role,
      };

      const token = jwt.sign(
        { ...payload, tokenVersion: Number(user.password_version) },
        JWT_SECRET,
        { expiresIn: '8h' }
      );

      res.json({
        success: true,
        data: { token, user: payload },
      } satisfies ApiResponse<{ token: string; user: AuthUser }>);
    } catch (err) {
      next(err);
    }
  };

  private async incrementLoginAttempts(attemptKey: string): Promise<number> {
    const { rows } = await this.db.query(
      `INSERT INTO auth_login_attempt (attempt_key, attempt_count, expires_at)
       VALUES ($1, 1, NOW() + INTERVAL '15 minutes')
       ON CONFLICT (attempt_key) DO UPDATE SET
         attempt_count = CASE
           WHEN auth_login_attempt.expires_at <= NOW() THEN 1
           ELSE auth_login_attempt.attempt_count + 1
         END,
         expires_at = CASE
           WHEN auth_login_attempt.expires_at <= NOW() THEN NOW() + INTERVAL '15 minutes'
           ELSE auth_login_attempt.expires_at
         END
       RETURNING attempt_count`,
      [attemptKey]
    );
    return Number(rows[0]?.attempt_count ?? 0);
  }
}
