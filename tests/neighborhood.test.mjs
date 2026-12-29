import test from 'node:test';
import assert from 'node:assert/strict';
import {neighborhood} from '../lib/neighborhood.mjs';

const identities = new Set(['A', 'B', 'C', 'D', 'E', 'isolated']);
const evidence = new Map([['line1', {}], ['line2', {}]]);
const edge = (id, from, to, extra) => ({id, type: 'friendOf', from, to, evidenceIds: ['line1'], ...extra});
const query = (edges, depth = 2, root = 'A') => neighborhood(edges, evidence, identities, root, depth);

test('walks in either direction without adding inverse edges, crossing two hops or duplicating cycles', () => {
  const edges = [edge('3', 'D', 'E'), edge('2', 'B', 'D'), edge('cycle', 'B', 'C'),
    edge('1', 'B', 'A'), edge('out', 'A', 'C')];
  const triples = depth => query(edges, depth).map(e => [e.hop, e.from, e.to]);
  assert.deepEqual(triples(1), [[1, 'A', 'C'], [1, 'B', 'A']]);
  assert.deepEqual(triples(2), [...triples(1), [2, 'B', 'C'], [2, 'B', 'D']]);
  assert.deepEqual(query(edges, 2, 'isolated'), []);
  assert.deepEqual(query(edges, 2, 'unseen'), []);
  assert.throws(() => query(edges, 3), RangeError);
});

test('a hidden endpoint, missing citation, uncertain link or metadata edge cannot open a route', () => {
  const blocked = [
    {assertionStatus: 'inferred'}, {assertionStatus: 'hypothesis'}, {assertionStatus: 'verified', evidenceIds: []},
    {evidenceIds: undefined}, {evidenceIds: ['line1', 'future']},
    ...['locatedIn', 'refersTo', 'supportedBy', 'documentedIn', 'derivedFrom', 'contradicts', 'supersedes']
      .map(type => ({type}))
  ];
  for (const override of blocked) {
    assert.deepEqual(query([edge('bridge', 'A', 'B', override), edge('far', 'B', 'C')]), []);
  }
  assert.deepEqual(query([edge('a', 'A', 'hidden'), edge('b', 'hidden', 'B')]), []);
});

test('groups directed triples with stable ordering, retaining all assertion IDs and their own citations', () => {
  const edges = [
    edge('z', 'A', 'B', {validFrom: '2025-01-01', assertionStatus: 'verified', evidenceIds: ['line2', 'line1', 'line2']}),
    edge('a', 'A', 'B', {validTo: '2024-12-31'}),
    edge('other', 'A', 'B', {type: 'representsPerson'}),
    edge('back', 'B', 'A'),
    edge('pending', 'A', 'B', {assertionStatus: 'hypothesis'})
  ];
  const original = structuredClone(edges);
  const result = query(edges);
  assert.deepEqual(result, query([...edges].reverse()));
  assert.deepEqual(edges, original);
  assert.equal(result.length, 3);
  assert.deepEqual(result[0], {from: 'A', type: 'friendOf', to: 'B', hop: 1, assertions: [
    {edgeId: 'a', assertionStatus: 'asserted', evidenceIds: ['line1']},
    {edgeId: 'z', assertionStatus: 'verified', evidenceIds: ['line1', 'line2']}
  ]});
  assert.equal(result[1].type, 'representsPerson');
  assert.equal(result[2].from, 'B');
});
