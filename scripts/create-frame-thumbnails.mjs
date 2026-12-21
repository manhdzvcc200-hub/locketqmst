import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { basename, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
let runtime;
for (const modulePath of ['@napi-rs/canvas', `${homedir()}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/@napi-rs/canvas`]) {
  try { runtime = require(modulePath); break; } catch {}
}
if (!runtime) throw new Error('Native canvas runtime is required to create alpha WebP thumbnails.');
const { createCanvas, loadImage } = runtime;
const outputDirectory = resolve(project, 'public/assets/thumbnails');
await mkdir(outputDirectory, { recursive: true });
const regularPath = resolve(project, 'public/frame-library.json');
const regular = JSON.parse(await readFile(regularPath, 'utf8'));
const booth = JSON.parse(await readFile(resolve(project, 'public/photobooth-library.json'), 'utf8'));
const tasks = [
  ...regular.frames.map(frame => ({ frame, kind: 'regular', source: frame.originalImageUrl || frame.localImageUrl })),
  ...booth.frames.map(frame => ({ frame, kind: 'booth', source: frame.originalImageUrl || frame.imageUrl })),
];
let next = 0, completed = 0;
const report = { generated: 0, regular: 0, booth: 0, totalBytes: 0, originalBytes: 0, failures: [] };
async function worker() {
  while (next < tasks.length) {
    const { frame, kind, source } = tasks[next++];
    try {
      if (typeof source !== 'string' || !/^\/assets\/(?:frames|photobooth)\/[a-z0-9_.-]+$/i.test(source)) throw new Error('Missing local original');
      const sourcePath = frame.sourceFile ? resolve(project, frame.sourceFile) : resolve(project, 'public' + source);
      // Decode the retained original by path. Some PNG caBX metadata fails Buffer decoding.
      const image = await loadImage(sourcePath);
      const width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
      if (!(width > 0 && height > 0)) throw new Error('Invalid source dimensions');
      const scale = Math.min(1, 240 / width, 440 / height);
      const canvas = createCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
      const context = canvas.getContext('2d');
      context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const bytes = await canvas.encode('webp', 72);
      const stem = basename(source, extname(source));
      const filename = `${kind}-${stem}.webp`;
      await writeFile(resolve(outputDirectory, filename), bytes);
      if (kind === 'regular') frame.thumbnailUrl = `/assets/thumbnails/${filename}`;
      report.generated++; report[kind]++; report.totalBytes += bytes.length; report.originalBytes += Number(frame.bytes) || 0;
    } catch (error) {
      report.failures.push({ kind, name: frame.name, source, error: String(error.message || error) });
    }
    completed++;
    if (completed % 25 === 0 || completed === tasks.length) console.log(`${completed}/${tasks.length} frame thumbnails checked`);
  }
}
await Promise.all([worker(), worker()]);
await writeFile(regularPath, JSON.stringify(regular, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
if (report.failures.length) process.exitCode = 1;
