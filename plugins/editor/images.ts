import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';

/* Where a replacement image goes: next to the image it replaces, under the
   file's own name. */

export interface Upload {
  name: string;
  /* base64 */
  data: string;
}

type Placed =
  | { ok: true; importPath: string; path: string; data?: Buffer }
  | { ok: false; reason: string };

const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg)$/;

/* The file an import path names, when it is inside src. `@/` is the src
   alias from tsconfig. */
export function assetFile(
  importPath: string,
  post: string,
  src: string,
): string | undefined {
  const path = importTarget(importPath, post, src);
  const inside = src.endsWith(sep) ? src : src + sep;

  return path?.startsWith(inside) ? path : undefined;
}

function importTarget(
  importPath: string,
  post: string,
  src: string,
): string | undefined {
  if (importPath.startsWith('@/')) return resolve(src, importPath.slice(2));
  if (importPath.startsWith('.')) return resolve(dirname(post), importPath);
  return undefined;
}

/* A file name with only lowercase letters, digits, dots, dashes and
   underscores, which does not start with a dot or dash. */
function safeName(name: string): string {
  return basename(name)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[-.]+/, '');
}

/* A name taken by different bytes gets a numbered suffix; the same bytes
   reuse the file, and `data` is left out so nothing is written. */
export async function placeImage(
  current: string,
  upload: Upload,
  post: string,
  src: string,
): Promise<Placed> {
  const old = assetFile(current, post, src);
  if (!old) return { ok: false, reason: `${current} is not a file under src` };

  const name = safeName(upload.name);
  if (!IMAGE.test(name))
    return { ok: false, reason: `${upload.name} is not an image` };

  const data = Buffer.from(upload.data, 'base64');
  const prefix = current.slice(0, current.lastIndexOf('/') + 1);

  for (let n = 1; ; n++) {
    const file = n === 1 ? name : name.replace(IMAGE, `-${n}$&`);
    const path = join(dirname(old), file);
    const importPath = prefix + file;

    if (!existsSync(path)) return { ok: true, importPath, path, data };
    if ((await readFile(path)).equals(data))
      return { ok: true, importPath, path };
  }
}
