import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { fileURLToPath } from 'node:url';
import { badRequest } from './errors.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const UPLOAD_ROOT = path.resolve(__dirname, '../../uploads');

const MAX_BYTES = 5 * 1024 * 1024;

// Images are kept in memory only long enough to verify their real type.
export const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1 },
});

/** Detect the real image type from magic bytes. SVG and other types are refused (XSS risk). */
function detectImageType(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

/** Save a verified image under uploads/<folder>/ with a random name; returns its public URL */
export async function saveImage(file, folder) {
  if (!file) throw badRequest('Please choose an image file');
  const ext = detectImageType(file.buffer);
  if (!ext) throw badRequest('Only JPG, PNG or WEBP images are allowed');
  const safeFolder = folder.replace(/[^a-z0-9-]/gi, '');
  const dir = path.join(UPLOAD_ROOT, safeFolder);
  await fs.mkdir(dir, { recursive: true });
  const name = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${ext}`;
  await fs.writeFile(path.join(dir, name), file.buffer);
  return `/uploads/${safeFolder}/${name}`;
}

/** Delete a previously uploaded file (only inside the uploads folder) */
export async function deleteUpload(url) {
  if (!url || !url.startsWith('/uploads/')) return;
  const full = path.resolve(UPLOAD_ROOT, url.replace('/uploads/', ''));
  if (!full.startsWith(UPLOAD_ROOT)) return;
  await fs.unlink(full).catch(() => {});
}
