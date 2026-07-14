/**
 * Dependency-free enforcement of the JSON metadata schema (src/corpus/schema.json).
 *
 * The schema document is loaded as the single source of truth for required fields
 * and field constraints; validation never silently coerces malformed values.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CorpusParserError } from './parser/front-matter.mjs';

export const SCHEMA_PATH = fileURLToPath(new URL('./schema.json', import.meta.url));
export const SCHEMA_FAILURE_CODE = 'SCHEMA_VALIDATION_FAILED';
export const METADATA_SCHEMA_VERSION = 1;

let cachedSchema = null;

/** Load the schema JSON (cached after first read). */
export function loadMetadataSchema() {
  if (cachedSchema === null) {
    cachedSchema = JSON.parse(readFileSync(SCHEMA_PATH, 'utf8'));
  }
  return cachedSchema;
}

/** Fail fast with a structured error when metadata does not satisfy the schema. */
