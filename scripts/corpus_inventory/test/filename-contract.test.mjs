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
