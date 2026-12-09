-- =============================================================================
-- GTV Media Sales — Migration 022 : espace client et documents commerciaux
-- Unifie la lecture des documents historiques (devis du portail, commandes,
-- factures, avoirs) et des documents du module Ventes afin que l’espace client
-- présente une seule chronologie commerciale, sans dupliquer les données.
-- =============================================================================

-- 1. Accès performant au dossier annonceur depuis l’adresse de connexion.
CREATE INDEX IF NOT EXISTS idx_contact_email_lower_active
    ON contact (lower(email))
    WHERE deleted_at IS NULL;

-- 2. Les documents du module Ventes doivent toujours figer un destinataire.
--    On complète les documents existants avec le contact principal de l’annonceur.
UPDATE sales_document d
SET contact_id = (
    SELECT c.id
    FROM contact c
    WHERE c.advertiser_id = d.advertiser_id
      AND c.deleted_at IS NULL
      AND c.is_primary = TRUE
    ORDER BY c.created_at, c.id
    LIMIT 1
)
WHERE d.contact_id IS NULL
  AND EXISTS (
      SELECT 1
      FROM contact c
      WHERE c.advertiser_id = d.advertiser_id
        AND c.deleted_at IS NULL
        AND c.is_primary = TRUE
  );

-- 3. Maintenir le lien historique client ↔ annonceur/contact du portail.
UPDATE client cl
SET portal_contact_id = c.id
FROM contact c
WHERE cl.portal_contact_id IS NULL
  AND cl.advertiser_id = c.advertiser_id
  AND c.deleted_at IS NULL
  AND c.is_primary = TRUE;

-- 4. Vue de lecture commune au portail : une ligne par document commercial.
--    - SALES        : documents du module Ventes (source de référence).
--    - LEGACY_QUOTE : devis historique du pipeline de demandes.
--    - LEGACY_ORDER : bons de commande historiques.
--    - LEGACY_INVOICE / LEGACY_CREDIT_NOTE : facturation historique.
CREATE OR REPLACE VIEW v_client_portal_document AS
WITH portal_documents AS (
    -- 4.1 Documents du module Ventes.
    SELECT
        'SALES'::TEXT              AS source,
        d.id                       AS id,
        d.advertiser_id            AS advertiser_id,
        d.document_type::TEXT      AS document_type,
        COALESCE(d.number, d.document_type || '-' || upper(substr(d.id::TEXT, 1, 8)))::TEXT AS number,
        d.status::TEXT             AS status,
        d.display_status::TEXT     AS display_status,
        d.document_date::DATE      AS document_date,
        d.due_date::DATE           AS due_date,
        d.subject::TEXT            AS subject,
        d.external_reference::TEXT AS external_reference,
        d.total_ht::NUMERIC        AS total_ht,
        d.total_tva::NUMERIC       AS total_tva,
        d.total_css::NUMERIC       AS total_css,
        d.total_ttc::NUMERIC       AS total_ttc,
        d.paid_amount::NUMERIC     AS paid_amount,
        d.credited_amount::NUMERIC AS credited_amount,
        (CASE WHEN d.document_type = 'AVOIR' THEN 0 ELSE d.balance END)::NUMERIC AS balance,
        COALESCE(
            (SELECT s.value #>> '{}' FROM setting s WHERE s.key = 'currency'),
            'XAF'
        )::TEXT                    AS currency,
        parent.number::TEXT        AS parent_number,
        ('/client-portal/sales/documents/' || d.id || '/pdf')::TEXT AS pdf_url,
        (d.document_type = 'DEVIS' AND d.status = 'ENVOYE') AS can_decide,
        COALESCE(pay.data, '[]'::JSONB) AS payments,
        d.created_at               AS created_at
    FROM v_sales_document_balance d
    JOIN advertiser a ON a.id = d.advertiser_id AND a.deleted_at IS NULL
    LEFT JOIN sales_document parent ON parent.id = d.parent_id
    LEFT JOIN LATERAL (
        SELECT jsonb_agg(
                   jsonb_build_object(
                       'id', p.id,
                       'paymentDate', p.payment_date,
                       'amount', p.amount,
                       'method', p.method,
                       'reference', p.reference
                   ) ORDER BY p.payment_date DESC, p.created_at DESC
               ) AS data
        FROM sales_payment p
        WHERE p.document_id = d.id
    ) pay ON TRUE
    WHERE d.status <> 'BROUILLON'

    UNION ALL

    -- 4.2 Devis historiques du pipeline de demandes.
    SELECT
        'LEGACY_QUOTE'::TEXT,
        q.id,
        qr.advertiser_id,
        'DEVIS'::TEXT,
        COALESCE(q.quote_number, 'DEVIS-' || upper(substr(q.id::TEXT, 1, 8)))::TEXT,
        q.status::TEXT,
        CASE q.status
            WHEN 'SENT'     THEN 'ENVOYE'
            WHEN 'ACCEPTED' THEN 'ACCEPTE'
            WHEN 'REFUSED'  THEN 'REFUSE'
            WHEN 'EXPIRED'  THEN 'EXPIRE'
            ELSE q.status::TEXT
        END,
        q.created_at::DATE,
        q.valid_until::DATE,
        qr.objective::TEXT,
        qr.reference::TEXT,
        q.total_ht::NUMERIC,
        COALESCE(q.amount_tva, GREATEST(q.total_ttc - q.total_ht - COALESCE(q.amount_css, 0), 0))::NUMERIC,
        COALESCE(q.amount_css, 0)::NUMERIC,
        q.total_ttc::NUMERIC,
        0::NUMERIC,
        0::NUMERIC,
        q.total_ttc::NUMERIC,
        q.currency::TEXT,
        NULL::TEXT,
        ('/client-portal/quotes/' || q.id || '/pdf')::TEXT,
        FALSE,
        '[]'::JSONB,
        q.created_at
    FROM quote q
    JOIN quote_request qr ON qr.id = q.quote_request_id AND qr.deleted_at IS NULL
    JOIN advertiser a ON a.id = qr.advertiser_id AND a.deleted_at IS NULL
    WHERE q.status IN ('SENT', 'ACCEPTED', 'REFUSED', 'EXPIRED')

    UNION ALL

    -- 4.3 Bons de commande historiques.
    SELECT
        'LEGACY_ORDER'::TEXT,
        o.id,
        o.advertiser_id,
        'BON_COMMANDE'::TEXT,
        o.order_number::TEXT,
        o.status::TEXT,
        CASE o.status
            WHEN 'PENDING_SIGNATURE' THEN 'EN_ATTENTE_SIGNATURE'
            WHEN 'SIGNED'            THEN 'VALIDE'
            WHEN 'RECEIVED'          THEN 'RECU'
            WHEN 'ACCEPTED'          THEN 'VALIDE'
            WHEN 'COMPLETED'         THEN 'RECU'
            WHEN 'CANCELLED'         THEN 'ANNULE'
            WHEN 'REJECTED'          THEN 'REFUSE'
            ELSE o.status::TEXT
        END,
        o.created_at::DATE,
        NULL::DATE,
        qr.objective::TEXT,
        o.client_order_number::TEXT,
        o.amount_ht::NUMERIC,
        o.amount_tva::NUMERIC,
        o.amount_css::NUMERIC,
        o.amount_ttc::NUMERIC,
        0::NUMERIC,
        0::NUMERIC,
        0::NUMERIC,
        o.currency::TEXT,
        q.quote_number::TEXT,
        ('/client-portal/orders/' || o.id || '/pdf')::TEXT,
        FALSE,
        '[]'::JSONB,
        o.created_at
    FROM sales_order o
    JOIN advertiser a ON a.id = o.advertiser_id AND a.deleted_at IS NULL
    LEFT JOIN quote q ON q.id = o.quote_id
    LEFT JOIN quote_request qr ON qr.id = o.quote_request_id
    WHERE o.status <> 'DRAFT'

    UNION ALL

    -- 4.4 Factures historiques et leurs encaissements/avoirs.
    SELECT
        'LEGACY_INVOICE'::TEXT,
        i.id,
        i.advertiser_id,
        'FACTURE'::TEXT,
        i.invoice_number::TEXT,
        i.status::TEXT,
        CASE i.status
            WHEN 'ISSUED'    THEN 'A_ENCAISSER'
            WHEN 'PARTIAL'   THEN 'PARTIEL'
            WHEN 'PAID'      THEN 'PAYE'
            WHEN 'OVERDUE'   THEN 'RETARD'
            WHEN 'CANCELLED' THEN 'ANNULE'
            ELSE i.status::TEXT
        END,
        COALESCE(i.issued_at::DATE, i.created_at::DATE),
        i.due_date::DATE,
        qr.objective::TEXT,
        qr.reference::TEXT,
        i.amount_ht::NUMERIC,
        i.amount_tva::NUMERIC,
        i.amount_css::NUMERIC,
        i.amount_ttc::NUMERIC,
        COALESCE(pay.amount, 0)::NUMERIC,
        COALESCE(cn.amount, 0)::NUMERIC,
        GREATEST(i.amount_ttc - COALESCE(pay.amount, 0) - COALESCE(cn.amount, 0), 0)::NUMERIC,
        COALESCE(
            (SELECT s.value #>> '{}' FROM setting s WHERE s.key = 'currency'),
            'XAF'
        )::TEXT,
        q.quote_number::TEXT,
        ('/client-portal/invoices/' || i.id || '/pdf')::TEXT,
        FALSE,
        COALESCE(payjson.data, '[]'::JSONB),
        i.created_at
    FROM sales_invoice i
    JOIN advertiser a ON a.id = i.advertiser_id AND a.deleted_at IS NULL
    LEFT JOIN quote q ON q.id = i.quote_id
    LEFT JOIN quote_request qr ON qr.id = i.quote_request_id
    LEFT JOIN LATERAL (
        SELECT COALESCE(SUM(p.amount), 0) AS amount
        FROM invoice_payment p
        WHERE p.invoice_id = i.id
    ) pay ON TRUE
    LEFT JOIN LATERAL (
        SELECT COALESCE(SUM(n.amount_ttc), 0) AS amount
        FROM sales_credit_note n
        WHERE n.invoice_id = i.id AND n.status = 'ISSUED'
    ) cn ON TRUE
    LEFT JOIN LATERAL (
        SELECT jsonb_agg(
                   jsonb_build_object(
                       'id', p.id,
                       'paymentDate', p.paid_at,
                       'amount', p.amount,
                       'method', p.method,
                       'reference', p.reference
                   ) ORDER BY p.paid_at DESC
               ) AS data
        FROM invoice_payment p
        WHERE p.invoice_id = i.id
    ) payjson ON TRUE
    WHERE i.status <> 'DRAFT'

    UNION ALL

    -- 4.5 Avoirs historiques.
    SELECT
        'LEGACY_CREDIT_NOTE'::TEXT,
        n.id,
        i.advertiser_id,
        'AVOIR'::TEXT,
        n.credit_note_number::TEXT,
        n.status::TEXT,
        'IMPUTE'::TEXT,
        COALESCE(n.issued_at::DATE, n.created_at::DATE),
        NULL::DATE,
        n.reason::TEXT,
        NULL::TEXT,
        n.amount_ht::NUMERIC,
        n.amount_tva::NUMERIC,
        n.amount_css::NUMERIC,
        n.amount_ttc::NUMERIC,
        0::NUMERIC,
        0::NUMERIC,
        0::NUMERIC,
        n.currency::TEXT,
        i.invoice_number::TEXT,
        NULL::TEXT,
        FALSE,
        '[]'::JSONB,
        n.created_at
    FROM sales_credit_note n
    JOIN sales_invoice i ON i.id = n.invoice_id
    JOIN advertiser a ON a.id = i.advertiser_id AND a.deleted_at IS NULL
    WHERE n.status = 'ISSUED'
)
SELECT * FROM portal_documents;

COMMENT ON VIEW v_client_portal_document IS
    'Chronologie commerciale unique du portail client : documents Ventes et historique, montants encaissés, crédités et PDF.';
