-- =============================================================================
-- GTV Media Sales — Migration 026 : messagerie directe client ↔ commercial
-- Une conversation transverse par annonceur, indépendante des demandes de
-- devis. Le client peut écrire à l’équipe commerciale depuis son espace sans
-- devoir sélectionner une demande ; le commercial répond depuis sa messagerie.
-- Les fils historiques rattachés à `message`/`quote_request` restent inchangés.
-- =============================================================================

CREATE TABLE IF NOT EXISTS client_direct_message (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    advertiser_id UUID        NOT NULL REFERENCES advertiser(id) ON DELETE CASCADE,
    author_type   VARCHAR(10) NOT NULL CHECK (author_type IN ('CLIENT','SALES','SYSTEM')),
    author_id     UUID        REFERENCES "user"(id) ON DELETE SET NULL,
    body          TEXT        NOT NULL,
    read_at       TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT client_direct_message_body_check
        CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000)
);

-- Lecture chronologique d’une conversation et comptage des non-lus.
CREATE INDEX IF NOT EXISTS idx_client_direct_message_advertiser_created
    ON client_direct_message(advertiser_id, created_at);

CREATE INDEX IF NOT EXISTS idx_client_direct_message_unread
    ON client_direct_message(advertiser_id, author_type)
    WHERE read_at IS NULL;

-- Accélère la résolution du destinataire depuis l’adresse de connexion.
CREATE INDEX IF NOT EXISTS idx_contact_email_active_advertiser
    ON contact(lower(email), advertiser_id)
    WHERE deleted_at IS NULL;

COMMENT ON TABLE client_direct_message IS
    'Conversation directe entre un annonceur et l’équipe commerciale, hors demandes de devis.';
