import { describe, expect, it } from 'vitest';
import { clearLlmSettings, loadLlmSettings, rankWithLlm, saveLlmSettings, SERVER_LLM, type LlmSettings } from '../src/state/llm.ts';
import type { PowderCandidate, Recommendation } from '../src/state/recommendation.ts';

const settings: LlmSettings = { endpoint: 'https://example.test/v1/', model: 'test-model', apiKey: 'secret' };

function candidate(maker: string, product: string): PowderCandidate {
  return {
    maker, product, propellant: { maker, product } as PowderCandidate['propellant'],
    chargeMass: 0.003, maxChargeMass: 0.0035, velocity: 800, maxPressure: 3e8, headroom: 0.2,
    burntFractionAtMuzzle: 0.99, burnoutFractionOfBarrel: 0.95, hasFit: true, inStock: true, score: 90,
  };
}

const recommendation: Recommendation = {
  powders: [candidate('Hodgdon', 'H4350'), candidate('Norma', 'N140')],
  primers: [], primerType: 'large-rifle', probeFill: 1.0,
};

function fakeStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(initial));
  return {
    get length() { return map.size; },
    key: (index: number) => [...map.keys()][index] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value); },
    removeItem: (key: string) => { map.delete(key); },
    clear: () => map.clear(),
  };
}

function reply(content: unknown, ok = true): typeof fetch {
  return (async () => new Response(JSON.stringify({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] }), { status: ok ? 200 : 500 })) as typeof fetch;
}

describe('LLM settings', () => {
  it('round-trips through storage and rejects incomplete settings', () => {
    const storage = fakeStorage();
    saveLlmSettings(storage, settings);
    expect(loadLlmSettings(storage)).toEqual(settings);
    expect(loadLlmSettings(fakeStorage())).toBeUndefined();
    expect(loadLlmSettings(fakeStorage({ 'gordons-legacy.llm': JSON.stringify({ endpoint: 'x' }) }))).toBeUndefined();
    expect(loadLlmSettings(undefined)).toBeUndefined();
  });

  it('clearing drops the saved settings so the server AI is used again', () => {
    const storage = fakeStorage();
    saveLlmSettings(storage, settings);
    clearLlmSettings(storage);
    expect(loadLlmSettings(storage)).toBeUndefined();
  });
});

describe('rankWithLlm', () => {
  it('returns undefined without settings, on network failure and on bad answers', async () => {
    expect(await rankWithLlm(undefined, recommendation)).toBeUndefined();
    expect(await rankWithLlm(settings, recommendation, (async () => { throw new Error('offline'); }) as typeof fetch)).toBeUndefined();
    expect(await rankWithLlm(settings, recommendation, reply('not json'))).toBeUndefined();
    expect(await rankWithLlm(settings, recommendation, reply({ ranking: [] }))).toBeUndefined();
    expect(await rankWithLlm(settings, recommendation, reply({}, false))).toBeUndefined();
  });

  it('orders only candidates it was given, keeping omitted ones in local order', async () => {
    const ranked = await rankWithLlm(settings, recommendation, reply({
      ranking: [
        { id: 'Norma|N140', reason: 'Fitted and in stock.' },
        { id: 'Invented|Powder', reason: 'Made up.' },
        { id: 'Norma|N140', reason: 'Duplicate.' },
      ],
    }));
    expect(ranked?.map((item) => `${item.maker} ${item.product}`)).toEqual(['Norma N140', 'Hodgdon H4350']);
    expect(ranked?.[0]?.reason).toBe('Fitted and in stock.');
    expect(ranked?.[1]?.reason).toBeUndefined();
  });

  it('keeps an over-maximum candidate below in-pressure ones, even if the service ranks it first', async () => {
    const hot = { ...candidate('Hot', 'Fast'), headroom: -0.1, burntFractionAtMuzzle: 1, burnoutFractionOfBarrel: 0.9 };
    const rec: Recommendation = { ...recommendation, powders: [hot, candidate('Norma', 'N140')] };
    const ranked = await rankWithLlm(settings, rec, reply({
      ranking: [{ id: 'Hot|Fast', reason: 'Fastest.' }, { id: 'Norma|N140', reason: 'In pressure.' }],
    }));
    expect(ranked?.map((item) => `${item.maker} ${item.product}`)).toEqual(['Norma N140', 'Hot Fast']);
  });

  it('orders by burnt fraction at the maximum dose, then burnout position, even if the service ranks an early burnout first', async () => {
    const early = { ...candidate('Early', 'Fast'), burntFractionAtMuzzle: 1, burnoutFractionOfBarrel: 0.2 };
    const late = { ...candidate('Late', 'Slow'), burntFractionAtMuzzle: 1, burnoutFractionOfBarrel: undefined };
    const rec: Recommendation = { ...recommendation, powders: [early, late] };
    const ranked = await rankWithLlm(settings, rec, reply({
      ranking: [{ id: 'Early|Fast', reason: 'Fastest.' }, { id: 'Late|Slow', reason: 'Burns to the muzzle.' }],
    }));
    expect(ranked?.map((item) => `${item.maker} ${item.product}`)).toEqual(['Late Slow', 'Early Fast']);
  });

  it('sends the server proxy no key of its own: the proxy adds the upstream one', async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ ranking: [{ id: 'Hodgdon|H4350' }] }) } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await rankWithLlm(SERVER_LLM, recommendation, fetchImpl)).toBeDefined();
    expect(seen?.url).toBe('/api/llm/chat/completions');
    expect((seen?.init.headers as Record<string, string>).authorization).toBeUndefined();
  });

  it('sends only the pre-computed numbers, with the key in the header', async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ ranking: [{ id: 'Hodgdon|H4350' }] }) } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    await rankWithLlm(settings, recommendation, fetchImpl);
    expect(seen?.url).toBe('https://example.test/v1/chat/completions');
    expect((seen?.init.headers as Record<string, string>).authorization).toBe('Bearer secret');
    const body = JSON.parse(seen!.init.body as string) as { messages: Array<{ content: string }> };
    expect(body.messages[1]!.content).toContain('"id":"Hodgdon|H4350"');
    expect(body.messages[1]!.content).not.toContain('chargeMass');
  });
});
