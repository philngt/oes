// Additional integrity rules for the opt-in mentions template.
// Run only after the ordinary graph, endpoint and cardinality checks pass.
const segmenter = new Intl.Segmenter('und', {granularity: 'grapheme'});
// L2 and L1-L2 can contain the same occurrence. Count physical text once.
export function spanKeys() {
  const offsets = new WeakMap();
  return (evidence, begin, end) => {
    const {locator, excerpt} = evidence;
    if (!offsets.has(evidence)) {
      const starts = [0];
      for (const m of excerpt.matchAll(/\r\n?|\n/g)) starts.push(m.index + m[0].length);
      offsets.set(evidence, starts);
    }
    const starts = offsets.get(evidence);
    let low = 0, high = starts.length;
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2);
      if (starts[mid] <= begin) low = mid;
      else high = mid;
    }
    const line = Number(locator.split('-')[0].slice(1)) + low;
    const length = excerpt.slice(begin, end).replace(/\r\n?/g, '\n').length;
    return JSON.stringify([line, begin - starts[low], length]);
  };
}

export function validateMentionAnchors(graph) {
  const issues = [];
  const error = (code, path, message) => issues.push({severity: 'error', code, path, message});
  const nodes = new Map(graph.nodes.map(n => [n.id, n]));
  const anchors = new Map(graph.edges.filter(e => e.type === 'locatedIn').map(e => [e.from, e.to]));
  const occurrences = new Set(), spanKey = spanKeys(), segments = new Map();
  for (const edge of graph.edges) {
    if (edge.type !== 'locatedIn' && edge.type !== 'refersTo') continue;
    const anchor = anchors.get(edge.from);
    const {sourceId, excerpt} = nodes.get(anchor).properties;
    if (!edge.evidenceIds?.includes(anchor) ||
        edge.evidenceIds.some(id => nodes.get(id).properties.sourceId !== sourceId)) {
      error('mention-citation', edge.id, 'Cite the anchor and only evidence from that source');
    }
    if (edge.type === 'refersTo') {
      if (!edge.assertionStatus) error('mention-status', edge.id, 'Declare the identity assertion status explicitly');
      if (anchors.has(edge.to) || ['Source', 'Evidence'].includes(nodes.get(edge.to).type)) {
        error('mention-target', edge.id, 'Link to a domain entity, not a citation or occurrence');
      }
      continue;
    }
    if (edge.assertionStatus !== 'asserted' || edge.evidenceIds?.length !== 1) {
      error('mention-location', edge.id, 'Assert the exact anchor with a single citation');
    }
    const {begin, end, surface} = nodes.get(edge.from).properties;
    if (typeof excerpt === 'string' && !segments.has(anchor)) segments.set(anchor, segmenter.segment(excerpt));
    const boundary = i => i === excerpt.length || segments.get(anchor).containing(i)?.index === i;
    if (!surface.trim() || typeof excerpt !== 'string' || begin < 0 || end <= begin ||
        end > excerpt.length || excerpt.slice(begin, end) !== surface || !boundary(begin) || !boundary(end)) {
      error('mention-span', edge.from, 'Expected an exact nonblank UTF-16 slice on grapheme boundaries');
      continue;
    }
    const key = JSON.stringify([sourceId, spanKey(nodes.get(anchor).properties, begin, end)]);
    if (occurrences.has(key)) error('mention-duplicate', edge.from, 'Use one Mention with multiple refersTo edges at this location');
    occurrences.add(key);
  }
  return issues;
}
