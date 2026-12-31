const TERMINAL = new Set(['completed', 'failed', 'cancelled', 'interrupted']);
const STORAGE_KEY = 'forecast.selectedResearchRun';
const ANGLES = ['forward', 'backward', 'challenge'];

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);
const label = (value) => String(value || 'unknown').replace(/[_-]/g, ' ').replace(/^./, (character) => character.toUpperCase());
const items = (value) => Array.isArray(value) ? value : [];

function safeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function sourceLink(source) {
  const title = escapeHtml(source.title || source.publisher || 'Source');
  const publisher = source.publisher ? ` <span>${escapeHtml(source.publisher)}</span>` : '';
  const url = safeUrl(source.url);
  return url
    ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${title}${publisher} ↗</a>`
    : `<span>${title}${publisher}</span>`;
}

function suggestedQuestions(event, outcome, horizon) {
  const start = event.trim() || 'the starting event';
  const target = outcome.trim() || 'the target outcome';
  const timeframe = horizon.trim() ? ` over ${horizon.trim()}` : '';
  return [
    { angle: 'forward', question: `What mechanisms could connect ${start} to ${target}${timeframe}?`.slice(0, 600) },
    { angle: 'backward', question: `What evidence and independent causes could lead to ${target}${timeframe}?`.slice(0, 600) },
    { angle: 'challenge', question: `What evidence or competing explanations could challenge the link between ${start} and ${target}${timeframe}?`.slice(0, 600) },
  ];
}

async function request(path, options) {
  const response = await fetch(path, options);
  let body;
  try { body = await response.json(); } catch { body = {}; }
  if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : `Request failed (${response.status}).`);
  return body;
}

function renderRun(run, cancellationPending = false) {
  if (!run) return '<div class="research-empty"><span aria-hidden="true">↗</span><h3>Evidence will appear here</h3><p>Start live research or open the illustrative example to inspect a run.</p></div>';
  const questions = items(run.questions);
  const sources = items(run.sources);
  const sourceMap = new Map(sources.map((source) => [source.id, source]));
  const finished = questions.filter((question) => ['completed', 'skipped'].includes(question.status)).length;
  const mode = run.mode === 'sample' ? 'Illustrative example' : 'Live research';
  const progress = `${finished} of ${questions.length} questions finished`;
  const questionMarkup = questions.map((question, index) => {
    const claims = items(question.claims).map((claim) => {
      const linked = items(claim.sourceIds).map((id) => sourceMap.get(id)).filter(Boolean);
      return `<li><p>${escapeHtml(claim.claim)}</p>${claim.limitation ? `<p class="research-limitation"><strong>Limitation:</strong> ${escapeHtml(claim.limitation)}</p>` : ''}<div class="research-claim-sources">${linked.length ? linked.map(sourceLink).join('') : '<span>No linked sources</span>'}</div></li>`;
    }).join('');
    return `<article class="research-question"><div class="research-question-top"><span class="research-number">${String(index + 1).padStart(2, '0')}</span><div><p class="research-kicker">${escapeHtml(label(question.angle))}</p><h4>${escapeHtml(question.question)}</h4></div><span class="research-status-pill">${escapeHtml(label(question.status))}</span></div>${question.summary ? `<p class="research-summary">${escapeHtml(question.summary)}</p>` : ''}${claims ? `<ul class="research-claims">${claims}</ul>` : ''}</article>`;
  }).join('');
  const assessment = run.assessment;
  const list = (values) => `<ul>${items(values).map((value) => `<li>${escapeHtml(value)}</li>`).join('')}</ul>`;
  const assessmentMarkup = assessment
    ? `<div class="research-assessment"><div class="research-subheading"><h3>Assessment</h3><span class="research-verdict">${escapeHtml(label(assessment.verdict))}</span></div><p>${escapeHtml(assessment.summary)}</p>${items(assessment.openQuestions).length ? `<h4>Unresolved questions</h4>${list(assessment.openQuestions)}` : ''}${items(assessment.competingExplanations).length ? `<h4>Competing explanations</h4>${list(assessment.competingExplanations)}` : ''}</div>`
    : '<div class="research-assessment research-awaiting"><h3>Assessment</h3><p>The assessment will appear as evidence is evaluated.</p></div>';
  const activity = items(run.activity).slice(-8).reverse();
  return `<div class="research-run-header"><div><div class="research-run-tags"><span class="research-mode ${run.mode === 'sample' ? 'research-mode-sample' : ''}">${mode}</span><span class="research-status-pill">${escapeHtml(label(run.status))}</span></div><h3>${escapeHtml(run.event)}</h3><p><span>Target</span> ${escapeHtml(run.outcome)}</p>${run.horizon ? `<p><span>Horizon</span> ${escapeHtml(run.horizon)}</p>` : ''}</div>${!TERMINAL.has(run.status) ? `<button type="button" class="button secondary compact" data-research-action="cancel" ${cancellationPending ? 'disabled' : ''}>${cancellationPending ? 'Cancelling…' : 'Cancel run'}</button>` : ''}</div>
    ${run.mode === 'sample' ? '<p class="research-example-note">This is a fixed illustrative example, not live research.</p>' : ''}
    <div class="research-progress"><div><strong>${escapeHtml(label(run.phase || run.status))}</strong><span>${escapeHtml(progress)}</span></div><progress max="${Math.max(questions.length, 1)}" value="${finished}" aria-label="${escapeHtml(progress)}"></progress></div>
    ${run.error ? `<p class="research-error" role="alert">${escapeHtml(run.error)}</p>` : ''}
    <div class="research-subheading research-evidence-heading"><h3>Evidence by question</h3><span>${questions.length} questions</span></div>
    <div class="research-question-list">${questionMarkup || '<p class="research-muted">Questions will appear when the run starts.</p>'}</div>
    ${assessmentMarkup}
    ${run.scenario && run.status === 'completed' ? `<div class="research-graph-callout"><div><strong>Conditional causal graph available</strong><p>This graph describes a possible path under the stated assumptions.</p></div><button type="button" class="button primary compact" data-research-action="graph">View causal graph ↗</button></div>` : run.scenario && !TERMINAL.has(run.status) ? '<p class="research-example-note">A candidate path is still being assessed. The graph will be available when research completes.</p>' : ''}
    ${sources.length ? `<details class="research-details" data-research-details="sources"><summary>All sources <span>${sources.length}</span></summary><div class="research-source-list">${sources.map(sourceLink).join('')}</div></details>` : ''}
    ${activity.length ? `<details class="research-details" data-research-details="activity"><summary>Recent activity</summary><ol class="research-activity">${activity.map((entry) => `<li><span>${escapeHtml(entry.time || '')}</span> ${escapeHtml(entry.message)}</li>`).join('')}</ol></details>` : ''}`;
}

export function initializeResearch({ onScenario } = {}) {
  const root = document.getElementById('research-view');
  if (!root) throw new Error('Research view is missing.');
  root.innerHTML = `<div class="research-intro"><div><p class="eyebrow">RESEARCH WORKSPACE</p><h2>From question to evidence</h2><p>Define a starting event and an outcome, then follow the evidence as each question is researched.</p><p>One scenario owner · up to three approved questions · assessment updated after each question.</p></div><div class="research-intro-note"><span aria-hidden="true">✳</span> Research produces a conditional assessment, not a prediction.</div></div>
    <div class="research-layout"><section class="panel briefing-panel" aria-labelledby="briefing-heading"><div class="briefing-content"><div class="briefing-title"><div><p class="eyebrow">01 / BRIEFING</p><h3 id="briefing-heading">Define the question</h3></div><span class="briefing-editable">EDITABLE</span></div><p class="briefing-description">Describe the hypothetical event and the outcome you want to examine.</p>
      <form id="briefing-form"><label for="briefing-event">Starting event <span>Required</span></label><textarea id="briefing-event" name="event" rows="3" required maxlength="600">A sustained reopening of the Strait of Hormuz to commercial shipping</textarea>
      <div class="briefing-arrow" aria-hidden="true">↓</div><label for="briefing-outcome">Target outcome <span>Required</span></label><textarea id="briefing-outcome" name="outcome" rows="2" required maxlength="600">Brent crude oil prices decrease</textarea>
      <label for="briefing-horizon">Time horizon <span>Required</span></label><input id="briefing-horizon" name="horizon" type="text" required maxlength="160" value="the following 30 days">
      <div class="briefing-plan-heading"><div><h4>Research plan</h4><p>Suggested briefing · edit up to three questions</p></div><button class="briefing-text-button" type="button" data-briefing-action="suggest">Refresh suggestions</button></div><p class="briefing-plan-help">Suggestions are templates based on your inputs; they do not call a model.</p><div id="briefing-questions"></div><button class="briefing-add" type="button" data-briefing-action="add">＋ Add question</button>
      <p class="briefing-feedback" id="briefing-feedback" role="status"></p><button type="submit" class="button primary briefing-submit" disabled>Start live research ↗</button><p class="briefing-config" id="briefing-config" role="status">Checking live research availability…</p></form><div class="briefing-example"><p>Explore the workspace with fixed illustrative data.</p><button type="button" class="button secondary" data-briefing-action="sample">Open illustrative example</button></div></div></section>
    <div class="research-right"><section class="panel research-results" aria-labelledby="research-results-heading"><header class="research-results-header"><div><p class="eyebrow">02 / EVIDENCE</p><h2 id="research-results-heading">Research run</h2></div><span class="research-connection" id="research-connection" role="status"></span></header><div id="research-run" aria-live="polite"></div></section><section class="panel research-history" aria-labelledby="research-history-heading"><div class="research-history-heading"><div><p class="eyebrow">YOUR WORKSPACE</p><h2 id="research-history-heading">Recent runs</h2></div><button type="button" class="briefing-text-button" data-research-action="refresh">Refresh</button></div><div id="research-history-list"><p class="research-muted">No runs yet.</p></div></section></div></div>`;

  const form = root.querySelector('#briefing-form');
  const eventInput = root.querySelector('#briefing-event');
  const outcomeInput = root.querySelector('#briefing-outcome');
  const horizonInput = root.querySelector('#briefing-horizon');
  const questionList = root.querySelector('#briefing-questions');
  const feedback = root.querySelector('#briefing-feedback');
  const configText = root.querySelector('#briefing-config');
  const submit = form.querySelector('[type="submit"]');
  const runPanel = root.querySelector('#research-run');
  const historyPanel = root.querySelector('#research-history-list');
  const connection = root.querySelector('#research-connection');
  let selected = null;
  let run = null;
  let stream = null;
  let liveAvailable = false;
  let busy = false;
  let disposed = false;
  let selectionVersion = 0;
  let historyVersion = 0;
  const pendingCancellations = new Set();

  function renderQuestions(questions) {
    questionList.innerHTML = questions.map((question, index) => `<div class="briefing-question"><div class="briefing-question-bar"><label for="briefing-question-${index}">Question ${index + 1}</label><button type="button" class="briefing-text-button" data-briefing-action="remove" data-index="${index}" ${questions.length === 1 ? 'disabled' : ''} aria-label="Remove question ${index + 1}">Remove</button></div><label class="briefing-sr-only" for="briefing-angle-${index}">Angle for question ${index + 1}</label><select id="briefing-angle-${index}" data-angle>${ANGLES.map((angle) => `<option value="${angle}" ${angle === question.angle ? 'selected' : ''}>${label(angle)}</option>`).join('')}</select><textarea id="briefing-question-${index}" data-question rows="3" required maxlength="600">${escapeHtml(question.question)}</textarea></div>`).join('');
    root.querySelector('[data-briefing-action="add"]').disabled = questions.length >= 3;
  }
  function currentQuestions() {
    return Array.from(questionList.querySelectorAll('.briefing-question'), (element) => ({ angle: element.querySelector('[data-angle]').value, question: element.querySelector('[data-question]').value }));
  }
  function setBusy(value) {
    busy = value;
    submit.disabled = busy || !liveAvailable;
    root.querySelector('[data-briefing-action="sample"]').disabled = busy;
  }
  function remember(id) {
    try { if (id) localStorage.setItem(STORAGE_KEY, id); else localStorage.removeItem(STORAGE_KEY); } catch { /* Storage is optional. */ }
  }
  function storedId() {
    try { return localStorage.getItem(STORAGE_KEY); } catch { return null; }
  }
  function highlightSelected() {
    historyPanel.querySelectorAll('[data-run-id]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.runId === selected));
    });
  }
  function closeStream() {
    if (stream) stream.close();
    stream = null;
  }
  function showRun(next) {
    if (disposed || !next || next.id !== selected) return;
    if (run && run.id === next.id && Number.isFinite(run.sequence) && Number.isFinite(next.sequence) && next.sequence < run.sequence) return;
    const openDetails = new Set(Array.from(runPanel.querySelectorAll('details[open][data-research-details]'), (detail) => detail.dataset.researchDetails));
    run = next;
    runPanel.innerHTML = renderRun(run, pendingCancellations.has(run.id));
    runPanel.querySelectorAll('details[data-research-details]').forEach((detail) => {
      detail.open = openDetails.has(detail.dataset.researchDetails);
    });
    if (TERMINAL.has(run.status)) {
      closeStream();
      connection.textContent = '';
    }
  }
  function subscribe(id) {
    closeStream();
    if (disposed || !run || TERMINAL.has(run.status)) return;
    try {
      const source = new EventSource(`/api/runs/${encodeURIComponent(id)}/events`);
      stream = source;
      connection.textContent = 'Connecting to updates…';
      source.onopen = () => { if (stream === source) connection.textContent = 'Live updates connected'; };
      source.onerror = () => { if (stream === source) connection.textContent = 'Connection interrupted; reconnecting…'; };
      source.addEventListener('snapshot', (event) => {
        if (stream !== source || selected !== id) return;
        try {
          const snapshot = JSON.parse(event.data);
          showRun(snapshot);
          if (TERMINAL.has(snapshot.status)) refreshHistory();
        } catch { connection.textContent = 'Unable to read an update; waiting for the next one.'; }
      });
    } catch {
      connection.textContent = 'Updates unavailable. Refresh the run to retry.';
    }
  }
  async function selectRun(id) {
    const version = ++selectionVersion;
    selected = id;
    highlightSelected();
    run = null;
    remember(id);
    closeStream();
    connection.textContent = '';
    runPanel.innerHTML = '<p class="research-loading">Loading run…</p>';
    try {
      const result = await request(`/api/runs/${encodeURIComponent(id)}`);
      if (disposed || version !== selectionVersion) return;
      if (!result.run) throw new Error('Run data is unavailable.');
      showRun(result.run);
      subscribe(id);
    } catch (error) {
      if (!disposed && version === selectionVersion) runPanel.innerHTML = `<p class="research-error" role="alert">${escapeHtml(error.message)}</p>`;
    }
  }
  async function refreshHistory({ selectInitial = false } = {}) {
    const version = ++historyVersion;
    try {
      const result = await request('/api/runs');
      if (disposed || version !== historyVersion) return;
      const runs = items(result.runs);
      historyPanel.innerHTML = runs.length ? runs.map((entry) => `<button type="button" class="research-history-item" data-run-id="${escapeHtml(entry.id)}" aria-pressed="${entry.id === selected}"><span class="research-history-main"><strong>${escapeHtml(entry.event || 'Untitled run')}</strong><small>${escapeHtml(entry.outcome || '')}</small></span><span class="research-history-meta"><span>${entry.mode === 'sample' ? 'Example' : 'Live'} · ${escapeHtml(label(entry.status))}</span><span>${escapeHtml(entry.updatedAt || entry.createdAt || '')}</span></span></button>`).join('') : '<p class="research-muted">No runs yet.</p>';
      if (selectInitial && !selected) {
        const stored = storedId();
        const id = runs.find((entry) => entry.id === stored)?.id || runs[0]?.id;
        if (id) selectRun(id);
      }
    } catch (error) {
      if (!disposed && version === historyVersion) historyPanel.innerHTML = `<p class="research-error" role="status">Could not load runs: ${escapeHtml(error.message)}</p>`;
    }
  }
  async function start(payload) {
    if (busy) return;
    setBusy(true);
    feedback.textContent = '';
    try {
      const result = await request('/api/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (disposed) return;
      if (!result.run || !result.run.id) throw new Error('The run could not be started.');
      selectionVersion++;
      selected = result.run.id;
      highlightSelected();
      run = null;
      remember(selected);
      showRun(result.run);
      subscribe(selected);
      refreshHistory();
    } catch (error) {
      if (!disposed) feedback.textContent = error.message;
    } finally { if (!disposed) setBusy(false); }
  }
  async function cancelRun() {
    if (!selected || !run || TERMINAL.has(run.status) || pendingCancellations.has(selected)) return;
    const id = selected;
    pendingCancellations.add(id);
    showRun(run);
    try {
      const result = await request(`/api/runs/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
      if (!disposed && selected === id && result.run) { showRun(result.run); refreshHistory(); }
    } catch (error) {
      if (!disposed && selected === id) connection.textContent = `Could not cancel: ${error.message}`;
    } finally {
      pendingCancellations.delete(id);
      if (!disposed && selected === id && run?.id === id) showRun(run);
    }
  }
  const onSubmit = (event) => {
    event.preventDefault();
    if (!liveAvailable || busy) return;
    const questions = currentQuestions().map((question) => ({ ...question, question: question.question.trim() }));
    const eventText = eventInput.value.trim();
    const outcome = outcomeInput.value.trim();
    const horizon = horizonInput.value.trim();
    if (!eventText || !outcome || !horizon || questions.some((question) => !question.question)) { feedback.textContent = 'Enter an event, an outcome, a time horizon, and text for every question.'; return; }
    if (eventText.length > 600 || outcome.length > 600 || horizon.length > 160 || questions.some((question) => question.question.length > 600)) { feedback.textContent = 'Check the length of the briefing fields.'; return; }
    start({ event: eventText, outcome, horizon, questions, mode: 'live' });
  };
  const onClick = (event) => {
    const button = event.target.closest('button');
    if (!button || !root.contains(button)) return;
    const action = button.dataset.briefingAction;
    if (action === 'suggest') renderQuestions(suggestedQuestions(eventInput.value, outcomeInput.value, horizonInput.value));
    if (action === 'add') { const questions = currentQuestions(); if (questions.length < 3) renderQuestions([...questions, { angle: 'forward', question: '' }]); }
    if (action === 'remove') { const questions = currentQuestions(); if (questions.length > 1) { questions.splice(Number(button.dataset.index), 1); renderQuestions(questions); } }
    if (action === 'sample') start({ mode: 'sample' });
    if (button.dataset.runId) { selectRun(button.dataset.runId); refreshHistory(); }
    if (button.dataset.researchAction === 'refresh') { if (selected) selectRun(selected); refreshHistory(); }
    if (button.dataset.researchAction === 'cancel') cancelRun();
    if (button.dataset.researchAction === 'graph' && run?.status === 'completed' && run.scenario && typeof onScenario === 'function') onScenario(run.scenario, run);
  };
  form.addEventListener('submit', onSubmit);
  root.addEventListener('click', onClick);
  renderQuestions(suggestedQuestions(eventInput.value, outcomeInput.value, horizonInput.value));
  runPanel.innerHTML = renderRun(null);

  return {
    open() {
      if (disposed) return;
      request('/api/config').then((config) => {
        if (disposed) return;
        liveAvailable = config.liveResearch === true;
        configText.textContent = liveAvailable ? 'Live research is available.' : 'Set OPENAI_API_KEY and restart to enable live research.';
        setBusy(busy);
      }).catch((error) => {
        if (disposed) return;
        liveAvailable = false;
        configText.textContent = `Unable to check live research: ${error.message}`;
        setBusy(busy);
      });
      refreshHistory({ selectInitial: true });
      if (selected) selectRun(selected);
    },
    dispose() {
      disposed = true;
      selectionVersion++;
      historyVersion++;
      closeStream();
      form.removeEventListener('submit', onSubmit);
      root.removeEventListener('click', onClick);
    },
  };
}
