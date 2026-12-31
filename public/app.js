import { SCENARIOS } from './scenarios.js';
import { DEFAULT_POSITIONS, STRESS_PRESETS, stressPortfolio, suggestedPreset } from './stress.js';

const $ = (id) => document.getElementById(id);
const scenarios = new Map(Object.entries(SCENARIOS));
const states = new Map();
let scenarioId = scenarios.keys().next().value;
let view = 'explore';
let liveResearch = false;
let researchRequest;
let liveRuns = 0;
let payoff;
let graphInstance;
let appliedShock = '';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const money = (value) => currency.format(value);
const signedMoney = (value) => (value > 0 ? '+' : '') + money(value);

function escape(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function sourceUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'http:') return escape(url.href);
  } catch { /* A source can be shown without a usable link. */ }
  return '';
}

function activeState(scenario) {
  if (!states.has(scenarioId)) {
    const edge = scenario.edges[0];
    states.set(scenarioId, {
      selected: edge?.to ?? 'starting-event', edge: edge ? 0 : null,
      version: 'reference', edits: {}, compare: false,
    });
  }
  return states.get(scenarioId);
}

function setView(next) {
  view = next;
  $('explore-view').hidden = view !== 'explore';
  $('stress-view').hidden = view !== 'stress';
  for (const name of ['explore', 'stress']) {
    const tab = $(`${name}-tab`);
    tab.classList.toggle('active', view === name);
    if (view === name) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  if (view === 'stress') {
    renderStressReference();
    updateStress();
  } else {
    drawGraph();
  }
}

function renderPicker() {
  $('scenario-picker').innerHTML = [...scenarios].map(([id, scenario]) => `
    <button type="button" class="scenario-choice ${id === scenarioId ? 'chosen' : ''}" data-scenario="${escape(id)}" aria-pressed="${id === scenarioId}">
      <span class="scenario-icon ${id === 'studio' ? 'studio-icon' : ''}" aria-hidden="true">${id === 'fifa' ? '◎' : id === 'studio' ? '▥' : '⌘'}</span>
      <span class="scenario-text"><strong>${escape(scenario.title)}</strong><small>${escape(scenario.subtitle || 'Live research')}</small></span>
      <span class="choice-arrow" aria-hidden="true">${id === scenarioId ? '●' : '↗'}</span>
    </button>`).join('');
}

function pathsFor(scenario, nodeId, activeEdge) {
  function walk(start, direction) {
    const visited = new Set([start]);
    const connections = new Set();
    const pending = [start];
    while (pending.length) {
      const node = pending.pop();
      scenario.edges.forEach((edge, index) => {
        const match = direction === 'up' ? edge.to === node : edge.from === node;
        if (!match) return;
        const next = direction === 'up' ? edge.from : edge.to;
        connections.add(index);
        if (!visited.has(next)) {
          visited.add(next);
          pending.push(next);
        }
      });
    }
    return { visited, connections };
  }
  const link = scenario.edges[activeEdge];
  const upstream = walk(link?.from ?? nodeId, 'up');
  const downstream = walk(link?.to ?? nodeId, 'down');
  return {
    nodes: new Set([...upstream.visited, ...downstream.visited]),
    edges: new Set([...upstream.connections, ...downstream.connections, activeEdge]),
  };
}

function affectedNodes(scenario, state) {
  const ids = new Set();
  for (const assumption of scenario.assumptions) {
    if (state.edits[assumption.id] === undefined || state.edits[assumption.id] === assumption.defaultIndex) continue;
    for (const id of assumption.affectedNodeIds ?? []) ids.add(id);
  }
  return ids;
}

function branchImpacts(scenario, state, nodeId) {
  if (state.version !== 'fork') return [];
  return scenario.assumptions.filter((item) =>
    item.affectedNodeIds?.includes(nodeId) && state.edits[item.id] !== undefined && state.edits[item.id] !== item.defaultIndex)
    .map((item) => item.impactByOption[state.edits[item.id]]);
}

function renderScenario() {
  const scenario = scenarios.get(scenarioId);
  const graphScrollLeft = graphInstance?.scenario === scenario
    ? $('scenario-content').querySelector('.graph-scroll').scrollLeft : 0;
  const state = activeState(scenario);
  const highlight = pathsFor(scenario, state.selected, state.edge);
  const changed = state.version === 'fork' ? affectedNodes(scenario, state) : new Set();
  const headings = { event: 'EVENT A', mechanism: 'MECHANISMS', outcome: 'OUTCOMES' };
  const symbols = { event: 'ϟ', mechanism: '◇', outcome: '↗' };
  $('scenario-content').innerHTML = `
    <div class="explorer-grid">
      <section class="panel graph-panel" aria-labelledby="graph-heading">
        <header class="panel-header">
          <div><p class="eyebrow">SCENARIO MAP</p><h2 id="graph-heading">Causal paths</h2></div>
          <button type="button" class="button secondary compact" data-action="assumptions"><span aria-hidden="true">⑂</span> ${state.version === 'fork' ? 'Edit branch' : 'Fork scenario'}</button>
        </header>
        <div class="graph-context"><span class="version"><i class="dot ${state.version === 'fork' ? 'dot-amber' : 'dot-brand'}"></i> ${state.version === 'fork' ? 'Edited branch' : 'Reference scenario'}</span><span>${escape(scenario.horizon)}</span></div>
        <p class="premise">${escape(scenario.premise)}</p>
        <div class="graph-scroll">
          <div class="graph" id="scenario-graph">
            <canvas id="graph-lines" aria-hidden="true"></canvas>
            ${Object.entries(headings).map(([kind, heading]) => `<div class="graph-column">
              <h3>${heading}</h3><div class="graph-stack">
              ${scenario.nodes.filter((node) => node.kind === kind).map((node) => `
                <button type="button" class="graph-node ${escape(kind)} ${highlight.nodes.has(node.id) ? 'on-path' : ''} ${state.selected === node.id ? 'selected' : ''} ${changed.has(node.id) ? 'edited' : ''}"
                  data-node="${escape(node.id)}" aria-pressed="${state.selected === node.id}">
                  <span class="node-icon" aria-hidden="true">${symbols[kind]}</span><span>${escape(node.label)}</span>${changed.has(node.id) ? '<span class="edit-mark" title="Assumption changed" aria-label="Assumption changed"></span>' : ''}
                </button>`).join('')}
              </div></div>`).join('')}
          </div>
        </div>
        <div class="graph-footer"><span><i class="dot dot-brand"></i> Selected path</span><span><i class="dot dot-neutral"></i> Other path</span>${changed.size ? '<span><i class="dot dot-amber"></i> Assumption changed</span>' : ''}</div>
      </section>
      <aside class="panel audit-panel" aria-label="Evidence and assumptions">
        <header class="panel-header"><div><p class="eyebrow">PATH AUDIT</p><h2 id="audit-heading">Evidence</h2></div><span class="audit-icon" aria-hidden="true">≡</span></header>
        <div class="audit-body" id="audit-body"></div>
      </aside>
    </div>
    <section class="outcomes-section" aria-labelledby="outcomes-heading">
      <header class="outcomes-header"><div><p class="eyebrow">TRADE RESEARCH</p><h2 id="outcomes-heading">Downstream outcomes</h2></div><span class="outcome-count">${scenario.outcomes.length} candidates</span></header>
      <div class="outcomes-grid">${scenario.outcomes.map((outcome) => `
        <button type="button" class="panel outcome-card" data-outcome="${escape(outcome.nodeId)}">
          <span class="outcome-top"><span>${escape(outcome.instrument)}</span><span class="outcome-arrow" aria-hidden="true">↗</span></span>
          <strong>${escape(outcome.label)}</strong><span class="outcome-direction">${escape(outcome.direction)} <span aria-hidden="true">·</span> ${escape(outcome.horizon)}</span>
          <span class="outcome-signal"><b>Watch</b> ${escape(outcome.signal)}</span>
          ${branchImpacts(scenario, state, outcome.nodeId).map((impact) => `<span class="outcome-impact"><b>Branch effect</b> ${escape(impact)}</span>`).join('')}
        </button>`).join('')}</div>
    </section>`;
  $('scenario-content').querySelector('.graph-scroll').scrollLeft = graphScrollLeft;
  renderAudit(scenario, state);
  graphInstance = { scenario, highlight };
  drawGraph();
}

function renderAudit(scenario, state) {
  if (state.compare) return renderAssumptions(scenario, state);
  const selected = scenario.nodes.find((node) => node.id === state.selected);
  const relevant = scenario.edges.map((edge, index) => ({ ...edge, index })).filter((edge) => edge.to === selected.id || edge.from === selected.id);
  const edge = scenario.edges[state.edge];
  const outcome = scenario.outcomes.find((item) => item.nodeId === selected.id);
  const label = (id) => scenario.nodes.find((node) => node.id === id)?.label ?? id;
  const sources = edge ? edge.sourceIds.map((id) => scenario.sources.find((source) => source.id === id)).filter(Boolean) : [];
  const impacts = branchImpacts(scenario, state, selected.id);
  $('audit-body').innerHTML = `
    <p class="node-type">${escape(selected.kind)}</p><h3>${escape(selected.label)}</h3><p class="node-detail">${escape(selected.detail)}</p>
    ${impacts.map((impact) => `<p class="audit-note">${escape(impact)}</p>`).join('')}
    ${relevant.length > 1 ? `<label class="link-select-label" for="audit-link">Link to inspect</label><select id="audit-link">${relevant.map((item) => `
      <option value="${item.index}" ${state.edge === item.index ? 'selected' : ''}>${escape(label(item.from))} → ${escape(label(item.to))}</option>`).join('')}</select>` : ''}
    ${edge ? `<div class="audit-link-title"><span aria-hidden="true">↳</span> ${escape(label(edge.from))} → ${escape(label(edge.to))}</div>
      <dl class="audit-facts"><dt>Mechanism</dt><dd>${escape(edge.mechanism)}</dd><dt>Assumption</dt><dd>${escape(edge.assumption)}</dd><dt>What to watch</dt><dd>${escape(edge.watch)}</dd>
      ${outcome ? `<dt>Competing explanation</dt><dd>${escape(outcome.rival)}</dd>` : ''}</dl>
      <div class="sources"><h4>Sources <span>${sources.length}</span></h4>${sources.length ? sources.map((source) => {
        const url = sourceUrl(source.url);
        const title = `<span>${escape(source.title)}</span><small>${escape(source.publisher)}</small>`;
        return `<div class="source">${url ? `<a href="${url}" target="_blank" rel="noopener noreferrer">${title}<span class="source-arrow" aria-hidden="true">↗</span></a>` : title}<p>${escape(source.note)}</p></div>`;
      }).join('') : '<p class="muted">No source attached to this link.</p>'}</div>` : ''}`;
}

function renderAssumptions(scenario, state) {
  $('audit-body').innerHTML = `
    <div class="branch-title"><h3>Scenario assumptions</h3><button type="button" class="icon-button" data-action="evidence" aria-label="Return to evidence">×</button></div>
    ${scenario.assumptions.length ? `<div class="branches" aria-label="Scenario version">
      <button type="button" class="button ${state.version === 'reference' ? 'active-version' : 'secondary'}" data-version="reference" aria-pressed="${state.version === 'reference'}">Reference</button>
      <button type="button" class="button ${state.version === 'fork' ? 'active-version' : 'secondary'}" data-version="fork" aria-pressed="${state.version === 'fork'}">Working branch</button>
    </div>${scenario.assumptions.map((item, index) => {
      const selected = (state.version === 'fork' ? state.edits[item.id] : undefined) ?? item.defaultIndex;
      return `<div class="assumption"><label for="assumption-${index}">${escape(item.label)}</label>
        <select id="assumption-${index}" data-assumption="${escape(item.id)}">${item.options.map((option, optionIndex) => `<option value="${optionIndex}" ${optionIndex === selected ? 'selected' : ''}>${escape(option)}</option>`).join('')}</select>
        <p class="control-help">Reference: ${escape(item.options[item.defaultIndex])}</p>
        <p class="branch-impact">${escape(item.impactByOption[selected])}</p></div>`;
    }).join('')}` : '<p class="muted">This research run has no editable assumptions.</p>'}
    <button type="button" class="button secondary stress-shortcut" data-action="stress">Stress the portfolio <span aria-hidden="true">↗</span></button>`;
}

function selectNode(nodeId) {
  const scenario = scenarios.get(scenarioId);
  const state = activeState(scenario);
  state.compare = false;
  state.selected = nodeId;
  let edge = scenario.edges.findIndex((link) => link.to === nodeId);
  if (edge < 0) edge = scenario.edges.findIndex((link) => link.from === nodeId);
  state.edge = edge < 0 ? null : edge;
  renderScenario();
}

function prepareCanvas(canvas) {
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return null;
  const scale = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.round(bounds.width * scale);
  canvas.height = Math.round(bounds.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  return { ctx, bounds };
}

function drawGraph() {
  const canvas = $('graph-lines');
  if (view !== 'explore' || !canvas || !graphInstance) return;
  const surface = prepareCanvas(canvas);
  if (!surface) return;
  const { ctx, bounds } = surface;
  const nodes = new Map([...$('scenario-graph').querySelectorAll('[data-node]')].map((node) => [node.dataset.node, node.getBoundingClientRect()]));
  const { scenario, highlight } = graphInstance;
  for (const active of [false, true]) {
    scenario.edges.forEach((edge, index) => {
      if (highlight.edges.has(index) !== active) return;
      const source = nodes.get(edge.from);
      const target = nodes.get(edge.to);
      if (!source || !target) return;
      const left = source.right - bounds.left;
      const start = source.top + source.height / 2 - bounds.top;
      const right = target.left - bounds.left;
      const end = target.top + target.height / 2 - bounds.top;
      const bend = right > left ? (left + right) / 2 : left + 19;
      ctx.beginPath();
      ctx.moveTo(left, start);
      if (right > left) ctx.bezierCurveTo(bend, start, bend, end, right, end);
      else ctx.bezierCurveTo(bend, start, bend, end, target.right - bounds.left, end);
      ctx.strokeStyle = active ? '#a99aff' : '#444254';
      ctx.lineWidth = active ? 1.55 : 1;
      ctx.stroke();
    });
  }
}

function renderStressReference() {
  const scenario = scenarios.get(scenarioId);
  $('stress-reference').innerHTML = `<span class="reference-icon" aria-hidden="true">⑂</span><div><strong>Reference scenario</strong><span>${escape(scenario.title)}</span></div><button type="button" class="text-button" id="back-to-scenario">View causal paths <span aria-hidden="true">↗</span></button>`;
}

function updateStress() {
  const preset = STRESS_PRESETS.find((item) => item.id === $('shock-preset').value);
  const severity = $('severity').valueAsNumber;
  const duration = $('duration').valueAsNumber;
  const budget = $('loss-budget').valueAsNumber;
  const positions = Object.fromEntries(Object.keys(DEFAULT_POSITIONS).map((key) => [key, $(`position-${key}`).valueAsNumber]));
  $('shock-description').textContent = preset.description;
  $('applied-shock').textContent = appliedShock ? `${appliedShock} · ${preset.label}` : preset.label;
  $('severity-value').textContent = `${severity} / 100`;
  $('duration-value').textContent = `${duration} ${duration === 1 ? 'day' : 'days'}`;
  try {
    if (!Number.isFinite(budget) || budget < 0 || budget > 100) throw new Error('Enter a loss limit between 0% and 100%.');
    payoff = stressPortfolio({ preset: preset.id, severity, duration, positions });
  } catch (error) {
    $('stress-error').textContent = error.message;
    $('stress-error').hidden = false;
    $('metrics').innerHTML = '';
    $('stress-conditions').textContent = '';
    $('stress-assumptions').innerHTML = '';
    payoff = null;
    drawPayoff();
    return;
  }
  $('stress-error').hidden = true;
  const percent = Math.abs(payoff.pnl / (positions.stock + positions.put + positions.cash) * 100).toFixed(1);
  const limit = payoff.lossPct > budget ? `${budget}% loss limit exceeded` : `Within ${budget}% loss limit`;
  const metrics = [
    ['Net P&L', signedMoney(payoff.pnl), `${percent}% ${payoff.pnl < 0 ? 'loss' : 'of portfolio value'}`, payoff.pnl < 0 ? 'negative' : payoff.pnl > 0 ? 'positive' : ''],
    ['Hedge P&L', signedMoney(payoff.hedgePnl), 'NFLX put position', payoff.hedgePnl < 0 ? 'negative' : 'positive'],
    ['Liquidity cost', money(payoff.liquidityCost), `${payoff.spreadMultiplier.toFixed(1)}× modeled spread`, ''],
  ];
  $('metrics').innerHTML = metrics.map(([label, value, detail, tone]) => `<div class="metric"><span>${escape(label)}</span><strong class="${tone}">${escape(value)}</strong><small>${escape(detail)}</small></div>`).join('');
  $('stress-conditions').textContent = `NFLX ${payoff.stockShockPct.toFixed(1)}% · Volatility +${payoff.volShock.toFixed(1)} pts · ${limit}`;
  $('stress-conditions').classList.toggle('negative', payoff.lossPct > budget);
  $('stress-assumptions').innerHTML = payoff.assumptions.map((assumption) => `<li>${escape(assumption)}</li>`).join('');
  $('payoff-chart').setAttribute('aria-label', `Payoff by shock severity. Severity ${severity}: portfolio ${signedMoney(payoff.pnl)}, hedge ${signedMoney(payoff.hedgePnl)}, liquidity cost ${money(payoff.liquidityCost)}.`);
  drawPayoff();
}

function drawPayoff() {
  const surface = prepareCanvas($('payoff-chart'));
  if (!surface || !payoff) return;
  const { ctx, bounds: { width, height } } = surface;
  const points = payoff.points;
  const left = width < 400 ? 55 : 67;
  const right = width - 22;
  const top = 20;
  const bottom = height - 37;
  const values = points.flatMap((point) => [point.pnl, point.hedgePnl, 0]);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const cushion = Math.max((high - low) * 0.09, 1);
  const x = (severity) => left + severity / 100 * (right - left);
  const y = (value) => bottom - (value - low + cushion) / (high - low + 2 * cushion) * (bottom - top);
  ctx.font = '10px "IBM Plex Mono", monospace';
  ctx.textBaseline = 'middle';
  const compact = (value) => Math.abs(value) >= 1000 ? `${value < 0 ? '−' : ''}$${(Math.abs(value) / 1000).toPrecision(2)}k` : money(value);
  for (let index = 0; index <= 4; index++) {
    const value = high + cushion - index / 4 * (high - low + 2 * cushion);
    const lineY = top + index / 4 * (bottom - top);
    ctx.strokeStyle = '#2b2935';
    ctx.beginPath(); ctx.moveTo(left, lineY); ctx.lineTo(right, lineY); ctx.stroke();
    ctx.textAlign = 'right'; ctx.fillStyle = '#a39eaf'; ctx.fillText(compact(value), left - 8, lineY);
  }
  ctx.textAlign = 'center';
  for (const tick of [0, 25, 50, 75, 100]) ctx.fillText(String(tick), x(tick), bottom + 16);
  ctx.fillText('Shock severity', (left + right) / 2, bottom + 33);
  for (const [key, color] of [['pnl', '#b2a3ff'], ['hedgePnl', '#69d8b4']]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    points.forEach((point, index) => index ? ctx.lineTo(x(point.severity), y(point[key])) : ctx.moveTo(x(point.severity), y(point[key])));
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(x($('severity').valueAsNumber), y(payoff[key]), 4, 0, 2 * Math.PI); ctx.fill();
  }
}

function initializeStress() {
  $('shock-preset').innerHTML = STRESS_PRESETS.map((item) => `<option value="${escape(item.id)}">${escape(item.label)}</option>`).join('');
  Object.entries(DEFAULT_POSITIONS).forEach(([key, value]) => { $(`position-${key}`).value = value; });
  $('stress-view').addEventListener('input', (event) => {
    if (event.target.id !== 'shock-event') updateStress();
  });
  $('shock-event-form').addEventListener('submit', (event) => {
    event.preventDefault();
    appliedShock = $('shock-event').value.trim();
    const mapping = appliedShock && suggestedPreset(appliedShock);
    if (mapping) $('shock-preset').value = mapping;
    $('shock-mapping').hidden = !appliedShock;
    $('shock-mapping').textContent = mapping ? 'Matched to the shock type below. You can change it.' : 'Applied using the selected shock type. Adjust it to reflect how the event reaches this portfolio.';
    updateStress();
  });
  $('shock-preset').addEventListener('change', () => {
    if (appliedShock) $('shock-mapping').textContent = 'Applied using the selected shock type.';
  });
  $('stress-view').addEventListener('click', (event) => {
    if (event.target.closest('#back-to-scenario')) setView('explore');
  });
}

function showResearchStatus(message, error = false) {
  $('research-status').textContent = message;
  $('research-status').classList.toggle('error', error);
}

async function runResearch(event) {
  event.preventDefault();
  if (!liveResearch || researchRequest) return;
  const request = new AbortController();
  researchRequest = request;
  $('run-research').disabled = true;
  showResearchStatus('Research teams are exploring paths and checking sources. This can take a few minutes.');
  try {
    const response = await fetch('/api/research', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: request.signal,
      body: JSON.stringify({ event: $('research-event').value, outcome: $('research-outcome').value }),
    });
    const { scenario, error } = await response.json();
    if (!response.ok) throw new Error(error || 'Research failed.');
    if (request.signal.aborted) return;
    scenarioId = `live-${++liveRuns}`;
    scenarios.set(scenarioId, scenario);
    renderPicker();
    renderScenario();
    setView('explore');
    $('research-dialog').close();
    $('research-form').reset();
  } catch (error) {
    if (!request.signal.aborted) showResearchStatus(error.message, true);
  } finally {
    if (researchRequest === request) researchRequest = undefined;
    $('run-research').disabled = !liveResearch || Boolean(researchRequest);
  }
}

$('scenario-picker').addEventListener('click', (event) => {
  const button = event.target.closest('[data-scenario]');
  if (!button) return;
  scenarioId = button.dataset.scenario;
  renderPicker();
  renderScenario();
  for (const choice of $('scenario-picker').children) if (choice.dataset.scenario === scenarioId) choice.focus();
});

$('scenario-content').addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const state = activeState(scenarios.get(scenarioId));
  if (button.dataset.node || button.dataset.outcome) {
    const nodeId = button.dataset.node || button.dataset.outcome;
    selectNode(nodeId);
    if (button.dataset.outcome) $('audit-heading').scrollIntoView({ block: 'nearest' });
    const targets = $('scenario-content').querySelectorAll(button.dataset.node ? '[data-node]' : '[data-outcome]');
    for (const target of targets) if ((target.dataset.node ?? target.dataset.outcome) === nodeId) target.focus({ preventScroll: true });
  } else if (button.dataset.action === 'stress') {
    setView('stress');
    $('stress-tab').focus();
  } else if (button.dataset.version) {
    state.version = button.dataset.version;
    renderScenario();
    $('audit-body').querySelector(`[data-version="${state.version}"]`).focus();
  } else if (button.dataset.action === 'assumptions' || button.dataset.action === 'evidence') {
    state.compare = button.dataset.action === 'assumptions';
    renderScenario();
    $('scenario-content').querySelector(state.compare ? '[data-action="evidence"]' : '[data-action="assumptions"]').focus();
  }
});

$('scenario-content').addEventListener('change', (event) => {
  const { target } = event;
  const state = activeState(scenarios.get(scenarioId));
  if (target.id === 'audit-link') state.edge = Number(target.value);
  else if (target.dataset.assumption) {
    state.edits[target.dataset.assumption] = Number(target.value);
    state.version = 'fork';
  } else return;
  renderScenario();
  $(target.id)?.focus();
});

$('explore-tab').addEventListener('click', () => setView('explore'));
$('stress-tab').addEventListener('click', () => setView('stress'));
$('new-research').addEventListener('click', () => {
  showResearchStatus(liveResearch ? '' : 'Live research requires OPENAI_API_KEY on the local server. The sample scenarios are available now.');
  $('run-research').disabled = !liveResearch;
  $('research-dialog').showModal();
});
for (const id of ['cancel-research', 'close-research']) $(id).addEventListener('click', () => $('research-dialog').close());
$('research-dialog').addEventListener('close', () => researchRequest?.abort());
$('research-form').addEventListener('submit', runResearch);
window.addEventListener('resize', () => { if (view === 'explore') drawGraph(); else drawPayoff(); });
document.fonts.ready.then(drawGraph);

initializeStress();
renderPicker();
renderScenario();
fetch('/api/config').then((response) => response.json()).then((config) => {
  liveResearch = config.liveResearch === true;
  if (liveResearch) {
    $('connection').lastChild.textContent = ' Live research configured';
    if ($('research-dialog').open && !researchRequest) {
      showResearchStatus('');
      $('run-research').disabled = false;
    }
  }
}).catch(() => { /* The sample workspace works without a research server. */ });
