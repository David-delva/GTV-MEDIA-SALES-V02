import { Pool, PoolClient } from 'pg';
import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import { AppError } from '../errors/AppError';
import { sendNotificationEmail } from '../../utils/smtpMailer';

export type PortalInvitationPurpose = 'ACTIVATION' | 'RESET';
export type PortalAuthMethod = 'OTP' | 'PASSWORD';

type Db = Pool | PoolClient;

export interface PortalContactIdentity {
  contactId: string;
  advertiserId: string;
  email: string;
  companyName: string;
  clientId: string | null;
  clientActive: boolean;
  hasPassword: boolean;
}

export interface CreatedPortalInvitation {
  token: string;
  email: string;
  companyName: string;
  purpose: PortalInvitationPurpose;
  expiresAt: string;
}

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{40,60}$/;

/**
 * Accès au portail annonceur.
 *
 * Ce service centralise la recherche d’identité (contact → annonceur →
 * éventuel client), la création de liens d’activation/réinitialisation et
 * l’émission de sessions. Les contrôleurs restent responsables du rendu HTTP.
 */
export class ClientPortalAccessService {
  constructor(private readonly db: Pool) {}

  async findPortalIdentity(email: string, db: Db = this.db): Promise<PortalContactIdentity | null> {
    const { rows } = await db.query(
      `SELECT c.id AS contact_id,c.advertiser_id,c.email,a.company_name,
              cl.id AS client_id,cl.is_active AS client_active,
              EXISTS(
                SELECT 1 FROM client_portal_credential p
                WHERE lower(p.email)=lower(c.email)
              ) AS has_password
       FROM contact c
       JOIN advertiser a ON a.id=c.advertiser_id
       LEFT JOIN LATERAL (
         SELECT client_row.id,client_row.is_active
         FROM client client_row
         WHERE client_row.portal_contact_id=c.id
         ORDER BY client_row.is_active DESC,client_row.created_at ASC
         LIMIT 1
       ) cl ON TRUE
       WHERE lower(c.email)=lower($1)
         AND c.deleted_at IS NULL
         AND a.deleted_at IS NULL
         AND a.archived_at IS NULL
       ORDER BY (cl.is_active IS TRUE) DESC,c.is_visitor_profile ASC,c.created_at ASC
       LIMIT 1`,
      [email]
    );
    const row = rows[0];
    if (!row) return null;
    return {
      contactId: String(row.contact_id),
      advertiserId: String(row.advertiser_id),
      email: String(row.email),
      companyName: String(row.company_name),
      clientId: row.client_id ? String(row.client_id) : null,
      clientActive: row.client_active === null || row.client_active === undefined
        ? true
        : Boolean(row.client_active),
      hasPassword: Boolean(row.has_password),
    };
  }

  async hasPortalAccess(email: string, db: Db = this.db): Promise<boolean> {
    const identity = await this.findPortalIdentity(email, db);
    return Boolean(identity && (!identity.clientId || identity.clientActive));
  }

  async createInvitation(
    email: string,
    purpose: PortalInvitationPurpose,
    createdBy: string | null = null
  ): Promise<CreatedPortalInvitation | null> {
    const identity = await this.findPortalIdentity(email);
    if (!identity || (identity.clientId && !identity.clientActive)) return null;

    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const validity = purpose === 'ACTIVATION' ? '7 days' : '60 minutes';

    await this.db.query(
      `UPDATE client_portal_invitation SET consumed_at=NOW()
       WHERE lower(email)=lower($1) AND purpose=$2 AND consumed_at IS NULL`,
      [identity.email, purpose]
    );
    const { rows } = await this.db.query(
      `INSERT INTO client_portal_invitation(email,token_hash,purpose,expires_at,created_by)
       VALUES($1,$2,$3,NOW()+$4::interval,$5)
       RETURNING expires_at`,
      [identity.email, tokenHash, purpose, validity, createdBy]
    );

    return {
      token,
      email: identity.email,
      companyName: identity.companyName,
      purpose,
      expiresAt: new Date(rows[0].expires_at).toISOString(),
    };
  }

  invitationUrl(invitation: CreatedPortalInvitation): string {
    const base = (process.env.APP_URL || 'http://localhost:5173').replace(/\/+$/, '');
    const parameter = invitation.purpose === 'ACTIVATION' ? 'activation' : 'reset';
    return `${base}/espace-client?${parameter}=${encodeURIComponent(invitation.token)}`;
  }

  async sendInvitation(invitation: CreatedPortalInvitation): Promise<boolean> {
    const url = this.invitationUrl(invitation);
    const subject = invitation.purpose === 'ACTIVATION'
      ? 'Activez votre espace client GTV Media Sales'
      : 'Réinitialisez votre mot de passe GTV Media Sales';
    const validity = invitation.purpose === 'ACTIVATION' ? '7 jours' : '1 heure';
    const body = [
      `Bonjour ${invitation.companyName},`,
      '',
      invitation.purpose === 'ACTIVATION'
        ? 'Votre espace client GTV Media Sales est prêt. Choisissez votre mot de passe pour accéder à vos devis, commandes, factures et messages.'
        : 'Une réinitialisation de votre mot de passe a été demandée pour votre espace client GTV Media Sales.',
      '',
      url,
      '',
      `Ce lien est valable ${validity} et ne peut être utilisé qu’une seule fois.`,
      'Si vous n’êtes pas à l’origine de cette demande, ignorez ce message.',
      '',
      'GTV Media Sales',
    ].join('\n');

    try {
      await sendNotificationEmail(invitation.email, subject, body);
      return true;
    } catch (error) {
      console.error('[PORTAL_INVITATION_EMAIL_FAILED]', error);
      return false;
    }
  }

  async requestPasswordReset(email: string): Promise<{ sent: boolean; invitation: CreatedPortalInvitation | null }> {
    const identity = await this.findPortalIdentity(email);
    if (!identity || (identity.clientId && !identity.clientActive)) {
      return { sent: false, invitation: null };
    }
    const recent = await this.db.query(
      `SELECT COUNT(*)::int AS count FROM client_portal_invitation
       WHERE lower(email)=lower($1) AND created_at>NOW()-INTERVAL '10 minutes'`,
      [email]
    );
    if (Number(recent.rows[0]?.count ?? 0) >= 3) return { sent: false, invitation: null };

    const invitation = await this.createInvitation(email, 'RESET');
    if (!invitation) return { sent: false, invitation: null };
    const sent = await this.sendInvitation(invitation);
    return { sent, invitation };
  }

  async consumeInvitation(
    token: string,
    purpose: PortalInvitationPurpose,
    password: string
  ): Promise<{ token: string; email: string; expiresInDays: number }> {
    if (!TOKEN_PATTERN.test(token)) throw invitationError();
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const connection = await this.db.connect();
    let started = false;
    try {
      await connection.query('BEGIN');
      started = true;
      const { rows } = await connection.query(
        `SELECT id,email FROM client_portal_invitation
         WHERE token_hash=$1 AND purpose=$2 AND consumed_at IS NULL AND expires_at>NOW()
         FOR UPDATE`,
        [tokenHash, purpose]
      );
      if (!rows[0]) {
        await connection.query('ROLLBACK');
        started = false;
        throw invitationError();
      }
      const identity = await this.findPortalIdentity(String(rows[0].email), connection);
      if (!identity || (identity.clientId && !identity.clientActive)) {
        await connection.query('ROLLBACK');
        started = false;
        throw invitationError();
      }
      const passwordHash = await bcrypt.hash(password, 12);

      await this.savePassword(identity.email, passwordHash, connection);
      await connection.query(
        `UPDATE client_portal_session SET revoked_at=NOW()
         WHERE lower(email)=lower($1) AND revoked_at IS NULL`,
        [identity.email]
      );
      await connection.query(
        'UPDATE client_portal_invitation SET consumed_at=NOW() WHERE id=$1',
        [rows[0].id]
      );
      await connection.query(
        'DELETE FROM client_portal_login_attempt WHERE attempt_key=$1',
        [createHash('sha256').update(identity.email.toLowerCase()).digest('hex')]
      );

      const session = await this.issueSession(identity.email, 'PASSWORD', connection);
      await connection.query('COMMIT');
      started = false;
      return session;
    } catch (error) {
      if (started) await connection.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      connection.release();
    }
  }

  async issueSession(
    email: string,
    authMethod: PortalAuthMethod,
    db: Db = this.db
  ): Promise<{ token: string; email: string; expiresInDays: number }> {
    const normalizedEmail = email.trim().toLowerCase();
    await db.query(
      `DELETE FROM client_portal_session
       WHERE expires_at<=NOW() OR (revoked_at IS NOT NULL AND revoked_at<NOW()-INTERVAL '7 days')`
    );
    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await db.query(
      `INSERT INTO client_portal_session(token_hash,email,expires_at,auth_method)
       VALUES($1,$2,NOW()+INTERVAL '30 days',$3)`,
      [tokenHash, normalizedEmail, authMethod]
    );
    return { token, email: normalizedEmail, expiresInDays: 30 };
  }

  /**
   * Enregistre un mot de passe sans créer de doublon de casse : l’e-mail est
   * comparé en minuscules et la ligne existante est mise à jour par sa clé.
   */
  async savePassword(email: string, passwordHash: string, db: Db = this.db): Promise<void> {
    const existing = await db.query(
      `SELECT email FROM client_portal_credential
       WHERE lower(email)=lower($1)
       ORDER BY updated_at DESC
       LIMIT 1`,
      [email]
    );
    if (existing.rows[0]) {
      await db.query(
        `UPDATE client_portal_credential
         SET password_hash=$2,updated_at=NOW()
         WHERE email=$1`,
        [String(existing.rows[0].email), passwordHash]
      );
      return;
    }
    await db.query(
      `INSERT INTO client_portal_credential(email,password_hash,updated_at)
       VALUES($1,$2,NOW())`,
      [email.trim().toLowerCase(), passwordHash]
    );
  }
}

function invitationError(): AppError {
  return new AppError(
    'CLIENT_PORTAL_INVITATION_INVALID',
    'Ce lien d’accès est invalide, expiré ou déjà utilisé. Demandez un nouveau lien.',
    400
  );
}
