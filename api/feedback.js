import { validateFeedbackPayload } from '../lib/feedback.js';
import { applyRateLimit } from '../lib/rateLimit.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  if (!applyRateLimit(req, res, { name: 'feedback', max: 5, windowMs: 60_000 })) {
    return;
  }

  let parsedBody = req.body;
  if (typeof parsedBody === 'string') {
    try {
      parsedBody = JSON.parse(parsedBody);
    } catch {
      return res.status(400).json({ ok: false, error: 'Invalid JSON payload' });
    }
  }

  const validation = validateFeedbackPayload(parsedBody);
  if (!validation.ok) {
    return res.status(400).json({ ok: false, error: validation.error });
  }

  const entry = validation.entry;
  const kvUrl = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const kvToken = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  const webhookUrl = (process.env.FEEDBACK_WEBHOOK_URL || '').trim();

  if (kvUrl && kvToken) {
    try {
      const kvRes = await fetch(`${kvUrl}/lpush/cineverse:feedback`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
        headers: {
          Authorization: `Bearer ${kvToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(entry)
      });
      if (!kvRes.ok) {
        return res.status(502).json({ ok: false, error: 'Could not save feedback' });
      }
      return res.status(200).json({ ok: true, id: entry.id });
    } catch {
      return res.status(502).json({ ok: false, error: 'Could not save feedback' });
    }
  }

  if (webhookUrl) {
    try {
      const parsedWebhook = new URL(webhookUrl);
      if (parsedWebhook.protocol !== 'https:') {
        return res.status(503).json({ ok: false, error: 'Could not save feedback' });
      }
      const whRes = await fetch(parsedWebhook.toString(), {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entry)
      });
      if (!whRes.ok) {
        return res.status(502).json({ ok: false, error: 'Could not save feedback' });
      }
      return res.status(200).json({ ok: true, id: entry.id });
    } catch {
      return res.status(502).json({ ok: false, error: 'Could not save feedback' });
    }
  }

  return res.status(503).json({ ok: false, error: 'Could not save feedback' });
}
