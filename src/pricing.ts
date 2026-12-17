import type { ModelPricing, TokenUsage } from './types.js';

/**
 * Standard Anthropic API list prices (USD per 1M tokens).
 * Cache write 5m = 1.25x input, Cache write 1h = 2.0x input, Cache read = 0.1x input.
 */
const OPUS_NEW: ModelPricing = {
  inputPerMillion: 5.0,
  outputPerMillion: 25.0,
  cacheWrite5mPerMillion: 6.25,
  cacheWrite1hPerMillion: 10.0,
  cacheReadPerMillion: 0.5,
};

const OPUS_LEGACY: ModelPricing = {
  inputPerMillion: 15.0,
  outputPerMillion: 75.0,
  cacheWrite5mPerMillion: 18.75,
  cacheWrite1hPerMillion: 30.0,
  cacheReadPerMillion: 1.5,
};

const SONNET_STD: ModelPricing = {
  inputPerMillion: 3.0,
  outputPerMillion: 15.0,
  cacheWrite5mPerMillion: 3.75,
  cacheWrite1hPerMillion: 6.0,
  cacheReadPerMillion: 0.3,
};

const HAIKU_NEW: ModelPricing = {
  inputPerMillion: 1.0,
  outputPerMillion: 5.0,
  cacheWrite5mPerMillion: 1.25,
  cacheWrite1hPerMillion: 2.0,
  cacheReadPerMillion: 0.1,
};

const HAIKU_35: ModelPricing = {
  inputPerMillion: 0.8,
  outputPerMillion: 4.0,
  cacheWrite5mPerMillion: 1.0,
  cacheWrite1hPerMillion: 1.6,
  cacheReadPerMillion: 0.08,
};

const HAIKU_3: ModelPricing = {
  inputPerMillion: 0.25,
  outputPerMillion: 1.25,
  cacheWrite5mPerMillion: 0.3,
  cacheWrite1hPerMillion: 0.5,
  cacheReadPerMillion: 0.03,
};

const ZERO_PRICING: ModelPricing = {
  inputPerMillion: 0,
  outputPerMillion: 0,
  cacheWrite5mPerMillion: 0,
  cacheWrite1hPerMillion: 0,
  cacheReadPerMillion: 0,
};

export function getModelPricing(model: string): ModelPricing {
  const m = model.toLowerCase().trim();
  if (!m || m === '<synthetic>' || m === 'synthetic') {
    return ZERO_PRICING;
  }

  // Opus models
  if (m.includes('opus')) {
    // Claude 3 Opus, Claude 4.0 / 4.1 Opus use $15/$75 pricing
    if (
      m.includes('opus-3') ||
      m.includes('3-opus') ||
      m.includes('opus-4-0') ||
      m.includes('opus-4-1') ||
      m.includes('opus-4-20250514') ||
      m.includes('opus-4-1-20250805')
    ) {
      return OPUS_LEGACY;
    }
    // Claude Opus 4.5, 4.6, 5, 5.5+ use $5/$25 pricing
    return OPUS_NEW;
  }

  // Sonnet models
  if (m.includes('sonnet')) {
    return SONNET_STD;
  }

  // Haiku models
  if (m.includes('haiku')) {
    if (m.includes('3-5-haiku') || m.includes('haiku-3-5')) {
      return HAIKU_35;
    }
    if (m.includes('3-haiku') || m.includes('haiku-3')) {
      return HAIKU_3;
    }
    return HAIKU_NEW;
  }

  // Default fallback to Sonnet pricing for unknown Claude models
  return SONNET_STD;
}

export function calculateCostUsd(model: string, usage: TokenUsage): number {
  const rate = getModelPricing(model);
  const M = 1_000_000;

  const inputCost = (usage.inputTokens / M) * rate.inputPerMillion;
  const outputCost = (usage.outputTokens / M) * rate.outputPerMillion;
  const cacheReadCost = (usage.cacheReadTokens / M) * rate.cacheReadPerMillion;

  let cacheWriteCost = 0;
  if (usage.cacheWrite5mTokens > 0 || usage.cacheWrite1hTokens > 0) {
    const accounted = usage.cacheWrite5mTokens + usage.cacheWrite1hTokens;
    const remainder = Math.max(0, usage.cacheWriteTokens - accounted);
    cacheWriteCost =
      ((usage.cacheWrite5mTokens + remainder) / M) * rate.cacheWrite5mPerMillion +
      (usage.cacheWrite1hTokens / M) * rate.cacheWrite1hPerMillion;
  } else if (usage.cacheWriteTokens > 0) {
    cacheWriteCost = (usage.cacheWriteTokens / M) * rate.cacheWrite5mPerMillion;
  }

  return inputCost + outputCost + cacheWriteCost + cacheReadCost;
}

export function formatModelShortName(model: string): string {
  return model
    .replace(/^claude-/, '')
    .replace(/-\d{8}$/, '');
}
