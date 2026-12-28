// Loads a TypeScript file of the app that needs no window, for the checks in this folder.
const { spawnSync } = require('child_process');
const path = require('path');

const root = path.join(__dirname, '..');

module.exports = (file) => {
  // Read from its output: esbuild may not be allowed to write in the temp folder.
  const built = spawnSync(process.execPath, [
    path.join(root, 'node_modules/esbuild/bin/esbuild'), path.join(root, file),
    '--bundle', '--format=cjs', '--platform=node', '--log-level=error',
  ], { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
  if (built.status !== 0) process.exit(1);
  const bundle = { exports: {} };
  new Function('module', 'exports', built.stdout)(bundle, bundle.exports);
  return bundle.exports;
};
