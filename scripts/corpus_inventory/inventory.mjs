/**
 * Corpus inventory: scan root Markdown files, parse the filename contract,
 * compute SHA-256 checksums, and emit/validate an auditable manifest.
 */

import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import {
  CONTRACT_VERSION,
  CorpusContractError,
  ERROR_CODES,
  EXTENSION,
  extractContentTitle,
  formatCorpusFilename,
  parseCorpusFilename,
  slugify,
} from './filename-contract.mjs';

export const MANIFEST_SCHEMA_VERSION = 1;
export const DEFAULT_MANIFEST_PATH = 'config/corpus-manifest.json';

/**
 * Compute a lowercase hex SHA-256 checksum of raw bytes or text.
 * @param {string | Buffer | Uint8Array} content
 */
export function sha256(content) {
  return createHash('sha256').update(content).digest('hex');
}

/**
 * Stable sort key: year (legacy last), section, topic, source, originalPath.
 */
export function compareEntries(a, b) {
  const yearA = a.year ?? Number.MAX_SAFE_INTEGER;
  const yearB = b.year ?? Number.MAX_SAFE_INTEGER;
  return (
    yearA - yearB ||
    a.section.localeCompare(b.section, 'zh-Hans-CN') ||
    a.topic.localeCompare(b.topic, 'zh-Hans-CN') ||
    a.source.localeCompare(b.source, 'zh-Hans-CN') ||
    a.originalPath.localeCompare(b.originalPath)
  );
}

/**
 * Build one manifest entry from a root-level Markdown file.
 *
 * @param {object} params
 * @param {string} params.rootDir Absolute path to the corpus root directory.
 * @param {string} params.filename Bare basename of the Markdown file.
 * @param {Buffer | string} params.content Raw file content.
 * @param {object} [params.options]
 */
export function buildInventoryEntry({ rootDir, filename, content, options = {} }) {
  const parsed = parseCorpusFilename(filename, options);
  const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content);
  const contentText = buffer.toString('utf8');
  const checksum = sha256(buffer);
  const canonicalFilename = formatCorpusFilename(parsed);

  return {
    id: slugify(canonicalFilename),
    originalPath: parsed.originalPath,
    year: parsed.year,
    section: parsed.section,
    topic: parsed.topic,
    title: parsed.title,
    source: parsed.source,
    contentTitle: extractContentTitle(contentText),
    checksum,
    size: buffer.length,
    legacy: parsed.legacy,
    canonicalFilename,
    targetPath: null,
  };
}

/**
 * Scan a directory (non-recursive by default) for Markdown files and build the manifest.
 *
 * @param {object} params
 * @param {string} [params.rootDir] Directory to scan; defaults to process.cwd().
 * @param {boolean} [params.recursive=false] Include nested Markdown files.
 * @param {object} [params.options] Options forwarded to parseCorpusFilename.
 * @param {boolean} [params.readContent=true] Read file bytes for checksums.
 * @param {string} [params.generatedAt] Override timestamp for deterministic tests.
 */
export async function generateManifest({
  rootDir = process.cwd(),
  recursive = false,
  options = {},
  readContent = true,
  generatedAt,
} = {}) {
  const absRoot = resolve(rootDir);
  const names = await collectMarkdownNames(absRoot, recursive);
  const entries = [];
  const errors = [];

  for (const name of names) {
    try {
      const buffer = readContent ? await readFile(join(absRoot, name)) : Buffer.alloc(0);
      entries.push(buildInventoryEntry({ rootDir: absRoot, filename: name, content: buffer, options }));
    } catch (error) {
      errors.push({
        originalPath: name,
        code: error instanceof CorpusContractError ? error.code : ERROR_CODES.INVALID_METADATA,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  entries.sort(compareEntries);
  errors.sort((a, b) => a.originalPath.localeCompare(b.originalPath));

  const ids = new Set();
  const duplicates = [];
  for (const entry of entries) {
    if (ids.has(entry.id)) duplicates.push(entry.id);
    ids.add(entry.id);
  }

  return {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    contractVersion: CONTRACT_VERSION,
    generatedAt: generatedAt ?? new Date().toISOString(),
    rootDir: relative(process.cwd(), absRoot) || '.',
    summary: {
      totalMarkdown: names.length,
      indexed: entries.length,
      failed: errors.length,
      legacy: entries.filter((e) => e.legacy).length,
      years: countBy(entries, (e) => (e.year === null ? 'legacy' : String(e.year))),
      sources: countBy(entries, (e) => e.source),
      sections: countBy(entries, (e) => e.section),
      duplicateIds: duplicates,
      checksumAlgorithm: 'sha256',
    },
    entries,
    errors,
  };
}

async function collectMarkdownNames(rootDir, recursive) {
  const dirs = [rootDir];
  const found = [];
  while (dirs.length > 0) {
    const current = dirs.shift();
    const dirents = await readdir(current, { withFileTypes: true });
    for (const dirent of dirents) {
      const full = join(current, dirent.name);
      if (dirent.isDirectory()) {
        if (recursive) dirs.push(full);
      } else if (dirent.isFile() && dirent.name.endsWith(EXTENSION)) {
        found.push(relative(rootDir, full).split(sep).join('/'));
      }
    }
  }
  return found.sort();
}

function countBy(items, keyFn) {
  const counts = {};
  for (const item of items) {
    const key = keyFn(item);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

/** Validate the manifest schema, invariants, and checksums against files on disk. */
