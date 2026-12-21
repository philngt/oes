import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const run = (...args) => spawnSync(process.execPath, ['bin/oes.mjs', 'init-topology', 'examples/shop.start.json',
  'examples/shop.inventory.json', '--json', ...args], {cwd: root, encoding: 'utf8'});
const replay = ['--source-root', root, '--answers', 'examples/shop.answers.json'];
function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'oes-init-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return dir;
}

test('collect questions, replay a real respondent packet and create a non-overwriting baseline', t => {
  const first = run();
  assert.equal(first.status, 0, first.stdout);
  assert.equal(JSON.parse(first.stdout).initialization.interview.open.length, 10);
  const output = join(folder(t), 'baseline.json');
  const replayed = run(...replay, '-o', output);
  assert.equal(replayed.status, 0, replayed.stdout);
  const report = JSON.parse(readFileSync(output, 'utf8'));
  assert.deepEqual(report, JSON.parse(replayed.stdout).initialization);
  assert.equal(report.apiVersion, 'oes.initialization/v1');
  assert.deepEqual(report.interview.open, ['by-sku:rule']);
  assert.equal(report.interview.checkedCitations, 9);
  assert.equal(run('-o', output).status, 2);
  assert.deepEqual(JSON.parse(readFileSync(output, 'utf8')), report);
});

test('an explicit local adapter receives the interview without sample rows and can answer it', {skip: process.platform==='win32'}, t => {
  const agent = join(folder(t), 'test respondent');
  writeFileSync(agent, `#!/usr/bin/env node
const fs = require('node:fs');
const packet = JSON.parse(fs.readFileSync(0, 'utf8'));
if (packet.apiVersion !== 'oes.interview/v1' || packet.round !== 1 || packet.questions.length !== 10 ||
    !packet.vocabulary.some(v => v.concept === 'Refund') || JSON.stringify(packet).includes('"rows"')) process.exit(1);
process.stdout.write(fs.readFileSync('examples/shop.answers.json'));
`, {mode: 0o700});
  const result = run('--source-root', root, '--agent', agent);
  assert.equal(result.status, 0, result.stdout);
  assert.deepEqual(JSON.parse(result.stdout), JSON.parse(run(...replay).stdout));
  const output = join(folder(t), 'bad.json');
  for (const script of ['echo raw-private-output', 'echo private-diagnostic >&2; exit 1']) {
    writeFileSync(agent, '#!/bin/sh\n' + script + '\n');
    const bad = run('--agent', agent, '--source-root', root, '-o', output);
    assert.equal(bad.status, 2);
    assert.doesNotMatch(bad.stdout + bad.stderr, /private-/);
    assert.ok(!existsSync(output));
  }
});

test('the agent must be selected explicitly and only checked responses can create a file', t => {
  assert.equal(run('--agent', 'relative', '--source-root', root).status, 2);
  assert.equal(run(...replay, '--agent', process.execPath).status, 2);
  assert.equal(run('--answers', 'examples/shop.answers.json').status, 2);
  const dir = folder(t);
  const out = join(dir, 'absent.json');
  const result = run('--source-root', dir, '--answers', 'examples/shop.answers.json', '-o', out);
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).initialization, undefined);
  assert.ok(!existsSync(out));
});
