// @vitest-environment node
/**
 * Verificación de Tailwind 3.4 sin `next build` (design D4).
 *
 * (a) Lint por descubrimiento: recorre TODOS los .ts/.tsx de components/, app/
 *     y lib/ (sin lista blanca, lección de chart-chrome.test.ts) y rechaza la
 *     sintaxis v4 que en 3.4 no genera CSS.
 * (b) Compilación real con el tailwind.config.ts del repo (y por lo tanto su
 *     `content` real): los selectores críticos tienen que existir en el CSS.
 *
 * Diagnóstico manual equivalente (no lo corre nadie, queda de referencia):
 *   ./node_modules/.bin/tailwindcss -c tailwind.config.ts -i app/globals.css -o /tmp/out.css
 */
import fs from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';
import { beforeAll, describe, expect, it } from 'vitest';

import config from '../../tailwind.config';

const ROOT = path.resolve(__dirname, '../..');

const V4_ONLY = new RegExp(
  [
    String.raw`\bdata-(open|closed|active|inactive|checked|unchecked|disabled|horizontal|vertical|inset|placeholder|highlighted|selected):`,
    String.raw`\bin-data-`,
    String.raw`\b(group-)?has-data-`,
    String.raw`\bnot-(aria|data)-`,
    String.raw`\bring-3\b`,
    String.raw`\boutline-hidden\b`,
    String.raw`\bbackdrop-blur-xs\b`,
    String.raw`\bshadow-xs\b`,
    String.raw`\brounded-xs\b`,
    String.raw`supports-backdrop-filter`,
    String.raw`\baria-invalid:`,
    // `!` como sufijo solo después de una variante: el non-null de TS
    // (`ev.prof_km!`) no lleva `:` delante.
    String.raw`:[\w\-\[\]=]+!(?=[\s"'\`])`,
    String.raw`var\(--radius-(sm|md|lg|xl)\)`,
    String.raw`in_oklch,var\(--`,
    String.raw`\b(animate-in|animate-out|fade-in-0|fade-out-0|zoom-in-95|zoom-out-95|slide-(in-from|out-to)-[a-z]+-\d+)\b`,
  ].join('|'),
  'g',
);

function listSources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules') continue;
      out.push(...listSources(full));
    } else if (/\.tsx?$/.test(entry.name) && !/\.test\./.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

// Escapa una clase como lo hace Tailwind en el selector compilado.
const escapeClass = (cls: string) =>
  cls.replace(/[^\w-]/g, (c) => (c === ',' ? '\\2c ' : `\\${c}`));

describe('lint de sintaxis Tailwind v4 (inerte en 3.4)', () => {
  it('ningún archivo fuente usa sintaxis v4', () => {
    const files = ['components', 'app', 'lib'].flatMap((d) =>
      listSources(path.join(ROOT, d)),
    );
    // Si el descubrimiento se rompe, el lint pasaría sin mirar nada.
    expect(files.length).toBeGreaterThan(100);

    const offenders: string[] = [];
    for (const file of files) {
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        for (const m of line.matchAll(V4_ONLY)) {
          offenders.push(`${path.relative(ROOT, file)}:${i + 1}: ${m[0]}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });
});

describe('CSS compilado con el tailwind.config.ts real', () => {
  let css = '';
  // Booleano a propósito: un toContain sobre 100 KB de CSS ensucia la salida.
  const has = (s: string) => css.includes(s);

  beforeAll(async () => {
    // Se compila globals.css entero: `.pb-safe` vive en su @layer utilities.
    const from = path.join(ROOT, 'app/globals.css');
    const result = await postcss([tailwindcss(config)]).process(
      fs.readFileSync(from, 'utf8'),
      { from },
    );
    css = result.css;
  }, 60_000);

  it('la función de escape coincide con el selector que genera Tailwind', () => {
    expect(escapeClass('focus-visible:ring-[3px]')).toBe(
      String.raw`focus-visible\:ring-\[3px\]`,
    );
    expect(escapeClass('a,b')).toBe(String.raw`a\2c b`);
    // Una clase v3 de toda la vida tiene que aparecer escapada así.
    expect(has(`.${escapeClass('hover:bg-muted')}:hover`)).toBe(true);
  });

  it.each([
    'focus-visible:ring-[3px]',
    'aria-[invalid=true]:ring-[3px]',
    'pointer-coarse:min-h-11',
    'pointer-coarse:size-11',
    'max-md:bottom-0',
    'max-md:pb-safe',
    'data-[state=open]:animate-sheet-in',
    'data-[active=true]:bg-sidebar-accent',
    // F2b: barra inferior y espacio para ella (D16, D19).
    'max-md:pb-tabbar',
    'pb-safe-inset',
    'md:hidden',
    'aria-[current=page]:text-primary',
    // Header debajo del notch (app instalada con viewport-fit=cover).
    'pt-safe-top',
    'max-md:sticky',
  ])('genera regla para %s', (cls) => {
    expect(has(`.${escapeClass(cls)}`), cls).toBe(true);
  });

  it('pointer-coarse compila a una media query de puntero', () => {
    expect(has('@media (pointer: coarse)')).toBe(true);
  });

  it('la utilidad .pb-safe existe con el inset inferior', () => {
    expect(css.match(
      /\.pb-safe\s*\{[^}]*padding-bottom:\s*max\(1rem,\s*env\(safe-area-inset-bottom\)\)/,
    )).not.toBeNull();
  });

  it('las utilidades de la barra inferior usan su alto y la safe-area (D19)', () => {
    expect(css.match(
      /\.pb-tabbar\s*\{[^}]*padding-bottom:\s*calc\(var\(--tabbar-h\)\s*\+\s*env\(safe-area-inset-bottom\)/,
    )).not.toBeNull();
    // La barra no suma el inset entero: con ~34 px en iPhone los íconos
    // quedaban pegados arriba de un hueco vacío. El indicador de inicio
    // sigue fuera de los targets de 44 px.
    expect(css.match(
      /\.pb-safe-inset\s*\{[^}]*padding-bottom:\s*max\(0\.25rem,\s*calc\(env\(safe-area-inset-bottom\)\s*-\s*0\.75rem\)\)/,
    )).not.toBeNull();
    expect(css.match(/--tabbar-h:\s*4rem/)).not.toBeNull();
  });

  it('.pt-safe-top usa el inset superior (header debajo del notch)', () => {
    expect(css.match(/\.pt-safe-top\s*\{[^}]*padding-top:\s*env\(safe-area-inset-top\)/)).not.toBeNull();
  });

  it('el botón de UserWay sube por encima de la barra solo debajo de md (D20)', () => {
    const block = css.match(/@media \(max-width: 767px\)\s*\{([^@]*userway_buttons_wrapper[^@]*)\}/);
    expect(block, 'regla de UserWay dentro de max-width 767px').not.toBeNull();
    expect(block![1]).toMatch(/\.uwy\.userway_p3 \.userway_buttons_wrapper/);
    expect(block![1]).toMatch(/bottom:\s*calc\(var\(--tabbar-h\)[^;]*!important/);
  });

  it('el +/− de Leaflet se oculta con puntero táctil (tapaba los popups; se usa el pellizco)', () => {
    const block = css.match(/@media \(pointer: coarse\)\s*\{([^@]*leaflet-control-zoom[^@]*)\}/);
    expect(block, 'regla de zoom dentro de pointer: coarse').not.toBeNull();
    expect(block![1]).toMatch(/\.leaflet-touch \.leaflet-bar\.leaflet-control-zoom\s*\{[^}]*display:\s*none/);
    // En escritorio no hay regla que lo oculte.
    expect(css.replace(block![0], '')).not.toMatch(/leaflet-control-zoom[^{]*\{[^}]*display:\s*none/);
  });

  it('no queda el import de tw-animate-css (v4, inerte)', () => {
    expect(has('tw-animate-css')).toBe(false);
  });
});
