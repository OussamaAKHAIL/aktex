// AKTeX — a project as a ZIP archive. The history of Git (.git) stays out both ways: it holds every
// old version, and its settings can start programs.
import * as fs from 'fs';
import * as path from 'path';
import { pipeline } from 'stream/promises';
import archiver = require('archiver');
import unzipper from 'unzipper';

/** Also the other names that Windows reads as `.git`: `.GIT`, `.git.` and `git~1`. */
const GIT_FOLDER = /(?:^|[\\/])(?:\.git[. ]*(?::[^\\/]*)?|git~\d+)(?:[\\/]|$)/i;

export function exportZip(project: string, zipFile: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(zipFile);
    const archive = archiver('zip', { zlib: { level: 9 } });
    output.on('close', resolve);
    output.on('error', reject);
    archive.on('error', reject);
    archive.pipe(output);
    archive.directory(project, false, (entry) => (GIT_FOLDER.test(entry.name) ? false : entry));
    void archive.finalize();
  });
}

/** Returns whether a history of Git was left out. */
export async function importZip(zipFile: string, target: string): Promise<boolean> {
  let hadGit = false;
  const entries = fs.createReadStream(zipFile).pipe(unzipper.Parse({ forceStream: true })) as AsyncIterable<unzipper.Entry>;
  for await (const entry of entries) {
    const file = path.join(target, entry.path.replace(/\\/g, '/'));
    const isGit = GIT_FOLDER.test(entry.path);
    hadGit ||= isGit;
    // A name such as ../../file must not end up outside the project.
    if (isGit || !file.startsWith(path.join(target, path.sep))) {
      await entry.autodrain().promise();
    } else if (entry.type === 'Directory') {
      await fs.promises.mkdir(file, { recursive: true });
      await entry.autodrain().promise();
    } else {
      await fs.promises.mkdir(path.dirname(file), { recursive: true });
      await pipeline(entry, fs.createWriteStream(file));
    }
  }
  return hadGit;
}
