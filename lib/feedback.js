import crypto from 'node:crypto';

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ALLOWED_KEYS = new Set(['email', 'subject', 'description']);

export function validateFeedbackPayload(rawBody) {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }

  const keys = Object.keys(rawBody);
  for (const key of keys) {
    if (!ALLOWED_KEYS.has(key)) {
      return { ok: false, error: `Unexpected field: ${key}` };
    }
  }

  const email = typeof rawBody.email === 'string' ? rawBody.email.trim() : '';
  const subject = typeof rawBody.subject === 'string' ? rawBody.subject.trim() : '';
  const description = typeof rawBody.description === 'string' ? rawBody.description.trim() : '';

  if (!email || email.length > 254 || !SIMPLE_EMAIL_RE.test(email)) {
    return { ok: false, error: 'Please provide a valid email address (max 254 characters).' };
  }
  if (!subject || subject.length > 120) {
    return { ok: false, error: 'Subject must be between 1 and 120 characters.' };
  }
  if (!description || description.length > 2000) {
    return { ok: false, error: 'Description must be between 1 and 2000 characters.' };
  }

  return {
    ok: true,
    entry: {
      id: crypto.randomUUID(),
      email,
      subject,
      description,
      receivedAt: new Date().toISOString()
    }
  };
}
