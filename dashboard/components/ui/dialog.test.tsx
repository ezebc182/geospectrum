/**
 * DialogContent como hoja inferior por debajo de md, solo con CSS (design
 * D11). jsdom no hace layout: se afirman las clases declaradas.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { Dialog, DialogContent, DialogTitle } from './dialog';

const SHEET_CLASSES = [
  'max-md:bottom-0',
  'max-md:inset-x-0',
  'max-md:top-auto',
  'max-md:translate-x-0',
  'max-md:translate-y-0',
  'max-md:max-w-none',
  'max-md:rounded-b-none',
  'max-md:max-h-[90dvh]',
  'max-md:overflow-y-auto',
  'max-md:pb-safe',
];

function renderOpen(props: { mobileSheet?: boolean } = {}) {
  render(
    <Dialog open>
      <DialogContent aria-describedby={undefined} {...props}>
        <DialogTitle>Título</DialogTitle>
      </DialogContent>
    </Dialog>,
  );
  return screen.getByRole('dialog');
}

afterEach(cleanup);

describe('DialogContent como hoja inferior', () => {
  it('abierto declara las clases de hoja en max-md', () => {
    const cls = renderOpen().className.split(/\s+/);
    for (const c of SHEET_CLASSES) expect(cls, c).toContain(c);
  });

  it('desde md conserva el ancho máximo centrado (md:, no sm:)', () => {
    const cls = renderOpen().className.split(/\s+/);
    expect(cls).toContain('md:max-w-sm');
    expect(cls).not.toContain('sm:max-w-sm');
  });

  it('con mobileSheet={false} no declara ninguna clase max-md:', () => {
    const cls = renderOpen({ mobileSheet: false }).className.split(/\s+/);
    expect(cls.filter((c) => c.startsWith('max-md:'))).toEqual([]);
  });

  it('no filtra mobileSheet como atributo del DOM', () => {
    expect(renderOpen().hasAttribute('mobilesheet')).toBe(false);
  });
});
