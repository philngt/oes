import test from 'node:test';
import assert from 'node:assert/strict';
import {profileInventory, profileReference} from '../lib/inventory.mjs';

const inventory = () => ({
  apiVersion: 'oes.inventory/v1',
  sources: [
    {
      id: 'lines', concept: 'Line', domain: 'Shop', source: 'synthetic.lines@v1',
      key: ['id'], fields: {amount: 'price'}, references: [{to: 'orders', columns: ['shop', 'order']}],
      rows: [
        {id: 1, shop: 'x', order: 7, price: 0},
        {id: 2, shop: 'x', order: 7, price: 12.5},
        {id: 3, shop: 'y', order: 7, price: '5'},
        {id: 4, shop: 'x', order: '7', price: false},
        {id: 5, shop: 'z', order: 7, price: null},
        {id: 6, order: 7, price: '  '},
        {id: 7, shop: 'x', order: null}
      ]
    },
    {
      id: 'orders', concept: 'Order', domain: 'Shop', source: 'synthetic.orders@v1',
      key: ['tenant', 'id'], fields: {},
      rows: [{tenant: 'x', id: 7, note: 'private text'}, {tenant: 'y', id: 7}]
    }
  ]
});

test('profiles ordered, type-sensitive composite references and reports only metadata and counts', () => {
  const input = inventory();
  const result = profileInventory(input);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.profiles.lines.fields.amount, {column: 'price', present: 4, missing: 3, numeric: 2});
  assert.equal(result.profiles.orders.duplicateKeys, 0);
  assert.deepEqual(result.references, [{
    from: 'lines', to: 'orders', columns: ['shop', 'order'], matched: 3, matchedParents: 2, unmatched: 2, missing: 2, maxChildren: 2
  }]);
  assert.ok(!JSON.stringify(result).includes('private text'));
  assert.deepEqual(input, inventory());
});

test('tuple components stay distinct and invalid keys never become identities', () => {
  const input = inventory();
  input.sources[1].rows = [
    {tenant: 'a|b', id: 'c'}, {tenant: 'a', id: 'b|c'}, {tenant: 'a', id: 'b|c'},
    {tenant: 'a', id: false}, {tenant: 'a', id: 0},
    ...[null, '', ' ', {}, [1], Number.MAX_SAFE_INTEGER + 1].map(id => ({tenant: 'a', id}))
  ];
  const {profiles, references} = profileInventory(input);
  assert.equal(profiles.orders.duplicateKeys, 1);
  assert.equal(profiles.orders.missingKeys, 6);
  assert.equal(references[0].matched, 0);
  assert.equal(references[0].maxChildren, 0);
});

test('measuring a candidate does not add a join, even with perfect column overlap', () => {
  const input = inventory();
  const [lines, orders] = input.sources;
  delete lines.references;
  lines.rows = orders.rows;
  assert.deepEqual(profileInventory(input).references, []);
  assert.equal(profileReference(lines, orders, orders.key).matched, 2);
  lines.rows = [orders.rows[0], orders.rows[0]];
  const candidate = profileReference(lines, orders, orders.key);
  assert.equal(candidate.matched, 2);
  assert.equal(candidate.matchedParents, 1);
  assert.deepEqual(profileInventory(input).references, []);
});

test('distinguishes an empty snapshot from an unavailable source without reading restricted records', () => {
  const input = inventory();
  const [lines, orders] = input.sources;
  orders.rows = [];
  const empty = profileInventory(input);
  assert.equal(empty.profiles.orders.available, true);
  assert.equal(empty.profiles.orders.rowCount, 0);
  assert.equal(empty.references[0].unmatched, 5);
  orders.available = false;
  const restricted = profileInventory(input);
  assert.equal(restricted.profiles.orders.available, false);
  assert.deepEqual(restricted.references[0], {
    from: 'lines', to: 'orders', columns: ['shop', 'order'], matched: 0, matchedParents: 0, missing: 0, unmatched: 0, maxChildren: 0
  });
  Object.defineProperty(orders.rows, 0, {get() { throw new Error('Restricted record accessed'); }});
  assert.equal(profileInventory(input).diagnostics[0].code, 'restricted-rows');
  assert.equal(profileReference(lines, orders, orders.key).matched, 0);
});

test('malformed inventories fail closed without publishing partial results', () => {
  const cases = [
    ['inventory-version', input => input.apiVersion = 'v0'],
    ['invalid-sources', input => input.sources = {}],
    ['duplicate-source', ({sources}) => sources[0].id = sources[1].id],
    ['invalid-row', ({sources}) => sources[0].rows.push(null)],
    ['invalid-fields', ({sources}) => sources[0].fields.amount = ''],
    ['invalid-key', ({sources}) => sources[0].key = ['id', 'id']],
    ['unexpected-field', ({sources}) => sources[0].availble = false],
    ['invalid-access', ({sources}) => sources[0].available = 'false'],
    ['key-width', ({sources}) => sources[0].references[0].columns.pop()],
    ['invalid-columns', ({sources}) => sources[0].references[0].columns = ['order', 'order']],
    ['unknown-source', ({sources}) => sources[0].references[0].to = 'constructor'],
    ['duplicate-reference', ({sources}) => sources[0].references.push(sources[0].references[0])]
  ];
  for (const [code, mutate] of cases) {
    const input = inventory();
    mutate(input);
    const result = profileInventory(input);
    assert.deepEqual(Object.keys(result), ['diagnostics']);
    assert.ok(result.diagnostics.some(d => d.code === code && d.severity === 'error' && d.path && d.message), code);
  }
});
