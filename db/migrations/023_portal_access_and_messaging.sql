-- =============================================================================
-- GTV Media Sales — Migration 023 : accès portail et messagerie transverse
-- 1. Invitations d’activation et jetons de réinitialisation du mot de passe.
-- 2. Traçabilité des sessions (adresse IP, agent utilisateur) sans stocker de
--    secret en clair.
-- 3. Index de lecture pour la messagerie partagée entre le client, le
--    commercial et l’administration.
-- =============================================================================

CREATE TABLE IF NOT EXISTS client_portal_invitation (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(150) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  purpose VARCHAR(20) NOT NULL CHECK (purpose IN ('ACTIVATION','RESET')),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_by UUID REFERENCES "user"(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_client_portal_invitation_email
  ON client_portal_invitation(lower(email), created_at DESC);
CREATE INDEX IF NOT EXISTS idx_client_portal_invitation_active
  ON client_portal_invitation(lower(email), purpose)
  WHERE consumed_at IS NULL;

ALTER TABLE client_portal_session
  ADD COLUMN IF NOT EXISTS ip_address VARCHAR(64),
  ADD COLUMN IF NOT EXISTS user_agent VARCHAR(255);

-- Accélère l’affichage des conversations et le comptage des messages non lus.
CREATE INDEX IF NOT EXISTS idx_message_quote_request_created
  ON message(quote_request_id, created_at);
CREATE INDEX IF NOT EXISTS idx_message_unread_external
  ON message(quote_request_id, author_type)
  WHERE read_at IS NULL AND is_internal = FALSE;

-- Les profils visiteurs promus en clients gardent la même identité de contact,
-- ce qui relie automatiquement leurs demandes publiques à l’espace client.
CREATE INDEX IF NOT EXISTS idx_contact_advertiser_email_active
  ON contact(advertiser_id, lower(email))
  WHERE deleted_at IS NULL;
