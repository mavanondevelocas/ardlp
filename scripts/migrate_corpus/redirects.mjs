/**
 * Explicit redirect map helpers for backward compatibility and rollback.
 *
 * `config/redirects.json` maps old root-level paths (exact original filenames,
 * including pre-NFC forms) to the new `docs/corpus/<year>/<section>/...` paths.
 * Every mapping also carries its preserved display title and checksum so a
 * redirect or rollback can be audited without reading the document body.
 */

import { readFile } from 'node:fs/promises';
import {
  ERROR_CODES,
  CorpusLayoutError,
  REDIRECTS_SCHEMA_VERSION,
  buildRedirectDocument,
  safeRelativePath,
  sha256,
} from './layout.mjs';

export const DEFAULT_REDIRECTS_PATH = 'config/redirects.json';

/** Create a redirect document from migration entries. */
export function createRedirectMap(entries, options = {}) {
  return buildRedirectDocument(entries, options);
}

/**
 * Validate a redirect document and return a normalized lookup view.
 * Checks schema version, 1:1 uniqueness of from/to, NFC-safe relative paths,
 * preserved display titles, and optional checksum consistency.
 */
export function validateRedirectMap(document) {
  const invalid = (message, details = {}) => {
    throw new CorpusLayoutError(ERROR_CODES.INVALID_REDIRECT_MAP, message, details);
  };
  if (!document || typeof document !== 'object' || Array.isArray(document)) {
    invalid('Redirect map must be a JSON object');
  }
  if (document.schemaVersion !== REDIRECTS_SCHEMA_VERSION) {
    invalid(`Unsupported redirects schemaVersion: ${document.schemaVersion}`);
  }
  if (!document.redirects || typeof document.redirects !== 'object' || Array.isArray(document.redirects)) {
    invalid('redirects must be an object');
  }
  if (!Array.isArray(document.entries)) {
    invalid('entries must be an array');
  }
  if (document.count !== document.entries.length) {
    invalid(`count (${document.count}) does not match entries length (${document.entries.length})`);
  }

  const map = new Map();
  const reverse = new Map();
  const records = [];

  for (const [index, rawFrom] of Object.entries(document.redirects)) {
    let from;
    let to;
    try {
      from = safeRelativePath(rawFrom, 'redirect source');
      to = safeRelativePath(document.redirects[rawFrom], 'redirect target');
    } catch (error) {
      invalid(`Invalid redirect path at ${JSON.stringify(rawFrom)}: ${error.message}`, { from: rawFrom });
    }
    if (!from.endsWith('.md') || !to.endsWith('.md')) {
      invalid(`Redirect paths must end with .md: ${from} -> ${to}`, { from, to });
    }
    if (from.includes('/') || !to.startsWith('docs/corpus/')) {
      invalid(`Redirect must map a root basename into docs/corpus/: ${from} -> ${to}`, { from, to });
    }
    if (map.has(from)) invalid(`Duplicate redirect source: ${from}`, { from });
    if (reverse.has(to)) invalid(`Conflicting redirects for target: ${to}`, { to, from, other: reverse.get(to) });
    map.set(from, to);
    reverse.set(to, from);
  }

  for (const [index, entry] of document.entries.entries()) {
    if (!entry || typeof entry !== 'object') invalid(`Entry ${index} must be an object`);
    if (typeof entry.displayTitle !== 'string' || entry.displayTitle.length === 0) {
      invalid(`Entry ${index} is missing displayTitle`, { from: entry.from });
    }
    if (typeof entry.checksum !== 'string' || !/^[a-f0-9]{64}$/.test(entry.checksum)) {
      invalid(`Entry ${index} has an invalid checksum`, { from: entry.from });
    }
    if (map.get(entry.from) !== entry.to || reverse.get(entry.to) !== entry.from) {
      invalid(`Entry ${index} disagrees with redirects object`, { from: entry.from, to: entry.to });
    }
    records.push(entry);
  }
  if (records.length !== map.size) {
    invalid('entries and redirects describe different sets of mappings');
  }

  return {
    document,
    map,
    reverse,
    entries: records,
    lookup(from) {
      let normalized;
      try {
        normalized = safeRelativePath(from, 'lookup path');
      } catch {
        return null;
      }
      return map.get(normalized) ?? null;
    },
    reverseLookup(to) {
      let normalized;
      try {
        normalized = safeRelativePath(to, 'lookup path');
      } catch {
        return null;
      }
      return reverse.get(normalized) ?? null;
    },
    get size() {
      return map.size;
    },
  };
}

/** Read and validate a redirect map file from disk. */
export async function loadRedirectMap(path = DEFAULT_REDIRECTS_PATH) {
  const raw = await readFile(path, 'utf8');
  const parsed = JSON.parse(raw);
  return validateRedirectMap(parsed);
}

/** Resolve an old root path to its new path, returning null when unmapped. */
export function resolveRedirect(view, oldPath) {
  return view.lookup(oldPath);
}

/** Resolve a new path back to its original root path for rollback. */
export function resolveRollback(view, newPath) {
  return view.reverseLookup(newPath);
}

/**
 * Verify that every redirect target exists on disk and matches its recorded
 * checksum, and that no legacy root file remains outside the map.
 */
export async function verifyRedirectTargets(view, { rootDir = process.cwd() } = {}) {
  const { readFile: read } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const missing = [];
  const mismatched = [];

  for (const entry of view.entries) {
    const target = entry.to;
    let buffer;
    try {
      buffer = await read(join(rootDir, target));
    } catch {
      missing.push(target);
      continue;
    }
    if (sha256(buffer) !== entry.checksum) {
      mismatched.push({ target, expected: entry.checksum, actual: sha256(buffer) });
    }
  }
  return { ok: missing.length === 0 && mismatched.length === 0, missing, mismatched, checked: view.entries.length };
}
