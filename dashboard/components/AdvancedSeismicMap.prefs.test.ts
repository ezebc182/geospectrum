import { describe, expect, it } from 'vitest';

import { fillMinZoom } from './AdvancedSeismicMap';

describe('fillMinZoom — el planeta cubre el alto del mapa', () => {
  it('a ese zoom el mundo (256·2^z) mide al menos el alto del contenedor', () => {
    for (const h of [320, 500, 700, 1200]) {
      const z = fillMinZoom(h);
      expect(256 * 2 ** z).toBeGreaterThanOrEqual(h);
      // y no más de un paso de 0.25 por encima de lo necesario
      expect(256 * 2 ** (z - 0.25)).toBeLessThan(h);
    }
  });

  it('sin alto medible (aún sin layout) no impone mínimo', () => {
    expect(fillMinZoom(0)).toBe(0);
    expect(fillMinZoom(Number.NaN)).toBe(0);
  });
});
