import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { analyzePhotoboothWindows } from '../public/photobooth.js';

const require = createRequire(import.meta.url);
const canvasPackage = process.env.LUMA_CANVAS_PACKAGE || '@napi-rs/canvas';
const { createCanvas, loadImage } = require(canvasPackage);
const manifestUrl = new URL('../public/photobooth-library.json', import.meta.url);
const manifest = JSON.parse(await readFile(manifestUrl, 'utf8'));
const counts = {};
for (const [index, frame] of manifest.frames.entries()) {
  const image = await loadImage(new URL('../public' + frame.imageUrl, import.meta.url).pathname);
  try {
    frame.windows = analyzePhotoboothWindows(image, { createCanvas: () => createCanvas(1, 1) });
    frame.photoCount = frame.windows.length;
    frame.photoboothCompatible = frame.photoCount >= 2 && frame.photoCount <= 8;
    frame.layout = frame.windows.every((window, i, windows) => i === 0 || Math.abs(window.x - windows[0].x) < .1) ? 'strip' : 'grid';
    delete frame.windowAnalysisError;
  } catch (error) {
    frame.windows = [];
    frame.photoCount = 0;
    frame.photoboothCompatible = false;
    frame.windowAnalysisError = error.message;
  }
  const key = frame.photoboothCompatible ? String(frame.photoCount) : 'other';
  counts[key] = (counts[key] || 0) + 1;
  if ((index + 1) % 40 === 0) process.stdout.write(JSON.stringify({ analyzed: index + 1, ...counts }) + '\n');
}
manifest.fourWindowCount = counts['4'] || 0;
manifest.otherWindowCount = counts.other || 0;
manifest.compatibleCount = manifest.frames.filter(frame => frame.photoboothCompatible).length;
manifest.photoCountDistribution = counts;
await writeFile(manifestUrl, JSON.stringify(manifest, null, 2) + '\n');
process.stdout.write(JSON.stringify({ ...counts, others: manifest.frames.filter(frame => !frame.photoboothCompatible).map(frame => ({ id: frame.id, name: frame.name, frameType: frame.frameType, width: frame.width, height: frame.height, error: frame.windowAnalysisError })) }) + '\n');
