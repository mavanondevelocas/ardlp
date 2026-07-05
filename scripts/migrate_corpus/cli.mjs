#!/usr/bin/env node
/**
 * CLI for the corpus layout migration.
 *
 *   node scripts/migrate_corpus/cli.mjs plan     [--root .]
 *   node scripts/migrate_corpus/cli.mjs apply    [--root .] [--redirects config/redirects.json] [--manifest config/corpus-manifest.json]
 *   node scripts/migrate_corpus/cli.mjs verify   [--root .] [--redirects config/redirects.json]
 *   node scripts/migrate_corpus/cli.mjs rollback [--root .] [--redirects config/redirects.json]
 *   node scripts/migrate_corpus/cli.mjs lookup   "<old-root-filename>" [--redirects config/redirects.json]
 */

import { resolve } from 'node:path';
import {
  DEFAULT_MANIFEST_PATH,
  DEFAULT_REDIRECTS_PATH,
  applyMigration,
  planMigration,
  rollbackMigration,
  verifyMigration,
} from './migrate.mjs';
import { loadRedirectMap, resolveRedirect, resolveRollback } from './redirects.mjs';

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
    'Usage: node scripts/migrate_corpus/cli.mjs <command> [options]',
    'Commands:',
    '  plan      Preview year/section destinations and redirect map without writing files',
    '  apply     Move root Markdown assets into docs/corpus/ and emit redirects + manifest',
    '  verify    Check redirect targets, checksums and stray root files',
    '  rollback  Restore root Markdown assets from the explicit redirect map',
    '  lookup    Resolve an old root path (or --reverse a new path) from the redirect map',
    'Options:',
    '  --root <dir>         Corpus root directory (default: current directory)',
    '  --redirects <file>   Redirect map path (default: config/redirects.json)',
    '  --manifest <file>    Manifest path (default: config/corpus-manifest.json)',
    '  --reverse            With lookup, resolve a new path back to its old path',
  ].join('\n');
}

export async function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  const options = readOptions(rest);
  const rootDir = typeof options.root === 'string' ? resolve(options.root) : process.cwd();
  const redirectsPath = typeof options.redirects === 'string' ? options.redirects : DEFAULT_REDIRECTS_PATH;
  const manifestPath = typeof options.manifest === 'string' ? options.manifest : DEFAULT_MANIFEST_PATH;

  if (command === 'plan') {
    const plan = await planMigration({ rootDir });
    process.stdout.write(
      `Plan: ${plan.entries.length} file(s), ${plan.errors.length} error(s), ` +
        `${plan.entries.filter((e) => e.normalized).length} NFC-normalized, ` +
        `${plan.redirectDocument.count} redirect(s)\n`,
    );
    for (const entry of plan.entries.slice(0, 10)) {
      process.stdout.write(`  ${entry.from} -> ${entry.to}\n`);
    }
    for (const error of plan.errors.slice(0, 20)) {
      process.stderr.write(`  ! ${error.from}: ${error.message}\n`);
    }
    return plan.errors.length > 0 ? 1 : 0;
  }

  if (command === 'apply') {
    const result = await applyMigration({ rootDir, redirectsPath, manifestPath });
    process.stdout.write(
      `Migrated ${result.moved}/${result.redirectCount} file(s); ` +
        `${result.errors.length} error(s); redirects -> ${redirectsPath}\n`,
    );
    for (const error of result.errors.slice(0, 20)) {
      process.stderr.write(`  ! ${error.from}: ${error.message}\n`);
    }
    return result.ok ? 0 : 1;
  }

  if (command === 'verify') {
    const result = await verifyMigration({ rootDir, redirectsPath });
    if (result.ok) {
      process.stdout.write(`Redirect map OK: ${result.checked} target(s) verified.\n`);
      return 0;
    }
    process.stderr.write(
      `Redirect map invalid: ${result.missing.length} missing, ` +
        `${result.mismatched.length} checksum mismatch, ${result.strayRootFiles.length} stray root file(s)\n`,
    );
    return 1;
  }

  if (command === 'rollback') {
    const result = await rollbackMigration({ rootDir, redirectsPath });
    process.stdout.write(`Rolled back ${result.restored}/${result.redirectCount} file(s); ${result.errors.length} error(s)\n`);
    for (const error of result.errors.slice(0, 20)) {
      process.stderr.write(`  ! ${error.from}: ${error.message}\n`);
    }
    return result.ok ? 0 : 1;
  }

  if (command === 'lookup') {
    const target = rest.find((arg) => !arg.startsWith('--'));
    if (!target) throw new Error('lookup requires a path argument');
    const view = await loadRedirectMap(resolve(rootDir, redirectsPath));
    const result = options.reverse ? resolveRollback(view, target) : resolveRedirect(view, target);
    if (!result) return 1;
    process.stdout.write(`${result}\n`);
    return 0;
  }

  process.stdout.write(`${usage()}\n`);
  return command === undefined || command === '--help' || command === '-h' ? 0 : 1;
}

if (process.env.CORPUS_MIGRATION_CLI === '1') {
  main().catch((error) => {
    process.stderr.write(`Error: ${error.message}\n`);
    process.exitCode = 1;
  });
}
