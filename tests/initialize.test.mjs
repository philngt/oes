import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {conductInterview, initializeTopology} from '../lib/initialize.mjs';

const sourceRoot = fileURLToPath(new URL('../', import.meta.url));
const shop = kind => JSON.parse(readFileSync(new URL('../examples/shop.' + kind + '.json', import.meta.url)));
const setup = () => ({needs: shop('start'), inventory: shop('inventory'), packet: shop('answers')});
const replay = ({needs, inventory, packet}) => initializeTopology(needs, inventory, {answers: packet, sourceRoot});
const answer = (packet, id) => packet.answers.find(a => a.id === id);
function rejected(result, code) {
  assert.equal(result.initialization, undefined);
  assert.ok(result.diagnostics.some(d => d.severity === 'error' && d.code === code), JSON.stringify(result.diagnostics));
}

test('deep initialization preserves unknowns, recommends independent work and tests dependencies', () => {
  const input = setup(), before = structuredClone(input);
  const {diagnostics, initialization: init} = replay(input);
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(input, before);
  assert.equal(init.status, 'open-questions');
  assert.equal(init.interview.checkedCitations, 9);
  assert.deepEqual(init.interview.open, ['by-sku:rule']);
  assert.deepEqual(init.outstanding, ['by-sku']);
  assert.equal(init.candidateNeeds.needs[1].rule, undefined);
  assert.equal(init.candidateNeeds.needs[1].owner, 'Finance');
  assert.deepEqual(init.recommendation.views.map(v => v.status), ['recommended', 'clarify']);
  assert.deepEqual(init.recommendation.topology.links.map(link => link.views), [['retained']]);
  assert.deepEqual(init.resilience.scenarios.map(s => s.unavailable), ['orders', 'refunds']);
  for (const scenario of init.resilience.scenarios) assert.deepEqual(scenario.views, [{id: 'retained', status: 'deferred'}]);
  assert.ok(init.interview.answers[0].evidence[0].locator);
  assert.doesNotMatch(JSON.stringify(init), /"excerpt":|"rows":/);
});

test('hypotheses and conflicting accounts stay open and cannot supply a business rule', () => {
  const input = setup(), packet = input.packet;
  const rule = answer(packet, 'by-sku:rule');
  rule.status = 'hypothesis';
  assert.equal(replay(input).initialization.candidateNeeds.needs[1].rule, undefined);
  rule.status = 'conflict';
  const first = answer(packet, 'by-sku:subject').evidence[0];
  rule.evidence = [first, first];
  rejected(replay(input), 'invalid-interview');
  rule.evidence[1] = {...first, locator: 'L6-L6'};
  rejected(replay(input), 'invalid-interview');
  // These lines exercise the distinct-span check. The engine cannot judge their meaning.
  rule.evidence[1] = answer(packet, 'by-sku:counterexample').evidence[0];
  const {initialization} = replay(input);
  assert.deepEqual(initialization.interview.open, ['by-sku:rule']);
  assert.equal(initialization.candidateNeeds.needs[1].rule, undefined);
});

for (const [name, change, code = 'invalid-interview'] of [
  ['changed question', x => x.needs.needs[0].question += ' Why?'],
  ['changed sample', x => x.inventory.sources[0].rows[0].paid_amount++],
  ['override of supplied owner', x => answer(x.packet, 'retained:owner').id = 'by-sku:owner'],
  ['duplicate ID', x => x.packet.answers.push(x.packet.answers[0])],
  ['invented status', x => x.packet.answers[0].status = 'approved'],
  ['uncertain value', x => answer(x.packet, 'by-sku:rule').value = 'Guess'],
  ['untyped requirements', x => answer(x.packet, 'retained:requires').value = 'sum'],
  ['invalid operation', x => answer(x.packet, 'retained:requires').value = {paidAmount: 'execute'}, 'invalid-needs'],
  ['absent citation', x => delete x.packet.answers[0].evidence],
  ['tampered excerpt', x => x.packet.answers[0].evidence[0].excerpt += '!', 'excerpt-mismatch'],
  ['stale source', x => x.packet.answers[0].evidence[0].sha256 = '0'.repeat(64), 'source-hash-mismatch'],
  ['remote citation', x => x.packet.answers[0].evidence[0].uri = 'https://example.invalid/review', 'external-source']
]) {
  test('refuses ' + name + ' without returning a partial initialization', () => {
    const input = setup();
    change(input);
    rejected(replay(input), code);
  });
}

test('a second respondent pass can explain a gap but cannot manufacture the missing allocation', () => {
  const {needs, inventory, packet} = setup();
  const rounds = [];
  const result = conductInterview(needs, inventory, request => {
    rounds.push(request.round);
    assert.equal(request.snapshot, packet.snapshot);
    assert.doesNotMatch(JSON.stringify(request), /"rows":|"answers":|"excerpt":/);
    if (request.round === 1) {
      assert.ok(!request.questions.some(q => q.id === 'by-sku:owner'));
      const rule = answer(packet, 'by-sku:rule');
      packet.answers[packet.answers.indexOf(rule)] = {...answer(packet, 'by-sku:subject'), id: rule.id,
        value: 'Group settled refunds attributable to paid lines by SKU through month end.'};
      return packet;
    }
    assert.deepEqual(request.questions.map(q => q.id), ['by-sku:review']);
    const cite = answer(packet, 'by-sku:subject').evidence[0];
    const excerpt = readFileSync(sourceRoot + cite.uri, 'utf8').split(/\r?\n/)[7];
    return {...packet, answers: [{id: 'by-sku:review', status: 'supported', value: 'There is no approved allocation.',
      evidence: [{...cite, locator: 'L8', excerpt}]}]};
  }, sourceRoot);
  assert.deepEqual(rounds, [1, 2]);
  assert.deepEqual(result.diagnostics, []);
  const {initialization} = result;
  assert.deepEqual(initialization.interview.open, []);
  assert.equal(initialization.status, 'open-questions');
  assert.deepEqual(initialization.outstanding, ['by-sku']);
  assert.equal(initialization.recommendation.views[1].status, 'deferred');
  assert.deepEqual(initialization.recommendation.topology.links.map(l => l.views), [['retained']]);
});

test('full coverage of a single need ends at review, never approval', () => {
  const {needs, inventory, packet} = setup();
  needs.needs.pop();
  inventory.sources[0].rows[0].note = 'PRIVATE-ROW-VALUE';
  const result = conductInterview(needs, inventory, request => {
    assert.ok(!JSON.stringify(request).includes('PRIVATE-ROW-VALUE'));
    return {...packet, snapshot: request.snapshot, answers: request.questions.map(q => answer(packet, q.id))};
  }, sourceRoot);
  assert.ok(!JSON.stringify(result).includes('PRIVATE-ROW-VALUE'));
  assert.equal(result.initialization.status, 'ready-for-review');
  assert.deepEqual(result.initialization.outstanding, []);
});

test('malformed, stale, incomplete or repeated agent replies never advance to round two', () => {
  const {needs, inventory, packet} = setup();
  for (const reply of [null, {...packet, snapshot: 'other'}, {...packet, answers: []},
    {...packet, answers: packet.answers.map(() => packet.answers[0])}]) {
    let calls = 0;
    rejected(conductInterview(needs, inventory, () => { calls++; return reply; }, sourceRoot), 'invalid-interview');
    assert.equal(calls, 1);
  }
});
