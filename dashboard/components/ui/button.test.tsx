/**
 * Button táctil por tipo de puntero (design D10): aditivo, así que con mouse
 * la densidad no cambia y, si la variante fallara, el resultado sería el
 * estado previo. jsdom no hace layout: se afirman las clases declaradas.
 */
import type { VariantProps } from 'class-variance-authority';
import { describe, expect, it } from 'vitest';

import { buttonVariants } from './button';

const TEXT_SIZES = [
  ['default', 'h-8'],
  ['xs', 'h-6'],
  ['sm', 'h-7'],
  ['lg', 'h-9'],
] as const;

const ICON_SIZES = [
  ['icon', 'size-8'],
  ['icon-xs', 'size-6'],
  ['icon-sm', 'size-7'],
  ['icon-lg', 'size-9'],
] as const;

const classesOf = (size: VariantProps<typeof buttonVariants>['size']) =>
  buttonVariants({ size }).split(/\s+/);

describe('buttonVariants: mínimo táctil por puntero', () => {
  it.each(TEXT_SIZES)('%s declara pointer-coarse:min-h-11 y conserva %s', (size, base) => {
    const cls = classesOf(size);
    expect(cls).toContain('pointer-coarse:min-h-11');
    expect(cls).toContain(base);
  });

  it.each(ICON_SIZES)('%s declara pointer-coarse:size-11 y conserva %s', (size, base) => {
    const cls = classesOf(size);
    expect(cls).toContain('pointer-coarse:size-11');
    expect(cls).toContain(base);
  });

  it('el anillo de foco es sintaxis v3 (ring-[3px], no ring-3)', () => {
    const cls = classesOf('default');
    expect(cls).toContain('focus-visible:ring-[3px]');
    expect(cls).toContain('aria-[invalid=true]:ring-[3px]');
  });
});
