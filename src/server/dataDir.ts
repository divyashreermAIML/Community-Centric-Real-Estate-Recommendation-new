/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let cachedWritableDataDir: string | null | undefined;

function isDirWritable(dirPath: string): boolean {
  try {
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
    }
    const probeFile = path.join(dirPath, `.write-probe-${process.pid}`);
    fs.writeFileSync(probeFile, 'ok', { mode: 0o600 });
    fs.unlinkSync(probeFile);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves a writable directory for server fallback persistence.
 * Prefers `<cwd>/.data`, automatically falling back to `/tmp/creds-blr-data`
 * when `<cwd>/.data` has EACCES/EROFS permissions (e.g. non-root Cloud Run containers).
 */
export function resolveWritableDataDir(): string | null {
  if (cachedWritableDataDir !== undefined) {
    return cachedWritableDataDir;
  }

  const cwdDataDir = path.resolve(process.cwd(), '.data');
  if (isDirWritable(cwdDataDir)) {
    cachedWritableDataDir = cwdDataDir;
    return cachedWritableDataDir;
  }

  const tmpDataDir = path.join(os.tmpdir(), 'creds-blr-data');
  if (isDirWritable(tmpDataDir)) {
    cachedWritableDataDir = tmpDataDir;
    return cachedWritableDataDir;
  }

  cachedWritableDataDir = null;
  return null;
}

export function resetWritableDataDirCache(): void {
  cachedWritableDataDir = undefined;
}
