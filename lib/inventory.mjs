// Profile local samples only. Keep record values and the key indexes private.
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.length > 0 && value === value.trim();
const columns = list => Array.isArray(list) && list.length > 0 && list.every(text) && new Set(list).size === list.length;
const present = value => value != null && !(typeof value === 'string' && !value.trim());

function validate(inventory) {
  const diagnostics = [];
  const fail = (code, path, message) => diagnostics.push({severity: 'error', code, path, message});
  function record(value, path, required, other) {
    if (!object(value)) {
      fail('invalid-object', path, 'Expected an object');
      return false;
    }
    for (const name of required) {
      if (!text(value[name])) fail('required-text', path + '.' + name, 'Expected a nonempty string without surrounding whitespace');
    }
    for (const name of Object.keys(value)) {
      if (!required.includes(name) && !other.includes(name)) fail('unexpected-field', path + '.' + name, 'Unexpected field');
    }
    return true;
  }

  if (!record(inventory, '$', [], ['apiVersion', 'sources'])) return diagnostics;
  if (inventory.apiVersion !== 'oes.inventory/v1') fail('inventory-version', '$.apiVersion', 'Expected oes.inventory/v1');
  if (!Array.isArray(inventory.sources)) {
    fail('invalid-sources', '$.sources', 'Expected an array of sources');
    return diagnostics;
  }
  const sources = new Map();
  for (const [i, src] of inventory.sources.entries()) {
    const at = '$.sources[' + i + ']';
    if (!record(src, at, ['id', 'concept', 'domain', 'source'], ['key', 'fields', 'rows', 'references', 'available'])) continue;
    if (sources.has(src.id)) fail('duplicate-source', at + '.id', 'Source IDs must be unique');
    sources.set(src.id, src);
    if (!columns(src.key)) fail('invalid-key', at + '.key', 'Expected an ordered list of distinct column names');
    if (!object(src.fields) || Object.entries(src.fields).some(([term, column]) => !text(term) || !text(column))) {
      fail('invalid-fields', at + '.fields', 'Expected a mapping of terms to column names');
    }
    if (src.available !== undefined && typeof src.available !== 'boolean') fail('invalid-access', at + '.available', 'Expected a boolean');
    if (!Array.isArray(src.rows)) fail('invalid-rows', at + '.rows', 'Expected an array of rows');
    else if (src.available === false) {
      if (src.rows.length) fail('restricted-rows', at + '.rows', 'Unavailable sources must supply an empty array');
    } else if (!src.rows.every(object)) fail('invalid-row', at + '.rows', 'Every sample row must be an object');
    if (src.references !== undefined && !Array.isArray(src.references)) fail('invalid-references', at + '.references', 'Expected an array');
  }
  if (diagnostics.length) return diagnostics;

  for (const [i, src] of inventory.sources.entries()) {
    const seen = new Set();
    for (const [j, ref] of (src.references ?? []).entries()) {
      const at = '$.sources[' + i + '].references[' + j + ']';
      if (!record(ref, at, ['to'], ['columns'])) continue;
      if (!columns(ref.columns)) fail('invalid-columns', at + '.columns', 'Expected distinct reference column names');
      else if (!sources.has(ref.to)) fail('unknown-source', at + '.to', 'Reference requires a source in this inventory');
      else if (ref.columns.length !== sources.get(ref.to).key.length) fail('key-width', at + '.columns', 'Reference must cover the full target key in order');
      else {
        const signature = JSON.stringify([ref.to, ref.columns]);
        if (seen.has(signature)) fail('duplicate-reference', at, 'Duplicate reference');
        seen.add(signature);
      }
    }
  }
  return diagnostics;
}

function tuple(row, names) {
  const values = [];
  for (const name of names) {
    if (!Object.hasOwn(row, name)) return null;
    const value = row[name];
    if (typeof value === 'number') {
      if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))) return null;
    } else if (typeof value !== 'boolean' && !(typeof value === 'string' && value.trim())) return null;
    values.push(value);
  }
  return JSON.stringify(values);
}

function profileSource({id, concept, domain, source, key, fields, rows, available = true}) {
  const keys = new Set();
  let missingKeys = 0, duplicateKeys = 0;
  const counts = Object.fromEntries(Object.entries(fields).map(([term, column]) => [term, {column, present: 0, missing: 0, numeric: 0}]));
  const measurements = Object.values(counts);
  for (const row of rows) {
    const value = tuple(row, key);
    if (value === null) missingKeys++;
    else if (keys.has(value)) duplicateKeys++;
    else keys.add(value);
    for (const field of measurements) {
      const value = Object.hasOwn(row, field.column) ? row[field.column] : undefined;
      if (present(value)) field.present++;
      else field.missing++;
      if (Number.isFinite(value)) field.numeric++;
    }
  }
  const profile = {id, concept, domain, source, key, available, rowCount: rows.length, missingKeys, duplicateKeys, fields: counts};
  return {keys, profile};
}

// Callers can measure a candidate without adding a declared reference.
// The public helper expects validated sources and a full ordered parent key.
export function profileReference(child, parent, columns, parentKeys = undefined) {
  const result = {from: child.id, to: parent.id, columns, matched: 0, matchedParents: 0, missing: 0, unmatched: 0, maxChildren: 0};
  if (child.available === false || parent.available === false) return result;
  const keys = parentKeys ?? new Set(parent.rows.map(row => tuple(row, parent.key)));
  const children = new Map();
  for (const row of child.rows) {
    const value = tuple(row, columns);
    if (value === null) result.missing++;
    else if (!keys.has(value)) result.unmatched++;
    else {
      result.matched++;
      const count = (children.get(value) ?? 0) + 1;
      children.set(value, count);
      result.maxChildren = Math.max(result.maxChildren, count);
    }
  }
  result.matchedParents = children.size;
  return result;
}

export function profileInventory(inventory) {
  const diagnostics = validate(inventory);
  if (diagnostics.length) return {diagnostics};
  const indexed = new Map(inventory.sources.map(src => [src.id, {src, ...profileSource(src)}]));
  const profiles = Object.fromEntries(Array.from(indexed, ([id, entry]) => [id, entry.profile]));
  const references = inventory.sources.flatMap(child => (child.references ?? []).map(({to, columns}) => {
    const parent = indexed.get(to);
    return profileReference(child, parent.src, columns, parent.keys);
  }));
  return {diagnostics, profiles, references};
}
