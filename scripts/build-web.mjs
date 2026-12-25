import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = join(root, 'public');
const output = join(root, 'dist');
const read = name => readFile(join(source, name), 'utf8');
const html = await read('index.html');
const stylesheetTag = /<link rel="stylesheet" href="(\/[\w./-]+\.css)">/g;
const links = [...html.matchAll(stylesheetTag)];
if (!links.length || !html.includes('<script type="module" src="/app.js"></script>')) {
  throw new Error('Missing stylesheet links or app entry point.');
}

// Keep declarations, selectors and cascade order intact, including mobile overrides.
const styles = await Promise.all(links.map(async ([, path]) => {
  const css = await read(path);
  const urls = [...css.matchAll(/url\(\s*["']?([^\s"')]+)/gi)];
  if (/@(?:import|charset|namespace)\b/i.test(css) ||
      urls.some(([, url]) => !/^(data:|\/|https?:|#)/i.test(url))) {
    throw new Error('Resolve stylesheet-relative dependencies before bundling ' + path);
  }
  return css;
}));
const js = await build({
  absWorkingDir: source, entryPoints: ['app.js'], outfile: 'app.bundle.js',
  platform: 'browser', format: 'esm', target: 'es2020', charset: 'utf8',
  bundle: true, write: false, minify: true, metafile: true,
  plugins: [{
    name: 'public-root',
    setup(builder) {
      builder.onResolve({ filter: /^\/[\w./-]+\.js$/ }, ({ path }) => ({ path: join(source, path) }));
    },
  }],
});
if (js.outputFiles.length !== 1 || Object.values(js.metafile.outputs).some(file => file.imports.length)) {
  throw new Error('The app bundle must be self-contained.');
}

// Publish from a clean, separate directory. Keep old URLs available to clients
// updating from a previous release, and to the separate admin and download pages.
await rm(output, { recursive: true, force: true });
await cp(source, output, { recursive: true });
await mkdir(join(output, 'static'), { recursive: true });
async function bundle(extension, bytes) {
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  const path = '/static/app-' + hash + '.' + extension;
  await writeFile(join(output, path), bytes);
  return path;
}
const script = await bundle('js', js.outputFiles[0].contents);
const stylesheet = await bundle('css', styles.join('\n'));
const page = html
  .replace(/<link rel="modulepreload" href="\/[^"]+\.js">\s*/g, '')
  .replace(stylesheetTag, (_, path) => path === links[0][1] ? '<link rel="stylesheet" href="' + stylesheet + '">' : '')
  .replace('src="/app.js"', 'src="' + script + '"')
  .replace(/(<link rel="stylesheet" [^>]+>)\s+/, '$1\n  ');
await writeFile(join(output, 'index.html'), page);

// Browsers request their platform-specific PWA icons and manifest on demand.
// Keep only the offline application, its logo, and the editor scene in the shell.
const core = ['/', script, stylesheet, '/brand-logo-192.png', '/studio-scene.svg'];
const worker = (await read('sw.js')).replace(/^const CORE_ASSETS = .*;$/m,
  'const CORE_ASSETS = [' + core.map(path => "'" + path + "'").join(', ') + '];');
await writeFile(join(output, 'sw.js'), worker);
console.log('App bundle:', Object.keys(js.metafile.inputs).length, 'modules and', links.length,
  'stylesheets →', script, stylesheet, '· offline files:', core.length);
