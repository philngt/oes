import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const example = name => JSON.parse(readFileSync(new URL('../examples/' + name, import.meta.url), 'utf8'));
const graph = example('cross-domain.graph.json');
const {views} = example('change-trace.topology.json');
const view = id => views.find(v => v.id === id);

// Fixture-only consumer. Follow explicit declarations and keep the full path for review.
function traces(id, edges = graph.edges) {
  const {root, path} = view(id);
  const rows = graph.nodes.filter(n => n.type === root).map(n => [n.id]);
  return path.reduce((paths, relation) => paths.flatMap(row => edges
    .filter(e => e.from === row.at(-1) && e.type === relation && e.assertionStatus === 'asserted')
    .map(e => [...row, e.to])), rows);
}

test('one of two commits declares a ticket, even with parallel assertions', () => {
  const commits = traces('commit-inventory').map(([id]) => id).sort();
  assert.deepEqual(commits, ['commit:c1', 'commit:c2']);
  assert.deepEqual(traces('ticket-coverage'), [['commit:c1', 'ticket:rel-42']]);
  const declaration = graph.edges.find(e => e.id === 'edge:commit-ticket');
  assert.deepEqual(traces('ticket-coverage', [{...declaration, assertionStatus:'hypothesis'}]), []);
  const rows = traces('ticket-coverage', [...graph.edges, {...declaration, id:'edge:parallel'}]);
  assert.equal(rows.length, 2);
  const covered = new Set(rows.map(([id]) => id));
  assert.equal(covered.size / commits.length, 0.5);
  assert.equal(covered.has('commit:c2'), false);
});

test('the assignee requires the complete declared path through the tracked task', () => {
  assert.deepEqual(traces('task-assignees'), [
    ['commit:c1', 'ticket:rel-42', 'task:42', 'person:binh']
  ]);
  const missingBridge = graph.edges.filter(e => e.id !== 'edge:ticket-task');
  assert.deepEqual(traces('task-assignees', missingBridge), []);
});

test('deployment remains unanswered in the absence of deployment evidence', () => {
  assert.ok(!graph.nodes.some(n => n.type === 'Deployment'));
  assert.ok(view('deployed').gap);
  assert.equal(view('deployed').path, undefined);
});
