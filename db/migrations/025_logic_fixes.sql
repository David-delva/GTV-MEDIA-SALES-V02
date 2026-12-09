-- =============================================================================
-- GTV Media Sales — Migration 025 : cohérence des soldes, clients et devis
-- 1. Une facture annulée a un solde dû égal à 0 dans v_sales_document_balance
--    et dans v_client_portal_document.
-- 2. Le solde client dans v_sales_customer_summary somme le reste dû facture
--    par facture (un avoir sur une facture déjà payée ne réduit pas le solde
--    d'une autre facture impayée).
-- 3. Les devis historiques envoyés (LEGACY_QUOTE) peuvent être acceptés ou
--    refusés depuis le portail client.
-- 4. Rattrapage des codes client et contacts principaux créés via /admin/clients.
-- =============================================================================

BEGIN;

-- 1. Rattrapage des clients créés sans code métier ou sans contact principal.
WITH missing_code AS (
    SELECT id
    FROM advertiser
    WHERE code IS NULL AND deleted_at IS NULL
    ORDER BY created_at, id
)
UPDATE advertiser a
SET code = 'CLI-' || LPAD(nextval('sales_client_code_seq')::TEXT, 6, '0')
FROM missing_code m
WHERE a.id = m.id;

UPDATE contact c
SET is_primary = TRUE
FROM client cl
WHERE cl.portal_contact_id = c.id
  AND c.deleted_at IS NULL
  AND c.is_primary = FALSE
  AND NOT EXISTS (
      SELECT 1 FROM contact p
      WHERE p.advertiser_id = c.advertiser_id
        AND p.is_primary = TRUE
        AND p.deleted_at IS NULL
  );

-- 2. Vue v_sales_document_balance : solde nul pour tout document annulé.
CREATE OR REPLACE VIEW v_sales_document_balance AS
SELECT
    d.*,
    COALESCE(p.paid_amount, 0)::NUMERIC(16,2)     AS paid_amount,
    COALESCE(c.credited_amount, 0)::NUMERIC(16,2) AS credited_amount,
    (CASE
        WHEN d.status = 'ANNULE' THEN 0
        ELSE GREATEST(
            d.total_ttc - COALESCE(p.paid_amount, 0) - COALESCE(c.credited_amount, 0),
            0
        )
    END)::NUMERIC(16,2) AS balance,
    CASE
        WHEN d.status = 'BROUILLON' THEN 'BROUILLON'
        WHEN d.document_type = 'AVOIR' THEN
            CASE d.status WHEN 'VALIDE' THEN 'IMPUTE' ELSE d.status END
        WHEN d.document_type IN ('DEVIS','BON_COMMANDE') THEN d.status
        WHEN d.document_type = 'FACTURE' AND d.status = 'ANNULE' THEN 'ANNULE'
        WHEN d.document_type = 'FACTURE' THEN
            CASE
                WHEN COALESCE(p.paid_amount, 0) + COALESCE(c.credited_amount, 0) >= d.total_ttc - 0.01
                     AND COALESCE(p.paid_amount, 0) = 0 THEN 'ANNULE'
                WHEN COALESCE(p.paid_amount, 0) + COALESCE(c.credited_amount, 0) >= d.total_ttc - 0.01 THEN 'PAYE'
                WHEN d.due_date IS NOT NULL AND d.due_date < CURRENT_DATE THEN 'RETARD'
                WHEN COALESCE(p.paid_amount, 0) + COALESCE(c.credited_amount, 0) > 0 THEN 'PARTIEL'
                ELSE 'A_ENCAISSER'
            END
        ELSE d.status
    END AS display_status
FROM sales_document d
LEFT JOIN LATERAL (
    SELECT SUM(amount) AS paid_amount
    FROM sales_payment
    WHERE document_id = d.id
) p ON TRUE
LEFT JOIN LATERAL (
    SELECT SUM(total_ttc) AS credited_amount
    FROM sales_document credit
    WHERE credit.parent_id = d.id
      AND credit.document_type = 'AVOIR'
      AND credit.status IN ('VALIDE','IMPUTE')
) c ON TRUE;

-- 3. Vue v_sales_customer_summary : solde calculé facture par facture.
CREATE OR REPLACE VIEW v_sales_customer_summary AS
SELECT
    a.id,
    a.company_name,
    a.code,
    a.kind,
    a.sector_code,
    a.city,
    a.country,
    a.tax_id,
    a.rccm,
    a.phone,
    a.address,
    a.notes,
    a.archived_at,
    a.created_at,
    ct.full_name AS contact_name,
    ct.email     AS contact_email,
    ct.phone     AS contact_phone,
    COALESCE(inv.invoiced_ttc, 0)::NUMERIC(16,2) AS invoiced_ttc,
    COALESCE(pay.paid_ttc, 0)::NUMERIC(16,2)     AS paid_ttc,
    COALESCE(inv.credited_ttc, 0)::NUMERIC(16,2) AS credited_ttc,
    COALESCE(bal.open_balance, 0)::NUMERIC(16,2) AS balance,
    COALESCE(docs.document_count, 0) AS document_count,
    docs.last_document_at,
    ct.id AS contact_id,
    ct."function" AS contact_function
FROM advertiser a
LEFT JOIN LATERAL (
    SELECT c.id, c.full_name, c.email, c.phone, c."function"
    FROM contact c
    WHERE c.advertiser_id = a.id
      AND c.deleted_at IS NULL
      AND c.is_primary = TRUE
    ORDER BY c.created_at, c.id
    LIMIT 1
) ct ON TRUE
LEFT JOIN LATERAL (
    SELECT
        COALESCE(SUM(total_ttc) FILTER (
            WHERE document_type = 'FACTURE' AND status = 'VALIDE'
        ), 0) AS invoiced_ttc,
        COALESCE(SUM(total_ttc) FILTER (
            WHERE document_type = 'AVOIR' AND status IN ('VALIDE','IMPUTE')
        ), 0) AS credited_ttc
    FROM sales_document d
    WHERE d.advertiser_id = a.id
) inv ON TRUE
LEFT JOIN LATERAL (
    SELECT COALESCE(SUM(p.amount), 0) AS paid_ttc
    FROM sales_payment p
    JOIN sales_document f ON f.id = p.document_id
    WHERE f.advertiser_id = a.id
      AND f.document_type = 'FACTURE'
      AND f.status = 'VALIDE'
) pay ON TRUE
LEFT JOIN LATERAL (
    SELECT COALESCE(SUM(b.balance), 0) AS open_balance
    FROM v_sales_document_balance b
    WHERE b.advertiser_id = a.id
      AND b.document_type = 'FACTURE'
      AND b.status = 'VALIDE'
) bal ON TRUE
LEFT JOIN LATERAL (
    SELECT COUNT(*) AS document_count, MAX(d.created_at) AS last_document_at
    FROM sales_document d
    WHERE d.advertiser_id = a.id
) docs ON TRUE
WHERE a.deleted_at IS NULL;

-- 4. Vue v_client_portal_document : décision sur LEGACY_QUOTE et solde 0 sur facture annulée.
CREATE OR REPLACE VIEW v_client_portal_document AS
WITH portal_documents AS (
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
        (q.status = 'SENT'),
        '[]'::JSONB,
        q.created_at
    FROM quote q
    JOIN quote_request qr ON qr.id = q.quote_request_id AND qr.deleted_at IS NULL
    JOIN advertiser a ON a.id = qr.advertiser_id AND a.deleted_at IS NULL
    WHERE q.status IN ('SENT', 'ACCEPTED', 'REFUSED', 'EXPIRED')

    UNION ALL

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
        (CASE
            WHEN i.status = 'CANCELLED' THEN 0
            ELSE GREATEST(i.amount_ttc - COALESCE(pay.amount, 0) - COALESCE(cn.amount, 0), 0)
        END)::NUMERIC,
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

COMMIT;
