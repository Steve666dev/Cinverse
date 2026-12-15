import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const POSTERS_DIR = path.join(process.cwd(), 'public', 'posters');
const files = fs.readdirSync(POSTERS_DIR).filter((f) => /\.jpe?g$/i.test(f));

if (files.length === 0) {
  console.log('[optimizeIntroPosters] No JPG files left to convert.');
  process.exit(0);
}

let beforeBytes = 0;
let afterBytes = 0;

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  for (const file of files) {
    const srcPath = path.join(POSTERS_DIR, file);
    const rawBuf = fs.readFileSync(srcPath);
    beforeBytes += rawBuf.length;

    const webpDataUrl = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/jpeg;base64,${b64}`;
      await img.decode();
      const targetW = 180;
      const targetH = Math.max(1, Math.round((img.naturalHeight / Math.max(1, img.naturalWidth)) * targetW));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, targetW, targetH);
      return canvas.toDataURL('image/webp', 0.8);
    }, rawBuf.toString('base64'));

    const webpBuf = Buffer.from(webpDataUrl.split(',')[1], 'base64');
    const outName = file.replace(/\.jpe?g$/i, '.webp');
    fs.writeFileSync(path.join(POSTERS_DIR, outName), webpBuf);
    fs.unlinkSync(srcPath);
    afterBytes += webpBuf.length;
  }
} finally {
  await browser.close();
}

console.log(
  `[OK] Converted ${files.length} posters to 180px WebP: ${(beforeBytes / 1024).toFixed(0)} KB -> ${(afterBytes / 1024).toFixed(0)} KB`
);