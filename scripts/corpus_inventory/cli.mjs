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

export async function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  const options = readOptions(rest);
  const rootDir = typeof options.root === 'string' ? resolve(options.root) : process.cwd();

  if (command === 'parse') {
    const target = rest.find((arg) => !arg.startsWith('--'));
    if (!target) throw new Error('parse requires a filename argument');
    const parsed = parseCorpusFilename(target);
    process.stdout.write(`${JSON.stringify(parsed, null, 2)}\n`);
    return 0;
  }

  if (command === 'generate') {
    const out = typeof options.out === 'string' ? options.out : DEFAULT_MANIFEST_PATH;
    const manifest = await generateManifest({ rootDir });
    await writeManifest(manifest, out);
    process.stdout.write(
      `Indexed ${manifest.summary.indexed}/${manifest.summary.totalMarkdown} files ` +
        `(${manifest.summary.failed} contract errors, ${manifest.summary.legacy} legacy) -> ${out}\n`,
    );
    return manifest.summary.failed > 0 ? 1 : 0;
  }

  if (command === 'validate') {
    const manifestPath = typeof options.manifest === 'string' ? options.manifest : DEFAULT_MANIFEST_PATH;
    const manifest = JSON.parse(await readFile(resolve(manifestPath), 'utf8'));
    const result = await validateManifest(manifest, { rootDir });
    if (result.ok) {
      process.stdout.write(`Manifest OK: ${manifest.entries.length} entries verified.\n`);
      return 0;
    }
    process.stderr.write(`Manifest invalid: ${result.issues.length} issue(s)\n`);
    for (const issue of result.issues.slice(0, 25)) {
      process.stderr.write(`  - ${issue.originalPath ?? '(manifest)'}: ${issue.message}\n`);
    }
    return 1;
  }

  process.stdout.write(`${usage()}\n`);
  return command === undefined || command === '--help' || command === '-h' ? 0 : 1;
}

// The host environment may invoke Node without argv[1]; use an explicit env opt-in
// for direct execution to avoid false negatives in that case.
if (process.env.CORPUS_INVENTORY_CLI === '1') {
  main().catch((error) => {
    process.stderr.write(`Error: ${error.message}\n`);
    process.exitCode = 1;
  });
}
