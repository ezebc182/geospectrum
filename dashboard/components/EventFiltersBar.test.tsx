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

  it('debajo de md es un buscador compacto: sin título visible ni caja, con nombre accesible', () => {
    renderBar();
    const input = screen.getByLabelText(E.searchByZone);
    // El nombre accesible sigue saliendo del <label>, solo que oculto a la vista en mobile.
    expect(screen.getByText(E.searchByZone)).toHaveClass('max-md:sr-only');
    // La caja (borde, fondo, padding) solo existe desde md.
    const box = input.closest('.md\\:border-2');
    expect(box).not.toBeNull();
    expect(box).not.toHaveClass('border-2', 'p-3', 'bg-muted/30');
    expect(box).toHaveClass('md:p-3', 'md:bg-muted/30');
    // El conteo no ocupa una segunda línea en mobile, pero se sigue anunciando.
    const count = [...document.querySelectorAll('span[aria-live="polite"]')].find((el) =>
      el.textContent?.includes('40'),
    );
    expect(count).toHaveClass('max-md:sr-only');
  });
});
