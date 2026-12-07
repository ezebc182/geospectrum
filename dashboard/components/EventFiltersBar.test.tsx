/**
 * `EventFiltersBar` sobre `FilterSheet` (4.4, design D24): en mobile los
 * filtros van a una hoja con contador y chips; en escritorio la barra queda
 * como estaba ("Más filtros" colapsable).
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import es from '@/messages/es.json';
import { EMPTY_FILTERS, type EventFilters } from '@/lib/event-filters';

import { EventFiltersBar } from './EventFiltersBar';

const E = es.events;
const onChange = vi.fn();

function renderBar(filters: Partial<EventFilters> = {}) {
  render(
    <NextIntlClientProvider locale="es-AR" messages={es}>
      <EventFiltersBar
        filters={{ ...EMPTY_FILTERS, ...filters }}
        onChange={onChange}
        sources={['USGS', 'EMSC']}
        dateRange={null}
        matched={12}
        total={40}
      />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  onChange.mockClear();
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

describe('EventFiltersBar — mobile con FilterSheet', () => {
  it('sin filtros: botón "Filtros" sin número y sin chips; la búsqueda sigue a la vista', () => {
    renderBar();
    expect(screen.getByRole('button', { name: es.filterSheet.button })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Quitar filtro/ })).toBeNull();
    expect(screen.getByLabelText(E.searchByZone)).toBeInTheDocument();
  });

  it('con magnitud mínima: "Filtros (1)" y un chip que la quita sin tocar lo demás', () => {
    renderBar({ minMagnitude: 4, query: 'chile' });
    expect(screen.getByRole('button', { name: 'Filtros (1)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Quitar filtro: M ≥ 4' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toMatchObject({ minMagnitude: null, query: 'chile' });
  });

  it('un chip por cada filtro escondido (período, fuente, sentidos)', () => {
    renderBar({ period: '24h', sources: ['USGS'], onlyFelt: true });
    expect(screen.getByRole('button', { name: 'Filtros (3)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Quitar filtro: ${E.periods['24h']}` })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Quitar filtro: USGS' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Quitar filtro: ${E.onlyFelt}` })).toBeInTheDocument();
  });

  it('la hoja muestra los filtros expandidos aunque "Más filtros" esté cerrado', () => {
    renderBar();
    fireEvent.click(screen.getByRole('button', { name: es.filterSheet.button }));
    const sheet = screen.getByRole('dialog');
    expect(within(sheet).getByRole('button', { name: E.periods['24h'] })).toBeInTheDocument();
    expect(within(sheet).getByLabelText(E.minMagnitude)).toBeInTheDocument();
  });

  it('"Más filtros" y "Limpiar" de la barra solo existen desde md', () => {
    renderBar({ query: 'x' });
    expect(screen.getByRole('button', { name: new RegExp(E.moreFilters) })).toHaveClass('hidden', 'md:inline-flex');
    expect(screen.getByRole('button', { name: E.clear })).toHaveClass('hidden', 'md:inline-flex');
  });

  it('re-renderizar con filtros nuevos no remonta los inputs (no se pierde el foco al tipear)', () => {
    const ui = (min: number) => (
      <NextIntlClientProvider locale="es-AR" messages={es}>
        <EventFiltersBar
          filters={{ ...EMPTY_FILTERS, minMagnitude: min }}
          onChange={onChange}
          sources={[]}
          dateRange={null}
          matched={1}
          total={1}
        />
      </NextIntlClientProvider>
    );
    const { rerender } = render(ui(3));
    const input = screen.getByLabelText(E.minMagnitude);
    input.focus();
    rerender(ui(3.5));
    expect(screen.getByLabelText(E.minMagnitude)).toBe(input);
    expect(input).toHaveFocus();
  });

  it('la búsqueda no fuerza 200 px debajo de md (desbordaría junto a "Filtros (3)" a 360)', () => {
    renderBar();
    const wrapper = screen.getByLabelText(E.searchByZone).closest('div')?.parentElement;
    expect(wrapper).toHaveClass('min-w-0', 'md:min-w-[200px]');
  });
});
