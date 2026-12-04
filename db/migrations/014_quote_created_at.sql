-- 014 : colonne created_at manquante sur quote (utilisée par le portail client et le pipeline)
ALTER TABLE quote ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ;

-- Backfill approximatif pour les devis déjà en base : date de soumission de la demande
UPDATE quote q
SET created_at = COALESCE(qr.submitted_at, q.sent_at, NOW())
FROM quote_request qr
WHERE qr.id = q.quote_request_id AND q.created_at IS NULL;

ALTER TABLE quote ALTER COLUMN created_at SET DEFAULT NOW();
ALTER TABLE quote ALTER COLUMN created_at SET NOT NULL;