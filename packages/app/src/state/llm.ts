import { orderByBurnCompleteness, type PowderCandidate, type Recommendation } from './recommendation.ts';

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
  'You rank smokeless powders for a handloader, from simulation data computed locally for all candidates.',
  'Each candidate carries: simulated velocity and peak pressure at the maximum dose (never over the cartridge maximum), pressure headroom at that dose, the fraction of the charge burnt at the muzzle and where burning finished as a fraction of the barrel length (null when not burnt by the muzzle) at that same maximum dose, whether a validated powder fit exists, whether the powder is in stock, and the maximum dose in grams: the largest charge simulated at or under the cartridge standard pressure and fitting in the free space at maximum overall length.',
  'Return ONLY a JSON object: {"ranking": [{"id": "<maker>|<product>", "reason": "<one short line>"}]}.',
  'Order from most to least suitable, by these criteria in order. 1) Pressure is a hard gate: never rank a candidate over the cartridge maximum above an in-pressure one. 2) Burnt fraction at the maximum dose, descending: the dose closest to complete combustion first. 3) Burnout position, decreasing from 110 % of the barrel: candidates still burning at the muzzle (burnout at 110 % of the barrel) come first; then candidates burnt by the muzzle, by decreasing burnout position (finishing closest to the muzzle first). Burning out far earlier wastes expansion. 4) Headroom at the maximum dose, ascending to the whole percent: closest to the cartridge maximum first. 5) Then a validated fit, stock, and velocity.',
  'Burn completion is measured at each candidate\'s maximum dose, so it compares powders for this cartridge and barrel, not final loads. Never invent a candidate, a charge, or a pressure. Never recommend a charge to load: these are starting points to verify against published manufacturer data. Do not include any text outside the JSON.',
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
      burntAtMuzzle: Math.round(candidate.burntFractionAtMuzzle * 1000) / 1000,
      burnoutAtBarrel: candidate.burnoutFractionOfBarrel === undefined ? null : Math.round(candidate.burnoutFractionOfBarrel * 1000) / 1000,
      overMax: candidate.headroom < 0,
      hasFit: candidate.hasFit,
      inStock: candidate.inStock,
      maxDoseGrams: Math.round(candidate.maxChargeMass * 10000) / 10,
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
  const combined = [...ranked, ...recommendation.powders.filter((candidate) => !seen.has(id(candidate)))];
  // The final order is burnt fraction at the maximum dose descending, then burnout
  // position, then headroom, inside the pressure gate, whatever the service returned;
  // ties keep the order given (the service's, then local).
  return orderByBurnCompleteness(combined, (candidate) => ({
    headroom: candidate.headroom,
    burntFractionAtMuzzle: candidate.burntFractionAtMuzzle,
    burnoutFractionOfBarrel: candidate.burnoutFractionOfBarrel,
    overMax: candidate.headroom < 0,
  }));
}
