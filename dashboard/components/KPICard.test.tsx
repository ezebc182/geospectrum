/**
 * KPIs de `/` a 360 px (F4, design D21): en la grilla 2×2 el rótulo envuelve
 * en vez de recortarse ("Profundidad Medi…"); desde sm queda como siempre.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { KPICard } from './KPICard';

afterEach(cleanup);

describe('KPICard — rótulo legible a 360 px', () => {
  it('compacto: el título envuelve debajo de sm y se recorta desde sm', () => {
    render(<KPICard title="Profundidad Media M≥4" value="35 km" compact />);
    const title = screen.getByText('Profundidad Media M≥4');
    expect(title).not.toHaveClass('truncate');
    expect(title).toHaveClass('sm:truncate', 'max-sm:leading-tight');
  });

  it('sin compact no cambia: título recortado', () => {
    render(<KPICard title="Total Eventos" value={3} />);
    expect(screen.getByText('Total Eventos')).toHaveClass('truncate');
  });
});
