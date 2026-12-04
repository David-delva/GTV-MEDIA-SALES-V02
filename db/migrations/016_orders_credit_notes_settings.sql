CREATE SEQUENCE IF NOT EXISTS sales_order_number_seq START WITH 1;
CREATE TABLE IF NOT EXISTS sales_order (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number VARCHAR(40) NOT NULL UNIQUE,
  client_order_number VARCHAR(80) NOT NULL,
  quote_id UUID NOT NULL UNIQUE REFERENCES quote(id),
  quote_request_id UUID NOT NULL REFERENCES quote_request(id),
  advertiser_id UUID NOT NULL REFERENCES advertiser(id),
  created_by_email VARCHAR(150) NOT NULL,
  amount_ht NUMERIC(14,2) NOT NULL CHECK (amount_ht >= 0),
  tva_rate NUMERIC(5,2) NOT NULL CHECK (tva_rate >= 0),
  amount_ttc NUMERIC(14,2) NOT NULL CHECK (amount_ttc >= 0),
  currency VARCHAR(3) NOT NULL DEFAULT 'XAF',
  status VARCHAR(20) NOT NULL DEFAULT 'RECEIVED'
    CHECK (status IN ('RECEIVED','ACCEPTED','REJECTED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sales_order_advertiser
  ON sales_order(advertiser_id, created_at DESC);

CREATE SEQUENCE IF NOT EXISTS sales_credit_note_number_seq START WITH 1;
CREATE TABLE IF NOT EXISTS sales_credit_note (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  credit_note_number VARCHAR(40) NOT NULL UNIQUE,
  invoice_id UUID NOT NULL REFERENCES sales_invoice(id),
  amount_ht NUMERIC(14,2) NOT NULL CHECK (amount_ht > 0),
  tva_rate NUMERIC(5,2) NOT NULL CHECK (tva_rate >= 0),
  amount_tva NUMERIC(14,2) NOT NULL CHECK (amount_tva >= 0),
  amount_ttc NUMERIC(14,2) NOT NULL CHECK (amount_ttc > 0),
  currency VARCHAR(3) NOT NULL DEFAULT 'XAF',
  reason VARCHAR(1000) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT','ISSUED')),
  created_by UUID NOT NULL REFERENCES "user"(id),
  issued_by UUID REFERENCES "user"(id),
  issued_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sales_credit_note_invoice
  ON sales_credit_note(invoice_id, created_at DESC);

CREATE TABLE IF NOT EXISTS client_portal_credential (
  email VARCHAR(150) PRIMARY KEY,
  password_hash VARCHAR(255) NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE client_portal_session
  ADD COLUMN IF NOT EXISTS auth_method VARCHAR(10) NOT NULL DEFAULT 'OTP'
    CHECK (auth_method IN ('OTP','PASSWORD'));
CREATE TABLE IF NOT EXISTS client_portal_login_attempt (
  attempt_key CHAR(64) PRIMARY KEY,
  attempt_count INTEGER NOT NULL CHECK (attempt_count > 0),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_client_portal_login_attempt_expiry
  ON client_portal_login_attempt(expires_at);

INSERT INTO setting(key, value, label) VALUES
  ('business_name', '"Gabon Télévisions"', 'Nom de l’émetteur des documents commerciaux'),
  ('business_tax_id', '""', 'Identifiant fiscal de l’émetteur'),
  ('business_address', '""', 'Adresse de l’émetteur')
ON CONFLICT(key) DO NOTHING;
