/**
 * Pestañas de /spectrograms (F3): Muro es el default, Editor monta el
 * WallManager actual y Tarjetas queda transitoria. Un tab inactivo NO se
 * monta (sin tiras vivas escondidas).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';

import es from '@/messages/es.json';
import SpectrogramsLivePage from './page';

const { searchParamsMock, routerMock, pathnameMock } = vi.hoisted(() => ({
  // Referencias ESTABLES (trampa documentada del repo: un mock de router con
  // identidad inestable en deps cuelga vitest — ver globe/broadcast-default.test.tsx).
  searchParamsMock: { current: new URLSearchParams() },
  routerMock: { replace: vi.fn() },
  pathnameMock: { current: '/spectrograms' },
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => searchParamsMock.current,
  useRouter: () => routerMock,
  usePathname: () => pathnameMock.current,
}));

vi.mock('@/lib/api', () => ({
  seismicAPI: {
    getLiveChannels: vi.fn().mockResolvedValue([]),
    // Con ?tab=cards por defecto se montan las 12 tarjetas iniciales
    // (SortableSpectrogramCard → SpectrogramViewReal); se mockea para no
    // ensuciar la salida del test con fetches reales sin resolver.
    getSpectrogram: vi.fn().mockResolvedValue({ success: false, image: null, metadata: null }),
  },
}));

vi.mock('@/components/WallManager', () => ({
  WallManager: ({ initialWallId }: { initialWallId?: string }) => (
    <div data-testid="wall-manager" data-initial-wall={initialWallId ?? ''} />
  ),
}));
vi.mock('@/components/WallView', () => ({
  WallView: () => <div data-testid="wall-view" />,
}));

function renderPage() {
  render(
    <NextIntlClientProvider locale="es-AR" messages={es}>
      <SpectrogramsLivePage />
    </NextIntlClientProvider>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  searchParamsMock.current = new URLSearchParams();
});

describe('SpectrogramsLivePage — pestañas', () => {
  it('sin query muestra el Muro (y no el Editor)', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByTestId('wall-view')).toBeTruthy());
    expect(screen.queryByTestId('wall-manager')).toBeNull();
  });

  it('deep link ?tab=editor&wall=<id> abre el Editor con ese muro, sin montar el Muro', async () => {
    searchParamsMock.current = new URLSearchParams('tab=editor&wall=w1');
    renderPage();
    await waitFor(() => expect(screen.getByTestId('wall-manager').dataset.initialWall).toBe('w1'));
    expect(screen.queryByTestId('wall-view')).toBeNull();
  });

  it('?tab=cards sigue mostrando las tarjetas durante F3', async () => {
    searchParamsMock.current = new URLSearchParams('tab=cards');
    renderPage();
    await waitFor(() => expect(screen.queryByTestId('wall-view')).toBeNull());
    expect(screen.queryByTestId('wall-manager')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Tarjetas' })).toHaveAttribute('aria-selected', 'true');
  });

  it('un valor desconocido de ?tab= cae al Muro', async () => {
    searchParamsMock.current = new URLSearchParams('tab=xyz&wall=w1');
    renderPage();
    await waitFor(() => expect(screen.getByTestId('wall-view')).toBeTruthy());
    expect(screen.getByRole('tab', { name: 'Muro' })).toHaveAttribute('aria-selected', 'true');
  });

  it('las pestañas miden ≥ 44 px y cambiar de pestaña conserva ?wall= sin scrollear', async () => {
    searchParamsMock.current = new URLSearchParams('tab=wall&wall=w1');
    renderPage();
    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Muro', 'Editor', 'Tarjetas']);
    for (const tab of tabs) expect(tab).toHaveClass('min-h-11');
    fireEvent.click(screen.getByRole('tab', { name: 'Editor' }));
    expect(routerMock.replace).toHaveBeenCalledWith('/spectrograms?tab=editor&wall=w1', { scroll: false });
  });
});
