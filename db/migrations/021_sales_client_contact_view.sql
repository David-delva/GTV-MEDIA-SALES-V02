-- =============================================================================
-- GTV Media Sales — Migration 021 : contact principal exposé au module Ventes
-- Permet de préremplir le contact destinataire d’un devis/facture et de le
-- figer sur le document au moment de sa création.
-- =============================================================================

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
    GREATEST(
        COALESCE(inv.invoiced_ttc, 0) - COALESCE(pay.paid_ttc, 0) - COALESCE(inv.credited_ttc, 0),
        0
    )::NUMERIC(16,2) AS balance,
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
    SELECT COUNT(*) AS document_count, MAX(d.created_at) AS last_document_at
    FROM sales_document d
    WHERE d.advertiser_id = a.id
) docs ON TRUE
WHERE a.deleted_at IS NULL;

COMMENT ON VIEW v_sales_customer_summary IS
    'Situation commerciale par annonceur : facturé, encaissé, avoirs, solde, activité et contact principal.';
