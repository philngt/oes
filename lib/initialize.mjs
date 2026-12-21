// Deep discovery produces a reviewable initial design. It never changes a source,
// publishes a graph or treats the respondent as a human decision maker.
import {createHash} from 'node:crypto';
import {canonicalJSON} from './engine.mjs';
import {validateEvidence} from './evidence.mjs';
import {recommendTopology} from './recommend.mjs';
import {analyzeResilience} from './resilience.mjs';

const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const text = x => typeof x === 'string' && x.trim().length > 0;
const only = (x, keys) => record(x) && Object.keys(x).every(k => keys.includes(k));
const error = (path, message) => ({severity: 'error', code: 'invalid-interview', path, message});
const prompts = {
  owner: 'Who acts on the result?',
  subject: 'Which concept is the unit of attribution before grouping?',
  requires: 'Which terms are required? Map each term to lookup, sum, count or list.',
  rule: 'Which population, cutoff and calculation rules apply?',
  counterexample: 'What realistic example should be excluded or counted differently?'
};

function ask(needs) {
  const questions = [];
  if (!needs.decision) questions.push({id: 'decision', field: 'decision', question: 'Which decision depends on these answers?'});
  for (const need of needs.needs) {
    for (const [field, question] of Object.entries(prompts)) {
      if (field === 'requires' ? Object.keys(need.requires ?? {}).length : need[field]) continue;
      questions.push({id: need.id + ':' + field, needId: need.id, field, question});
    }
  }
  return questions;
}

function checkAnswers(packet, snapshot, sourceRoot) {
  const diagnostics = [];
  const answers = new Map(), sources = new Map(), nodes = [];
  if (!only(packet, ['apiVersion', 'snapshot', 'answers']) || packet.apiVersion !== 'oes.answers/v1' ||
      packet.snapshot !== snapshot || !Array.isArray(packet.answers)) {
    return {diagnostics: [error('$', 'Expected oes.answers/v1 answers bound to the current input snapshot')]};
  }
  for (const [index, answer] of packet.answers.entries()) {
    const at = 'answers[' + index + ']';
    if (!only(answer, ['id', 'status', 'value', 'reason', 'evidence']) || !text(answer.id) || answers.has(answer.id) ||
        !['supported', 'unknown', 'hypothesis', 'conflict'].includes(answer.status)) {
      diagnostics.push(error(at, 'Each question needs one unique ID and a recognized answer status'));
      continue;
    }
    answers.set(answer.id, answer);
    const supported = answer.status === 'supported';
    if (supported !== Object.hasOwn(answer, 'value') ||
        ((!supported || Object.hasOwn(answer, 'reason')) && !text(answer.reason))) {
      diagnostics.push(error(at, 'Only a supported answer has a value. Other statuses require a reason.'));
    }
    const citations = answer.evidence === undefined ? [] : answer.evidence;
    if (!Array.isArray(citations)) {
      diagnostics.push(error(at, 'Expected an array of citations'));
      continue;
    }
    const spans = new Set();
    for (const [i, cite] of citations.entries()) {
      const id = at + '.evidence[' + i + ']';
      if (!only(cite, ['uri', 'sha256', 'locator', 'excerpt']) ||
          ![cite.uri, cite.sha256, cite.locator, cite.excerpt].every(text)) {
        diagnostics.push(error(id, 'A citation needs a local URI, SHA-256, line locator and exact excerpt'));
        continue;
      }
      const {uri, sha256, locator, excerpt} = cite;
      const [start, end = start] = locator.split('-');
      spans.add(JSON.stringify([sha256.toLowerCase(), start, end]));
      const sourceKey = JSON.stringify([uri, sha256]);
      if (!sources.has(sourceKey)) {
        const sourceId = id + '.source';
        sources.set(sourceKey, sourceId);
        nodes.push({id: sourceId, type: 'Source', properties: {uri, sha256}});
      }
      const sourceId = sources.get(sourceKey);
      nodes.push({id, type: 'Evidence', properties: {sourceId, locator, excerpt}});
    }
    if (spans.size < (supported ? 1 : answer.status === 'conflict' ? 2 : 0)) {
      diagnostics.push(error(at, 'Supported answers require a citation. Conflicts require two distinct citations.'));
    }
  }
  const evidence = nodes.length && !diagnostics.length
    ? validateEvidence({nodes}, {sourceRoot, requireHash: true})
    : {checked: 0, skipped: 0, diagnostics: []};
  // A skipped remote citation cannot ground an interview response.
  diagnostics.push(...evidence.diagnostics.map(d => ({...d, severity: 'error'})));
  return {answers, diagnostics, checked: evidence.checked};
}

export function initializeTopology(needs, inventory, {answers, sourceRoot} = {}) {
  const initial = recommendTopology(needs, inventory);
  if (initial.diagnostics.length) return initial;
  const snapshot = createHash('sha256').update(canonicalJSON({needs, inventory})).digest('hex');
  const packet = answers === undefined ? {apiVersion: 'oes.answers/v1', snapshot, answers: []} : answers;
  const validated = checkAnswers(packet, snapshot, sourceRoot);
  const {diagnostics, checked} = validated;
  if (diagnostics.length) return {diagnostics};

  const candidateNeeds = structuredClone(needs);
  const byId = new Map(candidateNeeds.needs.map(need => [need.id, need]));
  const questions = ask(needs);
  for (const {id, needId, field} of questions) {
    const response = validated.answers.get(id);
    if (response?.status !== 'supported') continue;
    const {value} = response;
    if (field === 'requires' ? !record(value) || !Object.keys(value).length : !text(value)) {
      diagnostics.push(error(id, 'Expected a nonempty term map for requires or a text response for other questions'));
    } else if (field === 'decision') candidateNeeds.decision = value;
    else if (field !== 'counterexample') byId.get(needId)[field] = structuredClone(value);
  }
  if (diagnostics.length) return {diagnostics};

  const resolved = packet.answers.length ? recommendTopology(candidateNeeds, inventory) : initial;
  if (resolved.diagnostics.length) return resolved;
  const {recommendation} = resolved;
  for (const view of recommendation.views) {
    // Data gaps are follow-ups only after the intent is clear. A narrative
    // response can explain a gap but cannot create a reference or permission.
    if (!view.questions?.length || questions.some(q => q.field !== 'counterexample' &&
        (!q.needId || q.needId === view.id) && validated.answers.get(q.id)?.status !== 'supported')) continue;
    questions.push({id: view.id + ':review', needId: view.id, field: 'review', question: view.questions.join(' ')});
  }
  const ids = new Set(questions.map(q => q.id));
  for (const [id, response] of validated.answers) {
    if (!ids.has(id)) diagnostics.push(error(id, 'Unexpected question ID or attempted change to an existing decision'));
    if (id.endsWith(':review') && response.status === 'supported' && !text(response.value)) diagnostics.push(error(id, 'Expected review text'));
  }
  if (diagnostics.length) return {diagnostics};

  const transcript = packet.answers.map(({evidence, ...answer}) => ({
    ...answer, evidence: (evidence ?? []).map(({uri, locator, sha256}) => ({uri, locator, sha256}))
  }));
  const open = questions.filter(q => validated.answers.get(q.id)?.status !== 'supported').map(q => q.id);
  const outstanding = recommendation.views.filter(v => v.status !== 'recommended').map(v => v.id);
  const interview = {snapshot, questions, answers: transcript, checkedCitations: checked, open};
  const resilience = analyzeResilience(candidateNeeds, inventory, recommendation);
  const status = open.length || outstanding.length ? 'open-questions' : 'ready-for-review';
  return {diagnostics, initialization: {
    apiVersion: 'oes.initialization/v1', status, interview, candidateNeeds, recommendation, outstanding, resilience
  }};
}

// Send a fresh respondent only the questions and the available vocabulary.
// A host supplies the respondent and decides which local documents it can use.
export function conductInterview(needs, inventory, respond, sourceRoot) {
  let result = initializeTopology(needs, inventory);
  const answers = [];
  for (let round = 1; round <= 2 && result.initialization; round++) {
    const {interview, recommendation} = result.initialization;
    const {snapshot} = interview;
    const questions = interview.questions.filter(q => !answers.some(a => a.id === q.id));
    if (!questions.length) break;
    const vocabulary = Object.values(recommendation.profiles).filter(s => s.available)
      .map(s => ({concept: s.concept, terms: Object.keys(s.fields)}));
    const request = {apiVersion: 'oes.interview/v1', snapshot, round, questions, vocabulary,
      needs: needs.needs.map(({id, question}) => ({id, question}))};
    const reply = respond(structuredClone(request));
    if (!only(reply, ['apiVersion', 'snapshot', 'answers']) || reply.apiVersion !== 'oes.answers/v1' ||
        reply.snapshot !== snapshot || !Array.isArray(reply.answers) || reply.answers.length !== questions.length ||
        !questions.every(q => reply.answers.some(a => a?.id === q.id))) {
      return {diagnostics: [error('answers', 'The respondent must answer exactly the requested questions on this snapshot')]};
    }
    answers.push(...structuredClone(reply.answers));
    result = initializeTopology(needs, inventory, {answers: {...reply, answers}, sourceRoot});
  }
  return result;
}
