import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { readFile, writeFile, mkdir, stat, unlink } from 'node:fs/promises';
import { basename, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzePhotoboothWindows } from '../public/photobooth.js';

const project = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
let runtime;
for (const modulePath of ['@napi-rs/canvas', `${homedir()}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/@napi-rs/canvas`]) {
  try { runtime = require(modulePath); break; } catch {}
}
if (!runtime) throw new Error('Native canvas runtime is required to optimize alpha frame assets.');
const { createCanvas, loadImage } = runtime;
const outputDirectory = resolve(project, 'public/assets/optimized');
const reportPath = resolve(project, 'work/optimized-assets.json');
await mkdir(outputDirectory, { recursive: true });
const regular = JSON.parse(await readFile(resolve(project, 'public/frame-library.json'), 'utf8'));
const booth = JSON.parse(await readFile(resolve(project, 'public/photobooth-library.json'), 'utf8'));
const tasks = [
  ...regular.frames.map(frame => ({ frame, kind: 'regular', source: frame.originalImageUrl || frame.localImageUrl })),
  ...booth.frames.map(frame => ({ frame, kind: 'booth', source: frame.originalImageUrl || frame.imageUrl })),
];
const canvasFactory = () => createCanvas(1, 1);
function dimensions(image) { return { width: image.naturalWidth || image.width, height: image.naturalHeight || image.height }; }
function alphaSample(image) {
  const canvas = createCanvas(128, 128), context = canvas.getContext('2d');
  context.drawImage(image, 0, 0, 128, 128);
  const pixels = context.getImageData(0, 0, 128, 128).data;
  let clear = 0, translucent = 0;
  for (let offset = 3; offset < pixels.length; offset += 4) {
    if (pixels[offset] < 128) clear++;
    if (pixels[offset] < 250) translucent++;
  }
  return { clear: clear / (128 * 128), translucent: translucent / (128 * 128) };
}
const report = {
  generatedAt: new Date().toISOString(), quality: 90, format: 'image/webp',
  constraints: { regularMaxSide: 2048, boothMaxWidth: 1200, boothMaxHeight: 3072, upscale: false },
  sourceCount: tasks.length, optimizedCount: 0, fallbackCount: 0, verifiedCount: 0,
  originalBytes: 0, selectedBytes: 0, savedBytes: 0, savedPercent: 0,
  byKind: { regular: { count: 0, originalBytes: 0, selectedBytes: 0 }, booth: { count: 0, originalBytes: 0, selectedBytes: 0 } },
  assets: [], failures: [],
};
for (let index = 0; index < tasks.length; index++) {
  const { frame, kind, source } = tasks[index];
  let outputPath;
  let entry = { kind, id: frame.id || basename(source || '', extname(source || '')), name: frame.name, originalUrl: source, imageUrl: source, optimized: false };
  try {
    if (typeof source !== 'string' || !/^\/assets\/(?:frames|photobooth)\/[a-z0-9_.-]+\.(?:png|jpe?g|webp)$/i.test(source)) throw new Error('Missing or unsafe original path');
    const sourcePath = frame.sourceFile ? resolve(project, frame.sourceFile) : resolve(project, 'public' + source), sourceStat = await stat(sourcePath);
    const original = await loadImage(sourcePath), sourceDimensions = dimensions(original);
    if (!(sourceDimensions.width > 0 && sourceDimensions.height > 0)) throw new Error('Invalid source dimensions');
    entry = { ...entry, originalBytes: sourceStat.size, bytes: sourceStat.size, sourceWidth: sourceDimensions.width, sourceHeight: sourceDimensions.height, width: sourceDimensions.width, height: sourceDimensions.height, contentType: /\.webp$/i.test(source) ? 'image/webp' : /\.jpe?g$/i.test(source) ? 'image/jpeg' : 'image/png' };
    const sourceAlpha = alphaSample(original);
    let originalWindows;
    if (kind === 'booth') {
      const expectedCount = Number.isInteger(frame.photoCount) && frame.photoCount >= 2 && frame.photoCount <= 8 ? frame.photoCount : null;
      try { originalWindows = analyzePhotoboothWindows(original, { createCanvas: canvasFactory, expectedCount }); }
      catch (error) {
        if (frame.photoboothCompatible === true) throw new Error(`Original window verification failed: ${error.message}`);
        entry.windowCheck = 'source_has_no_supported_windows';
      }
    }
    const scale = kind === 'regular'
      ? Math.min(1, 2048 / sourceDimensions.width, 2048 / sourceDimensions.height)
      : Math.min(1, 1200 / sourceDimensions.width, 3072 / sourceDimensions.height);
    const width = Math.max(1, Math.round(sourceDimensions.width * scale)), height = Math.max(1, Math.round(sourceDimensions.height * scale));
    const canvas = createCanvas(width, height), context = canvas.getContext('2d');
    context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high';
    context.drawImage(original, 0, 0, width, height);
    const encoded = await canvas.encode('webp', 90);
    if (encoded.length >= sourceStat.size) {
      entry.reason = 'Original is already smaller than quality-90 WebP';
      entry.verified = true;
    } else {
      const filename = `${kind}-${basename(source, extname(source))}.webp`;
      outputPath = resolve(outputDirectory, filename);
      await writeFile(outputPath, encoded);
      const decoded = await loadImage(outputPath), outputDimensions = dimensions(decoded);
      if (outputDimensions.width !== width || outputDimensions.height !== height) throw new Error('Encoded dimensions did not round-trip');
      const outputAlpha = alphaSample(decoded);
      if (Math.abs(sourceAlpha.clear - outputAlpha.clear) > .025 || Math.abs(sourceAlpha.translucent - outputAlpha.translucent) > .03) throw new Error('Alpha window coverage changed after encoding');
      if (sourceAlpha.clear > .01 && outputAlpha.clear < .005) throw new Error('Transparent photo windows were lost');
      let outputWindows;
      if (originalWindows) {
        outputWindows = analyzePhotoboothWindows(decoded, { createCanvas: canvasFactory, expectedCount: originalWindows.length });
        if (outputWindows.some((window, windowIndex) => ['x', 'y', 'width', 'height'].some(key => Math.abs(window[key] - originalWindows[windowIndex][key]) > .025))) throw new Error('Photo window geometry changed after encoding');
      }
      entry = { ...entry, optimized: true, imageUrl: `/assets/optimized/${filename}`, bytes: encoded.length, width, height, contentType: 'image/webp', sha256: createHash('sha256').update(encoded).digest('hex'), verified: true, alphaCoverageDelta: Math.round(Math.abs(sourceAlpha.clear - outputAlpha.clear) * 1e6) / 1e6,
        ...(outputWindows ? { photoCount: outputWindows.length, windows: outputWindows, windowCheck: 'same_count_and_geometry' } : {}) };
    }
  } catch (error) {
    entry.reason = String(error.message || error);
    if (outputPath) await unlink(outputPath).catch(() => {});
    // A retained original remains the selected asset if quality/geometry validation fails.
    if (!entry.originalBytes) report.failures.push({ source, error: entry.reason });
    else entry.verified = true;
  }
  report.assets.push(entry);
  if (entry.optimized) report.optimizedCount++; else report.fallbackCount++;
  if (entry.verified) report.verifiedCount++;
  report.originalBytes += entry.originalBytes || 0; report.selectedBytes += entry.bytes || 0;
  report.byKind[kind].count++; report.byKind[kind].originalBytes += entry.originalBytes || 0; report.byKind[kind].selectedBytes += entry.bytes || 0;
  if ((index + 1) % 20 === 0 || index + 1 === tasks.length) console.log(`${index + 1}/${tasks.length} alpha frame assets verified`);
  if ((index + 1) % 8 === 0) globalThis.gc?.();
}
report.savedBytes = report.originalBytes - report.selectedBytes;
report.savedPercent = Math.round(report.savedBytes / report.originalBytes * 10000) / 100;
report.mapping = Object.fromEntries(report.assets.map(asset => [asset.originalUrl, asset.imageUrl]));
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ reportPath, sourceCount: report.sourceCount, optimizedCount: report.optimizedCount, fallbackCount: report.fallbackCount, verifiedCount: report.verifiedCount, originalBytes: report.originalBytes, selectedBytes: report.selectedBytes, savedBytes: report.savedBytes, savedPercent: report.savedPercent, byKind: report.byKind, failures: report.failures }, null, 2));
if (report.failures.length) process.exitCode = 1;
