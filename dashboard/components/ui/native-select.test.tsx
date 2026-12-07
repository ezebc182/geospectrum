/**
 * NativeSelect (design D14): <select> nativo (el selector del sistema es el
 * patrón mobile), 16 px salvo puntero fino, 44 px con puntero grueso y un
 * chevron decorativo que no captura el toque.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { NativeSelect } from './native-select';

afterEach(cleanup);

function renderSelect(ref = createRef<HTMLSelectElement>()) {
  const { container } = render(
    <>
      <label htmlFor="rol">Rol</label>
      <NativeSelect id="rol" ref={ref} name="role" defaultValue="b">
        <option value="a">A</option>
        <option value="b">B</option>
      </NativeSelect>
    </>,
  );
  return { container, ref };
}

describe('NativeSelect', () => {
  it('es un SELECT asociado a su label, con ref y props nativas', () => {
    const { ref } = renderSelect();
    const el = screen.getByRole('combobox', { name: 'Rol' });
    expect(el.tagName).toBe('SELECT');
    expect(ref.current).toBe(el);
    expect(el).toHaveAttribute('name', 'role');
    expect(el).toHaveValue('b');
  });

  it('declara tipografía y alto táctil por puntero, y foco v3', () => {
    renderSelect();
    expect(screen.getByRole('combobox', { name: 'Rol' })).toHaveClass(
      'text-base',
      'pointer-fine:text-sm',
      'pointer-coarse:min-h-11',
      'focus-visible:ring-[3px]',
      'aria-[invalid=true]:border-destructive',
    );
  });

  it('el chevron es decorativo y no captura el toque', () => {
    const { container } = renderSelect();
    const chevron = container.querySelector('svg');
    expect(chevron).toHaveAttribute('aria-hidden', 'true');
    expect(chevron).toHaveClass('pointer-events-none');
  });
});
