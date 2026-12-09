import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import es from '@/messages/es.json';
import type { Wall, WallResponse } from '@/lib/types';
import { WallPicker } from './WallPicker';

const LAYOUT = { columns: [{ groups: [] }], showMetrics: false };
const WALLS: Wall[] = [
  { id: 'w1', name: 'Andes', layout: LAYOUT, created_at: '', updated_at: '' },
  { id: 'w2', name: 'Japón', layout: LAYOUT, created_at: '', updated_at: '' },
];

function stubViewport(width: number) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => {
      const max = Number(/max-width:\s*(\d+)px/.exec(query)?.[1] ?? Infinity);
      return {
        matches: width <= max,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      };
    })
  );
}

const TEMPLATES: WallResponse[] = [
  { id: 'global', name: 'Global', layout: LAYOUT },
  { id: 'region-sudamerica', name: 'Mega Wall — Sudamérica', layout: LAYOUT },
];

function renderPicker(walls: Wall[] | null = WALLS, onSelect = vi.fn(), templates?: WallResponse[]) {
  render(
    <NextIntlClientProvider locale="es-AR" messages={es}>
      <WallPicker
        walls={walls}
        templates={templates}
        selectedId="global"
        selectedName="Global"
        globalName="Global"
        onSelect={onSelect}
      />
    </NextIntlClientProvider>
  );
  return onSelect;
}

// Radix no abre con click en jsdom (escucha pointerdown): se abre con teclado,
// igual que responsive-menu.test.tsx.
function openPicker() {
  const trigger = screen.getByRole('button', { name: /Elegir muro/ });
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'Enter' });
  return trigger;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WallPicker', () => {
  it('el trigger muestra el muro activo y mide ≥ 44 px', () => {
    renderPicker();
    const trigger = screen.getByRole('button', { name: /Elegir muro/ });
    expect(trigger).toHaveTextContent('Global');
    expect(trigger).toHaveClass('min-h-11');
  });

  it('desktop: menú con secciones Global y Mis muros; elegir emite el id', async () => {
    const onSelect = renderPicker();
    openPicker();
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText('Mis muros')).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Japón' }));
    expect(onSelect).toHaveBeenCalledWith('w2');
  });

  it('móvil (360 px): abre como hoja inferior y elegir Global emite "global"', async () => {
    stubViewport(360);
    const onSelect = renderPicker();
    openPicker();
    const sheet = await screen.findByRole('dialog', { name: 'Elegir muro' });
    expect(sheet).toHaveAttribute('data-side', 'bottom');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Global' }));
    expect(onSelect).toHaveBeenCalledWith('global');
  });

  it('sin sesión (walls null) solo ofrece Global', async () => {
    renderPicker(null);
    openPicker();
    const menu = await screen.findByRole('menu');
    expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Global']);
    expect(within(menu).queryByText('Mis muros')).toBeNull();
  });

  it('sección Plantillas separada (sin repetir Global) y elegir emite el id de plantilla', async () => {
    const onSelect = renderPicker(WALLS, vi.fn(), TEMPLATES);
    openPicker();
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText('Plantillas')).toBeInTheDocument();
    expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent)).toEqual([
      'Global',
      'Mega Wall — Sudamérica',
      'Andes',
      'Japón',
    ]);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Mega Wall — Sudamérica' }));
    expect(onSelect).toHaveBeenCalledWith('region-sudamerica');
  });

  it('sin sesión las plantillas siguen disponibles', async () => {
    renderPicker(null, vi.fn(), TEMPLATES);
    openPicker();
    const menu = await screen.findByRole('menu');
    expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent)).toEqual([
      'Global',
      'Mega Wall — Sudamérica',
    ]);
  });
});
