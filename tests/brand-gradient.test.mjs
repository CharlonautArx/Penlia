import assert from 'node:assert/strict';
import test from 'node:test';
import { brandColors, brandLocations, brandStops } from '../src/components/brand-gradient.ts';

test('the localized glass tint separates the exact brand primaries with white', () => {
  assert.deepEqual(brandColors, ['#FF6B70', '#FFFFFF', '#FDCB45', '#FFFFFF', '#6ECFF9']);
  assert.deepEqual(brandLocations, [0, .25, .5, .75, 1]);
  assert.deepEqual(brandStops(['31', '10', '29', '10', '27']), [
    '#FF6B7031', '#FFFFFF10', '#FDCB4529', '#FFFFFF10', '#6ECFF927',
  ]);
});
