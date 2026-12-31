# Forecast

**Portfolio stress rule.** Black swans and other fat-tail events enter as shocks to portfolio exposures. If a user adds an unforeseen event B while exploring A → C, Forecast keeps A → C as the reference scenario and shows how B affects portfolio P&L, liquidity, and hedge payoffs across shock sizes and durations. The stress analysis can run without an occurrence probability for B.

Forecast is an interactive financial scenario explorer that answers two questions.

1. **Could A plausibly lead to C?** Inspect the proposed mechanism, the evidence for each link, competing explanations, and what would invalidate the thesis.
2. **Given A, what could I trade on?** Discover downstream outcomes and see the instrument or exposure, time horizon, and observable signals for each candidate.

The UI lets you edit scenario assumptions, compare a branch with its reference, and inspect the evidence behind each link. The portfolio view shows how positions respond to severe shocks, where losses accelerate, and whether the modeled loss crosses a limit you set.

The first test run compares two hypothetical Netflix events: winning FIFA World Cup streaming rights and acquiring NBCUniversal’s studio business. Explore the paths to revenue and NFLX returns for each scenario.

## Run locally

With Node.js 20 or newer, run `npm start` and open `http://127.0.0.1:3000`. The two sample scenarios, their editable branches, and the portfolio repricer work without an API key.

To generate a new scenario, set `OPENAI_API_KEY` in the server environment and restart. **New research** sends the prompt and an optional target outcome to the OpenAI Responses API and uses web search. The default model is `gpt-5-mini`. Set `OPENAI_MODEL` to override it with a model that supports web search and structured output. Positions and stress calculations stay in the browser.

## Try the Netflix scenarios

1. Open either sample and select an outcome. Inspect the links and sources in the evidence panel.
2. Choose **Fork scenario** and change an assumption. The branch highlights affected nodes. Switch back to **Reference** to compare.
3. Open **Portfolio stress** and apply “An unexpected credit freeze.” Adjust severity, duration, or holdings to see how the payoff and liquidity cost change, then return to the original causal paths.
