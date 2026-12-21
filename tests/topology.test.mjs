import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {planTopology} from '../lib/topology.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => JSON.parse(readFileSync(join(root, path), 'utf8'));
const registry = {core: read('core/ontology.json')};
for (const id of readdirSync(join(root, 'templates'))) registry[id] = read('templates/' + id + '/ontology.json');
const example = 'examples/change-trace.topology.json';
const fixture = () => read(example);

test('each question projects only its own domains, vocabulary and fan-out risks', () => {
  const brief = fixture();
  const {diagnostics, plan} = planTopology(brief, registry);
  assert.deepEqual(diagnostics, []);
  const [count, coverage, assignment, deployment] = plan.views;
  assert.equal(count.topology, 'bounded');
  assert.equal(count.template, 'software-system');
  assert.deepEqual(Object.keys(count.glossary), ['Commit']);
  assert.deepEqual(count.steps, []);
  assert.equal(coverage.topology, 'bridged');
  assert.equal(coverage.template, 'cross-domain');
  assert.deepEqual(Object.keys(coverage.glossary), ['Commit', 'Ticket']);
  assert.equal(coverage.glossary.Ticket.source, brief.concepts.Ticket.source);
  assert.equal(coverage.glossary.Ticket.meaning, registry['knowledge-evidence'].entityTypes.Ticket.description);
  assert.equal(coverage.steps[0].cardinality, 'many-to-many');
  assert.equal(coverage.steps[0].meaning, registry['cross-domain'].relationTypes.implementsTicket.description);
  assert.deepEqual(assignment.domains, ['Engineering', 'Planning', 'Delivery']);
  assert.deepEqual(assignment.steps.map(s => s.bridge), [true, true, false]);
  assert.deepEqual(assignment.steps.map(s => s.fanOut), [true, true, false]);
  assert.deepEqual(deployment, {...brief.views[3], status: 'deferred'});
  assert.deepEqual(brief, fixture());
});

test('independent views do not inherit cross-domain joins from the available catalog', () => {
  const brief = fixture();
  brief.views = [brief.views[0], {
    id: 'tasks', owner: 'Delivery', question: 'How many tasks?', root: 'Task',
    path: [], grain: 'Task', rule: 'Count distinct task IDs'
  }];
  const {plan} = planTopology(brief, registry);
  assert.deepEqual(plan.views.map(v => v.template), ['software-system', 'workflow-process']);
  assert.ok(plan.views.every(v => v.topology === 'bounded' && v.steps.length === 0));
});

test('a plan may contain only deferred questions with no fabricated terms', () => {
  const brief = fixture();
  const {plan} = planTopology({...brief, views: [brief.views[3]], concepts: {}, links: {}}, registry);
  assert.deepEqual(plan.views, [{...brief.views[3], status: 'deferred'}]);
});

test('a subtype can follow the declared relation of a parent concept', () => {
  const brief = fixture();
  brief.concepts = {Decision: brief.concepts.Ticket, Message: brief.concepts.Ticket};
  brief.links = {statedIn: {from: 'Decision', to: 'Message', basis: 'Exact decision statement'}};
  brief.views = [{...brief.views[0], root: 'Decision', path: ['statedIn']}];
  const {plan} = planTopology(brief, registry);
  assert.equal(plan.views[0].template, 'knowledge-evidence');
});

test('unrelated templates with the same names require an explicit selection', () => {
  const brief = fixture();
  brief.views = [brief.views[0]];
  const other = {...registry['software-system'], metadata: {id: 'other', version: '1.0.0'}};
  const choices = {other, ...registry};
  const result = planTopology(brief, choices);
  assert.equal(result.diagnostics[0].code, 'ambiguous-template');
  assert.equal(result.plan, undefined);
  brief.views[0].template = 'other';
  assert.equal(planTopology(brief, choices).plan.views[0].template, 'other');
});

test('explicit template choices cannot bind one source key to two different concepts', () => {
  const brief = fixture();
  const other = structuredClone(registry['software-system']);
  other.metadata.id = 'other';
  other.entityTypes.Commit.description = 'Promise of payment';
  brief.views[0].template = 'other';
  const result = planTopology(brief, {...registry, other});
  assert.ok(result.diagnostics.some(d => d.code === 'conflicting-definition' && d.message.includes('Commit')));
  assert.equal(result.plan, undefined);
});

test('selected bridges must have one consistent, documented meaning', () => {
  const brief = fixture();
  const other = structuredClone(registry['cross-domain']);
  other.metadata.id = 'other';
  brief.views[1].template = 'other';
  brief.views[2].template = 'cross-domain';
  other.relationTypes.implementsTicket.description = 'Mentions a ticket';
  const result = planTopology(brief, {...registry, other});
  assert.ok(result.diagnostics.some(d => d.code === 'conflicting-definition' && d.message.includes('implementsTicket')));
  delete other.relationTypes.implementsTicket.description;
  assert.ok(planTopology(brief, {...registry, other}).diagnostics.some(d => d.code === 'missing-meaning'));
});

test('absent or empty cardinality has the same conservative default as the graph engine', () => {
  const local = structuredClone(registry);
  for (const value of [undefined, '', false]) {
    local['cross-domain'].relationTypes.implementsTicket.cardinality = value;
    const step = planTopology(fixture(), local).plan.views[1].steps[0];
    assert.equal(step.cardinality, 'many-to-many');
    assert.equal(step.fanOut, true);
  }
});

for (const [label, code, mutate] of [
  ['foreign format', 'topology-version', b => b.apiVersion = 'oes.graph/v1'],
  ['no views', 'missing-views', b => b.views = []],
  ['null view', 'invalid-object', b => b.views[0] = null],
  ['duplicate IDs', 'duplicate-view', b => b.views.push(b.views[0])],
  ['missing owner', 'required-text', b => delete b.views[0].owner],
  ['missing grain', 'required-text', b => delete b.views[1].grain],
  ['missing key', 'required-text', b => b.concepts.Task.key = ' '],
  ['missing basis', 'required-text', b => delete b.links.tracksTask.basis],
  ['missing mapping', 'missing-concept', b => delete b.concepts.Ticket],
  ['unmapped relation', 'missing-link', b => delete b.links.implementsTicket],
  ['property inherited from Object', 'missing-link', b => b.views[1].path = ['constructor']],
  ['non-array path', 'invalid-path', b => b.views[0].path = 'implementsTicket'],
  ['skipped bridge', 'broken-path', b => b.views[2].path.splice(1, 1)],
  ['wrong target', 'invalid-endpoints', b => b.links.implementsTicket.to = 'Task'],
  ['reversed relation', 'invalid-endpoints', b => {
    b.views[1].root = 'Ticket';
    Object.assign(b.links.implementsTicket, {from: 'Ticket', to: 'Commit'});
  }],
  ['incompatible template', 'template-coverage', b => b.views[1].template = 'workflow-process'],
  ['invented relation', 'template-coverage', b => {
    b.links.mentions = b.links.implementsTicket;
    b.views[1].path = ['mentions'];
  }],
  ['a path on a deferred view', 'unexpected-field', b => b.views[3].path = []]
]) {
  test('rejects ' + label + ' without a partial plan', () => {
    const brief = fixture();
    mutate(brief);
    const {diagnostics, plan} = planTopology(brief, registry);
    assert.equal(plan, undefined);
    assert.ok(diagnostics.some(d => d.code === code && d.severity === 'error'), JSON.stringify(diagnostics));
  });
}

test('plan-topology CLI separates a design, validation failures and invocation errors', t => {
  const cli = (...args) => spawnSync(process.execPath, ['bin/oes.mjs', 'plan-topology', ...args], {cwd: root, encoding: 'utf8'});
  const ok = cli(example, '--json');
  assert.equal(ok.status, 0, ok.stdout);
  assert.deepEqual(JSON.parse(ok.stdout).plan, planTopology(fixture(), registry).plan);
  assert.match(cli(example).stdout, /Deferred .*deployment/);
  const dir = mkdtempSync(join(tmpdir(), 'oes-plan-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const path = join(dir, 'brief.json');
  writeFileSync(path, '{}');
  const bad = cli(path, '--json');
  assert.equal(bad.status, 1);
  assert.equal(JSON.parse(bad.stdout).passed, false);
  assert.equal(JSON.parse(bad.stdout).plan, undefined);
  assert.equal(cli('--json').status, 2);
  assert.equal(cli(example, '--with-evidence').status, 2);
});
