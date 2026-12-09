-- =============================================================================
-- GTV Media Sales — Migration 020 : Domaine Ventes (back-office)
-- -----------------------------------------------------------------------------
-- Objet : porter dans PostgreSQL le module « ventes » de GTV Gestion :
--   • clients / annonceurs (identité, contact principal, NIF, RCCM, archivage)
--   • catalogue de prestations (hors grilles tarifaires médias)
--   • documents commerciaux unifiés : devis, bon de commande, facture, avoir
--   • lignes de document, remise globale, commission d'agence, TVA et CSS
--   • encaissements, statuts dérivés, conversions, traçabilité
--
-- Principes :
--   • migration additive : aucune table ni donnée existante n'est supprimée ;
--   • les annonceurs et contacts existants sont réutilisés (pas de doublon) ;
--   • les totaux sont calculés côté serveur puis contrôlés par contraintes ;
--   • la numérotation est atomique et sans trou par type/année ;
--   • les avoirs et encaissements sont bornés par des triggers PostgreSQL.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. CLIENTS / ANNONCEURS
--    On enrichit advertiser, déjà utilisé par le pipeline commercial, plutôt
--    que de créer une seconde table de clients.
-- -----------------------------------------------------------------------------
ALTER TABLE advertiser
    ADD COLUMN IF NOT EXISTS code        VARCHAR(30),
    ADD COLUMN IF NOT EXISTS kind        VARCHAR(60),
    ADD COLUMN IF NOT EXISTS phone       VARCHAR(30),
    ADD COLUMN IF NOT EXISTS address     VARCHAR(255),
    ADD COLUMN IF NOT EXISTS rccm        VARCHAR(50),
    ADD COLUMN IF NOT EXISTS notes       TEXT,
    ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS uq_advertiser_code
    ON advertiser (lower(code))
    WHERE code IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_advertiser_sales_active
    ON advertiser (company_name)
    WHERE deleted_at IS NULL AND archived_at IS NULL;

-- Contact principal : un seul contact actif marqué principal par annonceur.
ALTER TABLE contact
    ADD COLUMN IF NOT EXISTS is_primary BOOLEAN NOT NULL DEFAULT FALSE;

WITH first_contact AS (
    SELECT id,
           ROW_NUMBER() OVER (PARTITION BY advertiser_id ORDER BY created_at, id) AS rank
    FROM contact
    WHERE deleted_at IS NULL
)
UPDATE contact c
SET is_primary = TRUE
FROM first_contact f
WHERE c.id = f.id
  AND f.rank = 1
  AND NOT EXISTS (
      SELECT 1 FROM contact p
      WHERE p.advertiser_id = c.advertiser_id
        AND p.is_primary = TRUE
        AND p.deleted_at IS NULL
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_contact_primary
    ON contact (advertiser_id)
    WHERE is_primary = TRUE AND deleted_at IS NULL;

CREATE SEQUENCE IF NOT EXISTS sales_client_code_seq START WITH 1;

-- Reprise des clients existants : attribution d’un code métier stable.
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

COMMENT ON COLUMN advertiser.code IS 'Code client métier (CLI-000001), unique par établissement.';
COMMENT ON COLUMN advertiser.kind IS 'Catégorie du client : annonceur, agence, institution, particulier…';
COMMENT ON COLUMN advertiser.archived_at IS 'Archivage métier : le client reste consultable mais n’est plus proposé.';
COMMENT ON COLUMN contact.is_primary IS 'Contact principal utilisé par défaut sur les documents de vente.';

-- -----------------------------------------------------------------------------
-- 2. CATALOGUE DE PRESTATIONS
--    Complète les grilles tarifaires médias (rate_card) par des prestations
--    libres : production, location, couverture d’événement, etc.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sales_catalogue_item (
    id          UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    code        VARCHAR(30),
    name        VARCHAR(200)  NOT NULL,
    category    VARCHAR(80),
    usage       VARCHAR(12)   NOT NULL DEFAULT 'vente'
                    CHECK (usage IN ('vente','achat','les_deux')),
    unit        VARCHAR(30)   NOT NULL DEFAULT 'unité',
    unit_price  NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
    description TEXT,
    is_active   BOOLEAN       NOT NULL DEFAULT TRUE,
    created_by  UUID          REFERENCES "user"(id),
    created_at  TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_sales_catalogue_code
    ON sales_catalogue_item (lower(code))
    WHERE code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sales_catalogue_active
    ON sales_catalogue_item (is_active, category, name);

DROP TRIGGER IF EXISTS trg_sales_catalogue_updated_at ON sales_catalogue_item;
CREATE TRIGGER trg_sales_catalogue_updated_at
    BEFORE UPDATE ON sales_catalogue_item
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO sales_catalogue_item (code, name, category, usage, unit, unit_price, description)
SELECT v.code, v.name, v.category, 'vente', v.unit, 0, v.description
FROM (VALUES
    ('PUB-15',      'Spot publicitaire 15 s',                 'Publicité (spots)',              'passage',  'Spot de 15 secondes, diffusion TV.'),
    ('PUB-30',      'Spot publicitaire 30 s',                 'Publicité (spots)',              'passage',  'Spot de 30 secondes, diffusion TV.'),
    ('PUB-30-PT',   'Spot publicitaire 30 s — prime time',    'Publicité (spots)',              'passage',  'Spot de 30 secondes en première partie de soirée.'),
    ('PAR-EMI',     'Parrainage d’émission',                  'Parrainage',                     'mois',     'Parrainage éditorial avec billboards.'),
    ('PUBLI-REP',   'Publireportage',                         'Publireportage',                 'diffusion','Reportage commercial de plusieurs minutes.'),
    ('COUV-EVT',    'Couverture d’événement',                 'Couverture / production',        'forfait',  'Tournage, montage et diffusion d’un événement.'),
    ('PROD-SPOT',   'Production de spot',                     'Couverture / production',        'forfait',  'Création et production d’un spot publicitaire.'),
    ('LOC-STUDIO',  'Location de studio',                      'Location (studio, matériel)',    'jour',     'Mise à disposition d’un studio de production.'),
    ('LOC-CAR',     'Location de car régie',                  'Location (studio, matériel)',    'jour',     'Car régie avec équipe technique.')
) AS v(code, name, category, unit, description)
WHERE NOT EXISTS (
    SELECT 1 FROM sales_catalogue_item existing
    WHERE existing.code IS NOT NULL AND lower(existing.code) = lower(v.code)
);

COMMENT ON TABLE sales_catalogue_item IS 'Catalogue des prestations vendues, distinct des grilles tarifaires médias.';

-- -----------------------------------------------------------------------------
-- 3. NUMÉROTATION ATOMIQUE DES DOCUMENTS
--    La séquence est consommée dans la transaction de validation : le numéro
--    est unique et sans trou, même en cas de validations concurrentes.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sales_number_sequence (
    document_type VARCHAR(20) NOT NULL,
    year          SMALLINT    NOT NULL CHECK (year BETWEEN 2000 AND 9999),
    last_value    BIGINT      NOT NULL DEFAULT 0 CHECK (last_value >= 0),
    PRIMARY KEY (document_type, year)
);

CREATE OR REPLACE FUNCTION next_sales_document_number(
    p_document_type TEXT,
    p_year          INT,
    p_prefix        TEXT
) RETURNS TEXT
LANGUAGE plpgsql AS $$
DECLARE
    v_next BIGINT;
BEGIN
    INSERT INTO sales_number_sequence (document_type, year, last_value)
    VALUES (p_document_type, p_year, 1)
    ON CONFLICT (document_type, year)
    DO UPDATE SET last_value = sales_number_sequence.last_value + 1
    RETURNING last_value INTO v_next;

    RETURN p_prefix || '-' || p_year::TEXT || '-' || LPAD(v_next::TEXT, 6, '0');
END;
$$;

COMMENT ON FUNCTION next_sales_document_number(TEXT, INT, TEXT)
    IS 'Réserve le prochain numéro de document commercial pour un type et une année.';

-- -----------------------------------------------------------------------------
-- 4. DOCUMENTS COMMERCIAUX
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sales_document (
    id                 UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    document_type      VARCHAR(20)   NOT NULL,
    number             VARCHAR(40)   UNIQUE,
    status             VARCHAR(20)   NOT NULL DEFAULT 'BROUILLON',
    advertiser_id      UUID          NOT NULL REFERENCES advertiser(id),
    contact_id         UUID          REFERENCES contact(id),
    parent_id          UUID          REFERENCES sales_document(id) ON DELETE SET NULL,
    source_quote_id    UUID          REFERENCES quote(id) ON DELETE SET NULL,
    document_date      DATE          NOT NULL DEFAULT CURRENT_DATE,
    due_date           DATE,
    subject            VARCHAR(255),
    period_start       DATE,
    period_end         DATE,
    external_reference VARCHAR(100),
    global_discount_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
    commission_pct      NUMERIC(5,2) NOT NULL DEFAULT 0,
    apply_tva           BOOLEAN      NOT NULL DEFAULT TRUE,
    tva_rate            NUMERIC(5,2) NOT NULL DEFAULT 0,
    apply_css           BOOLEAN      NOT NULL DEFAULT TRUE,
    css_rate            NUMERIC(5,2) NOT NULL DEFAULT 0,
    total_gross         NUMERIC(16,2) NOT NULL DEFAULT 0,
    total_discount      NUMERIC(16,2) NOT NULL DEFAULT 0,
    total_commission    NUMERIC(16,2) NOT NULL DEFAULT 0,
    total_ht            NUMERIC(16,2) NOT NULL DEFAULT 0,
    total_tva           NUMERIC(16,2) NOT NULL DEFAULT 0,
    total_css           NUMERIC(16,2) NOT NULL DEFAULT 0,
    total_ttc           NUMERIC(16,2) NOT NULL DEFAULT 0,
    terms              TEXT,
    notes              TEXT,
    created_by         UUID          REFERENCES "user"(id),
    validated_at       TIMESTAMPTZ,
    created_at         TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ   NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_sales_document_type
        CHECK (document_type IN ('DEVIS','BON_COMMANDE','FACTURE','AVOIR')),

    CONSTRAINT chk_sales_document_status
        CHECK (
            (document_type = 'DEVIS'         AND status IN ('BROUILLON','ENVOYE','ACCEPTE','REFUSE','ANNULE')) OR
            (document_type = 'BON_COMMANDE'  AND status IN ('BROUILLON','VALIDE','RECU','FACTURE','ANNULE')) OR
            (document_type = 'FACTURE'       AND status IN ('BROUILLON','VALIDE','ANNULE')) OR
            (document_type = 'AVOIR'         AND status IN ('BROUILLON','VALIDE','IMPUTE'))
        ),

    CONSTRAINT chk_sales_document_percent
        CHECK (global_discount_pct BETWEEN 0 AND 100
           AND commission_pct BETWEEN 0 AND 100
           AND tva_rate BETWEEN 0 AND 100
           AND css_rate BETWEEN 0 AND 100),

    CONSTRAINT chk_sales_document_dates
        CHECK ((due_date IS NULL OR due_date >= document_date)
           AND (period_end IS NULL OR period_start IS NULL OR period_end >= period_start)),

    CONSTRAINT chk_sales_document_totals
        CHECK (total_gross >= 0 AND total_discount >= 0 AND total_commission >= 0
           AND total_ht >= 0 AND total_tva >= 0 AND total_css >= 0 AND total_ttc >= 0
           AND ABS(total_ht - (total_gross - total_discount - total_commission)) < 0.01
           AND ABS(total_ttc - (total_ht + total_tva + total_css)) < 0.01),

    CONSTRAINT chk_sales_document_tax_coherence
        CHECK ((apply_tva OR total_tva = 0) AND (apply_css OR total_css = 0))
);

CREATE INDEX IF NOT EXISTS idx_sales_document_type_date
    ON sales_document (document_type, document_date DESC);
CREATE INDEX IF NOT EXISTS idx_sales_document_advertiser
    ON sales_document (advertiser_id, document_date DESC);
CREATE INDEX IF NOT EXISTS idx_sales_document_parent
    ON sales_document (parent_id);
CREATE INDEX IF NOT EXISTS idx_sales_document_status
    ON sales_document (status, document_type);

DROP TRIGGER IF EXISTS trg_sales_document_updated_at ON sales_document;
CREATE TRIGGER trg_sales_document_updated_at
    BEFORE UPDATE ON sales_document
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE sales_document IS 'Documents commerciaux : devis, bon de commande, facture et avoir.';
COMMENT ON COLUMN sales_document.parent_id IS 'Document d’origine : devis → bon de commande/facture, facture → avoir.';
COMMENT ON COLUMN sales_document.total_ht IS 'Montant net HT après remise globale et commission d’agence.';
COMMENT ON COLUMN sales_document.total_ttc IS 'total_ht + TVA + CSS.';

-- -----------------------------------------------------------------------------
-- 5. LIGNES DE DOCUMENT
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sales_document_line (
    id                UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id       UUID          NOT NULL REFERENCES sales_document(id) ON DELETE CASCADE,
    position          INT           NOT NULL DEFAULT 0,
    catalogue_item_id UUID          REFERENCES sales_catalogue_item(id) ON DELETE SET NULL,
    description       TEXT          NOT NULL,
    quantity          NUMERIC(12,3) NOT NULL DEFAULT 1,
    unit              VARCHAR(30),
    unit_price        NUMERIC(14,2) NOT NULL DEFAULT 0,
    discount_pct      NUMERIC(5,2)  NOT NULL DEFAULT 0,
    line_total        NUMERIC(16,2) GENERATED ALWAYS AS (
                          ROUND(quantity * unit_price * (1 - discount_pct / 100.0), 2)
                      ) STORED,

    CONSTRAINT chk_sales_line_quantity CHECK (quantity > 0),
    CONSTRAINT chk_sales_line_price    CHECK (unit_price >= 0),
    CONSTRAINT chk_sales_line_discount CHECK (discount_pct BETWEEN 0 AND 100)
);

CREATE INDEX IF NOT EXISTS idx_sales_line_document
    ON sales_document_line (document_id, position, id);
CREATE INDEX IF NOT EXISTS idx_sales_line_catalogue
    ON sales_document_line (catalogue_item_id)
    WHERE catalogue_item_id IS NOT NULL;

COMMENT ON COLUMN sales_document_line.line_total IS 'Montant HT de la ligne, calculé et stocké par PostgreSQL.';

-- -----------------------------------------------------------------------------
-- 6. ENCAISSEMENTS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sales_payment (
    id           UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id  UUID          NOT NULL REFERENCES sales_document(id) ON DELETE CASCADE,
    payment_date DATE          NOT NULL DEFAULT CURRENT_DATE,
    amount       NUMERIC(14,2) NOT NULL CHECK (amount > 0),
    method       VARCHAR(20)   NOT NULL DEFAULT 'VIREMENT'
                     CHECK (method IN ('VIREMENT','CHEQUE','ESPECES','MOBILE_MONEY','COMPENSATION','AUTRE')),
    reference    VARCHAR(120),
    notes        VARCHAR(1000),
    created_by   UUID          REFERENCES "user"(id),
    created_at   TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sales_payment_document
    ON sales_payment (document_id, payment_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_payment_date
    ON sales_payment (payment_date DESC);

COMMENT ON TABLE sales_payment IS 'Encaissements reçus sur les factures de vente.';

-- -----------------------------------------------------------------------------
-- 7. TRAÇABILITÉ MÉTIER
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sales_document_event (
    id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID         NOT NULL REFERENCES sales_document(id) ON DELETE CASCADE,
    actor_id    UUID         REFERENCES "user"(id),
    event_type  VARCHAR(30)  NOT NULL CHECK (event_type IN (
                    'CREATED','UPDATED','VALIDATED','SENT','ACCEPTED','REFUSED',
                    'RECEIVED','CONVERTED','DUPLICATED','PAYMENT_ADDED',
                    'PAYMENT_REMOVED','CANCELLED','DELETED'
                )),
    details     JSONB        NOT NULL DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sales_event_document
    ON sales_document_event (document_id, created_at DESC);

COMMENT ON TABLE sales_document_event IS 'Journal d’audit fonctionnel des documents de vente.';

-- -----------------------------------------------------------------------------
-- 8. GARDE-FOUS D’INTÉGRITÉ
-- -----------------------------------------------------------------------------

-- 8.1 Un document n’accepte que les parents prévus par le cycle de vente.
CREATE OR REPLACE FUNCTION enforce_sales_document_parent() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
    parent_document sales_document%ROWTYPE;
BEGIN
    IF NEW.parent_id IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT * INTO parent_document FROM sales_document WHERE id = NEW.parent_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Document parent introuvable : %', NEW.parent_id;
    END IF;

    IF parent_document.advertiser_id <> NEW.advertiser_id THEN
        RAISE EXCEPTION 'Le document et son parent doivent appartenir au même client.';
    END IF;

    IF NOT (
        (NEW.document_type = 'BON_COMMANDE' AND parent_document.document_type = 'DEVIS') OR
        (NEW.document_type = 'FACTURE'      AND parent_document.document_type IN ('DEVIS','BON_COMMANDE')) OR
        (NEW.document_type = 'AVOIR'        AND parent_document.document_type = 'FACTURE')
    ) THEN
        RAISE EXCEPTION 'Lien de conversion non autorisé : % → %',
            parent_document.document_type, NEW.document_type;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sales_document_parent ON sales_document;
CREATE TRIGGER trg_sales_document_parent
    BEFORE INSERT OR UPDATE OF parent_id, document_type, advertiser_id ON sales_document
    FOR EACH ROW EXECUTE FUNCTION enforce_sales_document_parent();

-- 8.2 Un encaissement ne peut jamais dépasser le reste dû de la facture.
CREATE OR REPLACE FUNCTION enforce_sales_payment_limit() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
    invoice_document sales_document%ROWTYPE;
    already_paid NUMERIC(16,2);
    already_credited NUMERIC(16,2);
BEGIN
    SELECT * INTO invoice_document
    FROM sales_document
    WHERE id = NEW.document_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Facture introuvable : %', NEW.document_id;
    END IF;
    IF invoice_document.document_type <> 'FACTURE' THEN
        RAISE EXCEPTION 'Un encaissement ne peut être rattaché qu’à une facture.';
    END IF;
    IF invoice_document.status <> 'VALIDE' THEN
        RAISE EXCEPTION 'La facture doit être validée avant tout encaissement.';
    END IF;

    SELECT COALESCE(SUM(amount), 0) INTO already_paid
    FROM sales_payment
    WHERE document_id = NEW.document_id
      AND id IS DISTINCT FROM NEW.id;

    SELECT COALESCE(SUM(total_ttc), 0) INTO already_credited
    FROM sales_document
    WHERE parent_id = NEW.document_id
      AND document_type = 'AVOIR'
      AND status IN ('VALIDE','IMPUTE');

    IF NEW.amount > (invoice_document.total_ttc - already_paid - already_credited) + 0.01 THEN
        RAISE EXCEPTION 'Le montant encaissé dépasse le reste dû de la facture.';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sales_payment_limit ON sales_payment;
CREATE TRIGGER trg_sales_payment_limit
    BEFORE INSERT OR UPDATE OF amount, document_id ON sales_payment
    FOR EACH ROW EXECUTE FUNCTION enforce_sales_payment_limit();

-- 8.3 Un avoir validé ne peut jamais dépasser le solde non crédité de la facture.
CREATE OR REPLACE FUNCTION enforce_sales_credit_limit() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
    invoice_document sales_document%ROWTYPE;
    other_credits NUMERIC(16,2);
BEGIN
    IF NEW.document_type <> 'AVOIR' OR NEW.status = 'BROUILLON' THEN
        RETURN NEW;
    END IF;
    IF NEW.parent_id IS NULL THEN
        RAISE EXCEPTION 'Un avoir validé doit référencer une facture.';
    END IF;

    SELECT * INTO invoice_document
    FROM sales_document
    WHERE id = NEW.parent_id
    FOR UPDATE;

    IF invoice_document.document_type <> 'FACTURE' THEN
        RAISE EXCEPTION 'Un avoir ne peut être créé que sur une facture.';
    END IF;
    IF invoice_document.status <> 'VALIDE' THEN
        RAISE EXCEPTION 'La facture doit être validée avant la validation d’un avoir.';
    END IF;

    SELECT COALESCE(SUM(total_ttc), 0) INTO other_credits
    FROM sales_document
    WHERE parent_id = NEW.parent_id
      AND document_type = 'AVOIR'
      AND status IN ('VALIDE','IMPUTE')
      AND id IS DISTINCT FROM NEW.id;

    IF NEW.total_ttc > (invoice_document.total_ttc - other_credits) + 0.01 THEN
        RAISE EXCEPTION 'L’avoir dépasse le solde non crédité de la facture.';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sales_credit_limit ON sales_document;
CREATE TRIGGER trg_sales_credit_limit
    BEFORE INSERT OR UPDATE OF status, total_ttc, parent_id ON sales_document
    FOR EACH ROW EXECUTE FUNCTION enforce_sales_credit_limit();

-- -----------------------------------------------------------------------------
-- 9. VUES DE LECTURE
-- -----------------------------------------------------------------------------

-- 9.1 Solde, encaissements, avoirs et statut affiché d’un document.
CREATE OR REPLACE VIEW v_sales_document_balance AS
SELECT
    d.*,
    COALESCE(p.paid_amount, 0)::NUMERIC(16,2)     AS paid_amount,
    COALESCE(c.credited_amount, 0)::NUMERIC(16,2) AS credited_amount,
    GREATEST(
        d.total_ttc - COALESCE(p.paid_amount, 0) - COALESCE(c.credited_amount, 0),
        0
    )::NUMERIC(16,2) AS balance,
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

COMMENT ON VIEW v_sales_document_balance IS
    'Documents de vente avec montants encaissés, crédités, solde et statut de paiement calculé.';

-- 9.2 Synthèse par client pour l’écran Clients.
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
    docs.last_document_at
FROM advertiser a
LEFT JOIN LATERAL (
    SELECT c.full_name, c.email, c.phone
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
    'Situation commerciale par annonceur : facturé, encaissé, avoirs, solde et activité.';

-- -----------------------------------------------------------------------------
-- 10. PARAMÉTRAGE PAR DÉFAUT (valeurs JSONB, jamais écrasées)
-- -----------------------------------------------------------------------------
INSERT INTO setting (key, value, label) VALUES
    ('sales_prefix_devis',        to_jsonb('DEV'::TEXT), 'Préfixe des numéros de devis'),
    ('sales_prefix_bon_commande', to_jsonb('BC'::TEXT),  'Préfixe des numéros de bons de commande'),
    ('sales_prefix_facture',      to_jsonb('FAC'::TEXT), 'Préfixe des numéros de factures'),
    ('sales_prefix_avoir',        to_jsonb('AV'::TEXT),  'Préfixe des numéros d’avoirs'),
    ('sales_quote_validity_days', to_jsonb(30),           'Validité par défaut d’un devis (jours)'),
    ('sales_invoice_due_days',    to_jsonb(30),           'Délai de paiement par défaut (jours)'),
    ('sales_default_tva_rate',    to_jsonb(18),           'Taux de TVA par défaut du module Ventes (%)'),
    ('sales_default_css_rate',    to_jsonb(1),            'Taux de CSS par défaut du module Ventes (%)'),
    ('sales_terms', to_jsonb('Paiement par virement ou chèque à l’ordre de l’établissement, à réception de facture.'::TEXT),
        'Conditions de règlement imprimées sur les documents de vente'),
    ('sales_signatory', to_jsonb('Le Directeur Commercial'::TEXT),
        'Signataire imprimé sur les documents de vente'),
    ('business_phone',  to_jsonb(''::TEXT), 'Téléphone de l’émetteur des documents'),
    ('business_rccm',   to_jsonb(''::TEXT), 'RCCM de l’émetteur des documents'),
    ('business_bank',   to_jsonb(''::TEXT), 'Banque de l’émetteur'),
    ('business_rib',    to_jsonb(''::TEXT), 'RIB de l’émetteur'),
    ('business_footer', to_jsonb(''::TEXT), 'Mention de pied de page des documents')
ON CONFLICT (key) DO NOTHING;

COMMIT;
