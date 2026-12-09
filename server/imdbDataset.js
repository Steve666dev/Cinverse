import https from 'https';
import zlib from 'zlib';
import readline from 'readline';
import fs from 'fs';
import path from 'path';
import os from 'os';

const DATASET_URL = 'https://datasets.imdbws.com/title.ratings.tsv.gz';
const TMP_CACHE_FILE = path.join(os.tmpdir(), 'cineverse_imdb_dataset_v1.json');

const state = {
  hydrated: false,
  etag: null,
  datasetTimestamp: 0,
  fetchedAt: 0,
  loadedIds: new Set(),
  ratings: new Map(),
  inflight: null
};

export function formatImdbVotes(count) {
  if (typeof count !== 'number' || count <= 0) return '';
  if (count >= 1000000) {
    return `${(count / 1000000).toFixed(1).replace(/\.0$/, '')}M votes`;
  }
  if (count >= 10000) {
    return `${Math.round(count / 1000)}K votes`;
  }
  if (count >= 1000) {
    return `${(count / 1000).toFixed(1).replace(/\.0$/, '')}K votes`;
  }
  return `${count} votes`;
}

function hydrateFromTmp() {
  if (state.hydrated) return;
  state.hydrated = true;
  try {
    if (fs.existsSync(TMP_CACHE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(TMP_CACHE_FILE, 'utf8'));
      if (parsed && parsed.etag) {
        state.etag = parsed.etag;
        state.datasetTimestamp = parsed.datasetTimestamp || 0;
        state.fetchedAt = parsed.fetchedAt || 0;
        if (Array.isArray(parsed.loadedIds)) {
          for (const id of parsed.loadedIds) state.loadedIds.add(id);
        }
        if (parsed.ratings && typeof parsed.ratings === 'object') {
          for (const [id, entry] of Object.entries(parsed.ratings)) {
            state.ratings.set(id, entry);
          }
        }
      }
    }
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      console.warn('[imdbDataset] Failed reading /tmp dataset cache:', err?.message || 'read error');
    }
  }
}

function saveToTmp() {
  try {
    const obj = {
      etag: state.etag,
      datasetTimestamp: state.datasetTimestamp,
      fetchedAt: state.fetchedAt,
      loadedIds: Array.from(state.loadedIds),
      ratings: Object.fromEntries(state.ratings.entries())
    };
    fs.writeFileSync(TMP_CACHE_FILE, JSON.stringify(obj), 'utf8');
  } catch (err) {
    console.warn('[imdbDataset] Failed saving /tmp dataset cache:', err?.message || 'write error');
  }
}

function streamDatasetForIds(scanIds, { useEtag = true } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };

    const headers = {};
    if (useEtag && state.etag) {
      headers['If-None-Match'] = state.etag;
    }

    const req = https.get(DATASET_URL, { headers }, (res) => {
      if (res.statusCode === 304) {
        res.resume();
        state.fetchedAt = Date.now();
        saveToTmp();
        done();
        return;
      }

      if (res.statusCode !== 200) {
        res.resume();
        done();
        return;
      }

      const newEtag = res.headers.etag || null;
      const lastModMs = res.headers['last-modified'] ? Date.parse(res.headers['last-modified']) : 0;
      const datasetTimestamp = !isNaN(lastModMs) && lastModMs > 0 ? lastModMs : Date.now();

      const gunzip = zlib.createGunzip();
      const rl = readline.createInterface({ input: res.pipe(gunzip), crlfDelay: Infinity });

      const found = new Map();
      rl.on('line', (line) => {
        const tab1 = line.indexOf('\t');
        if (tab1 === -1) return;
        const id = line.slice(0, tab1);
        if (!scanIds.has(id)) return;

        const tab2 = line.indexOf('\t', tab1 + 1);
        if (tab2 === -1) return;
        const numRating = parseFloat(line.slice(tab1 + 1, tab2));
        const numVotes = parseInt(line.slice(tab2 + 1), 10) || 0;
        if (numRating > 0) {
          found.set(id, {
            imdbId: id,
            rating: numRating.toFixed(1),
            votes: numVotes > 0 ? formatImdbVotes(numVotes) : undefined,
            numericRating: numRating,
            numericVotes: numVotes,
            updatedAt: datasetTimestamp
          });
        }
      });

      let hadError = false;
      const handleErr = () => {
        hadError = true;
        rl.close();
        done();
      };

      res.on('aborted', handleErr);
      res.on('error', handleErr);
      gunzip.on('error', handleErr);
      rl.on('close', () => {
        if (!hadError) {
          for (const id of scanIds) {
            state.loadedIds.add(id);
            if (found.has(id)) {
              state.ratings.set(id, found.get(id));
            }
          }
          state.etag = newEtag;
          state.datasetTimestamp = datasetTimestamp;
          state.fetchedAt = Date.now();
          saveToTmp();
        }
        done();
      });
    });

    req.setTimeout(8500, () => {
      req.destroy(new Error('IMDb dataset fetch timeout'));
      done();
    });
    req.on('error', done);
  });
}

/**
 * Fetches live official IMDb ratings & vote counts from IMDb's daily public dataset
 * using HTTP ETag caching (If-None-Match -> 304 Not Modified in ~50ms when unchanged).
 */
export async function lookupImdbDatasetRatings(targetIds, { forceRefresh = false } = {}) {
  hydrateFromTmp();

  const cleanIds = [...new Set(
    (Array.isArray(targetIds) ? targetIds : [])
      .map(s => String(s || '').trim())
      .filter(s => /^tt\d{7,10}$/.test(s))
  )];

  if (cleanIds.length === 0) return {};

  const allCovered = cleanIds.every(id => state.loadedIds.has(id));
  const isRecentlyChecked = (Date.now() - state.fetchedAt) < (forceRefresh ? 10000 : 60000);

  if (!(allCovered && isRecentlyChecked)) {
    if (state.inflight) {
      await state.inflight;
    }

    const stillUncovered = cleanIds.some(id => !state.loadedIds.has(id));
    const needSync = stillUncovered || ((Date.now() - state.fetchedAt) >= (forceRefresh ? 10000 : 60000));

    if (needSync) {
      const scanIds = new Set([...state.loadedIds, ...cleanIds]);
      // Only send If-None-Match when every requested ID was already scanned under the stored ETag
      const useEtag = !stillUncovered && Boolean(state.etag);
      state.inflight = streamDatasetForIds(scanIds, { useEtag }).finally(() => {
        state.inflight = null;
      });
      await state.inflight;
    }
  }

  const out = {};
  for (const id of cleanIds) {
    if (state.ratings.has(id)) {
      out[id] = state.ratings.get(id);
    }
  }
  return out;
}
