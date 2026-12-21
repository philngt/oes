// Simulate one missing source at a time against an already validated recommendation.
import {recommendTopology} from './recommend.mjs';

const MAX_SCENARIOS = 20;

export function analyzeResilience(needs, inventory, recommendation) {
  const dependencies = new Map(recommendation.topology.sources.map(s => [s.id, new Set(s.views)]));
  const ids = [...dependencies.keys()].sort();
  const scenarios = ids.slice(0, MAX_SCENARIOS).map(unavailable => {
    const affected = needs.needs.filter(need => dependencies.get(unavailable).has(need.id));
    const sources = inventory.sources.map(s => s.id === unavailable ? {...s, available: false, rows: []} : s);
    const result = recommendTopology({...needs, needs: affected}, {...inventory, sources});
    if (result.diagnostics.length) throw new Error('Invalid source outage simulation');
    const views = result.recommendation.views.map(({id, status, sources}) =>
      status === 'recommended' ? {id, status, sources} : {id, status});
    return {unavailable, views};
  });
  return {scenarios, skipped: ids.slice(MAX_SCENARIOS)};
}
