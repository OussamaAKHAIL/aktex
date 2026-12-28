import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rendererOutput = resolve(root, 'dist', 'renderer');
const katexDist = resolve(root, 'node_modules', 'katex', 'dist');

/** License files of a package, also of parts it bundles, such as the fonts in pdf.js. */
function licenseFiles(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return ['node_modules', 'dist'].includes(entry.name) ? [] : licenseFiles(join(folder, entry.name));
    return /^(licen[cs]e|copying|notice|copyright)/i.test(entry.name) ? [join(folder, entry.name)] : [];
  });
}

// Marked `dev` in package-lock.json, but shipped: electron-builder packs this
// universalify although only build tools use it.
const ALSO_SHIPPED = ['node_modules/electron', 'node_modules/universalify'];

const KATEX_FONTS = `The KaTeX fonts have their own license:

Copyright (c) 2009-2010, Design Science, Inc. (<www.mathjax.org>)
Copyright (c) 2014-2018 Khan Academy (<www.khanacademy.org>),
with Reserved Font Names starting with KaTeX_.

This Font Software is licensed under the SIL Open Font License, Version 1.1.
Its full text is below, with the fonts of pdfjs-dist, and at http://scripts.sil.org/OFL`;

/**
 * The text behind "Open-source licenses" in Settings: every package that
 * package-lock.json does not mark as `dev`, and what else is shipped.
 * scripts/after-pack.cjs stops the packaging when one is missing.
 */
function openSourceLicenses() {
  const lock = JSON.parse(readFileSync(resolve(root, 'package-lock.json'), 'utf8'));
  const packages = new Map();
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path || (entry.dev && !ALSO_SHIPPED.includes(path))) continue;
    const folder = resolve(root, path);
    if (!existsSync(folder)) {
      if (entry.optional) continue; // for another platform, so not shipped
      throw new Error(`${path} is not installed. Run \`npm ci\` before building.`);
    }
    const about = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    const license = about.license?.type ?? about.license ?? 'License not named';
    const author = about.author?.name ?? about.author?.replace(/\s*[<(].*/, '') ?? 'not named in the package';
    const texts = licenseFiles(folder).map((file) => readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim());
    if (about.name === 'katex') texts.push(KATEX_FONTS);
    packages.set(`${about.name} ${entry.version}`, `${license}\n\n${texts.join('\n\n') || `No license file in the package. Author: ${author}`}`);
  }
  const permission = readFileSync(resolve(root, 'LICENSE'), 'utf8').replace(/\r\n/g, '\n').replace(/^[^]*?(?=Permission is)/, '').trim();
  packages.set('elevate 1.0', `MIT\n\nresources/elevate.exe, added by electron-builder. https://github.com/jpassing/elevate\n\nCopyright (C) 2007 Johannes Passing\n\n${permission}`);
  const line = '─'.repeat(60);
  return [
    `AKTeX includes ${packages.size} open-source components. Their licenses are below.`,
    'Electron contains Chromium. Its licenses are in LICENSES.chromium.html, next to AKTeX.exe.',
    ...[...packages].sort(([a], [b]) => a.localeCompare(b)).map(([name, text]) => `${line}\n${name} — ${text}`),
  ].join('\n\n');
}

function copyRendererAssets() {
  // Remove stale tsc output from older builds so the packaged app only ships
  // the bundled renderer and its runtime assets. In watch mode the normal
  // build already cleaned the directory, and deleting it again would race the
  // Electron process started by `npm run dev`.
  if (!process.argv.includes('--watch')) {
    rmSync(rendererOutput, { recursive: true, force: true });
  }
  mkdirSync(rendererOutput, { recursive: true });
  copyFileSync(resolve(root, 'src', 'renderer', 'index.html'), resolve(rendererOutput, 'index.html'));
  copyFileSync(
    resolve(root, 'node_modules', 'pdfjs-dist', 'build', 'pdf.worker.min.mjs'),
    resolve(rendererOutput, 'pdf.worker.min.mjs'),
  );

  // Splash / brand assets.
  copyFileSync(resolve(root, 'assets', 'launching logo.png'), resolve(rendererOutput, 'launching-logo.png'));
  copyFileSync(resolve(root, 'assets', 'logo.png'), resolve(rendererOutput, 'logo.png'));

  // Shown in Settings, under "About AKTeX".
  copyFileSync(resolve(root, 'LICENSE'), resolve(rendererOutput, 'LICENSE.txt'));
  writeFileSync(resolve(rendererOutput, 'licenses.txt'), openSourceLicenses(), 'utf8');

  // KaTeX is bundled offline: stylesheet plus its WOFF2 font set.
  const katexCss = resolve(katexDist, 'katex.min.css');
  if (!existsSync(katexCss)) {
    throw new Error('KaTeX is not installed. Run `npm install` before building.');
  }
  copyFileSync(katexCss, resolve(rendererOutput, 'katex.min.css'));
  cpSync(resolve(katexDist, 'fonts'), resolve(rendererOutput, 'fonts'), { recursive: true });
}

const entries = ['index.ts', 'first-paint.ts'].map((name) => resolve(root, 'src', 'renderer', name));
const esbuildCli = resolve(root, 'node_modules', 'esbuild', 'bin', 'esbuild');

const args = [
  esbuildCli,
  ...entries,
  '--bundle',
  '--format=iife',
  '--platform=browser',
  '--target=es2020',
  '--sourcemap',
  `--outdir=${rendererOutput}`,
];

copyRendererAssets();

if (process.argv.includes('--watch')) {
  const child = spawn(process.execPath, [...args, '--watch'], { stdio: 'inherit' });
  child.on('exit', (code) => process.exit(code ?? 0));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => child.kill());
  }
  console.log('Watching renderer files…');
} else {
  // The esbuild CLI runs the native service with inherited stdio. This is both
  // faster and more compatible with restricted environments than spawning a
  // piped esbuild service from Node.
  execFileSync(process.execPath, args, { stdio: 'inherit' });
}
