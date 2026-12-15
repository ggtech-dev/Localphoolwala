import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { badRequest } from './errors.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const UPLOAD_ROOT = path.resolve(here, '../../uploads');
export const PUBLIC_DIR = path.join(UPLOAD_ROOT, 'public');    // catalogue & shop photos (served openly)
export const PRIVATE_DIR = path.join(UPLOAD_ROOT, 'private');  // KYC documents (served only to their owner and admins)
for (const d of [PUBLIC_DIR, PRIVATE_DIR]) fs.mkdirSync(d, { recursive: true });

const TYPES = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});

/** Save an uploaded file. kind: 'public' (images only) or 'private' (images or PDF). Returns the URL path. */
export function saveUpload(file, kind) {
  if (!file) throw badRequest('Choose a file to upload');
  const ext = TYPES[file.mimetype];
  if (!ext || (kind === 'public' && ext === '.pdf')) {
    throw badRequest(kind === 'public' ? 'Upload a JPG, PNG or WebP photo' : 'Upload a photo (JPG/PNG/WebP) or a PDF');
  }
  // Check the file really starts like the type it claims to be
  const b = file.buffer;
  const ok =
    (ext === '.jpg' && b[0] === 0xff && b[1] === 0xd8) ||
    (ext === '.png' && b.subarray(0, 4).toString('hex') === '89504e47') ||
    (ext === '.webp' && b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') ||
    (ext === '.pdf' && b.subarray(0, 4).toString() === '%PDF');
  if (!ok) throw badRequest('This file does not look like a valid photo or PDF');

  const name = crypto.randomUUID() + ext;
  fs.writeFileSync(path.join(kind === 'public' ? PUBLIC_DIR : PRIVATE_DIR, name), b);
  return kind === 'public' ? `/uploads/public/${name}` : `/api/files/${name}`;
}

export function privateFilePath(name) {
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/.test(name)) return null;
  const p = path.join(PRIVATE_DIR, name);
  return fs.existsSync(p) ? p : null;
}
