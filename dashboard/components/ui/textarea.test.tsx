/**
 * Textarea (design D14): 16 px salvo puntero fino, 44 px con puntero grueso,
 * anillo de foco v3 y asociación con <label htmlFor>.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { Textarea } from './textarea';

afterEach(cleanup);

describe('Textarea', () => {
  it('declara tipografía por puntero, alto >= 44 y foco v3', () => {
    render(<Textarea aria-label="Detalle" />);
    const el = screen.getByRole('textbox', { name: 'Detalle' });
    expect(el).toHaveClass(
      'text-base',
      'pointer-fine:text-sm',
      'min-h-16',
      'focus-visible:ring-[3px]',
      'aria-[invalid=true]:border-destructive',
    );
    // Desvío de la spec: `pointer-coarse:min-h-11` va después en el CSS y
    // achicaría a 44 px el `min-h-28` de un call site en táctil.
    expect(el).not.toHaveClass('pointer-coarse:min-h-11');
  });

  it('el alto del call site reemplaza al base (twMerge)', () => {
    render(<Textarea aria-label="Detalle" className="min-h-28" />);
    const el = screen.getByRole('textbox', { name: 'Detalle' });
    expect(el).toHaveClass('min-h-28');
    expect(el).not.toHaveClass('min-h-16');
  });

  it('se asocia a un label y reenvía ref y props nativas', () => {
    const ref = createRef<HTMLTextAreaElement>();
    render(
      <>
        <label htmlFor="d">Detalle</label>
        <Textarea id="d" ref={ref} name="detail" required enterKeyHint="send" />
      </>,
    );
    const el = screen.getByRole('textbox', { name: 'Detalle' });
    expect(el.tagName).toBe('TEXTAREA');
    expect(ref.current).toBe(el);
    expect(el).toHaveAttribute('name', 'detail');
    expect(el).toHaveAttribute('enterkeyhint', 'send');
    expect(el).toBeRequired();
  });
});
