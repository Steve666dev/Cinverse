import { applyApiSecurity } from '../lib/apiSecurity.js';
import { validateFeedbackPayload, deliverFeedback } from '../lib/feedback.js';
import { applyRateLimit } from '../lib/rateLimit.js';

const MAX_RAW_BODY_BYTES = 16 * 1024;

export default async function handler(req, res) {
  if (!applyApiSecurity(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  if (!(await applyRateLimit(req, res, { name: 'feedback', max: 5, windowMs: 60_000, distributed: true }))) {
    return;
  }

  let parsedBody = req.body;
  if (typeof parsedBody === 'string') {
    if (Buffer.byteLength(parsedBody, 'utf8') > MAX_RAW_BODY_BYTES) {
      return res.status(413).json({ ok: false, error: 'Feedback payload is too large.' });
    }
    try {
      parsedBody = JSON.parse(parsedBody);
    } catch {
      return res.status(400).json({ ok: false, error: 'Invalid JSON payload' });
    }
  } else if (parsedBody && typeof parsedBody === 'object') {
    try {
      if (Buffer.byteLength(JSON.stringify(parsedBody), 'utf8') > MAX_RAW_BODY_BYTES) {
        return res.status(413).json({ ok: false, error: 'Feedback payload is too large.' });
      }
    } catch {
      return res.status(400).json({ ok: false, error: 'Invalid JSON payload' });
    }
  }

  const validation = validateFeedbackPayload(parsedBody);
  if (!validation.ok) {
    return res.status(400).json({ ok: false, error: validation.error });
  }

  const entry = validation.entry;
  const delivery = await deliverFeedback(entry);
  if (delivery.ok) {
    return res.status(200).json({ ok: true, id: entry.id });
  }
  return res.status(delivery.status || 503).json({
    ok: false,
    error: delivery.error || 'Feedback storage is not configured on the server.'
  });
}