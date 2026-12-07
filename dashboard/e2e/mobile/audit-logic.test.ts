/**
 * Lógica pura de la auditoría mobile (F0 de app-mobile-first). Corre en
 * vitest; el resto de e2e/mobile/ es Playwright contra prod.
 */
import { describe, expect, it } from 'vitest';
import { compareDensity, pickLongest, redact, routeSlug, summarize } from './audit-logic';

describe('pickLongest', () => {
  it('elige el ítem de mayor ancho medido, no el de más caracteres', () => {
    const items = [
      { label: 'Área por defecto', width: 120 },
      { label: 'Papúa Nueva Guinea y alrededores', width: 260 },
      { label: 'WWWWWWWWWWWWWWWWWWWWWWWW', width: 250 },
    ];
    expect(pickLongest(items)?.label).toBe('Papúa Nueva Guinea y alrededores');
  });

  it('en empate se queda con el primero y con lista vacía devuelve null', () => {
    expect(pickLongest([{ label: 'a', width: 10 }, { label: 'b', width: 10 }])?.label).toBe('a');
    expect(pickLongest([])).toBeNull();
  });
});

describe('routeSlug', () => {
  it('convierte la ruta en un nombre de archivo estable', () => {
    expect(routeSlug('/')).toBe('home');
    expect(routeSlug('/spectrograms?tab=wall')).toBe('spectrograms-tab-wall');
    expect(routeSlug('/stations/C1.AC04..HHZ')).toBe('stations-C1.AC04..HHZ');
  });
});

describe('redact', () => {
  it('tapa los emails para que la línea de base versionada no los contenga', () => {
    expect(redact('Menú de qa.user+1@example.com')).toBe('Menú de <email>');
  });
});

const route = (overrides: Partial<Parameters<typeof summarize>[0][number]> = {}) => ({
  route: '/globe',
  url: 'https://x/globe',
  expectedWidth: 360,
  scrollWidth: 360,
  innerWidth: 360,
  smallTargets: [],
  smallFonts: [],
  unnamedButtons: [],
  ...overrides,
});

describe('summarize', () => {
  it('cuenta defectos por ruta y marca la que desborda', () => {
    const summary = summarize([
      route(),
      route({
        route: '/landing',
        scrollWidth: 412,
        smallTargets: ['button "Menú" 28×28', 'a "Inicio" 60×20'],
        smallFonts: ['input "Email" 14px'],
      }),
    ]);
    expect(summary.totals).toEqual({ routes: 2, overflowing: 1, smallTargets: 2, smallFonts: 1, unnamedButtons: 0 });
    expect(summary.routes[1]).toMatchObject({ route: '/landing', overflow: true, smallTargetCount: 2, smallFontCount: 1 });
    expect(summary.routes[0].overflow).toBe(false);
  });
});

describe('compareDensity', () => {
  const base = { header: { width: 1000, height: 56 }, buttons: { sm: { width: 60, height: 28 }, icon: null } };

  it('tolera ±1 px', () => {
    expect(compareDensity(base, { header: { width: 1001, height: 57 }, buttons: { sm: { width: 60, height: 27 }, icon: null } })).toEqual([]);
  });

  it('reporta lo que difiere en más de 1 px y lo que aparece o desaparece', () => {
    expect(
      compareDensity(base, { header: { width: 1000, height: 64 }, buttons: { sm: null, icon: { width: 44, height: 44 } } }),
    ).toEqual(['header.height: 56 → 64', 'buttons.sm: presente → ausente', 'buttons.icon: ausente → presente']);
  });
});
