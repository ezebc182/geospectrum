/**
 * AlertDialog como hoja inferior en max-md (design D11) sin perder teclado ni
 * foco: Escape cierra y el foco vuelve al botón que lo abrió.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from './alert-dialog';

function renderDialog() {
  render(
    <AlertDialog>
      <AlertDialogTrigger>Borrar</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogTitle>¿Borrar?</AlertDialogTitle>
        <AlertDialogDescription>No se puede deshacer.</AlertDialogDescription>
        <AlertDialogFooter data-testid="footer">
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction>Confirmar</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>,
  );
  const trigger = screen.getByRole('button', { name: 'Borrar' });
  trigger.focus();
  fireEvent.click(trigger);
  return trigger;
}

afterEach(cleanup);

describe('AlertDialog', () => {
  it('Escape cierra y el foco vuelve al botón que lo abrió', async () => {
    const trigger = renderDialog();
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });

  it('declara la hoja inferior en max-md y apila el pie a ancho completo', async () => {
    renderDialog();
    const cls = (await screen.findByRole('alertdialog')).className.split(/\s+/);
    for (const c of ['max-md:bottom-0', 'max-md:top-auto', 'max-md:translate-y-0', 'max-md:max-w-none', 'max-md:pb-safe']) {
      expect(cls, c).toContain(c);
    }
    const footer = screen.getByTestId('footer').className.split(/\s+/);
    expect(footer).toContain('max-md:flex-col-reverse');
    expect(footer).toContain('max-md:[&>*]:w-full');
  });
});
