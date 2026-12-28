/**
 * Pestaña Muro de /spectrograms (F3): selección persistida con clave propia,
 * `?wall=` gana, id desconocido → Global, y en móvil una columna por vez con
 * tope de 12 tiras vivas.
 */
import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import es from '@/messages/es.json';
import { ApiStatusError } from '@/lib/auth';
import { CARDS_MIGRATED_KEY, CARDS_STORAGE_KEY } from '@/lib/cards-migration';
import { MOBILE_MAX_LIVE_STRIPS } from '@/lib/live-strip-scheduler';
import { SPECTROGRAMS_WALL_STORAGE_KEY, WALL_STORAGE_KEY } from '@/lib/wall-selection';
import { HIGH_RISK_SEISMIC_CITIES } from '@/lib/seismic-cities';
import { WallView } from './WallView';

const { searchParamsMock, routerMock, wallsMock, apiMock } = vi.hoisted(() => ({
  // Referencias ESTABLES: un router con identidad nueva por render cuelga vitest.
  searchParamsMock: { current: new URLSearchParams('tab=wall') },
  routerMock: { replace: vi.fn() },
  wallsMock: { listWalls: vi.fn(), createWall: vi.fn() },
  apiMock: { getGlobalWall: vi.fn(), getLiveChannels: vi.fn(), getStationCatalog: vi.fn() },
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

function renderView(strict = false) {
  const tree = (
    <NextIntlClientProvider locale="es-AR" messages={es}>
      {/* En StrictMode la lista ya está en caché: el efecto doble corre CON sesión. */}
      <SWRConfig value={{ provider: () => new Map(), fallback: strict ? { 'walls-list': [] } : {} }}>
        <WallView />
      </SWRConfig>
    </NextIntlClientProvider>
  );
  render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

const shownWall = () => screen.findByTestId('wall');

beforeEach(() => {
  wallsMock.listWalls.mockResolvedValue([mine('w1', 'Andes'), mine('w2', 'Japón')]);
  apiMock.getGlobalWall.mockResolvedValue(GLOBAL);
  apiMock.getLiveChannels.mockResolvedValue(LIVE);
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

// --- Migración Tarjetas → "Mis estaciones" (F4) ---------------------------

const card = (id: string, name: string) => ({
  id,
  name,
  country: 'X',
  lat: 0,
  lon: 0,
  population: 0,
  riskLevel: 'high',
});
const LIVE = [
  { city_id: 'santiago', channel: 'C1.MT05.00.HHZ' },
  { city_id: 'tokyo', channel: 'IU.MAJO.00.BHZ' },
  { city_id: 'lima', channel: 'IU.NNA.00.BHZ' },
];
// 3 con canal vivo + 1 sin canal + 1 lugar libre (escenario del spec).
const CARDS_RAW = JSON.stringify([
  card('santiago', 'Santiago'),
  card('tokyo', 'Tokio'),
  card('lima', 'Lima'),
  card('quito', 'Quito'),
  card('custom-mi-casa--32.90--68.80', 'Mi casa'),
]);
const created = (name: string) => ({ ...mine('mis', name), layout: { columns: [], showMetrics: false } });
const marker = () => window.localStorage.getItem(CARDS_MIGRATED_KEY);

describe('WallView — migración de tarjetas', () => {
  beforeEach(() => {
    window.localStorage.setItem(CARDS_STORAGE_KEY, CARDS_RAW);
    wallsMock.createWall.mockImplementation(async ({ name }: { name: string }) => created(name));
  });

  it('crea "Mis estaciones" con un grupo por ciudad con canal, avisa lo no migrado y selecciona el muro', async () => {
    renderView();
    await waitFor(() => expect(marker()).not.toBeNull());
    expect(wallsMock.createWall).toHaveBeenCalledTimes(1);
    const payload = wallsMock.createWall.mock.calls[0][0];
    expect(payload.name).toBe('Mis estaciones');
    expect(payload.layout.columns[0].groups.map((g: { title: string }) => g.title)).toEqual([
      'Santiago',
      'Tokio',
      'Lima',
    ]);
    expect(JSON.parse(marker()!).wallId).toBe('mis');
    const items = (await screen.findAllByRole('listitem')).map((li) => li.textContent);
    expect(items).toEqual([expect.stringContaining('Quito'), expect.stringContaining('Mi casa')]);
    await waitFor(async () => expect((await shownWall()).dataset.wallId).toBe('mis'));
    expect(routerMock.replace).toHaveBeenCalledWith('/spectrograms?tab=wall&wall=mis', { scroll: false });
    expect(window.localStorage.getItem(CARDS_STORAGE_KEY)).toBe(CARDS_RAW);
  });

  it('dos montajes = un solo POST y el aviso no se repite', async () => {
    renderView();
    await waitFor(() => expect(marker()).not.toBeNull());
    cleanup();
    renderView();
    await shownWall();
    await waitFor(() => expect(wallsMock.listWalls).toHaveBeenCalledTimes(2));
    expect(wallsMock.createWall).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Cerrar aviso' })).toBeNull();
  });

  it('StrictMode (efecto doble con la lista ya en caché) no duplica el POST', async () => {
    renderView(true);
    await waitFor(() => expect(marker()).not.toBeNull());
    expect(wallsMock.createWall).toHaveBeenCalledTimes(1);
  });

  it('409 (nombre tomado) → reintenta con sufijo, sin pisar el muro existente', async () => {
    wallsMock.createWall
      .mockRejectedValueOnce(new ApiStatusError(409, 'taken'))
      .mockRejectedValueOnce(new ApiStatusError(409, 'taken'));
    renderView();
    await waitFor(() => expect(marker()).not.toBeNull());
    expect(wallsMock.createWall.mock.calls.map((c) => c[0].name)).toEqual([
      'Mis estaciones',
      'Mis estaciones (2)',
      'Mis estaciones (3)',
    ]);
  });

  it('POST fallido → aviso de error, SIN marca, y reintenta en el siguiente montaje', async () => {
    wallsMock.createWall.mockRejectedValueOnce(new ApiStatusError(422, 'bad'));
    renderView();
    expect(await screen.findByText(/próximo ingreso/)).toBeTruthy();
    expect(marker()).toBeNull();
    cleanup();
    renderView();
    await waitFor(() => expect(marker()).not.toBeNull());
    expect(wallsMock.createWall).toHaveBeenCalledTimes(2);
    expect(window.localStorage.getItem(CARDS_STORAGE_KEY)).toBe(CARDS_RAW);
  });

  it('cinco 409 seguidos → error sin marca', async () => {
    wallsMock.createWall.mockRejectedValue(new ApiStatusError(409, 'taken'));
    renderView();
    expect(await screen.findByText(/próximo ingreso/)).toBeTruthy();
    expect(wallsMock.createWall).toHaveBeenCalledTimes(5);
    expect(marker()).toBeNull();
  });

  it('sin tarjetas con canal → no crea muro, avisa y marca', async () => {
    window.localStorage.setItem(CARDS_STORAGE_KEY, JSON.stringify([card('quito', 'Quito')]));
    renderView();
    expect(await screen.findByText(/no se creó un muro/)).toBeTruthy();
    expect(wallsMock.createWall).not.toHaveBeenCalled();
    expect(JSON.parse(marker()!).wallId).toBeNull();
  });

  it('JSON de tarjetas roto → no crea nada y no toca la clave', async () => {
    window.localStorage.setItem(CARDS_STORAGE_KEY, '{roto');
    renderView();
    await waitFor(() => expect(marker()).not.toBeNull());
    expect(wallsMock.createWall).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(CARDS_STORAGE_KEY)).toBe('{roto');
  });

  it('las 12 ciudades por defecto (no elegidas por el usuario) → no crea muro y marca', async () => {
    window.localStorage.setItem(CARDS_STORAGE_KEY, JSON.stringify(HIGH_RISK_SEISMIC_CITIES.slice(0, 12)));
    renderView();
    await waitFor(() => expect(marker()).not.toBeNull());
    expect(apiMock.getLiveChannels).not.toHaveBeenCalled();
    expect(wallsMock.createWall).not.toHaveBeenCalled();
  });

  it('ingesta caída (ningún canal vivo) → migra igual con la estación primaria de cada ciudad', async () => {
    window.localStorage.setItem(CARDS_STORAGE_KEY, JSON.stringify([card('santiago', 'Santiago')]));
    apiMock.getLiveChannels.mockResolvedValue([]);
    apiMock.getStationCatalog.mockResolvedValue([
      { city_id: 'santiago', channel: 'C1.MT05..BHZ', is_primary: true },
      { city_id: 'santiago', channel: 'C1.MT14..BHZ', is_primary: false },
    ]);
    renderView();
    await waitFor(() => expect(marker()).not.toBeNull());
    const { layout } = wallsMock.createWall.mock.calls[0][0];
    expect(layout.columns[0].groups[0].channels).toEqual([{ channel: 'C1.MT05..BHZ', label: 'Santiago' }]);
    await waitFor(async () => expect((await shownWall()).dataset.wallId).toBe('mis'));
  });

  it('sin canales vivos ni catálogo → aviso de error y SIN marca', async () => {
    apiMock.getLiveChannels.mockResolvedValue([]);
    apiMock.getStationCatalog.mockResolvedValue([]);
    renderView();
    expect(await screen.findByText(/próximo ingreso/)).toBeTruthy();
    expect(wallsMock.createWall).not.toHaveBeenCalled();
    expect(marker()).toBeNull();
  });

  it('sin sesión no migra ni marca', async () => {
    wallsMock.listWalls.mockResolvedValue(null);
    renderView();
    await shownWall();
    await waitFor(() => expect(wallsMock.listWalls).toHaveBeenCalled());
    expect(apiMock.getLiveChannels).not.toHaveBeenCalled();
    expect(wallsMock.createWall).not.toHaveBeenCalled();
    expect(marker()).toBeNull();
  });
});
