/**
 * ResponsiveMenu (design D12): un único trigger de DropdownMenu, y la
 * decisión menú/hoja se toma AL ABRIR (matchMedia en onOpenChange), nunca en
 * el render. jsdom no trae matchMedia: sin stub, cae al modo escritorio.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  ResponsiveMenu,
  ResponsiveMenuContent,
  ResponsiveMenuItem,
  ResponsiveMenuLabel,
  ResponsiveMenuSeparator,
  ResponsiveMenuTrigger,
} from './responsive-menu';

function stubViewport(width: number) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => {
      const max = Number(/max-width:\s*(\d+)px/.exec(query)?.[1] ?? Infinity);
      return {
        matches: width <= max,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      };
    }),
  );
}

function Menu({ onPick = () => {} }: { onPick?: () => void }) {
  return (
    <ResponsiveMenu title="Área activa">
      <ResponsiveMenuTrigger data-tour-id="area-selector">Áreas</ResponsiveMenuTrigger>
      <ResponsiveMenuContent align="end">
        <ResponsiveMenuLabel>Mis áreas</ResponsiveMenuLabel>
        <ResponsiveMenuItem onSelect={onPick}>Andes</ResponsiveMenuItem>
        <ResponsiveMenuSeparator />
        <ResponsiveMenuItem>Japón</ResponsiveMenuItem>
      </ResponsiveMenuContent>
    </ResponsiveMenu>
  );
}

// Radix no abre con click; en jsdom pointerdown tampoco dispara (sin\n// PointerEvent), así que se abre con teclado como el resto de los tests.
function openMenu() {
  const trigger = screen.getByRole('button', { name: 'Áreas' });
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'Enter' });
  return trigger;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ResponsiveMenu', () => {
  it('el HTML del servidor es idéntico a 360 y a 1280 px', () => {
    stubViewport(360);
    const mobile = renderToString(<Menu />);
    stubViewport(1280);
    const desktop = renderToString(<Menu />);
    expect(mobile).toBe(desktop);
  });

  it('el ancla del tour sobrevive en el trigger', () => {
    render(<Menu />);
    expect(screen.getByRole('button', { name: 'Áreas' })).toHaveAttribute('data-tour-id', 'area-selector');
  });

  it('sin matchMedia (jsdom) abre como menú desplegable', async () => {
    render(<Menu />);
    openMenu();
    expect(await screen.findByRole('menu')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a 1280 px abre como menú desplegable', async () => {
    stubViewport(1280);
    render(<Menu />);
    openMenu();
    expect(await screen.findByRole('menu')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a 360 px abre como hoja inferior con título e ítems de 48 px', async () => {
    stubViewport(360);
    render(<Menu />);
    openMenu();
    const sheet = await screen.findByRole('dialog', { name: 'Área activa' });
    expect(sheet).toHaveAttribute('data-side', 'bottom');
    expect(screen.queryByRole('menu')).toBeNull();
    const item = within(sheet).getByRole('button', { name: 'Andes' });
    expect(item).toHaveClass('min-h-12');
  });

  it('en la hoja, elegir un ítem llama onSelect una vez, cierra y devuelve el foco', async () => {
    stubViewport(360);
    const onPick = vi.fn();
    render(<Menu onPick={onPick} />);
    const trigger = openMenu();
    const sheet = await screen.findByRole('dialog', { name: 'Área activa' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Andes' }));
    expect(onPick).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('en la hoja, Escape cierra y devuelve el foco al trigger', async () => {
    stubViewport(360);
    render(<Menu />);
    const trigger = openMenu();
    const sheet = await screen.findByRole('dialog', { name: 'Área activa' });
    fireEvent.keyDown(sheet, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});
