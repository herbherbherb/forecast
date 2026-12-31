// Illustrative shocks, not estimates of the likelihood or size of a real event.
export const STRESS_PRESETS = [
  {
    id: "gap",
    label: "Gap down",
    description: "An abrupt equity selloff with a jump in volatility and wider spreads.",
  },
  {
    id: "liquidity",
    label: "Liquidity squeeze",
    description: "A disorderly market with a moderate selloff and especially wide spreads.",
  },
  {
    id: "volatility",
    label: "Volatility spike",
    description: "A sharp increase in implied volatility with a smaller equity decline.",
  },
];

// Current dollar market values, not share counts or option contract counts.
export const DEFAULT_POSITIONS = { stock: 500_000, put: 20_000, cash: 80_000 };

export function suggestedPreset(event) {
  if (/\b(liquidity|spreads?|credit freeze|funding freeze|market freeze|forced liquidation|margin calls?|bank run)\b/i.test(event)) return 'liquidity';
  if (/\b(volatility|vol spike|vix|uncertainty spike)\b/i.test(event)) return 'volatility';
  if (/\b(gap down|stock crash|market crash|equity crash|sell[ -]?off|bankruptcy|default)\b/i.test(event)) return 'gap';
  return null;
}

const SCENARIOS = {
  gap: { stockDrop: 0.32, volIncrease: 0.40, maxSpread: 3.5 },
  liquidity: { stockDrop: 0.22, volIncrease: 0.30, maxSpread: 8 },
  volatility: { stockDrop: 0.15, volIncrease: 0.65, maxSpread: 4 },
};

const SPOT = 100;
const STRIKE = 95;
const BASE_VOL = 0.25;
const INITIAL_DAYS = 180;

// Normal CDF approximation; sufficient for this illustrative option mark.
function normalCdf(value) {
  const x = Math.abs(value);
  const t = 1 / (1 + 0.2316419 * x);
  const density = Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
  const tail = density * t * (0.319381530 + t * (-0.356563782
    + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return value >= 0 ? 1 - tail : tail;
}

// European put with zero interest and dividend rates.
function putPrice(spot, volatility, years) {
  const sigmaRootT = volatility * Math.sqrt(years);
  const d1 = (Math.log(spot / STRIKE) + 0.5 * volatility ** 2 * years) / sigmaRootT;
  const d2 = d1 - sigmaRootT;
  return STRIKE * normalCdf(-d2) - spot * normalCdf(-d1);
}

const INITIAL_PUT_PRICE = putPrice(SPOT, BASE_VOL, INITIAL_DAYS / 365);

function validateInputs(preset, severity, duration, positions) {
  if (typeof preset !== "string" || !Object.hasOwn(SCENARIOS, preset)) {
    throw new RangeError("Unknown stress preset");
  }
  if (typeof severity !== "number" || !Number.isFinite(severity) || severity < 0 || severity > 100) {
    throw new RangeError("Severity must be a number from 0 to 100");
  }
  if (!Number.isInteger(duration) || duration < 1 || duration > 90) {
    throw new RangeError("Duration must be an integer from 1 to 90 days");
  }
  if (!positions || typeof positions !== "object" || Array.isArray(positions)) {
    throw new TypeError("Positions must contain stock, put, and cash dollar values");
  }
  for (const name of ["stock", "put", "cash"]) {
    if (typeof positions[name] !== "number" || !Number.isFinite(positions[name]) || positions[name] < 0) {
      throw new RangeError(`${name} must be a finite, nonnegative dollar value`);
    }
  }
  const total = positions.stock + positions.put + positions.cash;
  // Leave ample numerical headroom for the marked option and P&L calculations.
  if (total <= 0 || total > Number.MAX_VALUE / 100) {
    throw new RangeError("Total portfolio value must be positive and within numeric range");
  }
}

/**
 * Reprice long-only stock, protective puts and cash relative to a same-horizon
 * no-shock reference. Dollar amounts are unrounded. Percentage fields and
 * volShock are in percentage points (e.g. -20 means a 20% equity decline).
 */
export function stressPortfolio({ preset, severity, duration, positions }) {
  validateInputs(preset, severity, duration, positions);
  const scenario = SCENARIOS[preset];
  const referencePutPrice = putPrice(SPOT, BASE_VOL, (INITIAL_DAYS - duration) / 365);
  const putUnits = positions.put / INITIAL_PUT_PRICE;
  const portfolioValue = positions.stock + positions.put + positions.cash;

  function calculate(level) {
    const intensity = level / 100;
    // Longer shocks build toward the scenario's full equity move.
    const durationFactor = 0.72 + 0.28 * (1 - Math.exp(-duration / 30));
    const stockShock = -scenario.stockDrop * intensity ** 1.2 * durationFactor;
    const volShock = scenario.volIncrease * intensity ** 0.9;
    const spreadMultiplier = 1 + (scenario.maxSpread - 1) * intensity ** 1.6;
    const shockedPutPrice = putPrice(SPOT * (1 + stockShock), BASE_VOL + volShock, (INITIAL_DAYS - duration) / 365);
    const stockPnl = positions.stock * stockShock;
    const hedgePnl = putUnits * (shockedPutPrice - referencePutPrice);
    const stressedStockValue = positions.stock * (1 + stockShock);
    const stressedPutValue = putUnits * shockedPutPrice;
    // An increasing fraction of each risky position trades over the horizon.
    // Charge only the incremental half-spread relative to normal conditions.
    const tradedFraction = 0.25 + 0.75 * (duration - 1) / 89;
    const liquidityCost = (stressedStockValue * 0.0005 + stressedPutValue * 0.0025)
      * (spreadMultiplier - 1) * tradedFraction;
    const pnl = stockPnl + hedgePnl - liquidityCost;
    return { pnl, hedgePnl, stockPnl, liquidityCost, stockShock, volShock, spreadMultiplier };
  }

  const result = calculate(severity);
  // Include the selected level even when it falls between the 5-point grid marks.
  const levels = [...new Set([...Array.from({ length: 21 }, (_, i) => i * 5), severity])].sort((a, b) => a - b);
  const points = levels.map((level) => {
    const { pnl, hedgePnl, liquidityCost } = calculate(level);
    return { severity: level, pnl, hedgePnl, liquidityCost };
  });
  return {
    pnl: result.pnl,
    lossPct: Math.max(0, -result.pnl / portfolioValue * 100),
    liquidityCost: result.liquidityCost,
    hedgePnl: result.hedgePnl,
    stockPnl: result.stockPnl,
    stockShockPct: result.stockShock * 100,
    volShock: result.volShock * 100,
    spreadMultiplier: result.spreadMultiplier,
    points,
    assumptions: [
      "Illustrative shocks only; these inputs are not forecasts or probabilities.",
      "Stock, put and cash are long-only current market values in dollars; cash has no return.",
      "The put is a European protective put on the same stock, initially 5% out of the money with 180 days to expiry, 25% annualized implied volatility, and zero rates and dividends.",
      "P&L is measured against an unchanged-market mark at the same horizon; ordinary option time decay is excluded.",
      "Equity decline builds with duration; volatility and spread shocks vary with severity. The preset curves are hypothetical.",
      "Liquidity cost is the incremental half-spread on 25% to 100% of stressed stock and put values traded over 1 to 90 days; normal half-spreads are 5 and 25 basis points respectively.",
      "Loss percentage is the positive loss divided by initial portfolio value, or zero when the portfolio gains.",
    ],
  };
}
