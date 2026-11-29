import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const MAX_NAME_LENGTH = 100;
const RESERVED_ON_WINDOWS = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

/** A name that is safe on every platform with an extension that Core accepts. */
export function localFileName(name, format) {
  const base = String(name ?? '').split(/[\\/]/).pop();
  const extension = /\.(las|laz)$/i.exec(base)?.[0] ?? (/^laz$/i.test(format ?? '') ? '.laz' : '.las');
  const stem = base.replace(/\.(las|laz)$/i, '')
    .replace(/[<>:"|?*\u0000-\u001f]/g, '_')
    .slice(0, MAX_NAME_LENGTH).trim() || 'lidar';
  return `${RESERVED_ON_WINDOWS.test(stem) ? '_' : ''}${stem}${extension}`;
}

/**
 * Files downloaded from the database, kept on disk so that Core can open them. Core reads a dataset's
 * file again to export it and after a restart, so a file must stay until another dataset has replaced it.
 */
export class DatabaseFiles {
  constructor({ root }) {
    this.root = root;
    this.saved = new Set();
  }

  /** Writes a download to disk; resolves with its path. */
  async save({ name, format, sha256, bytes }) {
    if (sha256 && createHash('sha256').update(bytes).digest('hex') !== sha256.toLowerCase()) {
      throw new Error('The downloaded file is damaged. Try loading it again.');
    }
    // A folder of its own, so that two files with the same name don't overwrite each other
    const folder = path.join(this.root, randomUUID());
    const filePath = path.join(folder, localFileName(name, format));
    await fs.mkdir(folder, { recursive: true });
    try {
      await fs.writeFile(filePath, bytes);
    } catch (error) {
      await this.discard(folder);
      throw error;
    }
    this.saved.add(filePath);
    return filePath;
  }

  /** The files that are no longer needed once the given one has been loaded. */
  replacedBy(filePath) {
    return [...this.saved].filter((saved) => saved !== filePath);
  }

  async remove(filePaths) {
    for (const filePath of filePaths) {
      if (this.saved.delete(filePath)) await this.discard(path.dirname(filePath));
    }
  }

  /** Deletes everything, including what an earlier session left behind. */
  async clear() {
    this.saved.clear();
    await this.discard(this.root);
  }

  // Whatever can't be deleted now is deleted when the app next starts.
  async discard(target) {
    try {
      await fs.rm(target, { recursive: true, force: true, maxRetries: 3 });
    } catch (error) {
      console.warn('Could not delete downloaded files:', error.message);
    }
  }
}
