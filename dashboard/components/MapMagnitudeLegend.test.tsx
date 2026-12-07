/**
 * Leyenda de magnitud compartida por los mapas de `/` y `/explore` (F4, D22):
 * desde md, la fila de toggles de siempre; debajo, un chip "Magnitud" que abre
 * una hoja inferior con los mismos toggles a 48 px.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import es from '@/messages/es.json';
import { MAGNITUDE_CATEGORIES, type MagnitudeCategory } from '@/lib/utils';

import { MapMagnitudeLegend } from './MapMagnitudeLegend';

const onToggle = vi.fn();

function renderLegend(hidden: MagnitudeCategory[] = []) {
  render(
    <NextIntlClientProvider locale="es-AR" messages={es}>
      <MapMagnitudeLegend hiddenCategories={new Set(hidden)} onToggle={onToggle} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  onToggle.mockClear();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('MapMagnitudeLegend', () => {
  it('la fila en línea solo existe desde md y sus toggles miden 44 con puntero táctil', () => {
    renderLegend(['leve']);
    const inline = screen.getByTestId('magnitude-legend-inline');
    expect(inline).toHaveClass('hidden', 'md:flex');
    const toggles = within(inline).getAllByRole('button');
    expect(toggles).toHaveLength(MAGNITUDE_CATEGORIES.length);
    expect(toggles[0]).toHaveClass('pointer-coarse:min-h-11');
    expect(within(inline).getByRole('button', { name: 'M 3.0-4.0' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('debajo de md hay un chip "Magnitud" que abre una hoja con un toggle por categoría', () => {
    renderLegend(['fuerte']);
    const chip = screen.getByRole('button', { name: es.map.magnitudeLegend });
    expect(chip).toHaveClass('md:hidden', 'min-h-11');
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(chip);
    const sheet = screen.getByRole('dialog');
    const toggles = within(sheet).getAllByRole('button', { pressed: true });
    // 5 categorías, 1 oculta ⇒ 4 presionadas + 1 sin presionar.
    expect(toggles).toHaveLength(MAGNITUDE_CATEGORIES.length - 1);
    const hidden = within(sheet).getByRole('button', { name: 'M 5.0-6.0' });
    expect(hidden).toHaveAttribute('aria-pressed', 'false');
    expect(hidden).toHaveClass('min-h-12');
    fireEvent.click(hidden);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onToggle).toHaveBeenCalledWith('fuerte');
  });

  it('el chip avisa cuántas categorías están ocultas, para que no parezca falta de datos', () => {
    renderLegend(['micro', 'leve']);
    expect(screen.getByRole('button', { name: es.map.magnitudeLegend })).toHaveTextContent('2');
  });
});
