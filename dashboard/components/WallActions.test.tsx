import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import es from '@/messages/es.json';
import { WallActions } from './WallActions';

const handlers = {
  onNew: vi.fn(),
  onRename: vi.fn(),
  onDuplicate: vi.fn(),
  onDelete: vi.fn(),
};

function renderActions(canEdit = true) {
  render(
    <NextIntlClientProvider locale="es-AR" messages={es}>
      <WallActions canEdit={canEdit} wallName="Andes" {...handlers} />
    </NextIntlClientProvider>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/** Abre la hoja móvil y devuelve el botón de la acción pedida (dentro de la hoja). */
function sheetAction(name: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Acciones del muro' }));
  const sheet = screen.getByRole('dialog', { name: 'Acciones del muro' });
  return Array.from(sheet.querySelectorAll('button')).find((b) => b.textContent === name)!;
}

describe('WallActions', () => {
  it.each([
    ['Nuevo muro', 'onNew'],
    ['Renombrar', 'onRename'],
    ['Duplicar', 'onDuplicate'],
  ] as const)('hoja móvil: "%s" se ejecuta con un toque y cierra la hoja', (label, handler) => {
    renderActions();
    fireEvent.click(sheetAction(label));
    expect(handlers[handler]).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: 'Acciones del muro' })).toBeNull();
  });

  it('las acciones de la hoja miden ≥ 44 px (declaran min-h-11 o más)', () => {
    renderActions();
    const sheet = (sheetAction('Nuevo muro').closest('[role="dialog"]'))!;
    for (const button of Array.from(sheet.querySelectorAll('button'))) {
      expect(button.className).toMatch(/min-h-(11|12)/);
    }
  });

  it('Eliminar (barra de escritorio) pide confirmación: sin confirmar no borra', () => {
    renderActions();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar muro' }));
    expect(handlers.onDelete).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(handlers.onDelete).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Eliminar muro' }));
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    expect(handlers.onDelete).toHaveBeenCalledTimes(1);
  });

  it('Eliminar desde la hoja móvil también pide confirmación', () => {
    renderActions();
    fireEvent.click(sheetAction('Eliminar muro'));
    expect(handlers.onDelete).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog').textContent).toContain('Andes');
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    expect(handlers.onDelete).toHaveBeenCalledTimes(1);
  });

  it('sin muro propio seleccionado no ofrece Renombrar ni Eliminar', () => {
    renderActions(false);
    expect(screen.queryByRole('button', { name: 'Eliminar muro' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Renombrar' })).toBeNull();
    expect(sheetAction('Duplicar')).toBeTruthy();
    const sheet = screen.getByRole('dialog', { name: 'Acciones del muro' });
    const labels = Array.from(sheet.querySelectorAll('button')).map((btn) => btn.textContent);
    expect(labels).not.toContain('Renombrar');
    expect(labels).not.toContain('Eliminar muro');
  });
});
