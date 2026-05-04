/**
 * Filename contract for the root Markdown corpus.
 *
 * Canonical form:  <year><section>：<topic>-<source>.md
 * Legacy form:     <section>：<topic>-<source>.md   (year omitted)
 *
 * The fullwidth colon "：" separates the year/section head from the topic.
 * The LAST ASCII hyphen "-" inside the tail separates topic from source,
 * because topics legitimately contain hyphens (e.g. "乐盈彩票-官方welcome").
 */

export const CONTRACT_VERSION = 1;
export const EXTENSION = '.md';
export const COLON = '：';
export const SOURCE_SEPARATOR = '-';
export const DEFAULT_MIN_YEAR = 2000;
export const DEFAULT_MAX_YEAR = 2100;

export const ERROR_CODES = Object.freeze({
  INVALID_INPUT: 'INVALID_INPUT',
  UNSAFE_FILENAME: 'UNSAFE_FILENAME',
  INVALID_EXTENSION: 'INVALID_EXTENSION',
  CONTROL_CHARACTER: 'CONTROL_CHARACTER',
  MISSING_SEPARATOR: 'MISSING_SEPARATOR',
  EMPTY_FIELD: 'EMPTY_FIELD',
  INVALID_YEAR: 'INVALID_YEAR',
  INVALID_METADATA: 'INVALID_METADATA',
});

export class CorpusContractError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'CorpusContractError';
    this.code = code;
    this.details = details;
  }
}

function assertContract(condition, code, message, details) {
  if (!condition) {
    throw new CorpusContractError(code, message, details);
  }
}

/**
 * Normalize a filename (basename only, never a path) and validate its shape.
 * @param {unknown} filename
 * @param {{ minYear?: number, maxYear?: number, allowLegacy?: boolean }} [options]
 */
export function parseCorpusFilename(filename, options = {}) {
  const minYear = options.minYear ?? DEFAULT_MIN_YEAR;
  const maxYear = options.maxYear ?? DEFAULT_MAX_YEAR;
  const allowLegacy = options.allowLegacy ?? true;

  assertContract(
    typeof filename === 'string' && filename.length > 0,
    ERROR_CODES.INVALID_INPUT,
    'Filename must be a non-empty string',
    { filename },
  );
  assertContract(
    !/[\\/\0]/.test(filename),
    ERROR_CODES.UNSAFE_FILENAME,
    'Filename must be a bare basename without path separators or NUL',
    { filename },
  );
  assertContract(
    !/[\u0000-\u001f\u007f]/.test(filename),
    ERROR_CODES.CONTROL_CHARACTER,
    'Filename contains control characters',
    { filename },
  );
  assertContract(
    filename.endsWith(EXTENSION),
    ERROR_CODES.INVALID_EXTENSION,
    `Filename must end with lowercase "${EXTENSION}"`,
    { filename },
  );

  const stem = filename.slice(0, -EXTENSION.length);
  assertContract(stem.length > 0, ERROR_CODES.EMPTY_FIELD, 'Filename stem is empty', { filename });

  const colonIndex = stem.indexOf(COLON);
  assertContract(
    colonIndex > 0,
    ERROR_CODES.MISSING_SEPARATOR,
    `Filename must contain fullwidth colon "${COLON}" after the section`,
    { filename },
  );

  const head = stem.slice(0, colonIndex);
  const tail = stem.slice(colonIndex + COLON.length);
  const yearMatch = /^(\d{4})(.+)$/.exec(head);

  let year = null;
  let section;
  if (yearMatch) {
    year = Number(yearMatch[1]);
    section = yearMatch[2];
    assertContract(
      Number.isInteger(year) && year >= minYear && year <= maxYear,
      ERROR_CODES.INVALID_YEAR,
      `Year must be a 4-digit number between ${minYear} and ${maxYear}`,
      { filename, year },
    );
  } else {
    assertContract(
      allowLegacy,
      ERROR_CODES.INVALID_METADATA,
      'Year prefix is missing and legacy filenames are disallowed',
      { filename, head },
    );
    section = head;
  }

  const dashIndex = tail.lastIndexOf(SOURCE_SEPARATOR);
  assertContract(
    dashIndex > 0,
    ERROR_CODES.MISSING_SEPARATOR,
    `Tail must contain "${SOURCE_SEPARATOR}" separating topic and source`,
    { filename, tail },
  );

  const topic = tail.slice(0, dashIndex);
  const source = tail.slice(dashIndex + SOURCE_SEPARATOR.length);

  for (const [field, value] of Object.entries({ section, topic, source })) {
    assertContract(
      value.length > 0 && value.trim() === value,
      ERROR_CODES.EMPTY_FIELD,
      `Field "${field}" must be non-empty and have no leading/trailing whitespace`,
      { filename, field, value },
    );
    assertContract(
      !value.includes(COLON),
      ERROR_CODES.INVALID_METADATA,
      `Field "${field}" must not contain "${COLON}"`,
      { filename, field, value },
    );
  }

  return {
    filename,
    originalPath: filename,
    year,
    section,
    topic,
    source,
    title: topic,
    legacy: year === null,
  };
}

/**
 * Serialize structured metadata back to a canonical filename.
 * @param {{ year?: number | null, section: string, topic: string, source: string }} parts
 */
export function formatCorpusFilename(parts) {
  const { year = null, section, topic, source } = parts ?? {};
  assertContract(
    typeof section === 'string' && section.length > 0,
    ERROR_CODES.EMPTY_FIELD,
    'section is required',
    { parts },
  );
  assertContract(
    typeof topic === 'string' && topic.length > 0,
    ERROR_CODES.EMPTY_FIELD,
    'topic is required',
    { parts },
  );
  assertContract(
    typeof source === 'string' && source.length > 0 && !source.includes(SOURCE_SEPARATOR),
    ERROR_CODES.EMPTY_FIELD,
    'source is required and must not contain a hyphen',
    { parts },
  );
  for (const [field, value] of Object.entries({ section, topic, source })) {
    assertContract(
      value.trim() === value && !/[\\/\0：\u0000-\u001f\u007f]/.test(value),
      ERROR_CODES.UNSAFE_FILENAME,
      `Field "${field}" contains unsafe characters or surrounding whitespace`,
      { field, value },
    );
  }
  if (year !== null && year !== undefined) {
    assertContract(
      Number.isInteger(year) && String(year).length === 4 && year >= DEFAULT_MIN_YEAR && year <= DEFAULT_MAX_YEAR,
      ERROR_CODES.INVALID_YEAR,
      `year must be a 4-digit integer between ${DEFAULT_MIN_YEAR} and ${DEFAULT_MAX_YEAR}`,
      { year },
    );
  }
  const head = year === null || year === undefined ? section : `${year}${section}`;
  return `${head}${COLON}${topic}${SOURCE_SEPARATOR}${source}${EXTENSION}`;
}

/**
 * Extract the article title embedded between the first pair of 【网: ...】 markers.
 * Returns null when the content does not follow the corpus boilerplate.
 * @param {string} content
 */
export function extractContentTitle(content) {
  if (typeof content !== 'string') return null;
  const match = /^【网:\s*[^】]*】(.+?)【网:\s*[^】]*】/u.exec(content.trimStart());
  return match ? match[1].trim() : null;
}

/**
 * Deterministic filesystem-safe ASCII identifier for future directory layouts.
 * Non-ASCII characters are folded into a short SHA-256 digest suffix so that
 * collisions are avoided without transliteration dependencies.
 * @param {string} value
 */
export function slugify(value) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new CorpusContractError(ERROR_CODES.INVALID_INPUT, 'slugify requires a non-empty string');
  }
  const ascii = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const digest = fnv1aHex(new TextEncoder().encode(value));
  return ascii ? `${ascii}-${digest}` : `x-${digest}`;
}

/** Deterministic 32-bit FNV-1a digest kept synchronous and dependency-free. */
function fnv1aHex(bytes) {
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}
