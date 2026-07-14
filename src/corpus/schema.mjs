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
export function assertValidMetadata(value, definitionRef = '#/$defs/corpusMetadata') {
  const result = validateMetadata(value, definitionRef);
  if (!result.ok) {
    const first = result.issues[0];
    throw new CorpusParserError(
      SCHEMA_FAILURE_CODE,
      `Metadata schema validation failed at ${formatPath(first.path)}: ${first.message}`,
      {
        definitionRef,
        issues: result.issues,
      },
    );
  }
  return value;
}

function formatPath(path) {
  return path.length === 0 ? '$' : `$.${path.join('.')}`;
}

/**
 * Validate a value against a definition in src/corpus/schema.json.
 * @param {unknown} value
 * @param {string} definitionRef JSON pointer into $defs, e.g. "#/$defs/corpusMetadata"
 * @returns {{ ok: boolean, issues: Array<{ path: Array<string | number>, keyword: string, message: string }> }}
 */
export function validateMetadata(value, definitionRef = '#/$defs/corpusMetadata') {
  const schema = loadMetadataSchema();
  const key = definitionRef.replace(/^#\/\$defs\//, '');
  const definition = schema.$defs?.[key];
  if (!definition) {
    throw new CorpusParserError(SCHEMA_FAILURE_CODE, `Unknown schema definition: ${definitionRef}`, { definitionRef });
  }
  const issues = [];
  check(value, definition, schema, [], issues);
  return { ok: issues.length === 0, issues };
}

function resolveRef(ref, schema) {
  if (!ref.startsWith('#/$defs/')) return null;
  return schema.$defs?.[ref.slice('#/$defs/'.length)] ?? null;
}

