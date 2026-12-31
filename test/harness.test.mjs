import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, mkdir, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../src/server.mjs';

const query = {
  event: 'A major shipping route is disrupted',
  outcome: 'Energy prices increase',
  horizon: 'Three months',
  questions: [{ id: 'q-1', angle: 'forward', question: 'How could supply be affected?' }],
};
const source = { id: 'src-1', title: 'Supply report', publisher: 'Example', url: 'https://example.com/report', note: 'Background only.' };
const claims = [{ claim: 'A disruption can constrain supply.', limitation: 'The event is hypothetical.', sourceIds: ['src-1'] }];
const assessment = { verdict: 'conditional', summary: 'The path depends on supply response.', openQuestions: ['How long would the disruption last?'], competingExplanations: ['Demand may fall.'] };
const scenario = {
  title: 'Shipping disruption', subtitle: 'Illustrative path', premise: query.event, horizon: query.horizon,
  nodes: [
    { id: 'starting-event', label: 'Disruption', detail: 'A hypothetical disruption.', kind: 'event' },
    { id: 'price', label: 'Price', detail: 'Prices may rise.', kind: 'outcome' },
  ],
  edges: [{ from: 'starting-event', to: 'price', mechanism: 'Supply falls', assumption: 'No offsetting supply', watch: 'Shipment volumes', sourceIds: ['src-1'] }],
  sources: [source],
  outcomes: [{ nodeId: 'price', label: 'Price', instrument: 'Oil', direction: 'Up', horizon: 'Three months', signal: 'Shipments', rival: 'Demand falls' }],
  assumptions: [{ id: 'offset', label: 'Supply offset', options: ['Low', 'High'], defaultIndex: 0, impactByOption: ['Larger move', 'Smaller move'], affectedNodeIds: ['price'] }],
};

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

async function start(t, options = {}) {
  const dataDir = options.dataDir ?? await mkdtemp(join(tmpdir(), 'forecast-test-'));
  const server = await createApp({ apiKey: 'test-key', ...options, dataDir });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    if (!options.dataDir) await rm(dataDir, { recursive: true, force: true });
  });
  return { base: `http://127.0.0.1:${server.address().port}`, dataDir };
}

async function request(base, path, body) {
  const response = await fetch(`${base}${path}`, body === undefined ? {} : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function waitForRun(base, id, predicate) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const { body } = await request(base, `/api/runs/${id}`);
    if (predicate(body.run)) return body.run;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for run ${id}`);
}

async function snapshots(response) {
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/event-stream/);
  const text = await response.text();
  return text.split(/\r?\n\r?\n/).flatMap((frame) => {
    const event = frame.match(/^event:\s*(.+)$/m)?.[1];
    const data = frame.match(/^data:\s*(.+)$/m)?.[1];
    return event === 'snapshot' && data ? [JSON.parse(data)] : [];
  });
}

test('research updates stream as snapshots, persist, and reload; active snapshots become interrupted', { timeout: 10000 }, async (t) => {
  const gate = deferred();
  t.after(gate.resolve);
  const research = async (input, { apiKey, signal, onUpdate }) => {
    assert.equal(apiKey, 'test-key');
    assert.equal(input.event, query.event);
    assert.equal(signal.aborted, false);
    await gate.promise;
    await onUpdate({ type: 'question.started', questionId: 'q-1' });
    await onUpdate({ type: 'question.researched', questionId: 'q-1', summary: 'Supply may tighten.', claims, sources: [source] });
    await onUpdate({ type: 'assessment.updated', questionId: 'q-1', assessment, scenario, sources: [source] });
    await onUpdate({ type: 'question.completed', questionId: 'q-1' });
    return { assessment, scenario };
  };
  const { base, dataDir } = await start(t, { research });
  const started = await request(base, '/api/runs', { mode: 'live', ...query });
  assert.equal(started.status, 202);
  const id = started.body.run.id;
  await waitForRun(base, id, (run) => run.status === 'running');

  // Exercise restart recovery from an actual in-flight on-disk snapshot, in isolation.
  let runningSnapshot;
  for (let attempt = 0; attempt < 500; attempt++) {
    runningSnapshot = await readFile(join(dataDir, 'runs', `${id}.json`), 'utf8');
    if (JSON.parse(runningSnapshot).status === 'running') break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(JSON.parse(runningSnapshot).status, 'running');
  const recoveryDir = await mkdtemp(join(tmpdir(), 'forecast-recovery-'));
  t.after(() => rm(recoveryDir, { recursive: true, force: true }));
  await mkdir(join(recoveryDir, 'runs'));
  await writeFile(join(recoveryDir, 'runs', `${id}.json`), runningSnapshot);
  let resumed = false;
  const recovery = await start(t, { dataDir: recoveryDir, research: async () => { resumed = true; } });
  const recovered = await request(recovery.base, `/api/runs/${id}`);
  assert.equal(recovered.body.run.status, 'interrupted');
  assert.equal(resumed, false);

  const stream = await fetch(`${base}/api/runs/${id}/events`, { signal: AbortSignal.timeout(5000) });
  gate.resolve();
  const updates = await snapshots(stream);
  assert.ok(updates.some((run) => run.questions[0].status === 'researching'));
  assert.ok(updates.some((run) => run.questions[0].summary === 'Supply may tighten.'));
  assert.equal(updates.at(-1).status, 'completed');
  assert.ok(updates.every((run, index) => !index || run.sequence >= updates[index - 1].sequence));

  const completed = (await request(base, `/api/runs/${id}`)).body.run;
  assert.equal(completed.questions[0].status, 'completed');
  assert.deepEqual(completed.questions[0].claims, claims);
  assert.deepEqual(completed.assessment, assessment);
  assert.equal(completed.scenario.nodes[0].id, 'starting-event');
  assert.equal(completed.sources[0].id, source.id);
  const listed = (await request(base, '/api/runs')).body.runs;
  assert.ok(listed.some((run) => run.id === id && run.status === 'completed'));
  const disk = JSON.parse(await readFile(join(dataDir, 'runs', `${id}.json`), 'utf8'));
  assert.equal(disk.status, 'completed');
  const reloaded = await start(t, { dataDir, research });
  const restored = (await request(reloaded.base, `/api/runs/${id}`)).body.run;
  assert.equal(restored.status, 'completed');
  assert.deepEqual(restored.assessment, assessment);
  assert.equal(restored.scenario.nodes[0].id, 'starting-event');
  const terminal = await snapshots(await fetch(`${reloaded.base}/api/runs/${id}/events`, { signal: AbortSignal.timeout(5000) }));
  assert.equal(terminal.at(-1).status, 'completed');
});

test('validation, single active run, and explicit cancellation survive an SSE disconnect', { timeout: 10000 }, async (t) => {
  let signal;
  const entered = deferred();
  const research = async (_query, options) => {
    signal = options.signal;
    entered.resolve();
    await new Promise((resolve) => signal.aborted ? resolve() : signal.addEventListener('abort', resolve, { once: true }));
    throw new DOMException('Aborted', 'AbortError');
  };
  const { base } = await start(t, { research });
  assert.equal((await request(base, '/api/runs', { mode: 'live', ...query, outcome: '  ' })).status, 400);
  assert.equal((await request(base, '/api/runs', { mode: 'live', ...query, questions: Array.from({ length: 4 }, (_, i) => ({ id: `q-${i + 1}`, angle: 'forward', question: 'What changes?' })) })).status, 400);
  const started = await request(base, '/api/runs', { mode: 'live', ...query });
  assert.equal(started.status, 202);
  const id = started.body.run.id;
  await entered.promise;
  const stream = await fetch(`${base}/api/runs/${id}/events`, { signal: AbortSignal.timeout(5000) });
  const reader = stream.body.getReader();
  assert.equal((await reader.read()).done, false);
  await reader.cancel();
  assert.equal(signal.aborted, false);
  assert.equal((await request(base, `/api/runs/${id}`)).body.run.status, 'running');
  assert.equal((await request(base, '/api/runs', { mode: 'live', ...query })).status, 429);
  const cancelled = await request(base, `/api/runs/${id}/cancel`, {});
  assert.equal(cancelled.body.run.status, 'cancelled');
  assert.equal(signal.aborted, true);
  await waitForRun(base, id, (run) => run.status === 'cancelled');
  let next;
  for (let attempt = 0; attempt < 100; attempt++) {
    next = await request(base, '/api/runs', { mode: 'live', ...query });
    if (next.status !== 429) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(next.status, 202);
  await request(base, `/api/runs/${next.body.run.id}/cancel`, {});
});

test('sample runs without a key while live research is unavailable', { timeout: 10000 }, async (t) => {
  let called = false;
  const { base } = await start(t, { apiKey: '', demoDelayMs: 100, research: async () => { called = true; } });
  assert.equal((await request(base, '/api/config')).body.liveResearch, false);
  assert.equal((await request(base, '/api/runs', { mode: 'live', ...query })).status, 503);
  const sample = await request(base, '/api/runs', { mode: 'sample' });
  assert.equal(sample.status, 202);
  const updates = await snapshots(await fetch(`${base}/api/runs/${sample.body.run.id}/events`, { signal: AbortSignal.timeout(5000) }));
  const run = updates.at(-1);
  assert.equal(run.status, 'completed');
  assert.ok(updates.some((item) => item.questions.some((question) => ['researching', 'assessing'].includes(question.status))));
  assert.match(JSON.stringify(run), /hormuz/i);
  assert.match(JSON.stringify(run), /illustrative|sample|demo/i);
  assert.equal(called, false);
});

test('provider authentication failure is actionable and does not expose credentials', { timeout: 10000 }, async (t) => {
  const secret = 'private-test-credential-123';
  const { base, dataDir } = await start(t, { apiKey: secret, research: async () => {
    const error = new Error(`Authorization failed for ${secret}`);
    error.providerStatus = 401;
    throw error;
  } });
  const started = await request(base, '/api/runs', { mode: 'live', ...query });
  assert.equal(started.status, 202);
  const run = await waitForRun(base, started.body.run.id, (item) => item.status === 'failed');
  assert.match(JSON.stringify(run.error), /api.?key|credential/i);
  assert.doesNotMatch(JSON.stringify(run), new RegExp(secret));
  assert.doesNotMatch(JSON.stringify((await request(base, '/api/runs')).body), new RegExp(secret));
  assert.doesNotMatch(JSON.stringify(await snapshots(await fetch(`${base}/api/runs/${run.id}/events`, { signal: AbortSignal.timeout(5000) }))), new RegExp(secret));
  assert.doesNotMatch(await readFile(join(dataDir, 'runs', `${run.id}.json`), 'utf8'), new RegExp(secret));
});

test('an unsupported assessment completes without inventing a scenario', { timeout: 10000 }, async (t) => {
  const unsupported = { verdict: 'unsupported', summary: 'The proposed link is not supported.', openQuestions: ['What evidence would change this?'], competingExplanations: ['Other drivers are more plausible.'] };
  const research = async (_query, { onUpdate }) => {
    await onUpdate({ type: 'question.started', questionId: 'q-1' });
    await onUpdate({ type: 'question.researched', questionId: 'q-1', summary: 'Evidence is insufficient.', claims, sources: [source] });
    await onUpdate({ type: 'assessment.updated', questionId: 'q-1', assessment: unsupported, scenario: null, sources: [source] });
    await onUpdate({ type: 'question.completed', questionId: 'q-1' });
    return { assessment: unsupported, scenario: null };
  };
  const { base, dataDir } = await start(t, { research });
  const started = await request(base, '/api/runs', { mode: 'live', ...query });
  assert.equal(started.status, 202);
  const id = started.body.run.id;
  const run = await waitForRun(base, id, (item) => ['completed', 'failed'].includes(item.status));
  assert.equal(run.status, 'completed');
  assert.deepEqual(run.assessment, unsupported);
  assert.equal(run.scenario, null);
  const reopened = await start(t, { dataDir, research });
  const restored = (await request(reopened.base, `/api/runs/${id}`)).body.run;
  assert.equal(restored.scenario, null);
  assert.deepEqual(restored.assessment, unsupported);
});


test('a storage failure terminates the run and notifies SSE subscribers', { timeout: 10000 }, async (t) => {
  const gate = deferred();
  const entered = deferred();
  let signal;
  t.after(gate.resolve);
  const research = async (_query, options) => {
    signal = options.signal;
    entered.resolve();
    await gate.promise;
    await options.onUpdate({ type: 'question.started', questionId: 'q-1' });
    return { assessment, scenario };
  };
  const { base, dataDir } = await start(t, { research });
  const started = await request(base, '/api/runs', { mode: 'live', ...query });
  assert.equal(started.status, 202);
  const id = started.body.run.id;
  await entered.promise;
  const stream = await fetch(`${base}/api/runs/${id}/events`, { signal: AbortSignal.timeout(5000) });
  await rename(join(dataDir, 'runs'), join(dataDir, 'runs-saved'));
  await writeFile(join(dataDir, 'runs'), 'Storage unavailable');
  gate.resolve();
  const updates = await snapshots(stream);
  const failed = updates.at(-1);
  assert.equal(failed.status, 'failed');
  assert.match(failed.error, /workspace.*save/i);
  assert.equal(failed.questions[0].status, 'skipped');
  assert.equal((await request(base, `/api/runs/${id}`)).body.run.status, 'failed');
  assert.equal((await request(base, '/api/runs')).body.runs.find((run) => run.id === id).status, 'failed');
  assert.equal(signal.aborted, true);
});
