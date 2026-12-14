import { describe, expect, it } from 'vitest';
import { calculateDistanceKm, formatDistanceLabel } from '../src/geo.js';

describe('Haversine geo helpers', () => {
  it('computes distance between two nearby Ahmedabad landmarks accurately', () => {
    // Navrangpura to CG Road (~1.5 km)
    const km = calculateDistanceKm(23.0372, 72.5612, 23.0265, 72.5567);
    expect(km).toBeGreaterThan(1.0);
    expect(km).toBeLessThan(2.0);
  });

  it('formats short meter and kilometer distances cleanly', () => {
    expect(formatDistanceLabel(0.32)).toBe('300 m away');
    expect(formatDistanceLabel(1.44)).toBe('1.4 km away');
  });
});
