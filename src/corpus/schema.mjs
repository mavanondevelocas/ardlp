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

function check(value, definition, schema, path, issues) {
  if (definition.$ref) {
    check(value, resolveRef(definition.$ref, schema), schema, path, issues);
    return;
  }
  if (definition.const !== undefined && value !== definition.const) {
    issues.push({ path, keyword: 'const', message: `Expected ${JSON.stringify(definition.const)}, got ${JSON.stringify(value)}` });
    return;
  }
  const types = Array.isArray(definition.type) ? definition.type : definition.type ? [definition.type] : [];
  if (types.length > 0 && !types.some((type) => matchesType(value, type))) {
    issues.push({ path, keyword: 'type', message: `Expected ${types.join(' | ')}, got ${describe(value)}` });
    return;
  }
  if (typeof value === 'object' && value !== null) {
    if (Array.isArray(value)) {
      if (definition.items) {
        for (let i = 0; i < value.length; i += 1) {
          check(value[i], definition.items, schema, [...path, i], issues);
        }
      }
      if (definition.uniqueItems) {
        const seen = new Set();
        for (const item of value) {
          const key = JSON.stringify(item);
          if (seen.has(key)) {
            issues.push({ path, keyword: 'uniqueItems', message: `Duplicate array item: ${key}` });
          }
          seen.add(key);
        }
      }
    } else {
      if (Array.isArray(definition.required)) {
        for (const field of definition.required) {
          if (!Object.hasOwn(value, field)) {
            issues.push({ path: [...path, field], keyword: 'required', message: `Missing required field "${field}"` });
          }
        }
      }
      const properties = definition.properties ?? {};
      for (const [field, fieldValue] of Object.entries(value)) {
        if (properties[field]) {
          check(fieldValue, properties[field], schema, [...path, field], issues);
        } else if (definition.additionalProperties === false) {
          issues.push({ path: [...path, field], keyword: 'additionalProperties', message: `Unexpected field "${field}"` });
        }
      }
    }
  }
  if (typeof value === 'string') {
    if (definition.minLength !== undefined && value.length < definition.minLength) {
      issues.push({ path, keyword: 'minLength', message: `String shorter than ${definition.minLength} characters` });
    }
    if (definition.pattern !== undefined && !new RegExp(definition.pattern, 'u').test(value)) {
      issues.push({ path, keyword: 'pattern', message: `String does not match ${definition.pattern}` });
    }
  }
  if (typeof value === 'number') {
    if (definition.minimum !== undefined && value < definition.minimum) {
      issues.push({ path, keyword: 'minimum', message: `Number below minimum ${definition.minimum}` });
    }
    if (definition.maximum !== undefined && value > definition.maximum) {
      issues.push({ path, keyword: 'maximum', message: `Number above maximum ${definition.maximum}` });
    }
  }
}

function matchesType(value, type) {
  switch (type) {
    case 'object': return typeof value === 'object' && value !== null && !Array.isArray(value);
    case 'array': return Array.isArray(value);
    case 'string': return typeof value === 'string';
    case 'integer': return typeof value === 'number' && Number.isInteger(value);
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'boolean': return typeof value === 'boolean';
    case 'null': return value === null;
    default: return false;
  }
}

function describe(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}
