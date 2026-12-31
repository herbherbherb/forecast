import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { researchScenario } from './research.mjs';
import { RunStore, terminal } from './run-store.mjs';
import { sampleBriefing, sampleResearch } from './sample-run.mjs';

const publicFiles = new Map([
  ['/', ['index.html', 'text/html']], ['/styles.css', ['styles.css', 'text/css']],
  ['/research.css', ['research.css', 'text/css']], ['/research-ui.js', ['research-ui.js', 'text/javascript']],
  ['/app.js', ['app.js', 'text/javascript']], ['/scenarios.js', ['scenarios.js', 'text/javascript']],
  ['/stress.js', ['stress.js', 'text/javascript']],
]);

function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

async function readQuery(request) {
  if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    const error = new Error('Research requests must use application/json.');
    error.status = 415;
    throw error;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 12_000) throw new Error('The research briefing is too long.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new Error('Enter a valid research briefing.'); }
}

function validateBriefing(data) {
  const text = (value, name, max) => {
    if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(`Enter ${name}, up to ${max} characters.`);
    return value.trim();
  };
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Enter a research briefing.');
  const event = text(data.event, 'a starting event', 600);
  const outcome = text(data.outcome, 'a target outcome', 600);
  const horizon = text(data.horizon, 'a time horizon', 160);
  if (!Array.isArray(data.questions) || data.questions.length < 1 || data.questions.length > 3) throw new Error('Approve between one and three research questions.');
  const questions = data.questions.map((question, index) => {
    if (!['forward', 'backward', 'challenge'].includes(question?.angle)) throw new Error('Choose a valid research angle.');
    return { id: `q-${index + 1}`, angle: question.angle, question: text(question.question, 'a research question', 600) };
  });
  return { event, outcome, horizon, questions };
}

function failureMessage(error) {
  if (error.researchCode === 'context-budget') return 'Research reached its context budget. Review the saved findings and narrow or split the briefing before starting a new run.';
  if (error.providerStatus === 401) return 'OpenAI rejected the configured API key. Update OPENAI_API_KEY and restart Forecast.';
  if (error.providerStatus === 429) return 'OpenAI reached a rate or usage limit. Check the project limits or retry later.';
  if (error.name === 'TimeoutError') return 'Research reached its time budget. Review the saved findings and try narrower questions.';
  return 'Research could not complete. Saved findings remain available. Check the provider configuration or try a narrower briefing.';
}

function activity(run, type, message, questionId) {
  run.activity.push({ sequence: run.sequence + 1, time: new Date().toISOString(), type, message, ...(questionId ? { questionId } : {}) });
  run.activity = run.activity.slice(-30);
}

export async function createApp({
  dataDir = fileURLToPath(new URL('../.forecast/', import.meta.url)),
  research = researchScenario, apiKey = process.env.OPENAI_API_KEY, demoDelayMs = 450,
} = {}) {
  const store = new RunStore(dataDir);
  await store.initialize();
  const active = new Map();
  let creating = false;

  async function execute(run, controller) {
    const { signal } = controller;
    try {
      signal.throwIfAborted();
      await store.update(run.id, (current) => {
        if (terminal(current.status)) return;
        current.status = 'running';
        current.phase = 'researching';
        activity(current, 'run.started', run.mode === 'sample' ? 'Started a curated example. No live web research is performed.' : 'Started the approved research briefing.');
      });
      const onUpdate = async (update) => {
        signal.throwIfAborted();
        await store.update(run.id, (current) => {
          if (terminal(current.status)) return;
          const question = current.questions.find(({ id }) => id === update.questionId);
          if (!question) throw new Error('Unknown research question.');
          if (update.type === 'question.started') {
            question.status = 'researching';
            current.phase = 'researching';
            activity(current, update.type, 'Investigating the approved question.', question.id);
          } else if (update.type === 'question.researched') {
            question.status = 'assessing';
            question.summary = update.summary;
            question.claims = update.claims;
            current.sources = update.sources;
            current.phase = 'assessing';
            activity(current, update.type, 'Evidence collected; the scenario owner is updating the assessment.', question.id);
          } else if (update.type === 'assessment.updated') {
            current.assessment = update.assessment;
            current.scenario = update.scenario;
            current.sources = update.sources;
            activity(current, update.type, 'Updated the assessment, unresolved questions, and competing explanations.', question.id);
          } else if (update.type === 'question.completed') {
            question.status = 'completed';
            activity(current, update.type, 'Question assessed.', question.id);
          } else throw new Error('Unknown research update.');
        });
        signal.throwIfAborted();
      };
      const query = { event: run.event, outcome: run.outcome, horizon: run.horizon,
        questions: run.questions.map(({ id, angle, question }) => ({ id, angle, question })) };
      const result = run.mode === 'sample'
        ? await sampleResearch(query, { signal, onUpdate, delayMs: demoDelayMs })
        : await research(query, { apiKey, signal, onUpdate });
      signal.throwIfAborted();
      await store.update(run.id, (current) => {
        if (terminal(current.status)) return;
        current.status = 'completed';
        current.phase = 'completed';
        current.assessment = result.assessment;
        current.scenario = result.scenario;
        for (const question of current.questions) if (question.status !== 'completed') question.status = 'skipped';
        activity(current, 'run.completed', result.assessment?.stopReason || 'Approved research completed. Remaining uncertainty is shown in the assessment.');
      });
    } catch (error) {
      const saved = store.get(run.id);
      if (saved && !terminal(saved.status)) {
        await store.update(run.id, (current) => {
          if (terminal(current.status)) return;
          current.status = signal.aborted && error.name !== 'TimeoutError' ? 'cancelled' : 'failed';
          current.phase = current.status;
          current.error = current.status === 'cancelled' ? '' : failureMessage(error);
          for (const question of current.questions) if (question.status !== 'completed') question.status = 'skipped';
          activity(current, `run.${current.status}`, current.error || 'Research cancelled. Saved findings remain available.');
        });
      }
    } finally { controller.abort(); active.delete(run.id); }
  }

  const server = createServer(async (request, response) => {
    try {
      const path = new URL(request.url, 'http://127.0.0.1').pathname;
      if (request.method === 'GET' && path === '/api/config') return sendJson(response, 200, { liveResearch: Boolean(apiKey?.trim()) });
      if (request.method === 'GET' && path === '/api/runs') return sendJson(response, 200, { runs: store.list() });
      if (request.method === 'POST' && path === '/api/runs') {
        const data = await readQuery(request);
        const mode = data?.mode ?? 'live';
        if (!['sample', 'live'].includes(mode)) return sendJson(response, 400, { error: 'Choose live research or the example run.' });
        const brief = mode === 'sample' ? structuredClone(sampleBriefing) : validateBriefing(data);
        if (mode === 'live' && !apiKey?.trim()) return sendJson(response, 503, { error: 'Set OPENAI_API_KEY on the server and restart Forecast to run live research. The example run is available without a key.' });
        if (creating || active.size) return sendJson(response, 429, { error: 'A research run is already in progress. Open it from recent runs or cancel it first.' });
        creating = true;
        let run;
        try {
          run = await store.create(brief, mode);
          const controller = new AbortController();
          active.set(run.id, controller);
          // The run belongs to the server; closing a browser or SSE connection does not cancel it.
          void execute(run, controller).catch(() => { active.delete(run.id); });
        } finally { creating = false; }
        return sendJson(response, 202, { run });
      }
      const match = path.match(/^\/api\/runs\/([a-f0-9-]{36})(?:\/(events|cancel))?$/);
      if (match) {
        const [, id, action] = match;
        const run = store.get(id);
        if (!run) return sendJson(response, 404, { error: 'Research run not found.' });
        if (request.method === 'GET' && !action) return sendJson(response, 200, { run });
        if (request.method === 'POST' && action === 'cancel') {
          if (terminal(run.status)) return sendJson(response, 200, { run });
          active.get(id)?.abort(new DOMException('Research cancelled', 'AbortError'));
          const cancelled = await store.update(id, (current) => {
            if (terminal(current.status)) return;
            current.status = 'cancelled';
            current.phase = 'cancelled';
            current.error = '';
            for (const question of current.questions) if (question.status !== 'completed') question.status = 'skipped';
            activity(current, 'run.cancelled', 'Research cancelled. Saved findings remain available.');
          });
          return sendJson(response, 200, { run: cancelled });
        }
        if (request.method === 'GET' && action === 'events') {
          response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
          let heartbeat;
          const cleanup = () => { clearInterval(heartbeat); store.events.off(id, send); };
          const send = (snapshot) => {
            if (response.destroyed) return cleanup();
            response.write(`id: ${snapshot.sequence}\nevent: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`);
            if (terminal(snapshot.status)) { cleanup(); response.end(); }
          };
          store.events.on(id, send);
          response.on('close', cleanup);
          send(store.get(id));
          if (!response.writableEnded) heartbeat = setInterval(() => response.write(': heartbeat\n\n'), 15_000);
          return;
        }
      }
      const file = request.method === 'GET' && publicFiles.get(path);
      if (!file) return sendJson(response, 404, { error: 'Page not found.' });
      const body = await readFile(new URL(`../public/${file[0]}`, import.meta.url));
      response.writeHead(200, { 'Content-Type': `${file[1]}; charset=utf-8`, 'Cache-Control': 'no-cache' });
      response.end(body);
    } catch (error) {
      if (!response.headersSent) sendJson(response, error.status ?? (error.code ? 500 : 400), { error: error.code ? 'Unable to load or save the workspace.' : error.message });
      else response.end();
    }
  });
  server.on('close', () => { for (const controller of active.values()) controller.abort(); });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const server = await createApp();
  const port = Number(process.env.PORT ?? 3000);
  server.listen(port, '127.0.0.1', () => console.log(`Forecast is running at http://127.0.0.1:${server.address().port}`));
}
