# Security Action Items (Owner Required)

The following secrets/sensitive data were previously exposed in git history and/or client-side bundles and **must be rotated/purged by the repository owner**:

1. **Rotate the leaked OMDb API key (<omdb-key-from-git-history>)**
   - This key was previously committed directly in git history and embedded in client code.
   - Generate a brand-new OMDb key at https://www.omdbapi.com/apikey.aspx and update `OMDB_API_KEY` in Vercel Environment Variables and local `server/.env`.

2. **Rotate all TMDB and OMDb keys previously exposed via `VITE_*` variables**
   - Any `VITE_TMDB_API_KEY`, `VITE_OMDB_API_KEY`, or `VITE_OMDB_API_KEY_ENC` value used in prior builds was inlined directly into public JavaScript bundles (`dist/assets/*.js`).
   - Revoke those keys in your TMDB and OMDb dashboards, issue fresh server-only keys, and configure ONLY `TMDB_KEY` and `OMDB_API_KEY` (never `VITE_*`) in your hosting environment.

3. **Purge leaked files & hardcoded secrets from Git history & force-push**
   - `data/cache/user_feedback.json` and `public/data/cache/user_feedback.json` previously contained user email addresses and messages, and `encrypt-keys.js` previously contained key-encryption material in git history.
   - All three files have been deleted from `HEAD` (and `user_feedback.json` is added to `.gitignore`), but still exist in older commits until history is rewritten.
   - Install `git-filter-repo` (`pip install git-filter-repo`) and run the following on a fresh mirror clone, then coordinate a force-push with any collaborators:

```bash
# 1. Remove leaked files from all historical commits
git filter-repo --invert-paths --path data/cache/user_feedback.json --path public/data/cache/user_feedback.json --path encrypt-keys.js --force

# 2. Scrub any literal leaked keys (the OMDb key from git history and prior TMDB/encryption keys) from blobs
# Replace <omdb-key-from-git-history> with the actual key value before running.
cat <<'EOF' > replacements.txt
<omdb-key-from-git-history>==>REMOVED_SECRET
EOF
git filter-repo --replace-text replacements.txt --force

# 3. Force-push rewritten refs and tags
git push --force --all
git push --force --tags
```
