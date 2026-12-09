import { NextFunction, Request, Response } from 'express';
import { FormatImageController, parseFormatImageDataUrl } from './FormatImageController';

const FORMAT_ID = '10000000-0000-4000-8000-000000000001';
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const pngDataUrl = `data:image/png;base64,${png.toString('base64')}`;

describe('FormatImageController', () => {
  test('accepts supported image data only when its signature matches', () => {
    expect(parseFormatImageDataUrl(pngDataUrl)).toEqual({ mimeType: 'image/png', data: png });
    expect(parseFormatImageDataUrl(`data:image/jpeg;base64,${png.toString('base64')}`)).toBeNull();
    expect(parseFormatImageDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).toBeNull();
  });

  test('stores validated image bytes and content type for an active format', async () => {
    const db = { query: jest.fn().mockResolvedValue({ rows: [{ id: FORMAT_ID }] }) };
    const controller = new FormatImageController(db as never);
    const response = { json: jest.fn() };
    const next = jest.fn();

    await controller.upload(
      { params: { id: FORMAT_ID }, body: { imageDataUrl: pngDataUrl } } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE format'),
      [png, 'image/png', FORMAT_ID]
    );
    expect(response.json).toHaveBeenCalledWith({ success: true, data: { id: FORMAT_ID } });
    expect(next).not.toHaveBeenCalled();
  });

  test('rejects invalid image content before writing to the database', async () => {
    const db = { query: jest.fn() };
    const controller = new FormatImageController(db as never);
    const response = { json: jest.fn() };
    const next = jest.fn();

    await controller.upload(
      { params: { id: FORMAT_ID }, body: { imageDataUrl: 'data:image/png;base64,AAAA' } } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(db.query).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    expect(response.json).not.toHaveBeenCalled();
  });

  test('serves a stored image with its content type and prevents stale caching', async () => {
    const db = { query: jest.fn().mockResolvedValue({ rows: [{ image_data: png, image_mime_type: 'image/png' }] }) };
    const controller = new FormatImageController(db as never);
    const response = { setHeader: jest.fn(), send: jest.fn() };
    const next = jest.fn();

    await controller.get(
      { params: { id: FORMAT_ID } } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(response.setHeader).toHaveBeenCalledWith('Content-Type', 'image/png');
    expect(response.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
    expect(response.send).toHaveBeenCalledWith(png);
    expect(next).not.toHaveBeenCalled();
  });
});
