import { describe, expect, it } from 'vitest';
import { calculateSlopeMapColors } from '../slopeMap';

describe('calculateSlopeMapColors', () => {
  it('maps neighborhood slopes to colors', () => {
    const positions = new Float32Array([
      0, 0, 0,
      0.1, 0, 1,
      0.2, 0, 0,
      1, 0, 0,
    ]);
    const rgbMinMax = { min: [0, 0, 0] as [number, number, number], max: [1, 0.5, 0.25] as [number, number, number] };
    const normalizedSlope = 10 / 12;

    expect(calculateSlopeMapColors(positions, rgbMinMax)).toEqual(new Float32Array([
      normalizedSlope, normalizedSlope * 0.5, normalizedSlope * 0.25,
      normalizedSlope, normalizedSlope * 0.5, normalizedSlope * 0.25,
      normalizedSlope, normalizedSlope * 0.5, normalizedSlope * 0.25,
      0, 0, 0,
    ]));
  });

  it('maps an isolated point to the minimum color', () => {
    const min = [0.1, 0.2, 0.3] as [number, number, number];
    const max = [0.9, 0.8, 0.7] as [number, number, number];

    expect(calculateSlopeMapColors(new Float32Array([0, 0, 3]), { min, max })).toEqual(new Float32Array(min));
  });
});
