// ASPRS LAS 1.4 standard classes. Codes without an entry (user-defined, reserved) use OTHER.
const CLASS_COLORS: Record<number, [number, number, number]> = {
  0: [160, 160, 160], // never classified
  1: [190, 190, 190], // unassigned
  2: [166, 120, 70], // ground
  3: [170, 220, 120], // low vegetation
  4: [90, 180, 70], // medium vegetation
  5: [30, 120, 40], // high vegetation
  6: [220, 80, 60], // building
  7: [255, 0, 255], // low noise
  8: [255, 220, 0], // model key / reserved
  9: [60, 130, 230], // water
  10: [140, 90, 160], // rail
  11: [90, 90, 90], // road surface
  13: [250, 160, 40], // wire guard
  14: [250, 200, 80], // wire conductor
  15: [200, 60, 160], // transmission tower
  16: [240, 120, 180], // wire connector
  17: [120, 200, 220], // bridge deck
  18: [255, 60, 200], // high noise
};
const OTHER: [number, number, number] = [255, 255, 255];

/** Display colors (8-bit RGB) for the Classification view, from the dataset's class codes. */
export function calculateClassificationColors(classifications: Uint8Array): Uint8Array {
  const colors = new Uint8Array(classifications.length * 3);
  for (let i = 0; i < classifications.length; i++) {
    colors.set(CLASS_COLORS[classifications[i]] ?? OTHER, i * 3);
  }
  return colors;
}
