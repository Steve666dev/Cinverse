import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { fetchLiveImdbRating, closeBrowser } from '../server/imdbLiveService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

async function main() {
  const cacheDir = path.join(ROOT_DIR, 'data', 'cache');
  const snapshotFiles = fs.existsSync(cacheDir)
    ? fs.readdirSync(cacheDir)
      .filter(f => f.endsWith('_IN_TMDB.json'))
      .map(f => {
        const m = f.match(/^(\d{4})-(\d{2})-(\d{2})_/);
        const ts = m ? Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10)) : 0;
        return { file: f, path: path.join(cacheDir, f), ts };
      })
      .sort((a, b) => b.ts - a.ts)
    : [];

  if (snapshotFiles.length === 0) {
    console.error('No regional TMDB snapshot files found in data/cache');
    process.exit(1);
  }

  const latestSnapshot = JSON.parse(fs.readFileSync(snapshotFiles[0].path, 'utf8'));
  const movies = latestSnapshot.movies || [];

  console.log(`Starting live IMDb rating refresh for ${movies.length} movies from ${snapshotFiles[0].file}...`);

  for (let i = 0; i < movies.length; i++) {
    const movie = movies[i];
    if (!movie.imdbId || !/^tt\d{7,10}$/.test(movie.imdbId)) {
      continue;
    }

    try {
      console.log(`[${i + 1}/${movies.length}] Fetching live IMDb for "${movie.title}" (${movie.imdbId})...`);
      const live = await fetchLiveImdbRating(movie.imdbId, { forceLive: true });
      if (live && live.numericRating > 0) {
        console.log(`  -> IMDb: ★ ${live.rating}/10 (${live.votes || 'votes'})`);
        movie.imdbRating = live.rating;
        movie.imdbVotes = live.votes;
        movie.rating = live.numericRating;
      } else {
        console.log(`  -> Unrated or upcoming on IMDb`);
      }
    } catch (err) {
      console.warn(`  -> Error fetching ${movie.imdbId}:`, err.message);
    }
  }

  await closeBrowser();

  const liveMapPath = path.join(ROOT_DIR, 'data', 'cache', 'imdb_ratings_live.json');
  const pubLiveMapPath = path.join(ROOT_DIR, 'public', 'data', 'cache', 'imdb_ratings_live.json');
  if (fs.existsSync(liveMapPath)) {
    fs.copyFileSync(liveMapPath, pubLiveMapPath);
  }

  for (const snap of snapshotFiles.slice(0, 2)) {
    const dataTarget = path.join(ROOT_DIR, 'data', 'cache', snap.file);
    const pubTarget = path.join(ROOT_DIR, 'public', 'data', 'cache', snap.file);
    for (const t of [dataTarget, pubTarget]) {
      if (fs.existsSync(t)) {
        const orig = JSON.parse(fs.readFileSync(t, 'utf8'));
        orig.movies = movies;
        fs.writeFileSync(t, JSON.stringify(orig, null, 2), 'utf8');
        console.log(`Updated ${path.relative(ROOT_DIR, t)}`);
      }
    }
  }

  console.log('Live IMDb rating refresh complete!');
}

main().catch(err => {
  console.error('Fatal sync error:', err);
  process.exit(1);
});
