import { setTimeout as delay } from 'node:timers/promises';
import { SCENARIOS } from '../public/scenarios.js';

export const sampleBriefing = {
  event: 'Commercial shipping through the Strait of Hormuz reopens and remains reliable after a disruption.',
  outcome: 'Brent crude oil prices decrease.',
  horizon: 'The first 30 days after a sustained reopening',
  questions: [
    { id: 'q-1', angle: 'forward', question: 'Would reliable passage restore oil shipments, and what could prevent physical supply from recovering?' },
    { id: 'q-2', angle: 'backward', question: 'What could cause Brent crude oil prices to fall over 30 days, and which observations would distinguish those causes?' },
    { id: 'q-3', angle: 'challenge', question: 'Could production changes, demand, inventories, or an already-priced reopening offset the proposed price effect?' },
  ],
};

// Fixed public evidence briefs demonstrate the real run lifecycle without provider calls.
// They are contextual examples, not observations of an actual reopening or live research.
const packets = [
  {
    summary: 'The route can constrain oil shipments, but a reopened route does not itself establish restored exports.',
    claims: [{ claim: 'Reliable commercial passage could restore disrupted tanker flows if producers, terminals, and vessels can respond.', limitation: 'The source describes transit exposure; it does not establish a reopening or actual shipment recovery.', sourceIds: ['eia-chokepoints'] }],
  },
  {
    summary: 'Oil prices have multiple supply, demand, inventory, and expectations drivers. A price fall alone would not identify the cause.',
    claims: [{ claim: 'Greater available supply or weaker demand could each put downward pressure on crude prices.', limitation: 'General market mechanisms do not quantify the effect of the proposed event.', sourceIds: ['eia-prices', 'iea-oil'] }],
  },
  {
    summary: 'Production cuts, demand changes, persistent route risk, and prior market expectations can weaken the proposed chain.',
    claims: [{ claim: 'Restored shipments could lower prices only to the extent that other supply, demand, and expectations changes do not offset the effect.', limitation: 'This example does not estimate those offsets or a probability that Brent will fall.', sourceIds: ['eia-prices', 'iea-oil'] }],
  },
];

export async function sampleResearch({ questions }, { signal, onUpdate, delayMs }) {
  const scenario = structuredClone(SCENARIOS.hormuz);
  const registry = new Map();
  let assessment;
  let graph = null;
  for (let index = 0; index < questions.length; index++) {
    signal.throwIfAborted();
    const { id } = questions[index];
    await onUpdate({ type: 'question.started', questionId: id });
    await delay(delayMs, undefined, { signal });
    const packet = packets[index];
    for (const claim of packet.claims) for (const sourceId of claim.sourceIds) {
      registry.set(sourceId, scenario.sources.find((source) => source.id === sourceId));
    }
    const sources = [...registry.values()];
    await onUpdate({ type: 'question.researched', questionId: id, ...packet, sources });
    await delay(delayMs, undefined, { signal });
    assessment = {
      verdict: index === 0 ? 'inconclusive' : 'conditional',
      summary: index === 0 ? 'A physical supply mechanism is plausible, but shipment recovery and the proposed price effect remain unresolved.' : scenario.assessment.summary,
      evidence: packets.slice(0, index + 1).flatMap((item) => item.claims.map(({ claim, sourceIds }) => ({ claim, sourceIds }))),
      openQuestions: index === 0
        ? ['Would actual export volumes recover?', 'Could demand, production, inventories, or market expectations offset the effect?']
        : [...scenario.assessment.openQuestions, 'Would production decisions or demand changes offset the restored supply?'],
      competingExplanations: index === 0 ? [] : scenario.assessment.competingExplanations,
      nextAction: index === questions.length - 1 ? 'stop' : 'continue',
      stopReason: index === questions.length - 1 ? 'The three approved example questions are assessed. Shipment recovery and market offsets still require observation.' : '',
    };
    graph = index === 0 ? null : { ...scenario, assessment };
    await onUpdate({ type: 'assessment.updated', questionId: id, assessment, scenario: graph, sources });
    await onUpdate({ type: 'question.completed', questionId: id });
  }
  return { assessment, scenario: graph };
}
