import type { PowderCandidate, Recommendation } from './recommendation.ts';

/**
 * The optional AI service that orders powder candidates. It is an OpenAI-compatible chat endpoint,
 * configured by the user and kept in this browser only. The service is given the local simulation
 * numbers and nothing else: it may order the candidates it is handed and say why, in one line each.
 * It may not invent a candidate, a charge or a pressure — every id in its answer is checked against
 * the candidates, and any failure (no configuration, network, bad JSON) leaves the local ranking in
 * place. The key never leaves the browser except in the request's own header.
 */

export interface LlmSettings {
  /** Base URL of an OpenAI-compatible API, e.g. `https://api.openai.com/v1`. */
  endpoint: string;
  model: string;
  apiKey: string;
}

const STORAGE_KEY = 'gordons-legacy.llm';

/**
 * The server's own AI: the archive API proxies to the LLM upstream configured on the server
 * (Strata on the LAN), so the key never reaches the browser. The empty key is the point — the
 * proxy adds its own. Local settings, when the user saved some, take precedence over this.
 */
export const SERVER_LLM: LlmSettings = {
  endpoint: '/api/llm',
  model: 'qwen4-35b-a3b-ad-uncensored-q4_k_m',
  apiKey: '',
};

export function loadLlmSettings(storage: Storage | undefined): LlmSettings | undefined {
  try {
    const saved: unknown = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null');
    if (typeof saved !== 'object' || saved === null) return undefined;
    const { endpoint, model, apiKey } = saved as Record<string, unknown>;
    if (typeof endpoint !== 'string' || endpoint === '' || typeof model !== 'string' || model === '' || typeof apiKey !== 'string' || apiKey === '') return undefined;
    return { endpoint, model, apiKey };
  } catch {
    return undefined;
  }
}

export function saveLlmSettings(storage: Storage | undefined, settings: LlmSettings): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage blocked: the settings hold for the session only.
  }
}

/** Drops the saved API settings, so the server's own AI (SERVER_LLM) is used again. */
export function clearLlmSettings(storage: Storage | undefined): void {
  try {
    storage?.removeItem(STORAGE_KEY);
  } catch {
    // Storage blocked: nothing was saved to drop.
  }
}

export interface LlmRankedCandidate extends PowderCandidate {
  /** The service's one-line reason, when it gave one. */
  reason?: string;
}

const SYSTEM_PROMPT = [
  'You rank smokeless powders for a handloader, from simulation data computed locally.',
  'You are given a list of candidate powders, each with a simulated velocity and peak pressure at a probe charge, pressure headroom, whether a validated powder fit exists, and whether the powder is in stock.',
  'Return ONLY a JSON object: {"ranking": [{"id": "<maker>|<product>", "reason": "<one short line>"}]}.',
  'Order the candidates from most to least suitable for a first, low-pressure starting point. Prefer candidates with a validated fit, in stock, and with positive pressure headroom.',
  'Never invent a candidate, a charge, or a pressure. Never recommend a charge to load: these are starting points to verify against published manufacturer data. Do not include any text outside the JSON.',
].join(' ');

/** Asks the service to order the candidates; undefined when unconfigured or the answer cannot be trusted. */
export async function rankWithLlm(
  settings: LlmSettings | undefined,
  recommendation: Recommendation,
  fetchImpl: typeof fetch = fetch,
): Promise<LlmRankedCandidate[] | undefined> {
  if (!settings || recommendation.powders.length === 0) return undefined;
  const id = (candidate: PowderCandidate) => `${candidate.maker}|${candidate.product}`;
  const payload = {
    candidates: recommendation.powders.map((candidate) => ({
      id: id(candidate),
      velocity: Math.round(candidate.velocity * 10) / 10,
      maxPressure: Math.round(candidate.maxPressure / 1e5),
      headroom: Math.round(candidate.headroom * 1000) / 1000,
      hasFit: candidate.hasFit,
      inStock: candidate.inStock,
    })),
  };
  let response: Response;
  try {
    response = await fetchImpl(`${settings.endpoint.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      // An empty key is the server proxy's: it adds the upstream key itself.
      headers: {
        'content-type': 'application/json',
        ...(settings.apiKey === '' ? {} : { authorization: `Bearer ${settings.apiKey}` }),
      },
      body: JSON.stringify({
        model: settings.model,
        temperature: 0,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: JSON.stringify(payload) },
        ],
      }),
    });
  } catch {
    return undefined;
  }
  if (!response.ok) return undefined;
  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    return undefined;
  }
  const content = (parsed as { choices?: Array<{ message?: { content?: unknown } }> }).choices?.[0]?.message?.content;
  if (typeof content !== 'string') return undefined;
  let ranking: unknown;
  try {
    ranking = JSON.parse(content);
  } catch {
    return undefined;
  }
  const entries = (ranking as { ranking?: unknown }).ranking;
  if (!Array.isArray(entries)) return undefined;
  const byId = new Map(recommendation.powders.map((candidate) => [id(candidate), candidate]));
  const ranked: LlmRankedCandidate[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { id: entryId, reason } = entry as Record<string, unknown>;
    if (typeof entryId !== 'string' || seen.has(entryId)) continue;
    const candidate = byId.get(entryId);
    if (!candidate) continue;
    seen.add(entryId);
    ranked.push(typeof reason === 'string' && reason !== '' ? { ...candidate, reason } : candidate);
  }
  if (ranked.length === 0) return undefined;
  // Candidates the service omitted keep their local order after the ones it ranked.
  return [...ranked, ...recommendation.powders.filter((candidate) => !seen.has(id(candidate)))];
}
