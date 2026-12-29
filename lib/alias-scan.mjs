// Match whole graphemes so normalization never shifts or splits a source span.
// Lowercase is locale independent. We do not transliterate or fold accents.
const graphemes = new Intl.Segmenter('und', {granularity: 'grapheme'});
const key = segment => segment.normalize('NFC').toLowerCase();
const branch = () => ({next: new Map(), forms: []});
const word = /^(?:\p{Script=Latin}|\p{N}|\p{Pc})/u;

// Return literal candidates only. Japanese text can match inside a longer
// word, and distinct original spellings may point at the same source span.
export function compileAliases(forms) {
  if (typeof forms === 'string' || typeof forms?.[Symbol.iterator] !== 'function') {
    throw new TypeError('Expected an iterable of alias strings');
  }
  const root = branch();
  for (const form of new Set(forms)) {
    if (typeof form !== 'string' || !form.length) throw new TypeError('Expected a nonempty alias string');
    let node = root;
    for (const {segment} of graphemes.segment(form)) {
      const part = key(segment);
      if (!node.next.has(part)) node.next.set(part, branch());
      node = node.next.get(part);
    }
    node.forms.push(form);
  }
  return text => {
    if (typeof text !== 'string') throw new TypeError('Expected source text');
    if (!root.next.size) return [];

    const parts = Array.from(graphemes.segment(text), ({index, segment}) => ({index, key: key(segment)}));
    const insideWord = i => i > 0 && i < parts.length && word.test(parts[i - 1].key) && word.test(parts[i].key);
    const hits = [];
    for (let i = 0; i < parts.length; i++) {
      if (insideWord(i)) continue;
      const begin = parts[i].index;
      let node = root;
      for (let j = i; j < parts.length; j++) {
        node = node.next.get(parts[j].key);
        if (!node) break;
        if (!node.forms.length || insideWord(j + 1)) continue;
        const end = parts[j + 1]?.index ?? text.length;
        const surface = text.slice(begin, end);
        for (const form of node.forms) hits.push({begin, end, surface, form});
      }
    }
    return hits.sort((a, b) => a.begin - b.begin || b.end - a.end || (a.form < b.form ? -1 : a.form > b.form ? 1 : 0));
  };
}

export function scanAliases(text, forms) {
  return compileAliases(forms)(text);
}
