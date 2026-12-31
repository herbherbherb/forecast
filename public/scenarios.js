// Illustrative scenarios, not reports of current events or forecasts.
// Sources provide context for the mechanisms, not proof that the events occurred.
export const SCENARIOS = {
  hormuz: {
    title: 'Strait of Hormuz reopens',
    subtitle: 'Oil flows and shipping risk',
    premise: 'Imagine commercial shipping through the Strait of Hormuz reopens and remains reliably accessible after a disruption. The reopening and its effects are hypothetical.',
    horizon: 'Reopening through the following months',
    assessment: {
      verdict: 'conditional',
      summary: 'Restored oil shipments and a smaller shipping risk premium could put downward pressure on Brent, if the reopening is sustained and other market forces do not offset it.',
      openQuestions: ['Will transit volumes recover and remain reliable?', 'How much disruption risk is already priced into oil and shipping?'],
      competingExplanations: ['Changes in global oil supply, inventories or demand could dominate Brent prices.', 'Other regional risks or shipping constraints could keep costs elevated.'],
    },
    nodes: [
      { id: 'starting-event', label: 'Sustained reopening', detail: 'Hypothetical: commercial passage through the Strait of Hormuz reopens and remains reliable after a disruption.', kind: 'event' },
      { id: 'shipments', label: 'Oil shipments recover', detail: 'A reliable passage could restore disrupted crude and petroleum product shipments, subject to available vessels and production.', kind: 'mechanism' },
      { id: 'risk-premium', label: 'Shipping risk eases', detail: 'Perceived transit risk and associated insurance and freight premiums could decline if operators judge passage safer.', kind: 'mechanism' },
      { id: 'brent', label: 'Brent crude price', detail: 'Greater available supply and reduced disruption risk could put downward pressure on Brent, all else equal.', kind: 'outcome' },
      { id: 'freight', label: 'Tanker shipping costs', detail: 'Lower transit risk and fewer detours could reduce the cost of moving oil, depending on vessel availability.', kind: 'outcome' },
      { id: 'delivered-cost', label: 'Delivered crude cost', detail: 'Lower crude prices or shipping costs could reduce the cost of crude delivered to importers.', kind: 'outcome' },
    ],
    edges: [
      { from: 'starting-event', to: 'shipments', mechanism: 'Reliable passage could allow tankers to resume routes previously constrained by disruption.', assumption: 'Producers, terminals and vessels can restore shipments and passage remains safe.', watch: 'Tanker transits, loadings, export volumes and operational conditions.', sourceIds: ['eia-chokepoints'] },
      { from: 'starting-event', to: 'risk-premium', mechanism: 'A sustained reopening could reduce the perceived likelihood and cost of further shipping disruptions.', assumption: 'Insurers and shippers regard the reopening as durable and regional risk declines.', watch: 'Marine insurance rates, freight quotes, route choices and security conditions.', sourceIds: ['eia-chokepoints', 'eia-prices'] },
      { from: 'shipments', to: 'brent', mechanism: 'Restored shipments could improve available supply and ease upward pressure on crude prices.', assumption: 'The additional supply is not offset by production cuts, stronger demand or inventory changes.', watch: 'Brent prices, export flows, global production, inventories and demand estimates.', sourceIds: ['eia-prices', 'iea-oil'] },
      { from: 'risk-premium', to: 'brent', mechanism: 'A lower perceived risk of supply disruption could reduce the risk premium embedded in crude prices.', assumption: 'A meaningful disruption premium was present and other geopolitical risks do not replace it.', watch: 'Brent prices, price spreads and indicators of regional supply risk.', sourceIds: ['eia-prices', 'eia-chokepoints'] },
      { from: 'risk-premium', to: 'freight', mechanism: 'Safer routes could reduce insurance and other risk-related shipping costs.', assumption: 'Lower perceived risk passes through to tanker and insurance quotes.', watch: 'Tanker freight and war-risk insurance quotes, transit times and vessel availability.', sourceIds: ['eia-chokepoints'] },
      { from: 'shipments', to: 'delivered-cost', mechanism: 'Restored flows could ease supply constraints for importers that depend on this route.', assumption: 'Available crude reaches buyers and the supply effect outweighs other price changes.', watch: 'Import volumes, delivered crude prices, production and inventories.', sourceIds: ['eia-chokepoints', 'iea-oil'] },
      { from: 'risk-premium', to: 'delivered-cost', mechanism: 'Lower route-related freight and insurance costs could reduce the cost of delivered crude.', assumption: 'Freight and insurance savings reach buyers and are not offset by other costs.', watch: 'Delivered crude prices, freight and insurance quotes, and route choices.', sourceIds: ['eia-chokepoints', 'eia-prices'] },
    ],
    sources: [
      { id: 'eia-chokepoints', title: 'World Oil Transit Chokepoints', publisher: 'U.S. Energy Information Administration', url: 'https://www.eia.gov/international/analysis/special-topics/World_Oil_Transit_Chokepoints', note: 'Background on oil transit routes and disruption risks; does not establish a reopening.' },
      { id: 'eia-prices', title: 'What Drives Crude Oil Prices?', publisher: 'U.S. Energy Information Administration', url: 'https://www.eia.gov/finance/markets/crudeoil/', note: 'General context on crude price drivers, including supply and geopolitical risks.' },
      { id: 'iea-oil', title: 'Oil Market Report', publisher: 'International Energy Agency', url: 'https://www.iea.org/reports/oil-market-report-december-2025', note: 'An oil market report providing supply, demand and inventory context; not evidence of this hypothetical event.' },
    ],
    outcomes: [
      { nodeId: 'brent', label: 'Brent crude price', instrument: 'Brent crude exposure', direction: 'Potential decrease', horizon: 'Following a sustained reopening', signal: 'Brent falls as shipments recover and perceived disruption risk eases.', rival: 'Production decisions, demand shifts or inventory changes could explain the price move.' },
      { nodeId: 'freight', label: 'Tanker shipping costs', instrument: 'Oil shipping exposure', direction: 'Potential decrease', horizon: 'Weeks to months after reopening', signal: 'Tanker freight and route-specific insurance quotes fall as passage becomes more reliable.', rival: 'Changes in vessel supply, fuel costs or risks on other routes could drive quotes.' },
      { nodeId: 'delivered-cost', label: 'Delivered crude cost', instrument: 'Crude oil import exposure', direction: 'Potential decrease', horizon: 'As shipments and contracts adjust', signal: 'Importers pay less for delivered crude as supply and shipping conditions improve.', rival: 'Crude quality, exchange rates or contract terms could also change delivered costs.' },
    ],
    assumptions: [
      { id: 'transit-recovery', affectedNodeIds: ['shipments', 'brent', 'delivered-cost'], label: 'Shipment recovery', options: ['Slow or limited', 'Broad and sustained'], defaultIndex: 1, impactByOption: ['Limited recovery would leave more supply constrained and weaken downward price pressure.', 'Broad recovery could ease supply constraints if producers and vessels can respond.'] },
      { id: 'route-risk', affectedNodeIds: ['risk-premium', 'brent', 'freight', 'delivered-cost'], label: 'Perceived route risk', options: ['Remains elevated', 'Falls materially'], defaultIndex: 1, impactByOption: ['Persistent security concerns could keep risk premiums and shipping costs elevated.', 'Lower perceived risk could reduce insurance, freight and crude disruption premiums.'] },
      { id: 'oil-market-offsets', affectedNodeIds: ['brent', 'delivered-cost'], label: 'Other oil market forces', options: ['Offset supply recovery', 'Limited offsets'], defaultIndex: 1, impactByOption: ['Supply cuts or stronger demand could offset the price effect of restored flows.', 'With limited offsets, restored flows may exert more downward pressure on crude prices.'] },
    ],
  },
  rates: {
    title: 'Central bank cuts policy rates',
    subtitle: 'Financing costs and bond prices',
    premise: 'Imagine a central bank cuts its policy rate. The timing, size and market response are hypothetical, and longer-term rates may move differently.',
    horizon: 'Policy announcement through the following year',
    assessment: {
      verdict: 'conditional',
      summary: 'Policy cuts can lower financing and discount rates, supporting bond prices and credit conditions, but the response depends on expectations, inflation and growth.',
      openQuestions: ['Were the cuts already expected by investors?', 'Will market rates and lenders respond to the policy change?'],
      competingExplanations: ['Inflation expectations and changes in growth prospects can move bond yields independently.', 'Credit spreads can widen if weaker growth raises default concerns.'],
    },
    nodes: [
      { id: 'starting-event', label: 'Policy rate cuts', detail: 'Hypothetical: a central bank lowers its policy rate in response to economic conditions.', kind: 'event' },
      { id: 'market-rates', label: 'Market interest rates', detail: 'Short-term rates and expectations for future policy can affect financing costs and yields across maturities.', kind: 'mechanism' },
      { id: 'discount-rates', label: 'Bond discount rates', detail: 'Bond prices respond to changes in market yields; longer-term yields also reflect expected inflation and risk.', kind: 'mechanism' },
      { id: 'credit-channel', label: 'Credit transmission', detail: 'Lender funding costs and risk appetite influence whether borrowers benefit from a policy cut.', kind: 'mechanism' },
      { id: 'bond-prices', label: 'Bond prices', detail: 'Existing fixed-rate bond prices could rise if comparable market yields fall, with sensitivity varying by maturity.', kind: 'outcome' },
      { id: 'borrowing-cost', label: 'Borrowing costs', detail: 'Some borrowers could face lower interest rates if policy easing passes through to financing markets.', kind: 'outcome' },
      { id: 'credit-conditions', label: 'Credit conditions', detail: 'Credit availability could improve if funding costs fall and lenders remain willing to extend credit.', kind: 'outcome' },
    ],
    edges: [
      { from: 'starting-event', to: 'market-rates', mechanism: 'A lower policy rate can influence short-term interest rates and expectations for future rates.', assumption: 'The cut changes the expected path of policy rather than being fully anticipated.', watch: 'Policy decisions, market-implied policy expectations and short-term yields.', sourceIds: ['fed-policy'] },
      { from: 'starting-event', to: 'credit-channel', mechanism: 'Easier monetary policy can affect funding costs and financial conditions for lenders and borrowers.', assumption: 'Funding markets and lenders transmit some of the policy change.', watch: 'Bank funding rates, lending standards and credit availability.', sourceIds: ['fed-policy'] },
      { from: 'market-rates', to: 'discount-rates', mechanism: 'Changes in expected interest rates can influence the market yields used to value fixed-rate bonds.', assumption: 'Lower expected rates outweigh changes in inflation expectations and term premiums.', watch: 'Government bond yields at several maturities and inflation expectations.', sourceIds: ['fed-policy', 'investor-bonds'] },
      { from: 'discount-rates', to: 'bond-prices', mechanism: 'When comparable market yields fall, existing fixed-rate bonds generally become more valuable.', assumption: 'The relevant bond yield falls and issuer credit risk does not offset the rate effect.', watch: 'Bond yields, prices, maturity and issuer credit spreads.', sourceIds: ['investor-bonds'] },
      { from: 'market-rates', to: 'borrowing-cost', mechanism: 'Lower market rates can reduce interest costs on new or floating-rate borrowing.', assumption: 'The relevant benchmark falls and lenders pass the savings on to borrowers.', watch: 'Benchmark rates, loan offers and new borrowing rates.', sourceIds: ['fed-policy'] },
      { from: 'credit-channel', to: 'borrowing-cost', mechanism: 'Lower funding costs can translate into cheaper lending if banks and other lenders pass them through.', assumption: 'Lender margins and borrower risk premiums do not rise enough to offset lower funding costs.', watch: 'Lending rates, funding costs and credit spreads.', sourceIds: ['fed-policy'] },
      { from: 'credit-channel', to: 'credit-conditions', mechanism: 'Easier financial conditions can support borrowing and lending when credit risk remains manageable.', assumption: 'Lenders do not tighten standards in response to a deterioration in growth or borrower quality.', watch: 'Lending standards, loan growth, credit spreads and defaults.', sourceIds: ['fed-policy'] },
    ],
    sources: [
      { id: 'fed-policy', title: 'What are the Federal Reserve’s objectives in conducting monetary policy?', publisher: 'Federal Reserve', url: 'https://www.federalreserve.gov/monetarypolicy/monetary-policy-what-are-its-goals-how-does-it-work.htm', note: 'General context on monetary policy and its transmission; not evidence of a particular policy decision.' },
      { id: 'investor-bonds', title: 'Bonds', publisher: 'Investor.gov, U.S. Securities and Exchange Commission', url: 'https://www.investor.gov/introduction-investing/investing-basics/investment-products/bonds-or-fixed-income-products/bonds', note: 'Background on bonds and interest-rate risk; individual bond outcomes vary.' },
    ],
    outcomes: [
      { nodeId: 'bond-prices', label: 'Fixed-rate bond prices', instrument: 'Fixed-rate bond exposure', direction: 'Potential increase', horizon: 'As market yields adjust', signal: 'Comparable yields fall and existing fixed-rate bond prices rise.', rival: 'Inflation expectations, growth news or changes in credit risk could move yields and prices.' },
      { nodeId: 'borrowing-cost', label: 'Financing rates', instrument: 'Borrower and credit exposure', direction: 'Potential decrease', horizon: 'As loans reprice or are issued', signal: 'Borrowing rates decline along with relevant benchmarks and funding costs.', rival: 'Lender margins, borrower risk and competition may change independently of policy.' },
      { nodeId: 'credit-conditions', label: 'Credit availability', instrument: 'Credit exposure', direction: 'Potential improvement', horizon: 'Following quarters', signal: 'Lending standards ease or loan availability improves as financing conditions loosen.', rival: 'Weaker growth, higher default risk or changes in bank capital could tighten lending.' },
    ],
    assumptions: [
      { id: 'policy-expectations', affectedNodeIds: ['market-rates', 'discount-rates', 'bond-prices', 'borrowing-cost'], label: 'Policy expectations', options: ['Cut already expected', 'Cut lowers expected path'], defaultIndex: 1, impactByOption: ['An anticipated cut may produce little additional change in market rates.', 'A lower expected policy path could put more downward pressure on market yields.'] },
      { id: 'inflation-outlook', affectedNodeIds: ['discount-rates', 'bond-prices'], label: 'Inflation expectations', options: ['Rise', 'Stable or lower'], defaultIndex: 1, impactByOption: ['Higher expected inflation could lift long-term yields despite policy cuts.', 'Stable or lower inflation expectations could allow lower yields to support bond prices.'] },
      { id: 'credit-risk', affectedNodeIds: ['credit-channel', 'borrowing-cost', 'credit-conditions'], label: 'Borrower and lender risk', options: ['Deteriorates', 'Remains contained'], defaultIndex: 1, impactByOption: ['Weaker growth and rising defaults could widen spreads and tighten lending.', 'Contained credit risk could help lower funding costs pass through to borrowers.'] },
    ],
  },
};
