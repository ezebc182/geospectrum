/**
 * Pestaña Muro de /spectrograms (F3): selección persistida con clave propia,
 * `?wall=` gana, id desconocido → Global, y en móvil una columna por vez con
 * tope de 12 tiras vivas.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import es from '@/messages/es.json';
import { MOBILE_MAX_LIVE_STRIPS } from '@/lib/live-strip-scheduler';
import { SPECTROGRAMS_WALL_STORAGE_KEY, WALL_STORAGE_KEY } from '@/lib/wall-selection';
import { WallView } from './WallView';

const { searchParamsMock, routerMock, wallsMock, apiMock } = vi.hoisted(() => ({
  // Referencias ESTABLES: un router con identidad nueva por render cuelga vitest.
  searchParamsMock: { current: new URLSearchParams('tab=wall') },
  routerMock: { replace: vi.fn() },
  wallsMock: { listWalls: vi.fn() },
  apiMock: { getGlobalWall: vi.fn() },
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => searchParamsMock.current,
  useRouter: () => routerMock,
  usePathname: () => '/spectrograms',
}));
vi.mock('@/lib/walls', () => wallsMock);
vi.mock('@/lib/api', () => ({ seismicAPI: apiMock }));
vi.mock('./SpectronetWall', () => ({
  SpectronetWall: ({
    wall,
    maxLiveStrips,
    activeColumn,
  }: {
    wall: { id: string };
    maxLiveStrips?: number;
    activeColumn?: number;
  }) => (
    <div
      data-testid="wall"
      data-wall-id={wall.id}
      data-max-live={String(maxLiveStrips)}
      data-active-column={String(activeColumn)}
    />
  ),
}));

const COLUMNS = ['SUDAMÉRICA', 'ASIA', 'OCEANÍA', 'EUROPA'].map((title) => ({
  groups: [{ title, channels: [] }],
}));
const GLOBAL = { id: 'global', name: 'Global', layout: { columns: COLUMNS, showMetrics: false } };
const mine = (id: string, name: string) => ({
  id,
  name,
  layout: { columns: COLUMNS.slice(0, 2), showMetrics: false },
  created_at: '',
  updated_at: '',
});

function stubViewport(width: number) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => {
      const max = Number(/max-width:\s*(\d+)px/.exec(query)?.[1] ?? Infinity);
      const min = Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? 0);
      return {
        matches: width <= max && width >= min,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      };
    })
  );
}

function renderView() {
  render(
    <NextIntlClientProvider locale="es-AR" messages={es}>
      <SWRConfig value={{ provider: () => new Map() }}>
        <WallView />
      </SWRConfig>
    </NextIntlClientProvider>
  );
}

const shownWall = () => screen.findByTestId('wall');

beforeEach(() => {
  wallsMock.listWalls.mockResolvedValue([mine('w1', 'Andes'), mine('w2', 'Japón')]);
  apiMock.getGlobalWall.mockResolvedValue(GLOBAL);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  searchParamsMock.current = new URLSearchParams('tab=wall');
});

describe('WallView — selección', () => {
  it('sin nada guardado ni ?wall= muestra el Global', async () => {
    renderView();
    expect((await shownWall()).dataset.wallId).toBe('global');
  });

  it('recargar sin ?wall= mantiene la elección guardada con la clave de la página', async () => {
    window.localStorage.setItem(SPECTROGRAMS_WALL_STORAGE_KEY, 'w1');
    renderView();
    await waitFor(async () => expect((await shownWall()).dataset.wallId).toBe('w1'));
  });

  it('?wall= tiene prioridad sobre lo guardado', async () => {
    window.localStorage.setItem(SPECTROGRAMS_WALL_STORAGE_KEY, 'w1');
    searchParamsMock.current = new URLSearchParams('tab=wall&wall=w2');
    renderView();
    await waitFor(async () => expect((await shownWall()).dataset.wallId).toBe('w2'));
  });

  it('un id guardado que ya no existe cae al Global sin error', async () => {
    window.localStorage.setItem(SPECTROGRAMS_WALL_STORAGE_KEY, 'borrado');
    renderView();
    await waitFor(() => expect(wallsMock.listWalls).toHaveBeenCalled());
    expect((await shownWall()).dataset.wallId).toBe('global');
  });

  it('elegir B persiste en la clave de la página, actualiza ?wall= y NO toca la de la cartelera', async () => {
    window.localStorage.setItem(WALL_STORAGE_KEY, 'w1');
    renderView();
    await shownWall();
    const trigger = screen.getByRole('button', { name: /Elegir muro/ });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Japón' }));
    expect(window.localStorage.getItem(SPECTROGRAMS_WALL_STORAGE_KEY)).toBe('w2');
    expect(window.localStorage.getItem(WALL_STORAGE_KEY)).toBe('w1');
    expect(routerMock.replace).toHaveBeenCalledWith('/spectrograms?tab=wall&wall=w2', { scroll: false });
  });
});

describe('WallView — responsive', () => {
  it('desktop: todas las columnas, sin chips y sin tope de tiras vivas', async () => {
    renderView();
    const wall = await shownWall();
    expect(wall.dataset.activeColumn).toBe('undefined');
    expect(wall.dataset.maxLive).toBe('undefined');
    expect(screen.queryByRole('group', { name: 'Columnas del muro' })).toBeNull();
  });

  it('móvil 360 px: una columna, chips para las otras y tope de 12 tiras vivas', async () => {
    stubViewport(360);
    renderView();
    await waitFor(async () => expect((await shownWall()).dataset.activeColumn).toBe('0'));
    expect((await shownWall()).dataset.maxLive).toBe(String(MOBILE_MAX_LIVE_STRIPS));
    fireEvent.click(screen.getByRole('button', { name: 'OCEANÍA' }));
    expect((await shownWall()).dataset.activeColumn).toBe('2');
  });

  it('tablet 700 px: columnas lado a lado (sin chips) pero con el tope móvil', async () => {
    stubViewport(700);
    renderView();
    await waitFor(async () => expect((await shownWall()).dataset.maxLive).toBe(String(MOBILE_MAX_LIVE_STRIPS)));
    expect((await shownWall()).dataset.activeColumn).toBe('undefined');
    expect(screen.queryByRole('group', { name: 'Columnas del muro' })).toBeNull();
  });
});
