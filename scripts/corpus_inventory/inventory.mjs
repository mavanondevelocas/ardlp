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
