ALTER TABLE client
  ADD COLUMN IF NOT EXISTS advertiser_id UUID REFERENCES advertiser(id),
  ADD COLUMN IF NOT EXISTS portal_contact_id UUID REFERENCES contact(id);

CREATE INDEX IF NOT EXISTS idx_client_advertiser_id
  ON client(advertiser_id)
  WHERE advertiser_id IS NOT NULL;
