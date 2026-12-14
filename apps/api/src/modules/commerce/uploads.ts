import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { AppEnv } from '../../config/env.js';
import { AppError } from '../../plugins/error-handler.js';

export const MAX_PRODUCT_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB

export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export interface DetectedImageType {
  ext: 'jpg' | 'png' | 'webp';
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
}

/**
 * Inspects leading magic bytes of an uploaded image buffer to verify actual file type.
 */
export function detectImageMagicBytes(buf: Buffer): DetectedImageType | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

export async function saveValidatedProductImage(params: {
  buffer: Buffer;
  declaredMime: string;
  uploadDir: string;
}): Promise<{ filename: string; imageUrl: string; mime: string }> {
  const { buffer, declaredMime, uploadDir } = params;

  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError(400, 'Empty Image Upload', 'Please choose a valid JPEG, PNG, or WebP image.');
  }
  if (buffer.length > MAX_PRODUCT_IMAGE_BYTES) {
    throw new AppError(413, 'Image Too Large', 'Product image must be 2 MB or smaller.');
  }

  const detected = detectImageMagicBytes(buffer);
  if (!detected) {
    throw new AppError(
      400,
      'Invalid Image File',
      'Only valid JPEG, PNG, and WebP images are supported.',
    );
  }

  const normalizedMime = declaredMime.split(';')[0]?.trim().toLowerCase();
  if (normalizedMime !== detected.mime) {
    throw new AppError(
      400,
      'Image Type Mismatch',
      'Uploaded file contents do not match the declared image format.',
    );
  }

  const dir = resolve(uploadDir, 'products');
  await mkdir(dir, { recursive: true });

  const filename = `${randomUUID()}.${detected.ext}`;
  const fullPath = resolve(dir, filename);
  await writeFile(fullPath, buffer);

  return {
    filename,
    imageUrl: `/uploads/products/${filename}`,
    mime: detected.mime,
  };
}

const SAFE_UPLOAD_FILE_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/i;

function mimeForExtension(ext: string): string {
  switch (ext.toLowerCase()) {
    case 'jpg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    default:
      return 'application/octet-stream';
  }
}

/**
 * Serves uploaded product media files safely (dev/test + Nginx fallback).
 */
export async function registerPublicUploadsRoute(
  app: FastifyInstance,
  env: AppEnv,
): Promise<void> {
  app.get('/uploads/products/:filename', async (request, reply) => {
    const filename = String((request.params as { filename?: string }).filename ?? '');
    const match = SAFE_UPLOAD_FILE_RE.exec(filename);
    if (!match) {
      throw new AppError(400, 'Invalid Media Path');
    }

    const dir = resolve(env.UPLOAD_DIR, 'products');
    const targetPath = resolve(dir, filename);
    if (!targetPath.startsWith(dir)) {
      throw new AppError(400, 'Invalid Media Path');
    }

    try {
      const content = await readFile(targetPath);
      return reply
        .header('Content-Type', mimeForExtension(match[1]!))
        .header('X-Content-Type-Options', 'nosniff')
        .header('Cache-Control', 'public, max-age=31536000, immutable')
        .code(200)
        .send(content);
    } catch {
      throw new AppError(404, 'Image Not Found');
    }
  });
}
