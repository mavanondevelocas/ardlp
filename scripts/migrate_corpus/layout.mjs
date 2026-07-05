/**
 * Pure layout rules for the year/section corpus migration.
 *
 * Legacy layout:  <year><section>：<topic>-<source>.md  at repository root
 *                 (the 4-digit year prefix may be absent)
 * New layout:     docs/corpus/<year|undated>/<section>/<NFC-normalized filename>.md
 *
 * Every filename is normalized to Unicode NFC. The original display title is
 * retained in the manifest and the redirect map so no visual glyph, variant
 * character, or section wording is ever silently replaced by a slug.
 */

import { createHash } from 'node:crypto';
import {
  CONTRACT_VERSION,
  ERROR_CODES as CONTRACT_ERROR_CODES,
  CorpusContractError,
  extractContentTitle,
  formatCorpusFilename,
  parseCorpusFilename,
  slugify,
} from '../corpus_inventory/filename-contract.mjs';

export const CORPUS_ROOT = 'docs/corpus';
export const UNDATED_BUCKET = 'undated';
export const LAYOUT_VERSION = 2;
export const REDIRECTS_SCHEMA_VERSION = 1;
export const MANIFEST_SCHEMA_VERSION = 2;

export const ERROR_CODES = Object.freeze({
  ...CONTRACT_ERROR_CODES,
  UNSAFE_PATH_COMPONENT: 'UNSAFE_PATH_COMPONENT',
  PATH_ESCAPE: 'PATH_ESCAPE',
  TARGET_COLLISION: 'TARGET_COLLISION',
  INVALID_REDIRECT_MAP: 'INVALID_REDIRECT_MAP',
  MISSING_SOURCE: 'MISSING_SOURCE',
  TARGET_EXISTS: 'TARGET_EXISTS',
  CHECKSUM_MISMATCH: 'CHECKSUM_MISMATCH',
  DISPLAY_TITLE_MISMATCH: 'DISPLAY_TITLE_MISMATCH',
});

export class CorpusLayoutError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'CorpusLayoutError';
    this.code = code;
    this.details = details;
  }
}

function assertLayout(condition, code, message, details) {
  if (!condition) throw new CorpusLayoutError(code, message, details);
}

/** Normalize a string to Unicode NFC with explicit type validation. */
export function normalizeUnicode(value, { form = 'NFC' } = {}) {
  assertLayout(
    typeof value === 'string' && value.length > 0,
    ERROR_CODES.INVALID_INPUT,
    'Expected a non-empty string for Unicode normalization',
    { value },
  );
  assertLayout(['NFC', 'NFD', 'NFKC', 'NFKD'].includes(form), ERROR_CODES.INVALID_INPUT, `Unsupported Unicode form: ${form}`);
  return value.normalize(form);
}

/** Validate and NFC-normalize a single filesystem path component. */
export function safePathComponent(value, label = 'path component') {
  const normalized = normalizeUnicode(value);
  assertLayout(
    !/[\\/\0:]/.test(normalized) && !/[\u0000-\u001f\u007f]/.test(normalized),
    ERROR_CODES.UNSAFE_PATH_COMPONENT,
    `Unsafe characters in ${label}: ${JSON.stringify(normalized)}`,
    { label, value },
  );
  assertLayout(
    normalized !== '.' && normalized !== '..',
    ERROR_CODES.PATH_ESCAPE,
    `${label} must not be a relative directory reference`,
    { label, value },
  );
  assertLayout(
    normalized.trim() === normalized && !normalized.endsWith('.'),
    ERROR_CODES.UNSAFE_PATH_COMPONENT,
    `${label} has surrounding whitespace or a trailing dot`,
    { label, value },
  );
  return normalized;
}

/**
 * Validate a repo-relative POSIX path and normalize it to NFC.
 * Rejects absolute paths, Windows drive prefixes, backslashes and ".." traversal.
 */
export function safeRelativePath(value, label = 'path') {
  assertLayout(
    typeof value === 'string' && value.length > 0,
    ERROR_CODES.INVALID_INPUT,
    `${label} must be a non-empty string`,
    { value },
  );
  const normalized = normalizeUnicode(value).replace(/\\/g, '/');
  assertLayout(
    !/^[/]/.test(normalized) && !/^[a-zA-Z]:/.test(normalized),
    ERROR_CODES.PATH_ESCAPE,
    `${label} must be relative: ${JSON.stringify(value)}`,
    { label, value },
  );
  assertLayout(
    !/[\0\u0000-\u001f\u007f]/.test(normalized),
    ERROR_CODES.CONTROL_CHARACTER,
    `${label} contains control characters`,
    { label, value },
  );
  const segments = normalized.split('/');
  for (const segment of segments) {
    assertLayout(
      segment.length > 0 && segment !== '.' && segment !== '..',
      ERROR_CODES.PATH_ESCAPE,
      `${label} contains an empty or traversal segment: ${JSON.stringify(value)}`,
      { label, value },
    );
  }
  return segments.map((segment) => safePathComponent(segment, label)).join('/');
}

/** The display title is the original filename stem, NFC-normalized, never ASCII-slugified. */
export function displayTitleOf(filename) {
  const stem = safePathComponent(filename, 'filename');
  assertLayout(stem.endsWith('.md'), ERROR_CODES.INVALID_EXTENSION, 'Display title source must end with .md', { filename });
  return stem.slice(0, -'.md'.length);
}

/** Compute the destination path for a parsed filename contract record. */
export function buildTargetPath(parsed, { corpusRoot = CORPUS_ROOT } = {}) {
  const bucket = parsed.year === null ? UNDATED_BUCKET : String(parsed.year);
  const section = safePathComponent(parsed.section, 'section');
  const filename = safePathComponent(parsed.filename, 'filename');
  const root = safeRelativePath(corpusRoot, 'corpusRoot');
  return `${root}/${bucket}/${section}/${filename}`;
}

/** Compute target path directly from an original root-level basename. */
export function targetPathForFilename(filename, options = {}) {
  return buildTargetPath(parseCorpusFilename(filename), options);
}

/** Lowercase hex SHA-256 of raw bytes or text. */
export function sha256(content) {
  return createHash('sha256').update(content).digest('hex');
}

/**
 * Build a migration/manifest entry from the original root filename and its content.
 * `displayTitle` preserves the exact (NFC) visible title from the legacy filename.
 */
export function buildLayoutEntry({ filename, content, corpusRoot = CORPUS_ROOT, options = {} }) {
  const parsed = parseCorpusFilename(filename, options);
  const normalizedFilename = parsed.filename;
  const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content);
  const canonicalFilename = formatCorpusFilename(parsed);
  const targetPath = buildTargetPath(parsed, { corpusRoot });
  const displayTitle = displayTitleOf(filename);

  return {
    id: slugify(canonicalFilename),
    from: safePathComponent(filename, 'originalPath'),
    to: targetPath,
    displayTitle,
    normalizedFilename,
    normalized: normalizedFilename !== filename,
    year: parsed.year,
    bucket: parsed.year === null ? UNDATED_BUCKET : String(parsed.year),
    section: parsed.section,
    topic: parsed.topic,
    title: parsed.title,
    source: parsed.source,
    contentTitle: extractContentTitle(buffer.toString('utf8')),
    checksum: sha256(buffer),
    size: buffer.length,
    legacy: parsed.legacy,
    canonicalFilename,
  };
}

/** Reject two distinct source files that would resolve to the same destination path. */
export function assertUniqueTargets(entries) {
  const seen = new Map();
  for (const entry of entries) {
    const existing = seen.get(entry.to);
    assertLayout(
      existing === undefined,
      ERROR_CODES.TARGET_COLLISION,
      `Target collision: ${entry.to} is produced by both ${existing?.from} and ${entry.from}`,
      { targetPath: entry.to, sources: existing ? [existing.from, entry.from] : [entry.from] },
    );
    seen.set(entry.to, entry);
  }
  return entries;
}

function countBy(items, keyFn) {
  const counts = {};
  for (const item of items) {
    const key = keyFn(item);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

/** Sort entries by destination path for deterministic artifacts. */
export function compareLayoutEntries(a, b) {
  return a.to.localeCompare(b.to, 'zh-Hans-CN') || a.from.localeCompare(b.from, 'zh-Hans-CN');
}

/** Build the explicit redirect document mapping legacy root paths to new paths. */
export function buildRedirectDocument(entries, { generatedAt = new Date().toISOString(), corpusRoot = CORPUS_ROOT } = {}) {
  const sorted = [...entries].sort(compareLayoutEntries);
  assertUniqueTargets(sorted);
  const redirects = {};
  const records = [];
  for (const entry of sorted) {
    assertLayout(!Object.hasOwn(redirects, entry.from), ERROR_CODES.TARGET_COLLISION, `Duplicate redirect source: ${entry.from}`, { from: entry.from });
    redirects[entry.from] = entry.to;
    records.push({
      from: entry.from,
      to: entry.to,
      displayTitle: entry.displayTitle,
      year: entry.year,
      section: entry.section,
      checksum: entry.checksum,
    });
  }
  return {
    schemaVersion: REDIRECTS_SCHEMA_VERSION,
    layoutVersion: LAYOUT_VERSION,
    generatedAt,
    corpusRoot,
    statusCode: 301,
    count: records.length,
    redirects,
    entries: records,
  };
}

/** Build the layout-aware corpus manifest (schema v2). */
export function buildLayoutManifest(entries, { generatedAt = new Date().toISOString(), corpusRoot = CORPUS_ROOT } = {}) {
  const sorted = [...entries].sort(compareLayoutEntries);
  assertUniqueTargets(sorted);
  return {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    contractVersion: CONTRACT_VERSION,
    layoutVersion: LAYOUT_VERSION,
    generatedAt,
    rootDir: corpusRoot,
    summary: {
      totalMarkdown: sorted.length,
      indexed: sorted.length,
      failed: 0,
      legacy: sorted.filter((e) => e.legacy).length,
      normalized: sorted.filter((e) => e.normalized).length,
      years: countBy(sorted, (e) => (e.year === null ? 'undated' : String(e.year))),
      sources: countBy(sorted, (e) => e.source),
      sections: countBy(sorted, (e) => e.section),
      duplicateIds: sorted
        .map((e) => e.id)
        .filter((id, index, all) => all.indexOf(id) !== index),
      checksumAlgorithm: 'sha256',
    },
    entries: sorted.map((entry) => ({
      id: entry.id,
      originalPath: entry.from,
      targetPath: entry.to,
      displayTitle: entry.displayTitle,
      normalizedFilename: entry.normalizedFilename,
      normalized: entry.normalized,
      year: entry.year,
      bucket: entry.bucket,
      section: entry.section,
      topic: entry.topic,
      title: entry.title,
      source: entry.source,
      contentTitle: entry.contentTitle,
      checksum: entry.checksum,
      size: entry.size,
      legacy: entry.legacy,
      canonicalFilename: entry.canonicalFilename,
    })),
    errors: [],
  };
}
