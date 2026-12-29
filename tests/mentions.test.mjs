import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createMentionView} from '../lib/mentions.mjs';
import {validateMentionAnchors} from '../lib/mention-anchors.mjs';
import {compileTemplate, validateGraph} from '../lib/engine.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = name => JSON.parse(readFileSync(join(root, name), 'utf8'));
const fixture = () => read('examples/mentions.graph.json');
const query = read('examples/mentions.query.json');
const schema = compileTemplate('mentions', {
  core: read('core/ontology.json'), agents: read('templates/agents/ontology.json'),
  mentions: read('templates/mentions/ontology.json')
});
const props = (g, id) => g.nodes.find(n => n.id === id).properties;
const edge = (g, id) => g.edges.find(e => e.id === id);
const viewOf = (g, overrides) => createMentionView()(g, {...query, ...overrides}).view;

test('one mention per anchor, typed identity targets, multiple competing attributions', () => {
  const g = fixture();
  assert.deepEqual(validateGraph(g, schema), []);
  assert.deepEqual(validateMentionAnchors(g), []);
  const at = edge(g, 'at-lan');
  g.edges.push({...at, id: 'copy'});
  assert.ok(validateGraph(g, schema).some(d => d.code === 'cardinality-out'));
  g.edges = g.edges.filter(e => e.from !== 'm-lan');
  assert.ok(validateGraph(g, schema).some(d => d.code === 'constraint-mentions:anchor'));
  edge(g, 'ref-alias').properties.method = 'probable';
  assert.ok(validateGraph(g, schema).some(d => d.code === 'property-enum'));
});

test('rejects incorrect, split, blank and duplicated spans and mismatched provenance', () => {
  for (const [code, change] of [
    ['mention-span', g => { props(g, 'm-lan').begin++; }],
    ['mention-span', g => { props(g, 'm-lan').surface = 'LAN'; }],
    ['mention-span', g => { props(g, 'e1').excerpt = 'Lan\u0302'; }],
    ['mention-span', g => { Object.assign(props(g, 'm-lan'), {surface: ' ', begin: 3, end: 4}); }],
    ['mention-duplicate', g => { Object.assign(props(g, 'm-lan'), props(g, 'm-alias')); }],
    ['mention-target', g => { edge(g, 'ref-lan').to = 'm-alias'; }],
    ['mention-citation', g => { edge(g, 'ref-lan').evidenceIds = ['e2']; }],
    ['mention-citation', g => {
      g.nodes.push({id: 'other', type: 'Source', properties: {uri: 'other.txt'}});
      props(g, 'e2').sourceId = 'other';
      edge(g, 'ref-lan').evidenceIds.push('e2');
    }],
    ['mention-status', g => { delete edge(g, 'ref-alias').assertionStatus; }],
    ['mention-location', g => { edge(g, 'at-lan').assertionStatus = 'hypothesis'; }]
  ]) {
    const g = fixture();
    change(g);
    assert.deepEqual(validateGraph(g, schema), []);
    assert.ok(validateMentionAnchors(g).some(d => d.code === code), code);
  }
});

test('backlinks preserve multiple aliases and the two possible people stay pending', () => {
  const g = fixture(), v = viewOf(g);
  assert.deepEqual(v.backlinks.map(b => b.target), ['backup', 'desk', 'p-lan']);
  assert.deepEqual(v.backlinks[2].occurrences.map(o => o.surface), ['L', 'Lan']);
  assert.deepEqual(v.pending[0].assertions.map(a => a.target), ['p-lan', 'p-other']);
  assert.deepEqual(v.suggestions.filter(s => s.evidenceId === 'e2').map(s => [s.surface, s.alternatives[0].target]),
    [['L', 'p-lan'], ['Lan Desk', 'desk'], ['Lan', 'p-lan']]);
  assert.ok(v.suggestions.every(s => s.assertionStatus === 'hypothesis'));
  assert.deepEqual(v.neighborhood.map(e => e.hop), [1, 2]);
  assert.deepEqual(viewOf(g, {depth: undefined}).neighborhood.map(e => e.hop), [1]);
  assert.deepEqual(g, fixture());
  g.nodes.reverse();
  g.edges.reverse();
  assert.deepEqual(viewOf(g), v);
});

test('inferred, contested and pronoun occurrences cannot teach the alias dictionary', () => {
  const g = fixture();
  edge(g, 'ref-alias').assertionStatus = 'inferred';
  props(g, 'm-desk').kind = 'pronoun';
  g.edges.push({...edge(g, 'ref-lan'), id: 'second', to: 'p-other', assertionStatus: 'hypothesis'});
  const v = viewOf(g);
  assert.deepEqual(v.pending.map(o => o.mentionId), ['m-alias', 'm-ambiguous', 'm-lan']);
  assert.deepEqual(v.suggestions.filter(s => s.evidenceId === 'e2'), []);
  assert.deepEqual(v.neighborhood, []);
});

test('shared spellings keep all seeded targets and collapse duplicate supporting IDs', () => {
  const g = fixture();
  g.edges = g.edges.filter(e => e.id !== 'ref-sales');
  edge(g, 'ref-support').assertionStatus = 'asserted';
  g.edges.push({...edge(g, 'ref-lan'), id: 'also'});
  const v = viewOf(g);
  assert.deepEqual(v.suggestions.find(s => s.surface === 'Lan').alternatives, [
    {target: 'p-lan', seedMentions: ['m-lan']}, {target: 'p-other', seedMentions: ['m-ambiguous']}
  ]);
  assert.equal(v.backlinks.find(b => b.target === 'p-lan').occurrences.find(o => o.mentionId === 'm-lan').assertions.length, 2);
});

test('cutoff filters whole excerpts, supplementary citations and identities before matching or traversal', () => {
  const g = fixture();
  assert.doesNotMatch(JSON.stringify(viewOf(g)), /Nhi|future|e5"/);
  assert.equal(viewOf(g, {root: 'p-future'}).root, null);
  const early = viewOf(g, {throughLine: 2});
  assert.doesNotMatch(JSON.stringify(early), /p-other|ambiguous|backup|future/);
  assert.equal(early.neighborhood.length, 1);
  assert.deepEqual(viewOf(g, {throughLine: 0}).evidence, []);
  props(g, 'e2').locator = 'L2-L3';
  edge(g, 'ref-alias').evidenceIds.push('e3');
  edge(g, 'desk-person').evidenceIds.push('e3');
  const limited = viewOf(g, {throughLine: 2});
  assert.deepEqual(limited.evidence.map(e => e.id), ['e1']);
  assert.equal(limited.neighborhood.length, 0);
  assert.ok(!limited.pending.flatMap(p => p.assertions).length);
  assert.doesNotMatch(JSON.stringify(limited), /ref-alias|L2-L3/);
});

test('a decision preserves the original hypothesis, supports skip and undo, and fails closed on stale choices', () => {
  const g = fixture(), before = viewOf(g);
  const choice = {key: before.pending[0].key, edgeId: 'ref-support'};
  const chosen = viewOf(g, {reviews: [choice]});
  assert.equal(chosen.pending.length, 0);
  assert.equal(chosen.decisions[0].edgeId, 'ref-support');
  assert.equal(chosen.decisions[0].assertions[1].assertionStatus, 'hypothesis');
  for (const k of ['backlinks', 'suggestions', 'neighborhood']) assert.deepEqual(chosen[k], before[k]);
  assert.equal(viewOf(g, {reviews: [{...choice, edgeId: null}]}).decisions[0].edgeId, null);
  assert.deepEqual(viewOf(g), before);
  for (const reviews of [[choice, choice], [{...choice, edgeId: 'ref-lan'}], [null]]) {
    assert.equal(viewOf(g, {reviews}), undefined);
  }
  assert.equal(viewOf(g, {reviews: [choice], throughLine: 2}), undefined);
  props(g, 'src').version = 'v2';
  assert.equal(viewOf(g, {reviews: [choice], version: 'v2'}), undefined);
  props(g, 'src').version = 'v1';
  edge(g, 'ref-sales').properties.method = 'model';
  assert.equal(viewOf(g, {reviews: [choice]}), undefined);
});

test('incremental scans reuse positions only, invalidate changed vocabulary and forget hidden excerpts', () => {
  const g = fixture(), render = createMentionView();
  const run = args => render(g, {...query, ...args}).view;
  assert.equal(run().rescanned, 4);
  assert.equal(run().rescanned, 0);
  props(g, 'e2').excerpt = 'Lan signed in.';
  assert.equal(run().rescanned, 1);
  edge(g, 'ref-lan').to = 'p-other';
  const refreshed = run();
  assert.equal(refreshed.rescanned, 0);
  assert.deepEqual(refreshed.suggestions.find(s => s.evidenceId === 'e2').alternatives[0].target, 'p-other');
  assert.equal(run({throughLine: 5}).rescanned, 5);
  assert.equal(run({throughLine: 4}).rescanned, 4);
  assert.equal(run({throughLine: 0}).rescanned, 0);
  assert.equal(run().rescanned, 4);
});

test('bad query parameters never return a partial view', () => {
  for (const args of [{version: 'old'}, {throughLine: -1}, {throughLine: 1.1}, {depth: 3},
    {depth: null}, {sourceId: 'm-lan'}, {root: ''}, {typo: 2}, {reviews: {}}]) {
    const r = createMentionView()(fixture(), {...query, ...args});
    assert.equal(r.diagnostics.length, 1);
    assert.equal(r.view, undefined);
  }
});

test('CLI requires an explicit trusted root and returns no view for invalid spans, skipped or changed evidence', t => {
  const dir = mkdtempSync(join(tmpdir(), 'oes-mentions-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const file = join(dir, 'mentions.json');
  const run = (g, status, flags = ['--source-root', root]) => {
    writeFileSync(file, JSON.stringify(g));
    const cmd = spawnSync(process.execPath, [
      'bin/oes.mjs', 'mention-view', file, 'examples/mentions.query.json', '--json', ...flags
    ], {cwd: root, encoding: 'utf8'});
    assert.equal(cmd.status, status, cmd.stdout + cmd.stderr);
    return JSON.parse(cmd.stdout);
  };
  const result = run(fixture(), 0);
  assert.deepEqual(result.view, viewOf(fixture()));
  assert.deepEqual(result.evidence, {checked: 5, skipped: 0});
  assert.equal(run(fixture(), 2, []).view, undefined);
  for (const [code, mutate] of [
    ['mention-span', g => { props(g, 'm-lan').end--; }],
    ['missing-source-hash', g => { delete props(g, 'src').sha256; }],
    ['source-hash-mismatch', g => { props(g, 'src').sha256 = '0'.repeat(64); }],
    ['external-source', g => { props(g, 'src').uri = 'https://example.org/record'; }],
    ['excerpt-mismatch', g => { props(g, 'e2').excerpt = 'Altered text.'; }]
  ]) {
    const g = fixture();
    mutate(g);
    const failed = run(g, 1);
    assert.equal(failed.passed, false);
    assert.equal(failed.view, undefined);
    assert.ok(failed.diagnostics.some(d => d.code === code));
  }
});

test('orphan sources cannot borrow unrelated checks and citation nodes cannot become identities', () => {
  const g = fixture();
  g.nodes.push({id: 'unread', type: 'Source', properties: {...props(g, 'src'), uri: 'other.txt'}});
  assert.equal(viewOf(g, {sourceId: 'unread'}), undefined);
  for (const to of ['e5', 'src']) {
    edge(g, 'ref-lan').to = to;
    assert.equal(validateMentionAnchors(g)[0].code, 'mention-target');
  }
});

test('an overlapping excerpt neither duplicates suggestions nor resolves the same span twice', () => {
  const g = fixture();
  const lines = ['e1', 'e2'].map(id => props(g, id).excerpt);
  g.nodes.push({id: 'again', type: 'Evidence', properties: {sourceId: 'src', locator: 'L1-L2', excerpt: lines.join('\r\n')}});
  const v = viewOf(g);
  assert.equal(v.suggestions.length, viewOf(fixture()).suggestions.length);
  assert.equal(v.suggestions.filter(s => s.surface === 'L').length, 1);
  g.nodes.push({id: 'copy', type: 'Mention', properties: {...props(g, 'm-lan')}});
  g.edges.push({...edge(g, 'at-lan'), id: 'duplicate', from: 'copy', to: 'again', evidenceIds: ['again']});
  assert.equal(validateMentionAnchors(g)[0].code, 'mention-duplicate');
  Object.assign(props(g, 'again'), {locator: 'L1-L1', excerpt: lines[0]});
  assert.equal(validateMentionAnchors(g)[0].code, 'mention-duplicate');
});

test('changing even a supplemental citation or the source bytes invalidates a review', () => {
  const g = fixture();
  edge(g, 'ref-support').evidenceIds.push('e2');
  const reviews = [{key: viewOf(g).pending[0].key, edgeId: 'ref-support'}];
  assert.equal(viewOf(g, {reviews}).decisions.length, 1);
  const revised = structuredClone(g);
  props(revised, 'src').sha256 = 'a'.repeat(64);
  assert.equal(viewOf(revised, {reviews}), undefined);
  Object.assign(props(g, 'e2'), props(g, 'e4'));
  assert.equal(viewOf(g, {reviews}), undefined);
});

test('a recorded occurrence with no candidate still gets a tentative literal suggestion until skipped', () => {
  const g = fixture();
  g.edges = g.edges.filter(e => e.id !== 'ref-sales' && e.id !== 'ref-support');
  const {pending, suggestions} = viewOf(g);
  assert.deepEqual(pending[0].assertions, []);
  assert.equal(suggestions.find(s => s.evidenceId === 'e3').alternatives[0].target, 'p-lan');
  const skipped = viewOf(g, {reviews: [{key: pending[0].key, edgeId: null}]});
  assert.ok(!skipped.suggestions.some(s => s.evidenceId === 'e3'));
});
