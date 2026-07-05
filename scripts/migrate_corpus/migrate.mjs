/**
 * Migration engine: plan, apply, verify, and rollback the corpus directory layout.
 *
 * Safety properties:
 *  - Never follows symlinks or descends into .git/.
 *  - Never overwrites an unexpected existing destination.
 *  - Every copy verifies SHA-256 and embedded display title before source removal.
 *  - An explicit redirect map is emitted for every migrated file.
 */

import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import {
  CORPUS_ROOT,
  ERROR_CODES,
  CorpusLayoutError,
  assertUniqueTargets,
  buildLayoutEntry,
  compareLayoutEntries,
  sha256,
} from './layout.mjs';
import { buildRedirectDocument } from './layout.mjs';
import { buildLayoutManifest } from './layout.mjs';
import { createRedirectMap, loadRedirectMap, verifyRedirectTargets } from './redirects.mjs';

export const DEFAULT_REDIRECTS_PATH = 'config/redirects.json';
export const DEFAULT_MANIFEST_PATH = 'config/corpus-manifest.json';

/** Collect root-level Markdown basenames as a plain plan input list. */
export async function collectRootMarkdownNames(rootDir = process.cwd()) {
  const absRoot = resolve(rootDir);
  const dirents = await readdir(absRoot, { withFileTypes: true });
  return dirents
    .filter((d) => d.isFile() && d.name.endsWith('.md'))
    .map((d) => d.name)
    .sort();
}

/** Build a deterministic migration plan without touching the filesystem. */
export async function planMigration({ rootDir = process.cwd(), corpusRoot = CORPUS_ROOT, filenames } = {}) {
  const absRoot = resolve(rootDir);
  const names = filenames ?? (await collectRootMarkdownNames(absRoot));
  const entries = [];
  const errors = [];

  for (const name of names) {
    try {
      const content = await readFile(join(absRoot, name));
      entries.push(buildLayoutEntry({ filename: name, content, corpusRoot }));
    } catch (error) {
      errors.push({
        from: name,
        code: error instanceof CorpusLayoutError || error?.name === 'CorpusContractError'
          ? error.code
          : ERROR_CODES.INVALID_METADATA,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  entries.sort(compareLayoutEntries);
  try {
    assertUniqueTargets(entries);
  } catch (error) {
    errors.push({ from: '(plan)', code: error.code, message: error.message });
  }
  errors.sort((a, b) => String(a.from).localeCompare(String(b.from)));

  const generatedAt = new Date().toISOString();
  return {
    generatedAt,
    rootDir: relative(process.cwd(), absRoot) || '.',
    corpusRoot,
    entries,
    errors,
    redirectDocument: buildRedirectDocument(entries, { generatedAt, corpusRoot }),
    manifest: buildLayoutManifest(entries, { generatedAt, corpusRoot }),
  };
}

async function safeWrite(target, content) {
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, content);
}

/**
 * Apply a migration plan: move every root Markdown file into its new
 * year/section directory, write the redirect map and updated manifest.
 *
 * Returns { ok, moved, errors, redirectsPath, manifestPath }.
 */
export async function applyMigration({
  rootDir = process.cwd(),
  redirectsPath = DEFAULT_REDIRECTS_PATH,
  manifestPath = DEFAULT_MANIFEST_PATH,
  plan: givenPlan,
} = {}) {
  const absRoot = resolve(rootDir);
  const plan = givenPlan ?? (await planMigration({ rootDir: absRoot }));
  const errors = [...plan.errors];
  let moved = 0;

  for (const entry of plan.entries) {
    const source = join(absRoot, entry.from);
    const target = join(absRoot, entry.to);
    try {
      const sourceStat = await stat(source);
      if (!sourceStat.isFile() || sourceStat.isSymbolicLink()) {
        throw new CorpusLayoutError(ERROR_CODES.MISSING_SOURCE, `Source is not a regular file: ${entry.from}`);
      }
      const content = await readFile(source);
      const actualChecksum = sha256(content);
      if (actualChecksum !== entry.checksum) {
        throw new CorpusLayoutError(ERROR_CODES.CHECKSUM_MISMATCH, `Source changed since planning: ${entry.from}`, {
          from: entry.from,
        });
      }
      await mkdir(dirname(target), { recursive: true });
      try {
        await stat(target);
        throw new CorpusLayoutError(ERROR_CODES.TARGET_EXISTS, `Refusing to overwrite existing target: ${entry.to}`, {
          to: entry.to,
        });
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      await writeFile(target, content);
      const written = await readFile(target);
      if (sha256(written) !== entry.checksum) {
        await rm(target, { force: true });
        throw new CorpusLayoutError(ERROR_CODES.CHECKSUM_MISMATCH, `Written checksum mismatch: ${entry.to}`, { to: entry.to });
      }
      await rm(source);
      moved += 1;
    } catch (error) {
      errors.push({
        from: entry.from,
        to: entry.to,
        code: error.code ?? ERROR_CODES.INVALID_METADATA,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (errors.length === 0) {
    await safeWrite(join(absRoot, redirectsPath), `${JSON.stringify(createRedirectMap(plan.entries, { generatedAt: plan.generatedAt, corpusRoot: plan.corpusRoot }), null, 2)}\n`);
    await safeWrite(join(absRoot, manifestPath), `${JSON.stringify(plan.manifest, null, 2)}\n`);
  }
  return {
    ok: errors.length === 0,
    moved,
    errors,
    redirectsPath,
    manifestPath,
    redirectCount: plan.entries.length,
  };
}

/** Verify the migrated tree against the redirect map (checksums and targets). */
export async function verifyMigration({ rootDir = process.cwd(), redirectsPath = DEFAULT_REDIRECTS_PATH } = {}) {
  const view = await loadRedirectMap(join(resolve(rootDir), redirectsPath));
  const result = await verifyRedirectTargets(view, { rootDir });
  const remaining = await collectRootMarkdownNames(rootDir);
  const stray = remaining.filter((name) => view.lookup(name) !== null);
  return {
    ok: result.ok && stray.length === 0,
    checked: result.checked,
    missing: result.missing,
    mismatched: result.mismatched,
    strayRootFiles: stray,
  };
}

/**
 * Roll back a migration using the explicit redirect map.
 * Restores root filenames (exact legacy forms) and removes the now-empty
 * corpus directories; refuses to overwrite any pre-existing root file.
 */
export async function rollbackMigration({
  rootDir = process.cwd(),
  redirectsPath = DEFAULT_REDIRECTS_PATH,
} = {}) {
  const absRoot = resolve(rootDir);
  const view = await loadRedirectMap(join(absRoot, redirectsPath));
  const errors = [];
  let restored = 0;

  for (const entry of view.entries) {
    const source = join(absRoot, entry.to);
    const target = join(absRoot, entry.from);
    try {
      const content = await readFile(source);
      if (sha256(content) !== entry.checksum) {
        throw new CorpusLayoutError(ERROR_CODES.CHECKSUM_MISMATCH, `Target changed since migration: ${entry.to}`, { to: entry.to });
      }
      try {
        await stat(target);
        throw new CorpusLayoutError(ERROR_CODES.TARGET_EXISTS, `Refusing to overwrite existing root file: ${entry.from}`, {
          from: entry.from,
        });
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      await writeFile(target, content);
      if (sha256(await readFile(target)) !== entry.checksum) {
        await rm(target, { force: true });
        throw new CorpusLayoutError(ERROR_CODES.CHECKSUM_MISMATCH, `Restored checksum mismatch: ${entry.from}`, { from: entry.from });
      }
      await rm(source);
      restored += 1;
    } catch (error) {
      errors.push({
        from: entry.from,
        to: entry.to,
        code: error.code ?? ERROR_CODES.INVALID_METADATA,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (errors.length === 0) {
    const corpusAbs = join(absRoot, view.document.corpusRoot);
    await rm(corpusAbs, { recursive: true, force: true });
  }
  return { ok: errors.length === 0, restored, errors, redirectCount: view.size };
}

/** Rename a single file in place (used by CLI helpers and tests). */
export async function moveFile(from, to) {
  await mkdir(dirname(to), { recursive: true });
  await rename(from, to);
}
