import test from 'node:test';
import assert from 'node:assert/strict';
import {scanAliases} from '../lib/alias-scan.mjs';

test('Vietnamese aliases retain original UTF-16 offsets and nested alternatives', () => {
  const text = '🌙 ME\u0323 LINH đến.';
  const hits = scanAliases(text, new Set(['Linh', 'Mẹ', 'Mẹ Linh', 'Me']));
  assert.deepEqual(hits, [
    {begin: 3, end: 11, surface: 'ME\u0323 LINH', form: 'Mẹ Linh'},
    {begin: 3, end: 6, surface: 'ME\u0323', form: 'Mẹ'},
    {begin: 7, end: 11, surface: 'LINH', form: 'Linh'}
  ]);
  for (const hit of hits) assert.equal(text.slice(hit.begin, hit.end), hit.surface);
  assert.equal(scanAliases('Mẹ', ['ME\u0323'])[0].form, 'ME\u0323');
});

test('Latin candidates respect boundaries and retain distinct original spellings', () => {
  const text = 'Anna LeeAnn 4Ann Ann_1 Anné “ANN”';
  const hits = scanAliases(text, ['ann', 'Ann', 'Ann']);
  assert.deepEqual(hits.map(h => h.form), ['Ann', 'ann']);
  assert.ok(hits.every(h => h.begin === text.indexOf('ANN') && h.surface === 'ANN'));
  assert.deepEqual(hits, scanAliases(text, ['Ann', 'ann']));
});

test('Japanese candidates overlap within continuous text', () => {
  assert.deepEqual(scanAliases('私は花花花です', ['花花', '花花花']).map(h => [h.begin, h.end]), [
    [2, 5], [2, 4], [3, 5]
  ]);
  assert.deepEqual(scanAliases('ねこは🐈‍⬛。', ['🐈', '🐈‍⬛', '\ud83d']), [
    {begin: 3, end: 7, surface: '🐈‍⬛', form: '🐈‍⬛'}
  ]);
});

test('metacharacters stay literal and invalid forms cannot match every position', () => {
  assert.deepEqual(scanAliases('A+B [.*] AAAB', ['A+B', '[.*]']).map(h => h.surface), ['A+B', '[.*]']);
  assert.deepEqual(scanAliases('abc', []), []);
  assert.deepEqual(scanAliases('', ['a']), []);
  for (const bad of [null, 'Ann', [1], ['']]) assert.throws(() => scanAliases('Ann', bad), TypeError);
  assert.throws(() => scanAliases(null, []), TypeError);
});
