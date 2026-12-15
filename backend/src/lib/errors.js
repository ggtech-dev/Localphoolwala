import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const badRequest = (m, d) => new HttpError(400, m, d);
export const unauthorized = (m = 'Please sign in') => new HttpError(401, m);
export const forbidden = (m = 'Not allowed') => new HttpError(403, m);
export const notFound = (m = 'Not found') => new HttpError(404, m);
export const conflict = (m) => new HttpError(409, m);

/** Express error handler: our errors, validation errors and PostgreSQL business-rule errors (PWnnn). */
export function errorHandler(err, req, res, _next) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, details: err.details });
  if (err instanceof ZodError) {
    const first = err.issues[0];
    const field = first?.path?.join('.') || 'input';
    return res.status(400).json({ error: `Please check ${field}: ${first?.message}`, details: err.issues });
  }
  if (typeof err?.code === 'string' && /^PW\d{3}$/.test(err.code)) {
    return res.status(Number(err.code.slice(2))).json({ error: err.message });
  }
  if (err?.code === '23505') return res.status(409).json({ error: uniqueMessage(err) });
  if (err?.code === '23514' || err?.code === '22P02') return res.status(400).json({ error: 'Some details are not valid' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
  if (err?.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'File is too large (max 5 MB)' });
  console.error('[api] unexpected error', req.method, req.originalUrl, err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

function uniqueMessage(err) {
  const c = err.constraint || '';
  if (c.includes('phone')) return 'This mobile number is already registered';
  if (c.includes('email')) return 'This email is already registered';
  if (c.includes('code')) return 'This code is already used';
  if (c.includes('slug')) return 'This name is already used';
  if (c.includes('one_active_order')) return 'This partner is already on a delivery';
  return 'This already exists';
}
