import { describe, expect, it } from 'vitest';
import { PRIMER_MODELS, primerModelFor, primerModelsOfType } from '../src/state/primer-catalog.ts';

describe('primer catalogue', () => {
  it('looks a model up by maker and product, case-insensitively', () => {
    expect(primerModelFor('CCI', '200')).toEqual({ maker: 'CCI', product: '200', type: 'large-rifle' });
    expect(primerModelFor(' cci ', '250')).toEqual({ maker: 'CCI', product: '250', type: 'large-rifle-magnum' });
    expect(primerModelFor('Winchester', 'WLRM')?.type).toBe('large-rifle-magnum');
    expect(primerModelFor('CCI', 'BR-2')).toEqual({ maker: 'CCI', product: 'BR-2', type: 'small-rifle-magnum' });
    expect(primerModelFor('cci', 'br-4')?.type).toBe('large-rifle-magnum');
  });

  it('is honestly unknown for a model it does not list', () => {
    expect(primerModelFor('CCI', '999')).toBeUndefined();
    expect(primerModelFor('Unknown', '200')).toBeUndefined();
  });

  it('lists the models of one pocket type', () => {
    const largeRifle = primerModelsOfType('large-rifle');
    expect(largeRifle.length).toBeGreaterThan(0);
    expect(largeRifle.every((model) => model.type === 'large-rifle')).toBe(true);
    expect(largeRifle.some((model) => model.maker === 'CCI' && model.product === '200')).toBe(true);
  });

  it('has no duplicate maker and product', () => {
    const keys = PRIMER_MODELS.map((model) => `${model.maker}|${model.product}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
