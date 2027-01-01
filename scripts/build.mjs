// Builds the extension into dist/. Pass --watch to rebuild scripts on change.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import * as esbuild from 'esbuild';

const STATIC_FILES = [
  'ui.css',
  'popup/popup.html',
  'options/options.html',
  'icons/16.png',
  'icons/48.png',
  'icons/128.png',
];

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));

async function copyStatic() {
  for (const file of STATIC_FILES) await cp(`src/${file}`, `dist/${file}`);
  const { version } = await readJson('package.json');
  const manifest = { ...(await readJson('src/manifest.json')), version };
  await writeFile('dist/manifest.json', `${JSON.stringify(manifest, null, 2)}\n`);
}

await rm('dist', { recursive: true, force: true });
await mkdir('dist');

const context = await esbuild.context({
  entryPoints: ['src/popup/popup.ts', 'src/options/options.ts'],
  outdir: 'dist',
  outbase: 'src',
  bundle: true,
  format: 'esm',
  target: 'chrome120',
  legalComments: 'eof',
  logLevel: 'info',
  plugins: [{ name: 'static', setup: (build) => build.onEnd(copyStatic) }],
});

if (process.argv.includes('--watch')) {
  await context.watch();
} else {
  await context.rebuild();
  await context.dispose();
}
