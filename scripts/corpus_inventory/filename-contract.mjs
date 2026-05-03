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
