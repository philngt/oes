import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {recommendTopology} from '../lib/recommend.mjs';

const sample = name => JSON.parse(readFileSync(new URL('../examples/shop.' + name + '.json', import.meta.url)));
const needs = () => sample('needs');
const inventory = () => sample('inventory');
function recommend(data, input = needs()) {
  const {diagnostics, recommendation} = recommendTopology(input, data);
  assert.deepEqual(diagnostics, []);
  return recommendation;
}

test('one shop snapshot supports two independent views but cannot attribute order refunds to SKUs', () => {
  const data = inventory();
  data.sources[1].rows[0].sku = 'PRIVATE-SAMPLE';
  const before = structuredClone(data);
  const report = recommend(data);
  const [retained, units, refunds] = report.views;
  assert.equal(retained.status, 'recommended');
  assert.equal(retained.topology, 'bridged');
  assert.deepEqual(retained.sources, ['orders', 'refunds']);
  assert.deepEqual(retained.domains, ['Sales', 'Finance']);
  assert.equal(retained.safeguards.length, 1);
  const refundLink = report.references.find(ref => ref.from === 'refunds');
  assert.deepEqual(refundLink.columns, ['tenant_id', 'order_id']);
  assert.equal(refundLink.matchedParents, 1);
  assert.equal(refundLink.maxChildren, 2);
  assert.equal(report.profiles.orders.duplicateKeys, 0);
  assert.equal(units.topology, 'bounded');
  assert.deepEqual(units.sources, ['lines']);
  assert.equal(refunds.status, 'deferred');
  assert.ok(refunds.questions.length);
  assert.ok(refunds.rejected.some(r => r.term === 'settledRefundAmount' && r.steps?.length === 2));
  assert.ok(!JSON.stringify(report).includes('PRIVATE-SAMPLE'));
  assert.deepEqual(data, before);
});

test('an explicit line allocation resolves the product question without joining through an order', () => {
  const data = inventory(), input = needs();
  const product = input.needs.find(n => n.id === 'refunds-by-sku');
  product.requires = {sku: 'lookup', allocatedAmount: 'sum'};
  assert.equal(recommend(data, input).views[2].status, 'deferred');
  data.sources.push({
    id: 'allocations', concept: 'Allocation', domain: 'Finance', source: 'synthetic.allocations@v1',
    key: ['tenant_id', 'refund_id', 'line_id'], fields: {allocatedAmount: 'amount'},
    references: [{to: 'lines', columns: ['tenant_id', 'order_id', 'line_id']},
      {to: 'refunds', columns: ['tenant_id', 'refund_id']}],
    rows: [
      {tenant_id: 1, refund_id: 7, order_id: 42, line_id: 1, amount: 10},
      {tenant_id: 1, refund_id: 8, order_id: 42, line_id: 2, amount: 5}
    ]
  });
  const view = recommend(data, input).views[2];
  assert.equal(view.status, 'recommended');
  assert.deepEqual(view.sources, ['lines', 'allocations']);
  assert.equal(view.routes.find(r => r.term === 'allocatedAmount').steps.length, 1);
});

test('changing the intended use changes which relationships can be traversed safely', () => {
  const input = needs(), data = inventory();
  const analyze = (subject, requires) => {
    input.needs[0] = {...input.needs[0], subject, requires};
    return recommend(data, input).views[0];
  };
  assert.equal(analyze('Order', {settledRefundAmount: 'lookup'}).status, 'deferred');
  for (const use of ['list', 'count', 'sum']) {
    const result = analyze('Order', {settledRefundAmount: use});
    assert.equal(result.status, 'recommended');
    assert.equal(result.routes[0].steps[0].direction, 'children');
    assert.ok(result.safeguards.length);
  }
  assert.equal(analyze('OrderLine', {paidAmount: 'lookup'}).routes[0].steps[0].direction, 'parent');
  assert.equal(analyze('OrderLine', {paidAmount: 'sum'}).status, 'deferred');
});

test('invalid sample evidence blocks only the views that require that source', () => {
  for (const mutate of [
    src => src.rows.push({...src.rows[0]}),
    src => src.rows[0].refund_id = null,
    src => src.rows[0].tenant_id = 3,
    src => src.rows[0].order_id = '42',
    src => src.rows[0].amount = null,
    src => src.rows[0].amount = '10',
    src => src.rows = [],
    src => Object.assign(src, {available: false, rows: []})
  ]) {
    const data = inventory();
    mutate(data.sources[2]);
    const [finance, units] = recommend(data).views;
    assert.equal(finance.status, 'deferred', String(mutate));
    assert.ok(finance.rejected.length > 0);
    assert.equal(units.status, 'recommended');
  }
});

test('overlapping columns without a declared reference remain review leads', () => {
  const data = inventory();
  delete data.sources[2].references;
  const [finance] = recommend(data).views;
  assert.equal(finance.status, 'deferred');
  assert.equal(finance.routes, undefined);
  assert.ok(finance.leads.some(r => r.from === 'refunds' && r.to === 'orders' && r.matched === 2));
});

test('two requested facts can share a reference and a local rollup can displace a bridge', () => {
  const data = inventory(), input = needs();
  const [orders, , refunds] = data.sources;
  refunds.fields.refundId = 'refund_id';
  input.needs[0].requires.refundId = 'count';
  const [shared] = recommend(data, input).views;
  assert.equal(shared.routes.filter(r => r.source === 'refunds').length, 2);
  assert.deepEqual(shared.cost, {expansions: 1, bridges: 1, steps: 1});
  delete input.needs[0].requires.refundId;
  orders.fields.settledRefundAmount = 'refund_total';
  orders.rows[0].refund_total = 15;
  orders.rows[1].refund_total = 0;
  const [local] = recommend(data, input).views;
  assert.deepEqual(local.sources, ['orders']);
  assert.ok(local.alternatives.some(a => a.topology === 'bridged' && a.reason));
});

test('equally supported sources prompt clarification regardless of input order', () => {
  const data = inventory();
  data.sources.push({...structuredClone(data.sources[2]), id: 'ledger', source: 'synthetic.ledger@v1'});
  for (const sources of [data.sources, [...data.sources].reverse()]) {
    const [view] = recommend({...data, sources}).views;
    assert.equal(view.status, 'clarify');
    assert.equal(view.alternatives.length, 2);
    assert.equal(view.routes, undefined);
    assert.ok(view.questions.length);
  }
});

test('incomplete usage requests keep their questions open without inventing a design', () => {
  const input = needs();
  input.needs[0] = {id: 'rough', question: 'What about returns?'};
  const [rough, known] = recommend(inventory(), input).views;
  assert.equal(rough.status, 'clarify');
  assert.ok(rough.questions.length);
  assert.equal(rough.root, undefined);
  assert.equal(known.status, 'recommended');
  delete input.decision;
  assert.equal(recommend(inventory(), input).views[1].status, 'clarify');
});

test('invalid needs never yield a partial recommendation or accept a prescribed route', () => {
  for (const mutate of [
    input => input.apiVersion = 'v0',
    input => input.needs = [],
    input => input.needs[0] = null,
    input => input.needs[1].id = input.needs[0].id,
    input => input.needs[0].path = ['orders', 'refunds'],
    input => input.needs[0].requires = {amount: 'execute'},
    input => input.needs[0].requires = []
  ]) {
    const input = needs();
    mutate(input);
    const result = recommendTopology(input, inventory());
    assert.equal(result.recommendation, undefined);
    assert.ok(result.diagnostics.some(d => d.severity === 'error' && d.path && d.code));
  }
});

test('a large unrelated branch cannot suppress a self-contained local design', () => {
  const data = inventory();
  const input = needs();
  input.needs = [input.needs[1]];
  for (let i = 0; i < 513; i++) {
    data.sources.push({
      id: 'annotation-' + i, concept: 'Annotation', domain: 'Review', source: 'synthetic.annotations@v1',
      key: ['id'], fields: {}, references: [{to: 'lines', columns: ['tenant_id', 'order_id', 'line_id']}],
      rows: [{id: 1, tenant_id: 1, order_id: 42, line_id: 1}]
    });
  }
  const local = recommend(data, input);
  assert.equal(local.views[0].status, 'recommended');
  assert.deepEqual(local.topology.links, []);
  data.sources.at(-1).fields.noteId = 'id';
  input.needs[0].requires.noteId = 'list';
  const limited = recommend(data, input);
  assert.equal(limited.views[0].status, 'clarify');
  assert.deepEqual(limited.topology.sources, []);
});

test('the same connection is retained once with the questions that justify it', () => {
  const input = needs();
  input.needs.push({...input.needs[0], id: 'refund-events', requires: {settledRefundAmount: 'list'}});
  const {topology} = recommend(inventory(), input);
  assert.equal(topology.links.length, 1);
  assert.deepEqual(topology.links[0].views, ['retained-by-order', 'refund-events']);
});
