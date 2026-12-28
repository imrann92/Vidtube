import { mkdir, readdir, stat, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const TEMP = fileURLToPath(new URL("../../temp/", import.meta.url));
const MAX_AGE = 30 * 60 * 1000;

async function sweep() {
  for (const name of await readdir(TEMP)) {
    const file = path.join(TEMP, name);
    try {
      if (Date.now() - (await stat(file)).mtimeMs > MAX_AGE) await rm(file, { force: true });
    } catch { /* already deleted */ }
  }
}

export async function startCleanup() {
  await mkdir(TEMP, { recursive: true });
  await sweep();
  setInterval(() => sweep().catch(console.error), 5 * 60 * 1000).unref();
}
