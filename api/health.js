import { applyApiSecurity } from '../lib/apiSecurity.js';

export default async function handler(req, res) {
  if (!applyApiSecurity(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }
  res.setHeader('Server-Timing', 'health;dur=0');
  return res.status(200).json({ status: 'ok' });
}