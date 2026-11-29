import { describe, expect, it } from 'vitest';
import { calculateHeightMapColors } from '../heightMap';

describe('calculateHeightMapColors', () => {
  it('maps the minimum and maximum heights to the color range endpoints', () => {
    const positions = new Float32Array([
      0, 0, 10,
      1, 0, 20,
      2, 0, 30,
    ]);
    const rgbMinMax = { min: [0, 0.2, 0.4] as [number, number, number], max: [1, 0.6, 0.8] as [number, number, number] };

    expect(calculateHeightMapColors(positions, rgbMinMax)).toEqual(new Float32Array([
      0, 0.2, 0.4,
      0.5, 0.4, 0.6,
      1, 0.6, 0.8,
    ]));
  });

  it('assigns the minimum color when every point has the same height', () => {
    const positions = new Float32Array([
      0, 0, 5,
      1, 0, 5,
    ]);
    const min = [0.1, 0.2, 0.3] as [number, number, number];
    const max = [0.9, 0.8, 0.7] as [number, number, number];

    expect(calculateHeightMapColors(positions, { min, max })).toEqual(new Float32Array([...min, ...min]));
  });
});
