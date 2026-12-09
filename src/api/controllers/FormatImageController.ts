import { Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { Errors } from '../errors/AppError';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_DATA_URL_LENGTH = Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 64;

export interface FormatImageData {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  data: Buffer;
}

export function parseFormatImageDataUrl(value: unknown): FormatImageData | null {
  if (typeof value !== 'string' || value.length > MAX_DATA_URL_LENGTH) return null;
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) return null;

  const data = Buffer.from(match[2], 'base64');
  if (data.length === 0 || data.length > MAX_IMAGE_BYTES || data.toString('base64') !== match[2]) return null;

  const mimeType = match[1] as FormatImageData['mimeType'];
  if (!hasMatchingSignature(data, mimeType)) return null;
  return { mimeType, data };
}

function hasMatchingSignature(data: Buffer, mimeType: FormatImageData['mimeType']): boolean {
  if (mimeType === 'image/png') {
    return data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  if (mimeType === 'image/jpeg') {
    return data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  }
  return data.length >= 12 &&
    data.toString('ascii', 0, 4) === 'RIFF' &&
    data.toString('ascii', 8, 12) === 'WEBP';
}

export class FormatImageController {
  constructor(private readonly db: Pool) {}

  get = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      if (!UUID_PATTERN.test(id)) return next(Errors.validation({ field: 'id' }));

      const { rows } = await this.db.query(
        `SELECT image_data, image_mime_type
         FROM format
         WHERE id = $1 AND is_active = TRUE AND image_data IS NOT NULL`,
        [id]
      );
      if (!rows.length) return next(Errors.notFound('format_image', id));

      res.setHeader('Content-Type', rows[0].image_mime_type as string);
      res.setHeader('Cache-Control', 'no-store');
      res.send(rows[0].image_data as Buffer);
    } catch (error) {
      next(error);
    }
  };

  upload = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = req.params;
      if (!UUID_PATTERN.test(id)) return next(Errors.validation({ field: 'id' }));

      const image = parseFormatImageDataUrl(req.body?.imageDataUrl);
      if (!image) {
        return next(Errors.validation({
          field: 'imageDataUrl',
          acceptedTypes: ['image/jpeg', 'image/png', 'image/webp'],
          maxBytes: MAX_IMAGE_BYTES,
        }));
      }

      const { rows } = await this.db.query(
        `UPDATE format
         SET image_data = $1, image_mime_type = $2
         WHERE id = $3 AND is_active = TRUE
         RETURNING id`,
        [image.data, image.mimeType, id]
      );
      if (!rows.length) return next(Errors.notFound('format', id));

      res.json({ success: true, data: { id: rows[0].id } });
    } catch (error) {
      next(error);
    }
  };
}
