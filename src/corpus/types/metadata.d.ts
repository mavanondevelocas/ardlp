/**
 * Shared type definitions for corpus Markdown parsing and manifest validation.
 * These are erasable type declarations for documentation and TypeScript consumers;
 * runtime modules are dependency-free ESM (.mjs).
 */

export type CorpusYear = number | null;

export interface CorpusMetadata {
  /** Four-digit publication year, or null for undated/legacy files. */
  year: CorpusYear;
  /** Chinese section/category name from the filename contract. */
  section: string;
  /** Topic segment from the filename contract (display title without prefix/suffix). */
  topic: string;
  /** Resolved display title: front-matter title > heading > boilerplate > topic. */
  title: string;
  /** Source/publication segment from the filename contract. */
  source: string;
  /** Normalized, deduplicated tags extracted from front matter and headings. */
  tags: string[];
  /** Title embedded between 【网: ...】 boilerplate markers, if present. */
  contentTitle?: string | null;
  /** Exact NFC-normalized filename stem, preserved for redirects. */
  displayTitle?: string;
  /** True when year is null. */
  legacy?: boolean;
}

export interface FrontMatter {
  [key: string]: string | number | string[] | null;
}

export interface ParseCorpusDocumentOptions {
  /** Bare basename of the migrated Markdown file; enables cross-field consistency checks. */
  filename?: string;
  /** Fail on conflicts between front matter and filename metadata (default: true). */
  strict?: boolean;
}

export interface ParseCorpusDocumentResult {
  metadata: CorpusMetadata;
  frontMatter: FrontMatter;
  heading: string | null;
  /** Markdown body after any front-matter block. */
  body: string;
  /** Bare basename supplied by the caller, if any. */
  originalPath: string | null;
}

export type SchemaIssuePath = (string | number)[];

export interface SchemaIssue {
  path: SchemaIssuePath;
  keyword: string;
  message: string;
}

export interface SchemaValidationResult {
  ok: boolean;
  issues: SchemaIssue[];
}

export interface CorpusManifestEntry {
  id: string;
  originalPath: string;
  targetPath: string;
  displayTitle?: string;
  normalizedFilename?: string;
  normalized?: boolean;
  year: CorpusYear;
  bucket?: string;
  section: string;
  topic: string;
  title: string;
  source: string;
  contentTitle?: string | null;
  tags?: string[];
  checksum: string;
  size: number;
  legacy: boolean;
  canonicalFilename: string;
}
