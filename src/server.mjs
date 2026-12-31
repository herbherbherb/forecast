import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { researchScenario } from './research.mjs';

const publicFiles = new Map([
  ['/', ['index.html', 'text/html']],
  ['/styles.css', ['styles.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/scenarios.js', ['scenarios.js', 'text/javascript']],
  ['/stress.js', ['stress.js', 'text/javascript']],
]);

function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

async function readQuery(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 8192) throw new Error('Research prompt is too long.');
    chunks.push(chunk);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (typeof data?.event !== 'string' || !data.event.trim() || data.event.length > 600 ||
      (data.outcome != null && (typeof data.outcome !== 'string' || data.outcome.length > 600))) {
    throw new Error('Enter a starting event and an optional outcome, up to 600 characters each.');
  }
  return { event: data.event.trim(), outcome: data.outcome?.trim() || '' };
}

let researchRunning = false;
const server = createServer(async (request, response) => {
  const path = request.url.split('?')[0];
  if (request.method === 'GET' && path === '/api/config') {
    return sendJson(response, 200, { liveResearch: Boolean(process.env.OPENAI_API_KEY?.trim()) });
  }
  if (request.method === 'POST' && path === '/api/research') {
    if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
      return sendJson(response, 415, { error: 'Research requests must use application/json.' });
    }
    if (!process.env.OPENAI_API_KEY?.trim()) {
      return sendJson(response, 503, { error: 'Set OPENAI_API_KEY on the local server to run new research.' });
    }
    if (researchRunning) return sendJson(response, 429, { error: 'A research run is already in progress.' });
    let query;
    try {
      query = await readQuery(request);
    } catch (error) {
      return sendJson(response, 400, { error: error instanceof SyntaxError ? 'Enter a valid research prompt.' : error.message });
    }
    if (researchRunning) return sendJson(response, 429, { error: 'A research run is already in progress.' });
    researchRunning = true;
    const controller = new AbortController();
    response.on('close', () => controller.abort());
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180_000)]);
      const scenario = await researchScenario(query, { signal });
      if (!response.destroyed) sendJson(response, 200, { scenario });
    } catch (error) {
      if (!response.destroyed) {
        console.error('Research failed:', error.message);
        const timedOut = error.name === 'TimeoutError';
        let message = 'Research could not complete. Check the provider configuration or try a narrower question.';
        if (timedOut) message = 'Research timed out. Try a narrower question.';
        if (error.providerStatus === 401) message = 'OpenAI rejected the configured API key. Update OPENAI_API_KEY and restart Forecast.';
        if (error.providerStatus === 429) message = 'OpenAI reached a rate or usage limit. Check the project limits or retry later.';
        sendJson(response, timedOut ? 504 : 502, { error: message });
      }
    } finally {
      researchRunning = false;
    }
    return;
  }
  const file = request.method === 'GET' && publicFiles.get(path);
  if (!file) return sendJson(response, 404, { error: 'Page not found.' });
  try {
    const body = await readFile(new URL(`../public/${file[0]}`, import.meta.url));
    response.writeHead(200, { 'Content-Type': `${file[1]}; charset=utf-8` });
    response.end(body);
  } catch {
    sendJson(response, 500, { error: 'Unable to load the application.' });
  }
});

const port = Number(process.env.PORT ?? 3000);
server.listen(port, '127.0.0.1', () => {
  console.log(`Forecast is running at http://127.0.0.1:${server.address().port}`);
});
