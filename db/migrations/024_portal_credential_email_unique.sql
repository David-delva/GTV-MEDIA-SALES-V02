-- =============================================================================
-- GTV Media Sales — Migration 024 : unicité de l’e-mail du portail
-- Les identifiants de connexion sont toujours comparés en minuscules. Cet
-- index garantit qu’une même adresse ne peut pas avoir deux mots de passe
-- selon la casse utilisée par le contact annonceur.
-- =============================================================================

BEGIN;

-- Fusionne d’éventuels doublons historiques en conservant une seule ligne.
DELETE FROM client_portal_credential older
USING client_portal_credential newer
WHERE lower(older.email) = lower(newer.email)
  AND older.ctid < newer.ctid;

UPDATE client_portal_credential
SET email = lower(email)
WHERE email <> lower(email);

CREATE UNIQUE INDEX IF NOT EXISTS idx_client_portal_credential_email_unique
  ON client_portal_credential(lower(email));

COMMIT;
