import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
// El hook useToast exige el provider: montar un componente que notifica
// sin él tira a propósito, para que el fallo se vea en el test y no en prod.
import { ToastProvider } from '@/components/ui/toast';
import { SWRConfig, useSWRConfig, type ScopedMutator } from 'swr';
import { afterEach, describe, expect, it, vi } from 'vitest';
import es from '@/messages/es.json';
import { ApiStatusError } from '@/lib/auth';
import { WallEditor } from './WallEditor';

const LAYOUT = {
  columns: [{ groups: [{ title: 'ASIA', channels: [{ channel: 'IU.MAJO.00.BHZ', label: 'Tokyo' }] }] }],
  showMetrics: false,
};

const { wallsMock, apiMock, media, routerMock } = vi.hoisted(() => ({
  // Misma referencia SIEMPRE: un router nuevo por render cuelga los efectos
  routerMock: { replace: vi.fn() },
  // ≥ 1024 px por defecto (la preview solo existe en escritorio).
  media: { desktop: true },
  wallsMock: {
    listWalls: vi.fn(),
    createWall: vi.fn(),
    updateWall: vi.fn(),
    deleteWall: vi.fn(),
    getWallTemplates: vi.fn(),
    copyWallTemplate: vi.fn(),
  },
  apiMock: {
    getGlobalWall: vi.fn(),
    getLiveChannels: vi.fn(),
    getStationCatalog: vi.fn(),
  },
}));

vi.mock('@/lib/walls', () => wallsMock);
vi.mock('next/navigation', () => ({
  useRouter: () => routerMock,
  usePathname: () => '/spectrograms',
  useSearchParams: () => new URLSearchParams('tab=editor&wall=region-sudamerica'),
}));
// El diálogo tiene su propio test; acá alcanza con abrirlo e importar.
vi.mock('./ImportDialog', () => ({
  ImportDialog: ({ open, onImported }: { open: boolean; onImported: (w: unknown) => void }) =>
    open ? (
      <button
        type="button"
        onClick={() =>
          onImported({ id: 'w-imp', name: 'Importado', layout: LAYOUT, created_at: '', updated_at: '' })
        }
      >
        confirmar-import
      </button>
    ) : null,
}));
vi.mock('@/lib/api', () => ({ seismicAPI: apiMock }));
// WallBuilder usa useIsMobile (hoja vs. dropdown) y jsdom no trae matchMedia: escritorio.
// useMediaQuery decide la preview (≥ 1024 px); cada test puede bajar a móvil.
vi.mock('@/hooks/use-mobile', () => ({
  useIsMobile: () => !media.desktop,
  useMediaQuery: () => media.desktop,
}));
vi.mock('./SpectronetWall', () => ({
  SpectronetWall: ({ wall }: { wall: { name: string } }) => (
    <div data-testid="preview-wall">{wall.name}</div>
  ),
}));

/** Expone el `mutate` del cache aislado del test para forzar revalidaciones
 * de SWR desde afuera (lo que hace SWR al volver el foco o con un mutate()). */
let swrMutate: ScopedMutator;
function SwrHandle() {
  swrMutate = useSWRConfig().mutate;
  return null;
}

function renderManager(initialWallId?: string) {
  render(
    <NextIntlClientProvider locale="es-AR" messages={es}>
      <ToastProvider>
        <SWRConfig value={{ provider: () => new Map() }}>
        <SwrHandle />
        <WallEditor initialWallId={initialWallId} />
      </SWRConfig>
    </ToastProvider>
    </NextIntlClientProvider>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  media.desktop = true;
});

/** Eliminar pide confirmación: abre el diálogo y confirma. */
function confirmDelete() {
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar muro' }));
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
}

/** Entradas del catálogo completo de subestaciones (PR-W3). */
const CATALOG = [
  {
    channel: 'IU.MAJO.00.BHZ',
    city_id: 'tokyo',
    network: 'IU',
    station: 'MAJO',
    is_live: true,
    is_primary: true,
  },
];

const TEMPLATES = [
  { id: 'global', name: 'Global', layout: LAYOUT },
  { id: 'region-sudamerica', name: 'Mega Wall — Sudamérica', layout: LAYOUT },
];

function arrange(walls: unknown[] | null = [], catalog: unknown[] = CATALOG, templates: unknown[] = TEMPLATES) {
  wallsMock.listWalls.mockResolvedValue(walls);
  wallsMock.getWallTemplates.mockResolvedValue(templates);
  apiMock.getGlobalWall.mockResolvedValue({ id: 'global', name: 'Global', layout: LAYOUT });
  apiMock.getStationCatalog.mockResolvedValue(catalog);
}

describe('WallEditor', () => {
  it('deep link ?tab=editor&wall=<id propio>: abre ese muro cargado', async () => {
    arrange([{ id: 'w1', name: 'Andes', layout: LAYOUT, created_at: '', updated_at: '' }]);
    renderManager('w1');
    await waitFor(() => expect(screen.getByLabelText('Nombre del muro')).toHaveValue('Andes'));
    // La preview es lazy(): su import puede resolver después de cargar el nombre
    expect((await screen.findByTestId('preview-wall')).textContent).toBe('Andes');
  });

  it('deep link con id ajeno o borrado: cae a muro nuevo, nunca edita algo que no es suyo', async () => {
    arrange([{ id: 'w1', name: 'Andes', layout: LAYOUT, created_at: '', updated_at: '' }]);
    renderManager('w-ajeno');
    await waitFor(() => expect(wallsMock.listWalls).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByLabelText('Nombre del muro')).toHaveValue(''));
    expect(screen.queryByRole('button', { name: 'Eliminar muro' })).toBeNull();
  });

  it('lista los muros del usuario y muestra la preview del seleccionado', async () => {
    arrange([{ id: 'w1', name: 'Andes', layout: LAYOUT, created_at: '', updated_at: '' }]);
    renderManager();
    await waitFor(() => expect(screen.getByText('Andes')).toBeTruthy());
    fireEvent.click(screen.getByText('Andes'));
    await waitFor(() => expect(screen.getByTestId('preview-wall').textContent).toBe('Andes'));
  });

  it('guarda un muro nuevo con createWall', async () => {
    arrange([]);
    wallsMock.createWall.mockResolvedValue({ id: 'w9', name: 'Nuevo', layout: LAYOUT, created_at: '', updated_at: '' });
    renderManager();
    await waitFor(() => expect(wallsMock.listWalls).toHaveBeenCalled());
    fireEvent.change(screen.getByPlaceholderText('Mi muro'), { target: { value: 'Nuevo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(wallsMock.createWall).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Nuevo' })
      )
    );
  });

  it('un 409 muestra el error de nombre duplicado', async () => {
    arrange([]);
    wallsMock.createWall.mockRejectedValue(new ApiStatusError(409, 'conflict'));
    renderManager();
    await waitFor(() => expect(wallsMock.listWalls).toHaveBeenCalled());
    fireEvent.change(screen.getByPlaceholderText('Mi muro'), { target: { value: 'Repetido' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.getByText('Ya tiene un muro con ese nombre')).toBeTruthy());
  });

  it('sin sesión (listWalls null) muestra el aviso y deshabilita guardar', async () => {
    arrange(null);
    renderManager();
    await waitFor(() => expect(screen.getByText('Inicie sesión para guardar muros')).toBeTruthy());
    expect((screen.getByRole('button', { name: 'Guardar' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('duplicar el muro Global precarga su layout con nombre "Global (copia)"', async () => {
    arrange([]);
    renderManager();
    await waitFor(() => expect(apiMock.getGlobalWall).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Duplicar' }));
    await waitFor(() =>
      expect((screen.getByPlaceholderText('Mi muro') as HTMLInputElement).value).toBe('Global (copia)')
    );
  });

  it('createWall devuelve null (401) => avisa sesión vencida, NO "Guardado"', async () => {
    arrange([]);
    wallsMock.createWall.mockResolvedValue(null);
    renderManager();
    await waitFor(() => expect(wallsMock.listWalls).toHaveBeenCalled());
    fireEvent.change(screen.getByPlaceholderText('Mi muro'), { target: { value: 'Nuevo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.getByText('Inicie sesión para guardar muros')).toBeTruthy());
    expect(screen.queryByText('Guardado')).toBeNull();
    // Tampoco revalidó la lista: no hubo persistencia real.
    expect(wallsMock.listWalls).toHaveBeenCalledTimes(1);
  });

  it('deleteWall devuelve false (401) => avisa sesión vencida y preserva la selección', async () => {
    arrange([{ id: 'w1', name: 'Andes', layout: LAYOUT, created_at: '', updated_at: '' }]);
    wallsMock.deleteWall.mockResolvedValue(false);
    renderManager();
    await waitFor(() => expect(screen.getByText('Andes')).toBeTruthy());
    fireEvent.click(screen.getByText('Andes'));
    await waitFor(() =>
      expect((screen.getByPlaceholderText('Mi muro') as HTMLInputElement).value).toBe('Andes')
    );
    confirmDelete();
    await waitFor(() => expect(screen.getByText('Inicie sesión para guardar muros')).toBeTruthy());
    // El muro sigue seleccionado y la lista no se revalidó (mismo criterio
    // que el fallo por excepción, más abajo).
    expect(screen.getByRole('button', { name: 'Eliminar muro' })).toBeTruthy();
    expect(wallsMock.listWalls).toHaveBeenCalledTimes(1);
  });

  it('un fallo al borrar muestra el error y no resetea la selección', async () => {
    arrange([{ id: 'w1', name: 'Andes', layout: LAYOUT, created_at: '', updated_at: '' }]);
    wallsMock.deleteWall.mockRejectedValue(new ApiStatusError(500, 'boom'));
    renderManager();
    await waitFor(() => expect(screen.getByText('Andes')).toBeTruthy());
    fireEvent.click(screen.getByText('Andes'));
    await waitFor(() =>
      expect((screen.getByPlaceholderText('Mi muro') as HTMLInputElement).value).toBe('Andes')
    );
    confirmDelete();
    await waitFor(() => expect(screen.getByText('No se pudo guardar el muro')).toBeTruthy());
    // El muro sigue seleccionado: el botón Eliminar (solo visible con una
    // selección != 'new') sigue en pantalla y listWalls no se revalidó.
    expect(screen.getByRole('button', { name: 'Eliminar muro' })).toBeTruthy();
    expect(wallsMock.listWalls).toHaveBeenCalledTimes(1);
  });

  it('Eliminar sin confirmar no borra; confirmado, borra y vuelve a "nuevo"', async () => {
    arrange([{ id: 'w1', name: 'Andes', layout: LAYOUT, created_at: '', updated_at: '' }]);
    wallsMock.deleteWall.mockResolvedValue(true);
    renderManager('w1');
    await waitFor(() => expect(screen.getByLabelText('Nombre del muro')).toHaveValue('Andes'));
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar muro' }));
    expect(wallsMock.deleteWall).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    await waitFor(() => expect(wallsMock.deleteWall).toHaveBeenCalledWith('w1'));
    await waitFor(() => expect(screen.getByLabelText('Nombre del muro')).toHaveValue(''));
  });

  it('Renombrar lleva el foco al nombre del muro', async () => {
    arrange([{ id: 'w1', name: 'Andes', layout: LAYOUT, created_at: '', updated_at: '' }]);
    renderManager('w1');
    await waitFor(() => expect(screen.getByLabelText('Nombre del muro')).toHaveValue('Andes'));
    fireEvent.click(screen.getByRole('button', { name: 'Renombrar' }));
    expect(document.activeElement).toBe(screen.getByLabelText('Nombre del muro'));
  });

  it('en el teléfono (< 1024 px) NO se monta la preview en vivo', async () => {
    media.desktop = false;
    arrange([{ id: 'w1', name: 'Andes', layout: LAYOUT, created_at: '', updated_at: '' }]);
    renderManager('w1');
    await waitFor(() => expect(screen.getByLabelText('Nombre del muro')).toHaveValue('Andes'));
    // Un tick extra por si la preview perezosa resolviera tarde.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.queryByTestId('preview-wall')).toBeNull();
    expect(screen.queryByText('Vista previa')).toBeNull();
  });

  // --- catálogo completo de subestaciones (PR-W3) -------------------------
  const SANTIAGO_CATALOG = [
    {
      channel: 'C1.MT05..BHZ',
      city_id: 'santiago',
      network: 'C1',
      station: 'MT05',
      is_live: true,
      is_primary: true,
    },
    {
      channel: 'C1.MT14..BHZ',
      city_id: 'santiago',
      network: 'C1',
      station: 'MT14',
      is_live: false,
      is_primary: false,
    },
  ];

  /** Filas del catálogo del armador que mencionan una estación. "MT05"
   * aparece dos veces por fila (label y SCNL), así que se cuentan filas. */
  const catalogRowsWith = (station: RegExp) =>
    Array.from(
      screen.getByTestId('wall-catalog').querySelectorAll('li')
    ).filter((li) => station.test(li.textContent ?? ''));

  it('el catálogo ofrece las subestaciones, no solo una por ciudad', async () => {
    arrange([], SANTIAGO_CATALOG);
    renderManager();
    await waitFor(() => expect(apiMock.getStationCatalog).toHaveBeenCalled());

    await waitFor(() => expect(catalogRowsWith(/MT05/)).toHaveLength(1));
    expect(catalogRowsWith(/MT14/)).toHaveLength(1);
  });

  /** El duplicado REAL del catálogo de producción: NZ.KHZ.10.HHZ está en dos
   * ciudades A PROPÓSITO (respaldo de Wellington, primaria de Christchurch) y
   * el backend NO debe dedupearlo — romperia el failover. El que dedupea es
   * este componente, quedándose con la entrada primaria. Los fixtures
   * inventados sin duplicados eran estructuralmente ciegos a este dato. */
  const KAIKOURA_DUP_CATALOG = [
    {
      channel: 'NZ.KHZ.10.HHZ',
      city_id: 'wellington',
      network: 'NZ',
      station: 'KHZ',
      is_live: false,
      is_primary: false,
    },
    {
      channel: 'NZ.KHZ.10.HHZ',
      city_id: 'christchurch',
      network: 'NZ',
      station: 'KHZ',
      is_live: false,
      is_primary: true,
    },
  ];

  it('un canal compartido entre dos ciudades aparece UNA vez, con su entrada primaria', async () => {
    arrange([], KAIKOURA_DUP_CATALOG);
    renderManager();
    await waitFor(() => expect(apiMock.getStationCatalog).toHaveBeenCalled());

    // Una sola fila: dos filas del mismo canal daban el warning de React de
    // key duplicada y una fila muerta (agregar una deshabilitaba la otra).
    await waitFor(() => expect(catalogRowsWith(/KHZ/)).toHaveLength(1));
    // Y la que sobrevive es la PRIMARIA (Christchurch), no la primera en llegar.
    expect(catalogRowsWith(/christchurch/i)).toHaveLength(1);
    expect(catalogRowsWith(/wellington/i)).toHaveLength(0);
  });

  it('el buscador filtra por código de estación, no solo por ciudad', async () => {
    arrange([], SANTIAGO_CATALOG);
    renderManager();
    await waitFor(() => expect(catalogRowsWith(/MT05/)).toHaveLength(1));

    fireEvent.change(screen.getByPlaceholderText(/buscar/i), {
      target: { value: 'MT14' },
    });

    expect(catalogRowsWith(/MT05/)).toHaveLength(0);
    expect(catalogRowsWith(/MT14/)).toHaveLength(1);
  });

  it('un muro guardado conserva SU label, no el del catálogo nuevo', async () => {
    // Anti-regresión: el catálogo ahora etiqueta "Tokyo · MAJO", pero un muro
    // ya persistido guarda "Tokyo" a secas. Cargarlo NO debe reescribir el
    // label guardado — el usuario nombró sus tiras y el catálogo no manda.
    arrange([{ id: 'w1', name: 'Andes', layout: LAYOUT, created_at: '', updated_at: '' }]);
    renderManager();
    await waitFor(() => expect(screen.getByText('Andes')).toBeTruthy());
    fireEvent.click(screen.getByText('Andes'));

    await waitFor(() =>
      expect((screen.getByPlaceholderText('Mi muro') as HTMLInputElement).value).toBe('Andes')
    );
    const rows = screen.getAllByTestId('builder-channel-row');
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('Tokyo');
    expect(rows[0].textContent).not.toContain('MAJO');
  });

  // --- autoguardado + anti-pisado (muro-dnd-autoguardado, Fase 2) ---------
  const WALL = { id: 'w1', name: 'Andes', layout: LAYOUT, created_at: '', updated_at: '' };
  // El autoguardado usa debounce real de 800 ms: el timeout por defecto de
  // waitFor (1 s) queda justo.
  const SLOW = { timeout: 3000 };

  /** Promesa controlable: el test decide cuándo responde el PUT. */
  function deferred<T>() {
    let resolve!: (v: T) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  const columnCount = () => screen.getAllByRole('button', { name: 'Quitar columna' }).length;
  const addColumn = () => fireEvent.click(screen.getByRole('button', { name: /Agregar columna/ }));
  const autosaveStatus = () => screen.getByTestId('autosave-status');
  const putLayout = (call: number) =>
    (wallsMock.updateWall.mock.calls[call][1] as { layout: typeof LAYOUT }).layout;

  async function openAndes(walls: unknown[] = [WALL]) {
    arrange(walls);
    renderManager();
    await waitFor(() => expect(screen.getByText('Andes')).toBeTruthy());
    fireEvent.click(screen.getByText('Andes'));
    await waitFor(() =>
      expect((screen.getByPlaceholderText('Mi muro') as HTMLInputElement).value).toBe('Andes')
    );
  }

  it('anti-pisado: un cambio hecho con un PUT en vuelo sobrevive a la respuesta y a la revalidación', async () => {
    const first = deferred<unknown>();
    wallsMock.updateWall.mockReturnValueOnce(first.promise);
    await openAndes();
    expect(columnCount()).toBe(1);

    addColumn(); // L1: 2 columnas
    await waitFor(() => expect(wallsMock.updateWall).toHaveBeenCalledTimes(1), SLOW);
    addColumn(); // L2: 3 columnas, con el PUT de L1 todavía en vuelo
    expect(columnCount()).toBe(3);

    wallsMock.updateWall.mockResolvedValue({ ...WALL, layout: putLayout(0) });
    first.resolve({ ...WALL, layout: putLayout(0) });
    // La lista del servidor sigue devolviendo el layout VIEJO (1 columna).
    await act(async () => {
      await swrMutate('walls-list');
    });
    expect(columnCount()).toBe(3);

    await waitFor(() => expect(wallsMock.updateWall).toHaveBeenCalledTimes(2), SLOW);
    expect(putLayout(1).columns).toHaveLength(3);
    expect(columnCount()).toBe(3);
  });

  it('cambiar de muro SÍ carga el layout del servidor', async () => {
    const two = { ...WALL, id: 'w2', name: 'Pacífico', layout: { ...LAYOUT, columns: [...LAYOUT.columns, { groups: [] }] } };
    await openAndes([WALL, two]);
    expect(columnCount()).toBe(1);
    fireEvent.click(screen.getByText('Pacífico'));
    await waitFor(() => expect(columnCount()).toBe(2));
    expect(wallsMock.updateWall).not.toHaveBeenCalled();
  });

  it('crear un muro nuevo no re-siembra el editor con la respuesta', async () => {
    arrange([]);
    wallsMock.createWall.mockResolvedValue({ ...WALL, id: 'w9', name: 'Nuevo' });
    renderManager();
    await waitFor(() => expect(wallsMock.listWalls).toHaveBeenCalled());
    addColumn();
    fireEvent.change(screen.getByPlaceholderText('Mi muro'), { target: { value: 'Nuevo' } });
    // Tras crear, la lista revalidada trae el muro con el layout del server (1 col).
    wallsMock.listWalls.mockResolvedValue([{ ...WALL, id: 'w9', name: 'Nuevo' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(wallsMock.createWall).toHaveBeenCalled());
    await waitFor(() => expect(wallsMock.listWalls).toHaveBeenCalledTimes(2));
    expect(columnCount()).toBe(2);
  });

  it('el autoguardado manda el nombre confirmado, no el borrador, y sin keys de grupo', async () => {
    wallsMock.updateWall.mockResolvedValue(WALL);
    await openAndes();
    fireEvent.change(screen.getByPlaceholderText('Mi muro'), { target: { value: 'Borrador' } });
    addColumn();
    await waitFor(() => expect(wallsMock.updateWall).toHaveBeenCalledTimes(1), SLOW);
    const [id, payload] = wallsMock.updateWall.mock.calls[0] as [string, { name: string; layout: typeof LAYOUT }];
    expect(id).toBe('w1');
    expect(payload.name).toBe('Andes');
    const groups = payload.layout.columns.flatMap((c) => c.groups);
    expect(groups).toHaveLength(1);
    for (const g of groups) expect(g).not.toHaveProperty('key');
  });

  it('Guardar en un muro existente solo se habilita para renombrar', async () => {
    await openAndes();
    const save = () => screen.getByRole('button', { name: 'Guardar' }) as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText('Mi muro'), { target: { value: 'Andes 2' } });
    expect(save().disabled).toBe(false);
  });

  it('indicador: Guardando… → Guardado, y un cambio nuevo saca el "Guardado"', async () => {
    const put = deferred<unknown>();
    wallsMock.updateWall.mockReturnValueOnce(put.promise);
    await openAndes();
    expect(autosaveStatus().getAttribute('aria-live')).toBe('polite');
    addColumn();
    await waitFor(() => expect(autosaveStatus().textContent).toBe('Guardando…'));
    await waitFor(() => expect(wallsMock.updateWall).toHaveBeenCalledTimes(1), SLOW);
    put.resolve(WALL);
    await waitFor(() => expect(autosaveStatus().textContent).toBe('Guardado'));
    wallsMock.updateWall.mockReturnValue(deferred<unknown>().promise);
    addColumn();
    await waitFor(() => expect(autosaveStatus().textContent).not.toContain('Guardado'));
  });

  it('500 ⇒ "No se guardó" con el cambio en pantalla; Reintentar ⇒ Guardado', async () => {
    wallsMock.updateWall.mockRejectedValueOnce(new ApiStatusError(500, 'boom'));
    await openAndes();
    addColumn();
    await waitFor(() => expect(autosaveStatus().textContent).toContain('No se guardó'), SLOW);
    expect(columnCount()).toBe(2);
    wallsMock.updateWall.mockResolvedValueOnce(WALL);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(autosaveStatus().textContent).toBe('Guardado'));
    expect(putLayout(1).columns).toHaveLength(2);
  });

  it('404 ⇒ "Este muro ya no existe" y nunca crea uno nuevo', async () => {
    wallsMock.updateWall.mockRejectedValueOnce(new ApiStatusError(404, 'gone'));
    await openAndes();
    addColumn();
    await waitFor(() => expect(autosaveStatus().textContent).toBe('Este muro ya no existe'), SLOW);
    expect(wallsMock.createWall).not.toHaveBeenCalled();
    expect(columnCount()).toBe(2);
  });

  it('422 ⇒ muestra el motivo del servidor y conserva lo editado en pantalla', async () => {
    wallsMock.updateWall.mockRejectedValueOnce(new ApiStatusError(422, 'Canal fuera del catálogo: XX.FAKE..BHZ'));
    await openAndes();
    addColumn();
    await waitFor(
      () => expect(autosaveStatus().textContent).toContain('Canal fuera del catálogo: XX.FAKE..BHZ'),
      SLOW
    );
    // Dejar correr efectos y revalidaciones: lo editado NO se re-siembra con el layout del servidor.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(columnCount()).toBe(2);
    expect(autosaveStatus().textContent).toContain('Canal fuera del catálogo: XX.FAKE..BHZ');
    expect((screen.getByPlaceholderText('Mi muro') as HTMLInputElement).value).toBe('Andes');
  });

  describe('plantillas (F6)', () => {
    it('?wall=region-*: solo lectura — sin armador, sin renombrar ni eliminar, sin autoguardado', async () => {
      arrange([]);
      renderManager('region-sudamerica');
      await waitFor(() =>
        expect(screen.getByLabelText('Nombre del muro')).toHaveValue('Mega Wall — Sudamérica')
      );
      expect(screen.getByLabelText('Nombre del muro')).toHaveAttribute('readonly');
      expect(screen.getByRole('button', { name: 'Usar plantilla' })).toBeEnabled();
      // Sin DnD: el armador (y su buscador de catálogo) no se monta
      expect(screen.queryByPlaceholderText(/Buscar/)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Renombrar' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Eliminar muro' })).toBeNull();
      expect(screen.getByRole('list', { name: 'Mega Wall — Sudamérica' })).toHaveTextContent('Tokyo');
      expect(wallsMock.updateWall).not.toHaveBeenCalled();
    });

    it('?wall=global también abre en solo lectura', async () => {
      arrange([]);
      renderManager('global');
      await waitFor(() => expect(screen.getByRole('button', { name: 'Usar plantilla' })).toBeTruthy());
      expect(screen.getByLabelText('Nombre del muro')).toHaveValue('Global');
    });

    it('"Usar plantilla" crea el muro propio y lo abre editable', async () => {
      arrange([]);
      const created = { id: 'w9', name: 'Mega Wall — Sudamérica', layout: LAYOUT, created_at: '', updated_at: '', rejected: [] };
      wallsMock.copyWallTemplate.mockResolvedValue(created);
      renderManager('region-sudamerica');
      await waitFor(() => expect(screen.getByRole('button', { name: 'Usar plantilla' })).toBeTruthy());
      wallsMock.listWalls.mockResolvedValue([created]);

      fireEvent.click(screen.getByRole('button', { name: 'Usar plantilla' }));

      expect(wallsMock.copyWallTemplate).toHaveBeenCalledWith('region-sudamerica');
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Usar plantilla' })).toBeNull());
      expect(screen.getByLabelText('Nombre del muro')).not.toHaveAttribute('readonly');
      // El armador vuelve: prueba que la aserción negativa de solo lectura no es ciega
      expect(screen.getByPlaceholderText(/Buscar/)).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Mega Wall — Sudamérica', pressed: true })).toBeTruthy();
      expect(screen.getAllByRole('button', { name: 'Eliminar muro' }).length).toBeGreaterThan(0);
      // Recargar abre la copia propia, no la plantilla: la URL pasa a ?wall=<id nuevo>
      expect(routerMock.replace).toHaveBeenCalledWith('/spectrograms?tab=editor&wall=w9', { scroll: false });
    });

    it('importar un muro lo agrega, lo abre y fija ?wall=<id nuevo>', async () => {
      arrange([]);
      renderManager();
      await waitFor(() => expect(screen.getAllByRole('button', { name: 'Importar' }).length).toBeGreaterThan(0));
      fireEvent.click(screen.getAllByRole('button', { name: 'Importar' })[0]);
      fireEvent.click(screen.getByRole('button', { name: 'confirmar-import' }));

      await waitFor(() => expect(screen.getByRole('button', { name: 'Importado', pressed: true })).toBeTruthy());
      expect(routerMock.replace).toHaveBeenCalledWith('/spectrograms?tab=editor&wall=w-imp', { scroll: false });
    });

    it('"Usar plantilla" sin sesión (null) avisa y no cambia de muro', async () => {
      arrange([]);
      wallsMock.copyWallTemplate.mockResolvedValue(null);
      renderManager('region-sudamerica');
      await waitFor(() => expect(screen.getByRole('button', { name: 'Usar plantilla' })).toBeTruthy());
      fireEvent.click(screen.getByRole('button', { name: 'Usar plantilla' }));
      await waitFor(() => expect(screen.getByText('Inicie sesión para guardar muros')).toBeTruthy());
      expect(screen.getByRole('button', { name: 'Usar plantilla' })).toBeTruthy();
    });
  });
});
