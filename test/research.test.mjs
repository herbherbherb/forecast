import assert from 'node:assert/strict';
import test from 'node:test';
import { researchScenario } from '../src/research.mjs';

const url = 'https://example.com/source';
const brief = {
  event: 'EVENT SENTINEL: shipping route closes', outcome: 'Oil prices rise', horizon: 'Three months',
  questions: [
    { id: 'q-1', angle: 'forward', question: 'How might shipments change?' },
    { id: 'q-2', angle: 'backward', question: 'What independently drives oil prices?' },
    { id: 'q-3', angle: 'challenge', question: 'What could offset this path?' },
  ],
};
const evidence = (summary = 'FORWARD EVIDENCE SENTINEL') => ({
  summary, claims: [{ claim: 'Supply may tighten.', limitation: 'The event is hypothetical.', sourceUrls: [url] }],
});
const assessment = (overrides = {}) => ({
  verdict: 'conditional', summary: 'A conditional mechanism remains plausible.',
  evidence: [{ claim: 'Supply may tighten.', sourceIds: ['src-1'] }],
  openQuestions: ['Will supply recover?'], competingExplanations: ['Demand may fall.'],
  nextAction: 'continue', stopReason: '', ...overrides,
});
const graph = () => ({
  title: 'Shipping and prices', subtitle: 'Conditional path', premise: brief.event, horizon: brief.horizon,
  nodes: [
    { id: 'starting-event', label: 'Disruption', detail: 'Hypothetical disruption.', kind: 'event' },
    { id: 'supply', label: 'Supply', detail: 'Supply may fall.', kind: 'mechanism' },
    { id: 'price', label: 'Price', detail: 'Prices may rise.', kind: 'outcome' },
  ],
  edges: [
    { from: 'starting-event', to: 'supply', mechanism: 'Shipments fall', assumption: 'Route remains blocked', watch: 'Shipment volumes', sourceIds: ['src-1'] },
    { from: 'supply', to: 'price', mechanism: 'Supply tightens', assumption: 'Demand holds', watch: 'Inventories', sourceIds: ['src-1'] },
  ],
  sources: [{ id: 'src-1', title: 'Source', publisher: 'example.com', url, note: 'Background, not proof.' }],
  outcomes: [{ nodeId: 'price', label: 'Price', instrument: 'Oil', direction: 'Up', horizon: brief.horizon, signal: 'Inventories', rival: 'Demand falls' }],
  assumptions: [{ id: 'offset', label: 'Supply offset', options: ['Low', 'High'], defaultIndex: 0, impactByOption: ['Larger move', 'Smaller move'], affectedNodeIds: ['supply'] }],
});

function mockProvider(t, respond, timeline = []) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (endpoint, options) => {
    assert.equal(endpoint, 'https://api.openai.com/v1/responses');
    const body = JSON.parse(options.body);
    const name = body.text.format.name;
    const input = JSON.parse(body.input.find(({ role }) => role === 'user').content);
    calls.push({ name, input, body });
    timeline.push(`fetch:${name}`);
    const { data, sources = [] } = respond({ name, input, index: calls.length - 1 });
    return new Response(JSON.stringify({
      status: 'completed', output: [
        ...(name === 'evidence_packet' ? [{ type: 'web_search_call', action: { sources: sources.map((sourceUrl) => ({ url: sourceUrl, title: 'Source' })) } }] : []),
        { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(data) }] },
      ],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  return calls;
}

const options = { apiKey: 'test-key' };

test('each approved question is researched and assessed before the next, with bounded independent contexts', async (t) => {
  const timeline = [];
  let packetNumber = 0;
  let ownerNumber = 0;
  const calls = mockProvider(t, ({ name }) => {
    if (name === 'evidence_packet') return { data: evidence(`Evidence packet ${++packetNumber}: FORWARD EVIDENCE SENTINEL`), sources: [url] };
    assert.equal(name, 'scenario_assessment');
    return { data: { assessment: assessment({ summary: `Assessment ${++ownerNumber}` }), scenario: null } };
  }, timeline);
  const events = [];
  const result = await researchScenario(brief, { ...options, onUpdate: async (event) => {
    await Promise.resolve();
    events.push(event);
    timeline.push(`update:${event.type}:${event.questionId}`);
  } });
  assert.equal(calls.length, 6);
  assert.deepEqual(timeline, brief.questions.flatMap(({ id }) => [
    `update:question.started:${id}`, 'fetch:evidence_packet', `update:question.researched:${id}`,
    'fetch:scenario_assessment', `update:assessment.updated:${id}`, `update:question.completed:${id}`,
  ]));
  assert.deepEqual(calls[2].input, {
    outcome: brief.outcome, horizon: brief.horizon, question: brief.questions[1].question, angle: 'backward',
  });
  assert.doesNotMatch(JSON.stringify(calls[2].input), /EVENT SENTINEL|FORWARD EVIDENCE SENTINEL/);
  const owners = calls.filter(({ name }) => name === 'scenario_assessment');
  assert.equal(owners[0].input.currentAssessment, null);
  for (let index = 0; index < owners.length; index++) {
    const input = owners[index].input;
    assert.deepEqual(Object.keys(input).sort(), ['currentAssessment', 'event', 'horizon', 'newEvidence', 'outcome', 'remainingQuestions', 'sources']);
    assert.equal(input.newEvidence.summary, `Evidence packet ${index + 1}: FORWARD EVIDENCE SENTINEL`);
    assert.equal(input.currentAssessment?.summary ?? null, index ? `Assessment ${index}` : null);
    assert.equal(input.remainingQuestions.length, 2 - index);
    assert.deepEqual(input.newEvidence.claims[0].sourceIds, ['src-1']);
    assert.deepEqual(input.sources.map(({ id }) => id), ['src-1']);
  }
  assert.equal(events.filter(({ type }) => type === 'assessment.updated').length, 3);
  assert.equal(result.assessment.summary, 'Assessment 3');
  assert.equal(result.scenario, null);
});

test('an evidence-based early stop avoids calls and updates for remaining questions', async (t) => {
  const calls = mockProvider(t, ({ name }) => name === 'evidence_packet'
    ? { data: evidence(), sources: [url] }
    : { data: { assessment: assessment({ nextAction: 'stop', stopReason: 'Further questions would be redundant.' }), scenario: null } });
  const events = [];
  const result = await researchScenario(brief, { ...options, onUpdate: async (event) => { events.push(event); } });
  assert.equal(calls.length, 2);
  assert.deepEqual(new Set(events.map(({ questionId }) => questionId)), new Set(['q-1']));
  assert.equal(result.assessment.nextAction, 'stop');
  assert.match(result.assessment.stopReason, /redundant/);
});

test('one to three questions are required and an already-aborted signal makes no provider calls', async (t) => {
  const calls = mockProvider(t, () => { throw new Error('Unexpected provider call'); });
  for (const questions of [[], [...brief.questions, { angle: 'forward', question: 'A fourth question?' }]]) {
    await assert.rejects(researchScenario({ ...brief, questions }, options), /one and three/i);
  }
  const controller = new AbortController();
  controller.abort();
  let updates = 0;
  await assert.rejects(researchScenario(brief, { ...options, signal: controller.signal, onUpdate: () => { updates++; } }), { name: 'AbortError' });
  assert.equal(updates, 0);
  assert.equal(calls.length, 0);
});

test('the runtime context budget rejects oversized accumulated evidence before a provider call', async (t) => {
  let packetNumber = 0;
  const calls = mockProvider(t, ({ name }) => {
    if (name === 'scenario_assessment') return { data: { assessment: assessment(), scenario: null } };
    const urls = Array.from({ length: 12 }, (_, index) => `https://example.com/${'x'.repeat(1150)}-${packetNumber}-${index}`);
    packetNumber++;
    return { sources: urls, data: { summary: 'Evidence summary.', claims: Array.from({ length: 4 }, (_, index) => ({
      claim: 'A claim.', limitation: 'Background only.', sourceUrls: urls.slice(index * 3, index * 3 + 3),
    })) } };
  });
  await assert.rejects(researchScenario(brief, options), /context exceeded its budget/i);
  assert.deepEqual(calls.map(({ name }) => name), ['evidence_packet', 'scenario_assessment', 'evidence_packet']);
});

test('owner and graph citations must reference known web-search sources', async (t) => {
  let owner;
  const calls = mockProvider(t, ({ name }) => name === 'evidence_packet'
    ? { data: evidence(), sources: [url] }
    : { data: owner });
  const input = { ...brief, questions: brief.questions.slice(0, 1) };
  owner = { assessment: assessment({ evidence: [{ claim: 'Unverified claim', sourceIds: ['src-99'] }] }), scenario: null };
  await assert.rejects(researchScenario(input, options), /assessment has unknown or missing evidence/i);
  const badGraph = graph();
  badGraph.edges[0].sourceIds = ['src-99'];
  owner = { assessment: assessment(), scenario: badGraph };
  await assert.rejects(researchScenario(input, options), /edge has unknown or missing evidence/i);
  owner = { assessment: assessment(), scenario: graph() };
  const valid = await researchScenario(input, options);
  assert.equal(valid.scenario.nodes[0].id, 'starting-event');
  assert.equal(valid.scenario.sources[0].id, 'src-1');
  assert.equal(calls.length, 6);
});

test('unsupported assessments require a null graph', async (t) => {
  let scenario = null;
  mockProvider(t, ({ name }) => name === 'evidence_packet'
    ? { data: evidence(), sources: [url] }
    : { data: { assessment: assessment({ verdict: 'unsupported', nextAction: 'stop', stopReason: 'The premise is contradicted.' }), scenario } });
  const input = { ...brief, questions: brief.questions.slice(0, 1) };
  const result = await researchScenario(input, options);
  assert.equal(result.assessment.verdict, 'unsupported');
  assert.equal(result.scenario, null);
  scenario = graph();
  await assert.rejects(researchScenario(input, options), /unsupported chain must not include a graph/i);
});


test('provider body timeouts and abort reasons are preserved', async (t) => {
  const timeout = new DOMException('Research timed out', 'TimeoutError');
  const controller = new AbortController();
  let call = 0;
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, async json() {
    if (call++ === 0) throw timeout;
    controller.abort(timeout);
    throw new DOMException('Body stream aborted', 'AbortError');
  } }));
  const input = { ...brief, questions: brief.questions.slice(0, 1) };
  await assert.rejects(researchScenario(input, options), (error) => error === timeout);
  await assert.rejects(researchScenario(input, { ...options, signal: controller.signal }), (error) => error === timeout);
});
