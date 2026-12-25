// AKTeX — post-pack hook: embed the AKTeX icon into the Windows executable.
//
// electron-builder's `signAndEditExecutable: false` keeps the CI build working
// without the winCodeSign archive, but it also leaves the default Electron icon
// on AKTeX.exe. rcedit edits the exe directly (icon/version resources) and does
// not require any signing toolchain, so the taskbar/explorer icon is correct
// while the package remains unsigned.

const path = require('path');
const fs = require('fs');

/** The installer must not contain a package whose license Settings does not show. */
function checkLicenses(appOutDir) {
  const asar = require('@electron/asar'); // comes with electron-builder
  const archive = path.join(appOutDir, 'resources', 'app.asar');
  const read = (file) => asar.extractFile(archive, file).toString('utf8');
  const licenses = read(path.join('dist', 'renderer', 'licenses.txt'));
  const missing = asar.listPackage(archive)
    .map((file) => file.replace(/^[\\/]/, ''))
    .filter((file) => /(?:^|[\\/])node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+[\\/]package\.json$/.test(file))
    .map((file) => JSON.parse(read(file)))
    .map(({ name, version }) => `${name} ${version}`)
    .filter((name) => !licenses.includes(`\n${name} — `));
  if (missing.length > 0) {
    throw new Error(`No license in dist/renderer/licenses.txt for ${missing.join(', ')}. Add it in scripts/build-renderer.mjs.`);
  }
  console.log('[afterPack] Every packed package is in the license list');
}

module.exports = async function afterPack(context) {
  checkLicenses(context.appOutDir);
  const productFilename = context.packager.appInfo.productFilename;
  const exe = path.join(context.appOutDir, `${productFilename}.exe`);
  const icon = path.join(process.cwd(), 'assets', 'icon.ico');

  if (!fs.existsSync(exe)) {
    context.packager.info.log?.(`afterPack: exe not found at ${exe}`, 'warn');
    console.warn(`[afterPack] exe not found at ${exe}`);
    return;
  }
  if (!fs.existsSync(icon)) {
    console.warn(`[afterPack] icon not found at ${icon}`);
    return;
  }

  try {
    const { rcedit } = await import('rcedit');
    const { version } = context.packager.appInfo;
    await rcedit(exe, {
      icon,
      'file-version': version, // otherwise Windows shows Electron's version
      'product-version': version,
      'version-string': {
        ProductName: 'AKTeX',
        FileDescription: 'AKTeX — Offline LaTeX editor for Windows',
        CompanyName: 'AKTeX contributors',
        LegalCopyright: 'Copyright © 2026 AKTeX contributors',
      },
    });
    console.log(`[afterPack] Applied AKTeX icon to ${exe}`);
  } catch (error) {
    console.error('[afterPack] Failed to apply icon:', error);
    throw error;
  }
};
