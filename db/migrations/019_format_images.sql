ALTER TABLE format
  ADD COLUMN image_data BYTEA,
  ADD COLUMN image_mime_type VARCHAR(24),
  ADD CONSTRAINT chk_format_image_mime_type
    CHECK (image_mime_type IS NULL OR image_mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  ADD CONSTRAINT chk_format_image_data_pair
    CHECK ((image_data IS NULL) = (image_mime_type IS NULL));
