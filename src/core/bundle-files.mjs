import fs from 'node:fs/promises';
import { createRequire } from 'node:module';

// Electron treats .asar files as directories. Remove retired bundles as ordinary files.
const disk = process.versions.electron ? createRequire(import.meta.url)('original-fs').promises : fs;

export function removeStagingDirectory(directory) {
  return disk.rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
}
