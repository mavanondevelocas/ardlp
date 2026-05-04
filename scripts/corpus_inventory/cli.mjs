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

