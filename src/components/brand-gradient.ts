export const brandColors = ['#FF6B70', '#FFFFFF', '#FDCB45', '#FFFFFF', '#6ECFF9'] as const;
export const brandLocations = [0, .25, .5, .75, 1] as const;

export function brandStops(alpha: readonly [string, string, string, string, string]) {
  return [
    brandColors[0] + alpha[0], brandColors[1] + alpha[1], brandColors[2] + alpha[2],
    brandColors[3] + alpha[3], brandColors[4] + alpha[4],
  ] as const;
}
