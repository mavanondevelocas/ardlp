import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CONTRACT_VERSION,
  CorpusContractError,
  ERROR_CODES,
  extractContentTitle,
  formatCorpusFilename,
  parseCorpusFilename,
  slugify,
} from '../filename-contract.mjs';

test('parses canonical year-prefixed filename with single hyphen', () => {
  const result = parseCorpusFilename('2026本周看点：凤凰彩票9681彩票APP下载安装-谷歌时讯.md');
  assert.deepEqual(result, {
    filename: '2026本周看点：凤凰彩票9681彩票APP下载安装-谷歌时讯.md',
    originalPath: '2026本周看点：凤凰彩票9681彩票APP下载安装-谷歌时讯.md',
    year: 2026,
    section: '本周看点',
    topic: '凤凰彩票9681彩票APP下载安装',
    source: '谷歌时讯',
    title: '凤凰彩票9681彩票APP下载安装',
    legacy: false,
  });
});

test('parses 2025 baseline file', () => {
  const result = parseCorpusFilename('2025重点归纳：快盈app官方版下载-脉脉日报.md');
  assert.equal(result.year, 2025);
  assert.equal(result.section, '重点归纳');
  assert.equal(result.topic, '快盈app官方版下载');
  assert.equal(result.source, '脉脉日报');
});

test('uses the last hyphen so hyphenated topics stay intact', () => {
  const result = parseCorpusFilename('2026一分钟全攻略：乐盈彩票-官方welcome-阿里巴巴读图.md');
  assert.equal(result.topic, '乐盈彩票-官方welcome');
  assert.equal(result.source, '阿里巴巴读图');
});

test('supports triple-hyphen topics', () => {
  const result = parseCorpusFilename('2026百科典綱：百度乐彩-welcome娱乐大厅-虎扑视频.md');
  assert.equal(result.topic, '百度乐彩-welcome娱乐大厅');
  assert.equal(result.source, '虎扑视频');
});

test('parses legacy filenames without a year prefix', () => {
  const result = parseCorpusFilename('一分钟精选：腾讯分分彩入口-界面财报.md');
  assert.equal(result.year, null);
  assert.equal(result.legacy, true);
  assert.equal(result.section, '一分钟精选');
  assert.equal(result.topic, '腾讯分分彩入口');
  assert.equal(result.source, '界面财报');
});

test('legacy filenames can be rejected when strict mode is requested', () => {
  assert.throws(
    () => parseCorpusFilename('一分钟精选：腾讯分分彩入口-界面财报.md', { allowLegacy: false }),
    (err) => err instanceof CorpusContractError && err.code === ERROR_CODES.INVALID_METADATA,
  );
});

test('canonical format round-trips through parse and format', () => {
  const original = '2026第一汇总：乐彩网软件官方下载-新浪慧眼.md';
  assert.equal(formatCorpusFilename(parseCorpusFilename(original)), original);
  assert.equal(CONTRACT_VERSION, 1);
});

test('formatCorpusFilename emits legacy names when year is null', () => {
  assert.equal(
    formatCorpusFilename({ year: null, section: '窗口', topic: '环球购彩', source: '顺丰解密' }),
    '窗口：环球购彩-顺丰解密.md',
  );
});

test('rejects invalid input types, paths, extensions and control characters', () => {
  const cases = [
    [null, ERROR_CODES.INVALID_INPUT],
    ['', ERROR_CODES.INVALID_INPUT],
    ['2026窗口：环球购彩-顺丰解密.md/../x', ERROR_CODES.UNSAFE_FILENAME],
    ['sub/2026窗口：环球购彩-顺丰解密.md', ERROR_CODES.UNSAFE_FILENAME],
    ['2026窗口：环球购彩-顺丰解密.txt', ERROR_CODES.INVALID_EXTENSION],
    ['2026窗口：环球购彩-顺丰解密.MD', ERROR_CODES.INVALID_EXTENSION],
    ['2026窗口：环球购彩-\n顺丰解密.md', ERROR_CODES.CONTROL_CHARACTER],
  ];
  for (const [input, code] of cases) {
    assert.throws(
      () => parseCorpusFilename(input),
      (err) => err instanceof CorpusContractError && err.code === code,
      `Expected ${code} for ${JSON.stringify(input)}`,
    );
  }
});

test('rejects malformed separators and empty fields', () => {
  const cases = [
    ['2026窗口环球购彩-顺丰解密.md', ERROR_CODES.MISSING_SEPARATOR],
    ['：环球购彩-顺丰解密.md', ERROR_CODES.MISSING_SEPARATOR],
    ['2026窗口：顺丰解密.md', ERROR_CODES.MISSING_SEPARATOR],
    ['2026窗口：-顺丰解密.md', ERROR_CODES.EMPTY_FIELD],
    ['2026窗口：环球购彩-.md', ERROR_CODES.EMPTY_FIELD],
    ['2026窗口： 环球购彩-顺丰解密.md', ERROR_CODES.EMPTY_FIELD],
  ];
  for (const [input, code] of cases) {
    assert.throws(
      () => parseCorpusFilename(input),
      (err) => err instanceof CorpusContractError && err.code === code,
      `Expected ${code} for ${input}`,
    );
  }
});

test('validates year bounds and formatCorpusFilename fields', () => {
  assert.throws(
    () => parseCorpusFilename('1999窗口：环球购彩-顺丰解密.md'),
    (err) => err.code === ERROR_CODES.INVALID_YEAR,
  );
  assert.throws(
    () => parseCorpusFilename('2200窗口：环球购彩-顺丰解密.md'),
    (err) => err.code === ERROR_CODES.INVALID_YEAR,
  );
  assert.throws(
    () => formatCorpusFilename({ year: 2026.5, section: '窗口', topic: '环球购彩', source: '顺丰解密' }),
    (err) => err.code === ERROR_CODES.INVALID_YEAR,
  );
  assert.throws(
    () => formatCorpusFilename({ year: 2026, section: '窗口', topic: '环球购彩', source: 'a-b' }),
    (err) => err.code === ERROR_CODES.EMPTY_FIELD,
  );
});

test('extractContentTitle reads the embedded title between 网 markers', () => {
  const content = '【网: ❻❼𝙃𝙁·𝘾𝘾】快盈app官方版下载【网: 𝙃𝙁❾❾·𝘾𝘾】\n\n正文';
  assert.equal(extractContentTitle(content), '快盈app官方版下载');
  assert.equal(extractContentTitle('plain text'), null);
  assert.equal(extractContentTitle(null), null);
});

test('slugify is deterministic, ASCII-safe, and collision-resistant', () => {
  const a = slugify('2026窗口：环球购彩-官方入口-顺丰解密.md');
  const b = slugify('2026窗口：环球购彩-官方入口-顺丰解密.md');
  const c = slugify('2026窗口：环球购彩-官方入口-新浪解密.md');
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.match(a, /^[a-z0-9-]+$/);
  assert.throws(() => slugify(''), { code: ERROR_CODES.INVALID_INPUT });
});
