// A read-only projection over a structurally checked, authorized snapshot.
// The CLI also requires the local evidence gate before invoking this module.
import {createHash} from 'node:crypto';
import {canonicalJSON} from './engine.mjs';
import {compileAliases} from './alias-scan.mjs';
import {spanKeys} from './mention-anchors.mjs';
import {neighborhood} from './neighborhood.mjs';

const digest = value => createHash('sha256').update(canonicalJSON(value)).digest('hex');
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const byId = (a, b) => order(a.id, b.id);
const text = s => typeof s === 'string' && !!s.trim();
const error = (code, path, message) => ({diagnostics: [{severity: 'error', code, path, message}]});
const options = new Set(['sourceId', 'version', 'throughLine', 'root', 'depth', 'reviews']);

function group(map, key) {
  if (!map.has(key)) map.set(key, []);
  return map.get(key);
}

// Cache literal positions only, never identities, decisions or output rows.
// Replacing the map on every view drops entries outside the new reading scope.
export function createMentionView() {
  let previous = new Map();
  return (graph, query) => {
    const next = new Map();
    const result = project(graph, query, previous, next);
    previous = result.view ? next : new Map();
    return result;
  };
}

function project(graph, query, previous, next) {
  if (!query || !text(query.sourceId) || !text(query.version) || !text(query.root) ||
      !Number.isSafeInteger(query.throughLine) || query.throughLine < 0 ||
      ![1, 2].includes(query.depth === undefined ? 1 : query.depth) ||
      Object.keys(query).some(k => !options.has(k)) ||
      (query.reviews !== undefined && !Array.isArray(query.reviews))) {
    return error('mention-query', 'query', 'Expected sourceId, version, root, throughLine and optional depth (1 or 2) and reviews');
  }
  const {sourceId, version, throughLine, root, depth = 1, reviews = []} = query;
  const nodes = new Map(graph.nodes.map(n => [n.id, n]));
  const source = nodes.get(sourceId);
  if (source?.type !== 'Source' || source.properties.version !== version || !/^[a-f\d]{64}$/i.test(source.properties.sha256)) {
    return error('mention-source', 'query', 'Expected a hashed source with the requested revision');
  }
  const scope = {sourceId, version, sha256: source.properties.sha256};
  const evidence = new Map();
  let hasSourceEvidence = false;
  for (const node of graph.nodes) {
    if (node.type !== 'Evidence' || node.properties.sourceId !== sourceId) continue;
    hasSourceEvidence = true;
    const {locator, excerpt} = node.properties;
    const last = Number(locator.split('-').at(-1).slice(1));
    if (last <= throughLine) evidence.set(node.id, {id: node.id, locator, excerpt});
  }
  if (!hasSourceEvidence) return error('mention-source', 'query', 'No evidence covers this source revision');
  const links = new Map();
  const locations = [];
  for (const edge of graph.edges) {
    if (edge.type === 'locatedIn' && evidence.has(edge.to)) locations.push(edge);
    if (edge.type === 'refersTo' && edge.evidenceIds.every(id => evidence.has(id))) {
      group(links, edge.from).push({
        id: edge.id, target: edge.to, method: edge.properties.method,
        assertionStatus: edge.assertionStatus, evidenceIds: [...new Set(edge.evidenceIds)].sort()
      });
    }
  }

  const spanKey = spanKeys();
  const index = new Map(), forms = new Map(), pending = new Map(), occupied = new Set();
  for (const location of locations.sort(byId)) {
    const {from: mentionId, to: evidenceId} = location;
    const {surface, begin, end, kind} = nodes.get(mentionId).properties;
    const occurrence = {mentionId, evidenceId, begin, end, surface, kind};
    const assertions = (links.get(mentionId) ?? []).sort(byId);
    if (assertions.length) occupied.add(spanKey(evidence.get(evidenceId), begin, end));
    const targets = new Set(assertions.map(a => a.target));
    const direct = assertions.some(a => ['asserted', 'verified'].includes(a.assertionStatus));
    if (targets.size !== 1 || !direct) {
      const premises = assertions.map(a => [a, nodes.get(a.target).type, a.evidenceIds.map(id => evidence.get(id).locator)]);
      const key = digest([scope, evidence.get(evidenceId).locator, occurrence, premises]);
      pending.set(key, {key, ...occurrence, assertions});
      continue;
    }
    const target = assertions[0].target;
    group(index, target).push({...occurrence, assertions});
    if (kind === 'name' || kind === 'alias') {
      if (!forms.has(surface)) forms.set(surface, new Map());
      // Each spelling needs one witness per target. All citations stay in backlinks.
      forms.get(surface).set(target, mentionId);
    }
  }

  // Personal decisions are reversible and do not change the evidence graph,
  // grant access to an identity, expand the frontier or teach the matcher.
  const decisions = [];
  for (const review of reviews) {
    const row = pending.get(review?.key);
    if (!row || Object.keys(review).some(k => k !== 'key' && k !== 'edgeId') ||
        !(review.edgeId === null || row.assertions.some(a => a.id === review.edgeId))) {
      return error('mention-review', 'query.reviews', 'Unknown, duplicate, stale or out-of-scope choice');
    }
    pending.delete(review.key);
    occupied.add(spanKey(evidence.get(row.evidenceId), row.begin, row.end));
    decisions.push({...row, edgeId: review.edgeId});
  }

  const vocabulary = [...forms.keys()].sort();
  const formKey = digest([sourceId, version, vocabulary]);
  const suggestions = [];
  let scan, rescanned = 0;
  for (const {id, excerpt} of [...evidence.values()].sort(byId)) {
    const stamp = digest([formKey, excerpt]);
    let entry = previous.get(id);
    if (entry?.stamp !== stamp) {
      scan ??= compileAliases(vocabulary);
      entry = {stamp, matches: scan(excerpt)};
      rescanned++;
    }
    next.set(id, entry);
    // Keep alternate spellings together, without repeating every backlink.
    const hits = new Map();
    for (const {begin, end, surface, form} of entry.matches) {
      const span = spanKey(evidence.get(id), begin, end);
      if (occupied.has(span)) continue;
      if (!hits.has(span)) hits.set(span, {begin, end, surface, candidates: new Map()});
      const hit = hits.get(span);
      for (const [target, mentionId] of forms.get(form)) group(hit.candidates, target).push(mentionId);
    }
    for (const [span, {begin, end, surface, candidates}] of hits) {
      occupied.add(span);
      const alternatives = [...candidates.keys()].sort().map(target =>
        ({target, seedMentions: [...new Set(candidates.get(target))].sort()}));
      suggestions.push({evidenceId: id, begin, end, surface, assertionStatus: 'hypothesis', alternatives});
    }
  }
  const backlinks = [...index.keys()].sort().map(target => ({target, occurrences: index.get(target)}));
  return {diagnostics: [], view: {
    scope: {...scope, throughLine}, root: index.has(root) ? root : null, depth, evidence: [...evidence.values()].sort(byId),
    backlinks, pending: [...pending.values()], decisions, suggestions, rescanned,
    neighborhood: neighborhood(graph.edges, evidence, new Set(index.keys()), root, depth)
  }};
}
