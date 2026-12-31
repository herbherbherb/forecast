# Forecast

Forecast investigates whether a starting event A could plausibly lead to an outcome B. It shows the proposed mechanisms, evidence, assumptions, competing explanations, and unresolved questions.

## Run locally

Use Node.js 20 or newer. Run `npm start` and open `http://127.0.0.1:3000`.

The **Research** tab opens an editable briefing: event, outcome, time horizon, and up to three approved questions. **Open illustrative example** demonstrates a hypothetical Strait of Hormuz reopening and lower Brent oil prices without an API key. It uses fixed, labeled contextual evidence and the same saved-run and progress interfaces as live research.

For live research, set `OPENAI_API_KEY` in the server environment and restart. The default model is `gpt-5-mini`; `OPENAI_MODEL` can select another model supporting web search and structured output. Merely opening the app does not start provider requests.

## Research harness

One scenario owner updates a compact evidence assessment after each approved question. Questions run sequentially with forward, backward, or challenge perspectives. Backward research starts from the outcome independently of the forward findings. Each researcher returns a bounded evidence packet; the owner receives the previous assessment and the new packet, rather than accumulating transcripts.

Each run allows at most three questions and two web-search tool calls per question, with a six-minute research deadline and a 28,000-character limit on each request's active input. The owner can stop early with a stated reason. Findings can support a conditional path, leave it inconclusive, or reject it; an unsupported assessment completes without a fabricated graph. Source references and any graph are validated before display.

Progress and findings stream to the UI. Runs are saved in `.forecast/runs/` (ignored by Git), remain available after a page refresh, and continue when a browser disconnects. **Cancel run** aborts research explicitly. Runs interrupted by a server restart retain their evidence and are marked interrupted; they are not silently restarted.

## Explore the results

Open **Causal paths** to inspect the hypothetical Hormuz and policy-rate examples, or select **View causal graph** in a research run. Select nodes to inspect sources and rival explanations. **Fork scenario** lets you change declared assumptions and compare the qualitative branch effects with the reference; a new research run is needed to reassess the evidence.

**Portfolio stress** reprices an illustrative equity position, protective put, and cash across market shocks. Holdings are current dollar values. The stress model is separate from the causal graph and does not infer a probability for a named event. This version does not estimate event probabilities or price distributions.

Run `npm test` for the harness regression checks. Tests use mocked provider responses and require no API key.
