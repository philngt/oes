// Plan schema-level paths only. No graph rows, source access or metric execution.
import {canonicalJSON, compileTemplate, isSubtype, validateTemplate} from './engine.mjs';

const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const text = x => typeof x === 'string' && x.trim().length > 0 && x === x.trim();

// Use the narrowest covering templates in the inheritance order. An unrelated
// alternative is a modeling decision, never a tie to break by registry order.
function selectTemplate(schemas, registry, types, path, pin, fail) {
  const candidates = Object.keys(schemas).filter(id =>
    types.every(type => Object.hasOwn(schemas[id].entityTypes, type)) &&
    path.every(name => Object.hasOwn(schemas[id].relationTypes, name))
  );
  if (pin !== undefined) {
    if (candidates.includes(pin)) return pin;
    return fail('template-coverage', 'template', 'Selected template does not cover the requested vocabulary');
  }
  if (!candidates.length) {
    return fail('template-coverage', 'path', 'No template covers these terms together. Review definitions and composition.');
  }
  const narrowest = candidates.filter(id => !registry[id].extends?.some(parent => candidates.includes(parent)));
  if (narrowest.length === 1) return narrowest[0];
  fail('ambiguous-template', 'template', 'Review and select a template explicitly from ' + narrowest.sort().join(', '));
}

export function planTopology(brief, registry) {
  const diagnostics = [];
  function error(code, path, message) {
    diagnostics.push({severity: 'error', code, path, message});
  }
  function fields(value, path, required, optional = []) {
    if (!object(value)) {
      error('invalid-object', path, 'Expected an object');
      return;
    }
    for (const name of required) {
      if (!text(value[name])) error('required-text', path + '.' + name, 'Expected nonempty text without surrounding whitespace');
    }
    for (const name of Object.keys(value)) {
      if (![...required, ...optional].includes(name)) error('unexpected-field', path + '.' + name, 'Unexpected field');
    }
  }

  fields(brief, '$', ['decision', 'revisitWhen'], ['apiVersion', 'concepts', 'links', 'views']);
  if (brief?.apiVersion !== 'oes.topology/v1') error('topology-version', '$.apiVersion', 'Expected oes.topology/v1');
  for (const section of ['concepts', 'links']) {
    if (!object(brief?.[section])) error('invalid-object', '$.' + section, 'Expected a mapping');
  }
  if (!Array.isArray(brief?.views) || !brief.views.length) error('missing-views', '$.views', 'Provide at least one view');
  if (diagnostics.length) return {diagnostics};

  const {concepts, links, decision, revisitWhen} = brief;
  for (const [type, concept] of Object.entries(concepts)) {
    fields(concept, '$.concepts.' + type, ['domain', 'source', 'key']);
  }
  for (const [name, link] of Object.entries(links)) {
    fields(link, '$.links.' + name, ['from', 'to', 'basis']);
  }
  const ids = new Set();
  for (const [i, view] of brief.views.entries()) {
    const at = '$.views[' + i + ']';
    const common = ['id', 'owner', 'question'];
    if (object(view) && Object.hasOwn(view, 'gap')) {
      fields(view, at, [...common, 'gap']);
    } else {
      fields(view, at, [...common, 'root', 'grain', 'rule'], ['path', 'template']);
      if (!Array.isArray(view?.path) || !view.path.every(text)) error('invalid-path', at + '.path', 'Use an array of relation names, including [] for a root alone');
      if (view?.template !== undefined && !text(view.template)) error('invalid-template', at + '.template', 'Expected a template ID');
    }
    if (ids.has(view?.id)) error('duplicate-view', at + '.id', 'View IDs must be unique');
    ids.add(view?.id);
  }
  if (diagnostics.length) return {diagnostics};

  const schemas = Object.fromEntries(Object.keys(registry).map(id => [id, compileTemplate(id, registry)]));
  const views = [];
  // A brief binds each term to one source mapping, even across independent
  // templates. Compare only selected terms and their inherited definitions.
  const definitions = new Map();
  for (const [i, view] of brief.views.entries()) {
    if (view.gap) {
      views.push({...view, status: 'deferred'});
      continue;
    }
    const fail = (code, field, message) => error(code, '$.views[' + i + '].' + field, message);
    const types = [view.root];
    for (const [j, name] of view.path.entries()) {
      if (!Object.hasOwn(links, name)) {
        fail('missing-link', 'path[' + j + ']', 'No reviewed link mapping for ' + name);
        break;
      }
      if (types.at(-1) !== links[name].from) {
        fail('broken-path', 'path[' + j + ']', name + ' must start at ' + types.at(-1));
        break;
      }
      types.push(links[name].to);
    }
    if (types.length !== view.path.length + 1) continue;
    const missing = types.find(type => !Object.hasOwn(concepts, type));
    if (missing) {
      fail('missing-concept', missing === view.root ? 'root' : 'path', 'No source and key mapping for ' + missing);
      continue;
    }
    const template = selectTemplate(schemas, registry, types, view.path, view.template, fail);
    if (!template) continue;
    const schema = schemas[template];
    const issues = validateTemplate(schema);
    if (issues.length) {
      diagnostics.push(...issues);
      continue;
    }
    function checkDefinition(section, name) {
      const key = section + '.' + name;
      const definition = schema[section][name];
      const signature = canonicalJSON(definition);
      if (definitions.has(key) && definitions.get(key) !== signature) {
        fail('conflicting-definition', 'template', key + ' has different meanings across views. Align the definitions or split the brief.');
      }
      if (typeof definition.description !== 'string' || !definition.description.trim()) {
        fail('missing-meaning', 'template', 'Define the meaning of ' + key + ' in the template');
      }
      definitions.set(key, signature);
    }
    const lineage = new Set(types);
    for (const type of lineage) {
      const parent = schema.entityTypes[type].parent;
      if (parent) lineage.add(parent);
      checkDefinition('entityTypes', type);
    }
    for (const name of new Set(view.path)) checkDefinition('relationTypes', name);
    const domains = [...new Set(types.map(type => concepts[type].domain))];
    const steps = view.path.map((relation, j) => {
      const {from, to, basis} = links[relation];
      const def = schema.relationTypes[relation];
      if (!isSubtype(from, def.from, schema.entityTypes) || !isSubtype(to, def.to, schema.entityTypes)) {
        fail('invalid-endpoints', 'path[' + j + ']', 'Incompatible direction or endpoints for ' + relation);
      }
      const cardinality = def.cardinality || 'many-to-many';
      return {from, relation, to, meaning: def.description, cardinality, basis,
        bridge: concepts[from].domain !== concepts[to].domain,
        fanOut: cardinality.endsWith('-to-many')};
    });
    const glossary = Object.fromEntries(types.map(type => [type, {
      ...concepts[type], meaning: schema.entityTypes[type].description
    }]));
    views.push({...view, status: 'planned', topology: domains.length === 1 ? 'bounded' : 'bridged',
      domains, template, templateVersion: schema.metadata.version, glossary, steps});
  }
  if (diagnostics.length) return {diagnostics};
  return {diagnostics, plan: {decision, revisitWhen, views}};
}
