#!/usr/bin/env node
/**
 * CLI for the corpus inventory.
 *
 *   node scripts/corpus_inventory/cli.mjs generate [--root .] [--out config/corpus-manifest.json]
 *   node scripts/corpus_inventory/cli.mjs validate [--root .] [--manifest config/corpus-manifest.json]
 *   node scripts/corpus_inventory/cli.mjs parse "<filename>"
 */

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseCorpusFilename } from './filename-contract.mjs';
import { DEFAULT_MANIFEST_PATH, generateManifest, validateManifest, writeManifest } from './inventory.mjs';

function readOptions(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      options[key] = true;
    } else {
      options[key] = next;
      i += 1;
    }
  }
  return options;
}

function usage() {
  return [
    'Usage: node scripts/corpus_inventory/cli.mjs <command> [options]',
    'Commands:',
    '  generate    Scan root Markdown files and write the checksum manifest',
    '  validate    Verify manifest schema, metadata, and SHA-256 checksums',
    '  parse       Parse a single corpus filename and print its metadata as JSON',
    'Options:',
    '  --root <dir>       Corpus root directory (default: current directory)',
    '  --out <file>       Manifest output path (default: config/corpus-manifest.json)',
    '  --manifest <file>  Manifest input path for validate',
  ].join('\n');
}
