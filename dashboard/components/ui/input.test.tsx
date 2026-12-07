/**
 * `Input` táctil (F4, D25): 44 px de alto con puntero grueso, como `Button`
 * (D10). Con mouse queda en h-8. jsdom no mide: se afirma la clase declarada.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { Input } from './input';

afterEach(cleanup);

describe('Input', () => {
  it('mide 44 px con puntero táctil y conserva h-8 con mouse', () => {
    render(<Input aria-label="Buscar" />);
    const input = screen.getByRole('textbox', { name: 'Buscar' });
    expect(input).toHaveClass('pointer-coarse:min-h-11', 'h-8');
  });
});
