ALTER TABLE quote
  ADD COLUMN IF NOT EXISTS css_rate NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (css_rate >= 0),
  ADD COLUMN IF NOT EXISTS amount_tva NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (amount_tva >= 0),
  ADD COLUMN IF NOT EXISTS amount_css NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (amount_css >= 0);

UPDATE quote
SET amount_tva = ROUND(total_ht * tva_rate / 100, 2)
WHERE amount_tva = 0 AND tva_rate > 0;

ALTER TABLE sales_invoice
  ADD COLUMN IF NOT EXISTS css_rate NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (css_rate >= 0),
  ADD COLUMN IF NOT EXISTS amount_tva NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (amount_tva >= 0),
  ADD COLUMN IF NOT EXISTS amount_css NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (amount_css >= 0);

UPDATE sales_invoice
SET amount_tva = ROUND(amount_ht * tva_rate / 100, 2)
WHERE amount_tva = 0 AND tva_rate > 0;

ALTER TABLE sales_order
  ADD COLUMN IF NOT EXISTS client_order_number VARCHAR(80),
  ADD COLUMN IF NOT EXISTS created_by_email VARCHAR(150),
  ADD COLUMN IF NOT EXISTS amount_ht NUMERIC(14,2),
  ADD COLUMN IF NOT EXISTS amount_ttc NUMERIC(14,2);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'sales_order' AND column_name = 'purchase_order_reference'
  ) THEN
    EXECUTE 'UPDATE sales_order SET client_order_number = COALESCE(NULLIF(purchase_order_reference, ''''), order_number) WHERE client_order_number IS NULL';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'sales_order' AND column_name = 'total_ht'
  ) THEN
    EXECUTE 'UPDATE sales_order SET amount_ht = total_ht WHERE amount_ht IS NULL';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'sales_order' AND column_name = 'total_ttc'
  ) THEN
    EXECUTE 'UPDATE sales_order SET amount_ttc = total_ttc WHERE amount_ttc IS NULL';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'sales_order' AND column_name = 'created_by'
  ) THEN
    EXECUTE 'UPDATE sales_order o SET created_by_email = u.email FROM "user" u WHERE o.created_by = u.id AND o.created_by_email IS NULL';
    EXECUTE 'ALTER TABLE sales_order ALTER COLUMN created_by DROP NOT NULL';
  END IF;
END $$;

UPDATE sales_order SET client_order_number = order_number WHERE client_order_number IS NULL;

ALTER TABLE sales_order
  ALTER COLUMN client_order_number SET NOT NULL,
  ALTER COLUMN created_by_email SET NOT NULL,
  ALTER COLUMN amount_ht SET NOT NULL,
  ALTER COLUMN amount_ttc SET NOT NULL,
  ALTER COLUMN status SET DEFAULT 'RECEIVED';

DO $$
DECLARE
  status_check TEXT;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO status_check
  FROM pg_constraint
  WHERE conrelid = 'public.sales_order'::regclass AND conname = 'sales_order_status_check';
  IF status_check IS NOT NULL AND position('PENDING_SIGNATURE' IN status_check) > 0 THEN
    ALTER TABLE sales_order DROP CONSTRAINT sales_order_status_check;
    ALTER TABLE sales_order ADD CONSTRAINT sales_order_status_check
      CHECK (status IN ('DRAFT','PENDING_SIGNATURE','SIGNED','CANCELLED','COMPLETED','RECEIVED','ACCEPTED','REJECTED'));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.sales_order'::regclass AND conname = 'sales_order_amount_ht_check'
  ) THEN
    ALTER TABLE sales_order ADD CONSTRAINT sales_order_amount_ht_check CHECK (amount_ht >= 0);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.sales_order'::regclass AND conname = 'sales_order_amount_ttc_check'
  ) THEN
    ALTER TABLE sales_order ADD CONSTRAINT sales_order_amount_ttc_check CHECK (amount_ttc >= 0);
  END IF;
END $$;

ALTER TABLE sales_order
  ADD COLUMN IF NOT EXISTS css_rate NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (css_rate >= 0),
  ADD COLUMN IF NOT EXISTS amount_tva NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (amount_tva >= 0),
  ADD COLUMN IF NOT EXISTS amount_css NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (amount_css >= 0);

UPDATE sales_order
SET amount_tva = ROUND(amount_ht * tva_rate / 100, 2)
WHERE amount_tva = 0 AND tva_rate > 0;

ALTER TABLE sales_credit_note
  ADD COLUMN IF NOT EXISTS css_rate NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (css_rate >= 0),
  ADD COLUMN IF NOT EXISTS amount_css NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (amount_css >= 0);

INSERT INTO setting(key, value, label)
VALUES ('css_rate', '1', 'Taux de CSS (%)')
ON CONFLICT(key) DO NOTHING;
