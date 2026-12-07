import crypto from 'node:crypto';

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ALLOWED_KEYS = new Set(['email', 'subject', 'description', 'website']);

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

  // Honeypot field: reject automated bots that populate "website"
  if (rawBody.website !== undefined && rawBody.website !== null) {
    const trap = String(rawBody.website).trim();
    if (trap.length > 0) {
      return { ok: false, error: 'Invalid submission.' };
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

export async function deliverFeedback(entry) {
  const kvUrl = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const kvToken = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  const webhookUrl = (process.env.FEEDBACK_WEBHOOK_URL || '').trim();

  if (kvUrl && kvToken) {
    try {
      const kvRes = await fetch(`${kvUrl}/pipeline`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
        headers: {
          Authorization: `Bearer ${kvToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify([
          ['LPUSH', 'cineverse:feedback', JSON.stringify(entry)],
          ['LTRIM', 'cineverse:feedback', 0, 999]
        ])
      });
      if (!kvRes.ok) {
        console.warn('[feedback] KV storage returned HTTP', kvRes.status);
        return { configured: true, ok: false, status: 502, error: 'Could not save feedback' };
      }
      return { configured: true, ok: true };
    } catch (err) {
      console.warn('[feedback] KV storage error:', err?.message || 'request failed');
      return { configured: true, ok: false, status: 502, error: 'Could not save feedback' };
    }
  }

  if (webhookUrl) {
    try {
      const parsedWebhook = new URL(webhookUrl);
      if (parsedWebhook.protocol !== 'https:') {
        console.warn('[feedback] Rejected non-HTTPS feedback webhook');
        return { configured: false, ok: false, status: 503, error: 'Feedback storage is not configured on the server.' };
      }

      const host = parsedWebhook.hostname.toLowerCase();
      let payloadBody = entry;

      if (host.includes('discord.com') || host.includes('discordapp.com')) {
        payloadBody = {
          username: 'Cineverse Feedback',
          embeds: [
            {
              title: String(entry.subject || 'New Feedback Submission').slice(0, 256),
              description: String(entry.description || '').slice(0, 4000),
              color: 0x3b82f6,
              fields: [
                { name: 'From', value: String(entry.email || 'unknown').slice(0, 256), inline: true },
                { name: 'Submission ID', value: String(entry.id || '').slice(0, 128), inline: true }
              ],
              timestamp: entry.receivedAt || new Date().toISOString()
            }
          ]
        };
      } else if (host.includes('slack.com') || host.includes('hooks.slack.com')) {
        payloadBody = {
          text: `*New Cineverse Feedback: ${entry.subject}*\n*From:* ${entry.email}\n${entry.description}`
        };
      }

      const whRes = await fetch(parsedWebhook.toString(), {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadBody)
      });

      if (!whRes.ok) {
        const errText = await whRes.text().catch(() => '');
        console.warn('[feedback] Webhook returned HTTP', whRes.status, errText.slice(0, 200));
        return { configured: true, ok: false, status: 502, error: 'Could not save feedback' };
      }
      return { configured: true, ok: true };
    } catch (err) {
      console.warn('[feedback] Webhook error:', err?.message || 'request failed');
      return { configured: true, ok: false, status: 502, error: 'Could not save feedback' };
    }
  }

  return {
    configured: false,
    ok: false,
    status: 503,
    error: 'Feedback storage is not configured on the server.'
  };
}
