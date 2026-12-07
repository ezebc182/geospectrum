/**
 * FilterSheet (design D13 + spec "FilterSheet"): búsqueda siempre visible,
 * botón "Filtros (n)" y chips removibles en mobile, controles en una hoja
 * inferior con pie "Ver N resultados" / "Limpiar"; en md+ los controles van
 * en línea. Filtros en vivo: no hay estado borrador ni "aplicar".
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import es from '@/messages/es.json';

import { FilterSheet, type ActiveFilter } from './filter-sheet';

const F = es.filterSheet;

function Harness({
  activeFilters = [],
  resultCount = 120,
  onClear = () => {},
}: {
  activeFilters?: ActiveFilter[];
  resultCount?: number;
  onClear?: () => void;
}) {
  return (
    <NextIntlClientProvider locale="es-AR" messages={es}>
      <FilterSheet
        search={<input aria-label="Buscar" defaultValue="Salta" />}
        activeFilters={activeFilters}
        resultCount={resultCount}
        onClear={onClear}
      >
        <label htmlFor="mag">Magnitud mínima</label>
        <input id="mag" />
      </FilterSheet>
    </NextIntlClientProvider>
  );
}

const twoFilters = (removeMag = vi.fn(), removeSource = vi.fn()): ActiveFilter[] => [
  { id: 'mag', label: 'M ≥ 4', onRemove: removeMag },
  { id: 'source', label: 'Fuente: USGS', onRemove: removeSource },
];

function openSheet() {
  fireEvent.click(screen.getByRole('button', { name: /^Filtros/ }));
  return screen.getByRole('dialog', { name: F.title });
}

afterEach(cleanup);

describe('FilterSheet', () => {
  it('sin filtros activos: "Filtros" sin número, sin chips y "Limpiar" deshabilitado', () => {
    render(<Harness />);
    expect(screen.getByRole('button', { name: 'Filtros' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Quitar filtro/ })).toBeNull();
    const sheet = openSheet();
    expect(within(sheet).getByRole('button', { name: F.clear })).toBeDisabled();
  });

  it('con 2 filtros activos: "Filtros (2)" y un chip por filtro, sin abrir la hoja', () => {
    render(<Harness activeFilters={twoFilters()} />);
    expect(screen.getByRole('button', { name: 'Filtros (2)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Quitar filtro: M ≥ 4' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Quitar filtro: Fuente: USGS' })).toBeInTheDocument();
  });

  it('quitar un chip llama solo a la acción de ese filtro', () => {
    const removeMag = vi.fn();
    const removeSource = vi.fn();
    render(<Harness activeFilters={twoFilters(removeMag, removeSource)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Quitar filtro: M ≥ 4' }));
    expect(removeMag).toHaveBeenCalledTimes(1);
    expect(removeSource).not.toHaveBeenCalled();
  });

  it('el pie refleja el conteo vigente sin cerrar, y su botón solo cierra la hoja', () => {
    const onClear = vi.fn();
    const { rerender } = render(<Harness activeFilters={twoFilters()} onClear={onClear} />);
    openSheet();
    expect(screen.getByRole('button', { name: 'Ver 120 resultados' })).toBeInTheDocument();
    // El consumidor aplica el filtro en vivo y pasa el conteo nuevo.
    rerender(<Harness activeFilters={twoFilters()} resultCount={37} onClear={onClear} />);
    const sheet = screen.getByRole('dialog', { name: F.title });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Ver 37 resultados' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onClear).not.toHaveBeenCalled();
  });

  it('"Limpiar" llama a onClear y no borra la búsqueda', () => {
    const onClear = vi.fn();
    render(<Harness activeFilters={twoFilters()} onClear={onClear} />);
    const sheet = openSheet();
    fireEvent.click(within(sheet).getByRole('button', { name: F.clear }));
    expect(onClear).toHaveBeenCalledTimes(1);
    // La hoja es modal: el resto queda aria-hidden, por eso `hidden: true`.
    expect(screen.getByRole('textbox', { name: 'Buscar', hidden: true })).toHaveValue('Salta');
  });

  it('con la hoja abierta los controles se montan una sola vez (id único)', () => {
    render(<Harness />);
    expect(document.querySelectorAll('#mag')).toHaveLength(1);
    openSheet();
    expect(document.querySelectorAll('#mag')).toHaveLength(1);
    expect(screen.getByRole('textbox', { name: 'Magnitud mínima' })).toBeInTheDocument();
  });

  it('en md+ los controles van en línea y el botón y los chips no se muestran', () => {
    render(<Harness activeFilters={twoFilters()} />);
    expect(screen.getByRole('button', { name: 'Filtros (2)' })).toHaveClass('md:hidden');
    expect(screen.getByRole('button', { name: 'Quitar filtro: M ≥ 4' }).parentElement).toHaveClass('md:hidden');
    const inline = screen.getByRole('textbox', { name: 'Magnitud mínima' }).parentElement;
    expect(inline).toHaveClass('hidden', 'md:block');
  });
});
