import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = ['examples/shop.needs.json', 'examples/shop.inventory.json'];
function run(...flags) {
  return spawnSync(process.execPath, ['bin/oes.mjs', 'recommend-topology', ...flags], {cwd: root, encoding: 'utf8'});
}

test('recommend-topology emits only the needed connections, with evidence for the recommendation', () => {
  const cmd = run(...args, '--json');
  assert.equal(cmd.status, 0, cmd.stdout);
  const {passed, recommendation} = JSON.parse(cmd.stdout);
  assert.equal(passed, true);
  const {topology, views, references} = recommendation;
  assert.deepEqual(topology.links, [{
    from: 'refunds', to: 'orders', columns: ['tenant_id', 'order_id'],
    targetKey: ['tenant_id', 'order_id'], views: ['retained-by-order']
  }]);
  assert.deepEqual(topology.sources.find(s => s.id === 'lines').views, ['units-by-sku']);
  assert.equal(views[2].status, 'deferred');
  const refundRoute = views[0].routes.find(r => r.source === 'refunds');
  assert.equal(references[refundRoute.steps[0].reference].matchedParents, 1);
  const text = run(...args);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /2 rows match 1\/2 parent keys/);
  assert.match(text.stdout, /refunds-by-sku · deferred/);
});

test('the CLI distinguishes invalid inputs from incomplete but valid needs', () => {
  const malformed = run(...args.slice().reverse(), '--json');
  assert.equal(malformed.status, 1);
  const report = JSON.parse(malformed.stdout);
  assert.equal(report.passed, false);
  assert.equal(report.recommendation, undefined);
  assert.equal(run(args[0]).status, 2);
  assert.equal(run(...args, '--with-evidence').status, 2);
});
