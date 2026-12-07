# Cineverse — Environment Variables & Deployment Verification

## Environment Variables
Configure these in **Vercel Dashboard → Project Settings → Environment Variables**.
Ensure `TMDB_KEY` and `OMDB_API_KEY` are checked for **Production, Preview, and Development**.

| Variable | Required | Environments | Type | Purpose |
| :--- | :---: | :--- | :--- | :--- |
| `TMDB_KEY` | Yes | Production, Preview, Development | Secret | TMDB v3 API key |
| `OMDB_API_KEY` | Yes | Production, Preview, Development | Secret | OMDb API key |
| `KV_REST_API_URL` | Optional* | Production, Preview | Secret | Vercel KV REST URL |
| `KV_REST_API_TOKEN` | Optional* | Production, Preview | Secret | Vercel KV REST token |
| `FEEDBACK_WEBHOOK_URL` | Optional* | Production, Preview | Secret | HTTPS webhook endpoint |
| `ALLOWED_ORIGINS` | Custom | Production, Preview | Config | Allowed custom domains |

*Feedback endpoint requires KV or Webhook; otherwise returns HTTP 503.