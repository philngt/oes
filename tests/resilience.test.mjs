import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {recommendTopology} from '../lib/recommend.mjs';
import {analyzeResilience} from '../lib/resilience.mjs';

const sample = kind => JSON.parse(readFileSync(new URL('../examples/shop.' + kind + '.json', import.meta.url)));
function simulate(needs, inventory) {
  const {diagnostics, recommendation} = recommendTopology(needs, inventory);
  assert.deepEqual(diagnostics, []);
  return analyzeResilience(needs, inventory, recommendation);
}

test('a shared outage lists only its dependent views and preserves inputs', () => {
  const needs = sample('needs'), inventory = sample('inventory');
  needs.needs.push({...needs.needs[0], id: 'refund-list', requires: {settledRefundAmount: 'list'}});
  inventory.sources[2].rows[0].note = 'private sample text';
  const {recommendation} = recommendTopology(needs, inventory);
  const before = structuredClone({needs, inventory, recommendation});
  const result = analyzeResilience(needs, inventory, recommendation);
  const affected = [{id: 'retained-by-order', status: 'deferred'}, {id: 'refund-list', status: 'deferred'}];
  assert.deepEqual(result, {scenarios: [
    {unavailable: 'lines', views: [{id: 'units-by-sku', status: 'deferred'}]},
    {unavailable: 'orders', views: affected},
    {unavailable: 'refunds', views: affected}
  ], skipped: []});
  assert.deepEqual({needs, inventory, recommendation}, before);
});

test('loss of a local summary exposes a fallback or a tie between alternatives', () => {
  const needs = sample('needs'), inventory = sample('inventory');
  needs.needs = [needs.needs[0]];
  const orders = inventory.sources[0];
  inventory.sources.push({...orders, id: 'summary', source: 'synthetic.summary@v1',
    fields: {...orders.fields, settledRefundAmount: 'total'},
    rows: orders.rows.map(row => ({...row, total: row.tenant_id === 1 ? 15 : 0}))});
  assert.deepEqual(simulate(needs, inventory).scenarios, [{
    unavailable: 'summary', views: [{id: 'retained-by-order', status: 'recommended', sources: ['orders', 'refunds']}]
  }]);
  inventory.sources.push({...inventory.sources[2], id: 'ledger', source: 'synthetic.ledger@v1'});
  assert.deepEqual(simulate(needs, inventory).scenarios, [{
    unavailable: 'summary', views: [{id: 'retained-by-order', status: 'clarify'}]
  }]);
});

test('only the first 20 selected source IDs are simulated and the rest are reported', () => {
  const needs = sample('needs'), inventory = sample('inventory');
  const ids = Array.from({length: 22}, (_, i) => 'src-' + String(i).padStart(2, '0'));
  needs.needs = ids.map(id => ({...needs.needs[0], id, subject: id, requires: {paidAmount: 'sum'}}));
  inventory.sources = ids.map(id => ({...inventory.sources[0], id, concept: id})).reverse();
  const result = simulate(needs, inventory);
  assert.deepEqual(result.scenarios.map(s => s.unavailable), ids.slice(0, 20));
  assert.deepEqual(result.skipped, ids.slice(20));
  inventory.sources.reverse();
  assert.deepEqual(simulate(needs, inventory), result);
  assert.deepEqual(simulate(needs, {...inventory, sources: []}), {scenarios: [], skipped: []});
});
