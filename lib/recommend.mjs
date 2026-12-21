// Candidate selection from an elicited need and an authorized, local sample.
// No row leaves the profiler. Physical keys are evidence for a proposal only.
import {profileInventory, profileReference} from './inventory.mjs';

const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const text = x => typeof x === 'string' && x.length > 0 && x.trim() === x;
const uses = ['lookup', 'list', 'count', 'sum'];

function checkNeeds(input) {
  const diagnostics = [];
  const fail = (path, message) => diagnostics.push({severity: 'error', code: 'invalid-needs', path, message});
  function check(value, path, mandatory, optional, other) {
    if (!record(value)) {
      fail(path, 'Expected an object');
      return false;
    }
    for (const name of [...mandatory, ...optional]) {
      if ((mandatory.includes(name) || Object.hasOwn(value, name)) && !text(value[name])) {
        fail(path + '.' + name, 'Supply nonempty text or omit unknown optional fields');
      }
    }
    for (const name of Object.keys(value)) {
      if (![...mandatory, ...optional, ...other].includes(name)) fail(path + '.' + name, 'Unexpected field');
    }
    return true;
  }
  if (!check(input, '$', [], ['decision'], ['apiVersion', 'needs'])) return diagnostics;
  if (input.apiVersion !== 'oes.needs/v1') fail('$.apiVersion', 'Expected oes.needs/v1');
  if (!Array.isArray(input.needs) || !input.needs.length) {
    fail('$.needs', 'Provide at least one usage question');
    return diagnostics;
  }
  const ids = new Set();
  for (const [i, need] of input.needs.entries()) {
    const path = '$.needs[' + i + ']';
    if (!check(need, path, ['id', 'question'], ['owner', 'subject', 'rule'], ['requires'])) continue;
    if (ids.has(need.id)) fail(path + '.id', 'Duplicate need ID');
    ids.add(need.id);
    if (need.requires !== undefined && (!record(need.requires) ||
        Object.entries(need.requires).some(([term, use]) => !text(term) || !uses.includes(use)))) {
      fail(path + '.requires', 'Map terms to lookup, list, count or sum');
    }
  }
  return diagnostics;
}

function concern(profile) {
  if (!profile.available) return 'Source unavailable for this purpose';
  if (!profile.rowCount) return 'No sample to inspect';
  if (profile.missingKeys || profile.duplicateKeys) return 'Missing or duplicate identity keys';
}

// Follow a declared FK in either direction for planning. Preserve which side
// holds the key. This never materializes a new or inverse ontology assertion.
function adjacency({profiles, references}) {
  const edges = new Map(Object.keys(profiles).map(id => [id, []]));
  for (const [reference, ref] of references.entries()) {
    for (const direction of ['parent', 'children']) {
      const [from, to] = direction === 'parent' ? [ref.from, ref.to] : [ref.to, ref.from];
      const bridge = profiles[from].domain !== profiles[to].domain;
      const step = {from, to, direction, reference, columns: ref.columns, bridge};
      const problem = concern(profiles[to]) || (ref.missing || ref.unmatched ? 'Incomplete or unmatched reference keys' : null);
      edges.get(from).push({step, problem});
    }
  }
  return edges;
}

const attributionGap = 'A shared parent cannot allocate records between its children';

function unsuitable(use, field, steps) {
  if (field.missing) return 'Missing field values require an explicit treatment';
  if (use === 'sum' && field.numeric !== field.present) return 'Summation requires numeric values';
  const parent = steps.findIndex(step => step.direction === 'parent');
  const children = steps.some(step => step.direction === 'children');
  if (parent !== -1 && steps.slice(parent + 1).some(step => step.direction === 'children')) {
    return attributionGap;
  }
  if (use === 'lookup' && children) return 'A single value was requested but multiple rows may match';
  if ((use === 'sum' || use === 'count') && parent !== -1) return 'A parent measure could be repeated across child records';
}

function candidate(root, routes, profiles) {
  const unique = new Map();
  for (const route of routes) {
    for (const step of route.steps) unique.set(JSON.stringify(step), step);
  }
  const steps = [...unique.values()];
  const sources = [...new Set([root, ...steps.map(s => s.to)])];
  const domains = [...new Set(sources.map(id => profiles[id].domain))];
  const expansions = steps.filter(s => s.direction === 'children').length;
  const bridges = steps.filter(s => s.bridge).length;
  const cost = {expansions, bridges, steps: steps.length};
  return {root, sources, domains, topology: domains.length === 1 ? 'bounded' : 'bridged', routes, cost};
}

function compare(a, b) {
  return a.cost.expansions - b.cost.expansions || a.cost.bridges - b.cost.bridges || a.cost.steps - b.cost.steps;
}

const LIMIT = 512;
function explore(root, requirements, profiles, edges, result, providers) {
  const {rejected, candidates} = result;
  const issue = concern(profiles[root]);
  if (issue) {
    rejected.push({root, reason: issue});
    return;
  }
  const choices = new Map(requirements.map(([term]) => [term, []]));
  const queue = [{id: root, steps: []}];
  for (const {id, steps} of queue) {
    for (const [term, use] of requirements) {
      if (!Object.hasOwn(profiles[id].fields, term)) continue;
      const field = profiles[id].fields[term];
      const reason = unsuitable(use, field, steps);
      if (reason) rejected.push({root, term, source: id, steps, reason});
      else choices.get(term).push({term, use, source: id, column: field.column, steps});
    }
    if (providers.every(source => source.id === root)) continue;
    for (const {step, problem} of edges.get(id)) {
      if (step.to === root || steps.some(s => s.to === step.to)) continue;
      if (problem) {
        rejected.push({root, step, reason: problem});
        continue;
      }
      if (queue.length >= LIMIT) {
        result.truncated = true;
        return;
      }
      queue.push({id: step.to, steps: [...steps, step]});
    }
  }
  for (const [term, routes] of choices) {
    if (!routes.length && !rejected.some(reason => reason.root === root && reason.term === term)) {
      rejected.push({root, term, reason: 'No usable route for this term'});
    }
  }
  if ([...choices.values()].some(routes => !routes.length)) return;

  // Compare whole designs. Two terms can share a path and pay for it once.
  let combinations = [[]];
  for (const routes of choices.values()) {
    if (combinations.length * routes.length + candidates.length > LIMIT) {
      result.truncated = true;
      return;
    }
    combinations = combinations.flatMap(previous => routes.map(route => [...previous, route]));
  }
  for (const routes of combinations) candidates.push(candidate(root, routes, profiles));
}

function reviewLeads(roots, sources, profiles, requirements) {
  const leads = [];
  const targets = sources.filter(s => !concern(profiles[s.id]) &&
    requirements.some(([term]) => Object.hasOwn(s.fields, term)));
  for (const root of roots) {
    if (concern(profiles[root.id])) continue;
    for (const target of targets) {
      if (root === target) continue;
      for (const [child, parent] of [[target, root], [root, target]]) {
        if (child.references?.some(ref => ref.to === parent.id)) continue;
        const overlap = profileReference(child, parent, parent.key);
        if (overlap.matched) leads.push(overlap);
      }
    }
  }
  return leads;
}

function recommend(need, input, sources, {profiles}, edges) {
  const questions = [];
  const requirements = Object.entries(need.requires ?? {});
  const providers = sources.filter(s => requirements.some(([term]) => Object.hasOwn(s.fields, term)));
  const available = (requirements.length ? providers : sources).filter(s => !concern(profiles[s.id]));
  const subjects = [...new Set(available.map(s => s.concept))];
  if (!input.decision) questions.push('What decision would change based on this answer?');
  if (!need.owner) questions.push('Who will act on the result?');
  if (!need.subject) questions.push('What should one result represent?' +
    (subjects.length ? ' Available examples include ' + subjects.slice(0, 5).join(', ') + '.' : ''));
  if (!requirements.length) questions.push('Which values should appear, and should each be listed, counted, summed or looked up?');
  if (!need.rule) questions.push('Which records and time window should count? Give an example that should be excluded.');
  if (questions.length) return {...need, status: 'clarify', questions};

  const roots = sources.filter(s => s.concept === need.subject);
  const result = {rejected: [], candidates: []};
  for (const root of roots) {
    explore(root.id, requirements, profiles, edges, result, providers);
    if (result.truncated) return {...need, status: 'clarify', questions: ['Too many possible paths. Which sources are authoritative for this decision?']};
  }
  const {rejected, candidates} = result;
  if (!candidates.length) {
    const leads = reviewLeads(roots, sources, profiles, requirements);
    if (!roots.length) questions.push('Which source represents one ' + need.subject + '?');
    if (rejected.some(r => r.reason === attributionGap)) {
      questions.push('Is there a direct record or an approved allocation rule at ' + need.subject + ' grain?');
    }
    if (leads.length) questions.push('Do the overlapping keys have the same identity scope? Confirm with the source owner before connecting them.');
    if (!questions.length) {
      const missing = [...new Set(rejected.map(r => r.term).filter(Boolean))];
      const target = missing.length ? missing.join(', ') : need.subject;
      questions.push('Which authorized source can supply ' + target + ' with complete and unique identities?');
    }
    return {...need, status: 'deferred', questions, rejected, leads};
  }
  candidates.sort(compare);
  const [best, ...others] = candidates;
  if (others.length && compare(best, others[0]) === 0) {
    const tied = candidates.filter(c => !compare(best, c));
    const names = [...new Set(tied.flatMap(c => c.sources))];
    return {...need, status: 'clarify', questions: ['Which source or relationship has authority for this use? The leading paths tie across ' + names.join(', ') + '.'],
      alternatives: candidates, rejected};
  }
  const safeguards = [];
  for (const route of best.routes) {
    if (!route.steps.some(s => s.direction === 'children')) continue;
    const action = route.use === 'list' ? 'Collect' : 'Aggregate';
    safeguards.push(action + ' ' + route.term + ' separately per ' + need.subject + ' before joining. Preserve roots with no match.');
  }
  const alternatives = others.map(option => {
    const disadvantage = Object.keys(best.cost).find(key => best.cost[key] < option.cost[key]);
    return {...option, reason: 'More ' + disadvantage + ' than the recommended design'};
  });
  return {...need, status: 'recommended', ...best, safeguards, alternatives, rejected};
}

// Retain only connections needed by recommended views. A table can participate
// in several views without every declared foreign key becoming part of the design.
function scope(views, profiles, references) {
  const selected = views.filter(v => v.status === 'recommended');
  const sources = new Map(), links = new Map();
  for (const view of selected) {
    for (const id of view.sources) {
      const {concept, domain, key} = profiles[id];
      if (!sources.has(id)) sources.set(id, {id, concept, domain, key, views: []});
      sources.get(id).views.push(view.id);
    }
    const used = new Set(view.routes.flatMap(route => route.steps.map(step => step.reference)));
    for (const reference of used) {
      const {from, to, columns} = references[reference];
      if (!links.has(reference)) links.set(reference, {from, to, columns, targetKey: profiles[to].key, views: []});
      links.get(reference).views.push(view.id);
    }
  }
  return {sources: [...sources.values()], links: [...links.values()]};
}

export function recommendTopology(input, inventory) {
  const facts = profileInventory(inventory);
  const diagnostics = [...checkNeeds(input), ...facts.diagnostics];
  if (diagnostics.length) return {diagnostics};
  const edges = adjacency(facts);
  const views = input.needs.map(need => recommend(need, input, inventory.sources, facts, edges));
  const {profiles, references} = facts;
  const topology = scope(views, profiles, references);
  return {diagnostics, recommendation: {decision: input.decision, topology, profiles, references, views}};
}
