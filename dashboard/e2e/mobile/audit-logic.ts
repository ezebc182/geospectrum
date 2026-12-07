/**
 * Lógica pura de la auditoría mobile: sin Playwright ni DOM, para poder
 * testearla con vitest (audit-logic.test.ts).
 */

export type Box = { width: number; height: number };

export type RouteMeasure = {
  route: string;
  url: string;
  expectedWidth: number;
  scrollWidth: number;
  innerWidth: number;
  smallTargets: string[];
  smallFonts: string[];
  unnamedButtons: string[];
};

/** El ítem de mayor ancho medido (en empate, el primero). */
export function pickLongest<T extends { width: number }>(items: T[]): T | null {
  return items.reduce<T | null>((best, item) => (best === null || item.width > best.width ? item : best), null);
}

/** Nombre de archivo estable para la captura de una ruta. */
export function routeSlug(route: string): string {
  const slug = route.replace(/^\/+/, '').replace(/[^\w.-]+/g, '-').replace(/-+$/, '');
  return slug || 'home';
}

/** La línea de base se versiona: nunca debe llevar el email de la cuenta QA. */
export function redact(text: string): string {
  return text.replace(/[^\s@"]+@[^\s@"]+\.[^\s@"]+/g, '<email>');
}

export function summarize(measures: RouteMeasure[]) {
  const routes = measures.map((m) => ({
    ...m,
    overflow: m.scrollWidth !== m.expectedWidth,
    smallTargetCount: m.smallTargets.length,
    smallFontCount: m.smallFonts.length,
    unnamedButtonCount: m.unnamedButtons.length,
  }));
  return {
    totals: {
      routes: routes.length,
      overflowing: routes.filter((r) => r.overflow).length,
      smallTargets: routes.reduce((n, r) => n + r.smallTargetCount, 0),
      smallFonts: routes.reduce((n, r) => n + r.smallFontCount, 0),
      unnamedButtons: routes.reduce((n, r) => n + r.unnamedButtonCount, 0),
    },
    routes,
  };
}

type DensityTree = { [key: string]: Box | null | DensityTree };

const isBox = (v: unknown): v is Box =>
  typeof v === 'object' && v !== null && 'width' in v && 'height' in v;

/** Diferencias de más de `tolerance` px entre dos mediciones de densidad. */
export function compareDensity(base: DensityTree, current: DensityTree, tolerance = 1, prefix = ''): string[] {
  const diffs: string[] = [];
  for (const key of new Set([...Object.keys(base), ...Object.keys(current)])) {
    const path = prefix + key;
    const a = base[key] ?? null;
    const b = current[key] ?? null;
    if (a === null && b === null) continue;
    if (a === null || b === null) {
      diffs.push(`${path}: ${a === null ? 'ausente' : 'presente'} → ${b === null ? 'ausente' : 'presente'}`);
    } else if (isBox(a) && isBox(b)) {
      for (const dim of ['width', 'height'] as const) {
        if (Math.abs(a[dim] - b[dim]) > tolerance) diffs.push(`${path}.${dim}: ${a[dim]} → ${b[dim]}`);
      }
    } else if (!isBox(a) && !isBox(b)) {
      diffs.push(...compareDensity(a, b, tolerance, `${path}.`));
    } else {
      diffs.push(`${path}: forma distinta`);
    }
  }
  return diffs;
}
