const metadata = new Set([
  'locatedIn', 'refersTo', 'supportedBy', 'documentedIn', 'derivedFrom', 'contradicts', 'supersedes'
]);
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;

// The caller supplies the visible identities and evidence for one source revision.
// Walk both ways, but keep the direction and provenance of each original assertion.
export function neighborhood(edges, evidence, identities, root, depth) {
  if (depth !== 1 && depth !== 2) throw new RangeError('Expected depth 1 or 2');
  if (!identities.has(root)) return [];
  const visible = edges.filter(({from, to, type, assertionStatus = 'asserted', evidenceIds}) =>
    !metadata.has(type) && identities.has(from) && identities.has(to) &&
    (assertionStatus === 'asserted' || assertionStatus === 'verified') &&
    Array.isArray(evidenceIds) && evidenceIds.length && evidenceIds.every(id => evidence.has(id))
  );

  const neighbors = new Set();
  if (depth === 2) {
    for (const {from, to} of visible) {
      if (from === root) neighbors.add(to);
      if (to === root) neighbors.add(from);
    }
  }

  const groups = new Map();
  for (const {from, type, to, id, assertionStatus = 'asserted', evidenceIds} of visible) {
    const direct = from === root || to === root;
    if (!direct && !neighbors.has(from) && !neighbors.has(to)) continue;
    const key = JSON.stringify([from, type, to]);
    if (!groups.has(key)) groups.set(key, {from, type, to, hop: direct ? 1 : 2, assertions: []});
    // Group for display only. The IDs retain each assertion's own qualifiers.
    groups.get(key).assertions.push({edgeId: id, assertionStatus, evidenceIds: [...new Set(evidenceIds)].sort()});
  }
  for (const {assertions} of groups.values()) assertions.sort((a, b) => compare(a.edgeId, b.edgeId));
  return [...groups.values()].sort((a, b) =>
    a.hop - b.hop || compare(a.from, b.from) || compare(a.type, b.type) || compare(a.to, b.to));
}
