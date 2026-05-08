import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { compareEntries, generateManifest, sha256, validateManifest, writeManifest } from '../inventory.mjs';

async function withTempDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'corpus-inventory-'));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('sha256 matches known digest', () => {
  assert.equal(sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(sha256(Buffer.from('abc')), sha256('abc'));
});

test('generates manifest with checksums, metadata, and summary counts', async () => {
  await withTempDir(async (dir) => {
    const name = '2026本周看点：凤凰彩票9681彩票APP下载安装-谷歌时讯.md';
    const body = '【网: ❻❼𝙃𝙁·𝘾𝘾】凤凰彩票9681彩票APP下载安装【网: 𝙃𝙁❾❾·𝘾𝘾】\n正文';
    await writeFile(join(dir, name), body, 'utf8');
    await writeFile(join(dir, 'README.md'), 'ignored, not a corpus document', 'utf8');

    const manifest = await generateManifest({ rootDir: dir, generatedAt: '2026-06-27T00:00:00.000Z' });
    assert.equal(manifest.summary.totalMarkdown, 1);
    assert.equal(manifest.summary.indexed, 1);
    assert.equal(manifest.summary.failed, 0);
    assert.equal(manifest.summary.legacy, 0);
    assert.equal(manifest.summary.checksumAlgorithm, 'sha256');
    assert.deepEqual(manifest.summary.years, { '2026': 1 });
    assert.deepEqual(manifest.summary.sources, { '谷歌时讯': 1 });
    assert.equal(manifest.generatedAt, '2026-06-27T00:00:00.000Z');
    assert.equal(manifest.entries[0].originalPath, name);
    assert.equal(manifest.entries[0].title, '凤凰彩票9681彩票APP下载安装');
    assert.equal(manifest.entries[0].contentTitle, '凤凰彩票9681彩票APP下载安装');
    assert.equal(manifest.entries[0].checksum, sha256(body));
    assert.equal(manifest.entries[0].size, Buffer.byteLength(body));
    assert.equal(manifest.entries[0].targetPath, null);

    const result = await validateManifest(manifest, { rootDir: dir });
    assert.equal(result.ok, true, JSON.stringify(result.issues));
  });
});

test('records contract failures without aborting the whole scan', async () => {
  await withTempDir(async (dir) => {
    await writeFile(join(dir, '2026合法：主题-来源.md'), 'a', 'utf8');
    await writeFile(join(dir, '非法文件.md'), 'b', 'utf8');
    const manifest = await generateManifest({ rootDir: dir });
    assert.equal(manifest.summary.indexed, 1);
    assert.equal(manifest.summary.failed, 1);
    assert.equal(manifest.errors[0].originalPath, '非法文件.md');
    assert.equal(manifest.errors[0].code, 'MISSING_SEPARATOR');
  });
});

test('handles legacy files as unknown-year entries', async () => {
  await withTempDir(async (dir) => {
    await writeFile(join(dir, '一分钟精选：腾讯分分彩入口-界面财报.md'), 'x', 'utf8');
    const manifest = await generateManifest({ rootDir: dir });
    assert.equal(manifest.summary.legacy, 1);
    assert.equal(manifest.entries[0].year, null);
    assert.equal(manifest.entries[0].legacy, true);
    assert.deepEqual(manifest.summary.years, { legacy: 1 });
    assert.equal((await validateManifest(manifest, { rootDir: dir })).ok, true);
  });
});

test('detect checksum mismatch, size mismatch and metadata drift', async () => {
  await withTempDir(async (dir) => {
    const name = '2026窗口：环球购彩-官方入口-顺丰解密.md';
    await writeFile(join(dir, name), 'original', 'utf8');
    const manifest = await generateManifest({ rootDir: dir });

    await writeFile(join(dir, name), 'tampered!!', 'utf8');
    const result = await validateManifest(manifest, { rootDir: dir });
    assert.equal(result.ok, false);
    assert.ok(result.issues.some((i) => i.message.includes('Checksum mismatch')));
    assert.ok(result.issues.some((i) => i.message.includes('Size mismatch')));

    manifest.entries[0].source = '别的来源';
    const drift = await validateManifest(manifest, { rootDir: dir });
    assert.ok(drift.issues.some((i) => i.message.includes('metadata disagrees')));
  });
});

test('validateManifest rejects bad schema and duplicate entries', async () => {
  const result = await validateManifest({ schemaVersion: 99, contractVersion: 99, entries: 'nope' });
  assert.equal(result.ok, false);
  assert.equal(result.issues.length, 3);
});

test('writeManifest persists stable JSON and compareEntries sorts deterministically', async () => {
  await withTempDir(async (dir) => {
    const out = join(dir, 'nested', 'manifest.json');
    const manifest = await generateManifest({ rootDir: dir, generatedAt: '2026-06-27T00:00:00.000Z' });
    await writeManifest(manifest, out);
    assert.equal(await readFile(out, 'utf8'), `${JSON.stringify(manifest, null, 2)}\n`);

    const a = { year: 2025, section: '甲', topic: 'x', source: 's', originalPath: 'a' };
    const b = { year: 2026, section: '甲', topic: 'x', source: 's', originalPath: 'b' };
    const c = { year: null, section: '甲', topic: 'x', source: 's', originalPath: 'c' };
    assert.ok(compareEntries(a, b) < 0);
    assert.ok(compareEntries(b, c) < 0);
  });
});

test('checks the real repository baseline manifest against working files', async () => {
  const manifest = JSON.parse(await readFile('config/corpus-manifest.json', 'utf8'));
  assert.equal(manifest.summary.indexed, 500);
  assert.equal(manifest.summary.failed, 0);
  assert.equal(manifest.summary.legacy, 4);
  assert.deepEqual(manifest.summary.duplicateIds, []);
  assert.equal(manifest.summary.years['2026'], 495);
  assert.equal(manifest.summary.years['2025'], 1);
  const result = await validateManifest(manifest);
  assert.equal(result.ok, true, JSON.stringify(result.issues.slice(0, 5)));
});
