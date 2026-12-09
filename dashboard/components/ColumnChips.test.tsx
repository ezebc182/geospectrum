import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import es from '@/messages/es.json';
import { ColumnChips } from './ColumnChips';

afterEach(cleanup);

function renderChips(onSelect = vi.fn(), active = 0) {
  render(
    <NextIntlClientProvider locale="es-AR" messages={es}>
      <ColumnChips labels={['SUDAMÉRICA', 'ASIA', 'OCEANÍA']} active={active} onSelect={onSelect} />
    </NextIntlClientProvider>
  );
  return onSelect;
}

describe('ColumnChips', () => {
  it('un chip por columna, tocables (≥ 44 px) y con la activa marcada', () => {
    renderChips(vi.fn(), 1);
    const chips = screen.getAllByRole('button');
    expect(chips.map((c) => c.textContent)).toEqual(['SUDAMÉRICA', 'ASIA', 'OCEANÍA']);
    for (const chip of chips) expect(chip).toHaveClass('min-h-11');
    expect(chips.map((c) => c.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
  });

  it('tocar un chip emite el índice de esa columna', () => {
    const onSelect = renderChips();
    fireEvent.click(screen.getByRole('button', { name: 'OCEANÍA' }));
    expect(onSelect).toHaveBeenCalledWith(2);
  });

  it('solo existe debajo de 640 px (sm:hidden) y scrollea en X dentro de sí', () => {
    renderChips();
    const group = screen.getByRole('group', { name: 'Columnas del muro' });
    expect(group).toHaveClass('sm:hidden');
    expect(group).toHaveClass('overflow-x-auto');
  });
});
