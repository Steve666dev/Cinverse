import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function collectFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFiles(full));
    } else if (/\.(js|mjs|cjs|css|html)$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('Client bundle zero-key guarantee', () => {
  it('vite build never inlines VITE_TMDB_API_KEY, VITE_OMDB_API_KEY, api_key=, or apikey=', () => {
    const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'cinverse-key-leak-'));
    try {
      const viteBin = path.resolve(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js');
      execFileSync(process.execPath, [viteBin, 'build', '--outDir', tmpOut], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          VITE_TMDB_API_KEY: 'FAKE_T',
          VITE_OMDB_API_KEY: 'FAKE_O',
          VITE_OMDB_API_KEY_ENC: 'FAKE_ENC'
        },
        stdio: 'pipe'
      });

      const assetsDir = path.join(tmpOut, 'assets');
      const files = collectFiles(assetsDir);
      expect(files.length).toBeGreaterThan(0);

      const forbiddenPatterns = ['FAKE_T', 'FAKE_O', 'FAKE_ENC', 'api_key=', 'apikey='];
      const leaks = [];
      for (const file of files) {
        const content = fs.readFileSync(file, 'utf8');
        for (const pat of forbiddenPatterns) {
          if (content.includes(pat)) {
            leaks.push(`${path.basename(file)} matched ${pat}`);
          }
        }
      }
      expect(leaks).toEqual([]);
    } finally {
      fs.rmSync(tmpOut, { recursive: true, force: true });
    }
  }, 30000);
});
