type RgbMinMax = {
  min: [number, number, number];
  max: [number, number, number];
};

/**
 * Display colors for the Height view: a gradient over z. A view of the positions only; the
 * result is never stored as point data.
 */
export function calculateHeightMapColors(
  positions: Float32Array,
  rgbMinMax: RgbMinMax
): Float32Array {
  let min = positions[2];
  let max = positions[2];
  for (let i = 2; i < positions.length; i += 3) {
    min = Math.min(min, positions[i]);
    max = Math.max(max, positions[i]);
  }

  const colors = new Float32Array(positions.length);
  const heightRange = max - min || 1;
  for (let i = 0; i < colors.length; i += 3) {
    const normalizedHeight = (positions[i + 2] - min) / heightRange;
    colors[i] = rgbMinMax.min[0] + (rgbMinMax.max[0] - rgbMinMax.min[0]) * normalizedHeight;
    colors[i + 1] = rgbMinMax.min[1] + (rgbMinMax.max[1] - rgbMinMax.min[1]) * normalizedHeight;
    colors[i + 2] = rgbMinMax.min[2] + (rgbMinMax.max[2] - rgbMinMax.min[2]) * normalizedHeight;
  }
  return colors;
}
