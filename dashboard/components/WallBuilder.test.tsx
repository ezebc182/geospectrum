import { act, render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import es from '@/messages/es.json';
import type { WallLayout } from '@/lib/types';
import { MAX_WALL_TEXT_LEN } from '@/lib/wall-editor';
import { WallBuilder } from './WallBuilder';

// jsdom no trae matchMedia: el hook real rompería. Escritorio por defecto;
// los tests de móvil lo prenden. Función estable (lección mock-de-router-inestable).
const viewport = vi.hoisted(() => ({ mobile: false }));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => viewport.mobile }));

const TOKYO = { channel: 'IU.MAJO.00.BHZ', label: 'Tokyo' };
const LIMA = { channel: 'II.NNA.00.BHZ', label: 'Lima' };

// El catálogo del armador (PR-W3) agrega estación y frescura; el layout
// persistido sigue guardando SOLO {channel, label}.
const TOKYO_ENTRY = { ...TOKYO, station: 'MAJO', isLive: true };
const LIMA_ENTRY = { ...LIMA, station: 'NNA', isLive: false };

const LAYOUT: WallLayout = {
  columns: [{ groups: [{ title: 'ASIA', channels: [TOKYO] }] }],
  showMetrics: false,
};

function renderBuilder(layout: WallLayout = LAYOUT, onChange = vi.fn()) {
  render(
    <NextIntlClientProvider locale="es-AR" messages={es}>
      <WallBuilder layout={layout} onChange={onChange} catalog={[TOKYO_ENTRY, LIMA_ENTRY]} />
    </NextIntlClientProvider>
  );
  return onChange;
}

const W = es.charts.spectrogramsPage.wall;
const HINT_KEY = 'wall-builder:dnd-hint-dismissed';

/** Radix abre con teclado (Enter): en jsdom `fireEvent.click` no abre menús. */
function openMenu(trigger: HTMLElement) {
  fireEvent.keyDown(trigger, { key: 'Enter' });
  return screen.getByRole('menu');
}

/** Tarjeta del grupo (el nodo con `data-testid="builder-group"`) que contiene ese título. */
/** Live region de dnd-kit (anuncios para lectores de pantalla). */
function liveRegion() {
  const el = document.querySelector('[id^="DndLiveRegion"]');
  if (!el) throw new Error('Sin live region de dnd-kit');
  return el;
}

function groupCard(title: string) {
  const card = screen.getByDisplayValue(title).closest('[data-testid="builder-group"]');
  if (!card) throw new Error(`No hay tarjeta para el grupo ${title}`);
  return card as HTMLElement;
}

/** Muro del escenario de la spec: ANDES y CENTRO en la columna 1, vacía la 2, PACÍFICO en la 3. */
const C1 = { channel: 'C1.STA.00.HHZ', label: 'Santiago' };
const C2 = { channel: 'C1.STB.00.HHZ', label: 'Mendoza' };
const P1 = { channel: 'G.PEL.00.BHZ', label: 'Peldehue' };
const THREE_COLUMNS: WallLayout = {
  columns: [
    { groups: [{ title: 'ANDES', channels: [C1, C2] }, { title: 'CENTRO', channels: [] }] },
    { groups: [] },
    { groups: [{ title: 'PACÍFICO', channels: [P1] }] },
  ],
  showMetrics: false,
};

beforeEach(() => localStorage.clear());
afterEach(() => {
  viewport.mobile = false;
  cleanup();
  vi.restoreAllMocks();
});

describe('WallBuilder', () => {
  it('agrega un canal del catálogo al grupo activo', () => {
    const onChange = renderBuilder();
    // botón "Agregar" DENTRO de la fila de Lima del catálogo (Tokyo ya está en el muro)
    const limaRow = screen.getByText('Lima').closest('li')!;
    fireEvent.click(within(limaRow).getByRole('button'));
    const next = onChange.mock.calls[0][0] as WallLayout;
    expect(next.columns[0].groups[0].channels).toEqual([TOKYO, LIMA]);
  });

  it('el canal ya presente en el muro tiene su botón deshabilitado', () => {
    renderBuilder();
    // "Tokyo" aparece dos veces (catálogo + estructura del muro): se busca
    // puntualmente dentro del catálogo, igual que el ajuste ya usado en el
    // test de "Agregar" (ver nota del brief, Step 4).
    const catalog = within(screen.getByTestId('wall-catalog'));
    const row = catalog.getByText('Tokyo').closest('li')!;
    expect(row.querySelector('button')!.hasAttribute('disabled')).toBe(true);
  });

  it('la búsqueda filtra el catálogo por label y por canal', () => {
    renderBuilder();
    fireEvent.change(screen.getByPlaceholderText('Buscar ciudad, estación o canal'), {
      target: { value: 'NNA' },
    });
    const catalog = within(screen.getByTestId('wall-catalog'));
    expect(catalog.queryByText('Tokyo')).toBeNull();
    expect(catalog.getByText('Lima')).toBeTruthy();
  });

  it('la búsqueda encuentra por código de estación aunque el label no lo diga', () => {
    // El label lo arma WallEditor como "Ciudad · ESTACIÓN", pero el filtro
    // NO puede depender de eso: si mañana el label cambia (o la estación no
    // entra en él, como cuando el SCNL viene sin código), el usuario que
    // escribe "NNA" tiene que seguir encontrando su subestación. Este caso
    // solo lo satisface el match contra `station`.
    render(
      <NextIntlClientProvider locale="es-AR" messages={es}>
        <WallBuilder
          layout={LAYOUT}
          onChange={vi.fn()}
          catalog={[
            { channel: 'IU.MAJO.00.BHZ', label: 'Tokio', station: 'MAJO', isLive: true },
            { channel: 'SIN.PUNTOS', label: 'Lima', station: 'NNA', isLive: false },
          ]}
        />
      </NextIntlClientProvider>
    );
    fireEvent.change(screen.getByPlaceholderText('Buscar ciudad, estación o canal'), {
      target: { value: 'NNA' },
    });
    const catalog = within(screen.getByTestId('wall-catalog'));
    expect(catalog.queryByText('Tokio')).toBeNull();
    expect(catalog.getByText('Lima')).toBeTruthy();
  });

  it('el input de título de grupo respeta el límite del backend (MAX_WALL_TEXT_LEN)', () => {
    renderBuilder();
    const input = screen.getByDisplayValue('ASIA') as HTMLInputElement;
    expect(input.maxLength).toBe(MAX_WALL_TEXT_LEN);
  });

  it('renombrar el grupo dispara onChange con el título nuevo', () => {
    const onChange = renderBuilder();
    fireEvent.change(screen.getByDisplayValue('ASIA'), { target: { value: 'PACÍFICO' } });
    const next = onChange.mock.calls[0][0] as WallLayout;
    expect(next.columns[0].groups[0].title).toBe('PACÍFICO');
  });

  it('"Bajar" desde "Más acciones" reordena canales dentro del grupo', () => {
    const layout: WallLayout = {
      columns: [{ groups: [{ title: 'ASIA', channels: [TOKYO, LIMA] }] }],
      showMetrics: false,
    };
    const onChange = renderBuilder(layout);
    // fila de Tokyo dentro de la estructura del muro (no del catálogo)
    const rows = screen.getAllByTestId('builder-channel-row');
    const menu = openMenu(within(rows[0]).getByRole('button', { name: W.moreActions }));
    fireEvent.click(within(menu).getByRole('menuitem', { name: W.moveDown }));
    const next = onChange.mock.calls[0][0] as WallLayout;
    expect(next.columns[0].groups[0].channels).toEqual([LIMA, TOKYO]);
  });

  it('"Subir" y "Quitar" del grupo viven en su "Más acciones"', () => {
    const layout: WallLayout = {
      columns: [{ groups: [{ title: 'ASIA', channels: [] }, { title: 'AMÉRICA', channels: [] }] }],
      showMetrics: false,
    };
    const onChange = renderBuilder(layout);
    const america = groupCard('AMÉRICA');
    let menu = openMenu(within(america).getAllByRole('button', { name: W.moreActions })[0]);
    fireEvent.click(within(menu).getByRole('menuitem', { name: W.moveUp }));
    expect((onChange.mock.calls[0][0] as WallLayout).columns[0].groups.map((g) => g.title)).toEqual([
      'AMÉRICA',
      'ASIA',
    ]);
    menu = openMenu(within(groupCard('ASIA')).getAllByRole('button', { name: W.moreActions })[0]);
    fireEvent.click(within(menu).getByRole('menuitem', { name: W.removeGroup }));
    expect((onChange.mock.calls[1][0] as WallLayout).columns[0].groups.map((g) => g.title)).toEqual(['AMÉRICA']);
  });

  it('agregar columna y grupo', () => {
    const onChange = renderBuilder();
    fireEvent.click(screen.getByRole('button', { name: 'Agregar columna' }));
    expect((onChange.mock.calls[0][0] as WallLayout).columns).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: 'Agregar grupo' })[0]);
    const withGroup = onChange.mock.calls[1][0] as WallLayout;
    expect(withGroup.columns[0].groups).toHaveLength(2);
  });

  it('el selector de grupo es un botón explícito con aria-pressed, no la tarjeta entera', () => {
    const layout: WallLayout = {
      columns: [
        {
          groups: [
            { title: 'ASIA', channels: [] },
            { title: 'AMÉRICA', channels: [] },
          ],
        },
      ],
      showMetrics: false,
    };
    const onChange = renderBuilder(layout);
    // El armador arranca con { col: 0, group: 0 } activo — enfocar y activar
    // por teclado el segundo grupo (AMÉRICA) y confirmar que "Agregar" desde
    // el catálogo cae ahí, no en el grupo por defecto.
    // Botón explícito en el encabezado (no la tarjeta entera como role=button,
    // que anidaba controles interactivos). Un <button> nativo dispara click con
    // Enter/Espacio, así que el click cubre el camino de teclado.
    expect(screen.getAllByTestId('builder-group').some((el) => el.hasAttribute('role'))).toBe(false);
    const groupSelectors = screen.getAllByRole('button', { name: 'Elegir grupo' });
    expect(groupSelectors).toHaveLength(2);
    expect(groupSelectors.map((b) => b.tagName)).toEqual(['BUTTON', 'BUTTON']);
    expect(groupSelectors.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    expect(groupSelectors[1].className).toContain('min-h-11');
    fireEvent.click(groupSelectors[1]);
    expect(groupSelectors.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true']);

    const limaRow = screen.getByText('Lima').closest('li')!;
    fireEvent.click(within(limaRow).getByRole('button'));
    const next = onChange.mock.calls[0][0] as WallLayout;
    expect(next.columns[0].groups[1].channels).toEqual([LIMA]);
    expect(next.columns[0].groups[0].channels).toEqual([]);
  });

  it('operar los controles de un grupo no activo no lo selecciona (click no burbujea)', () => {
    const layout: WallLayout = {
      columns: [
        {
          groups: [
            { title: 'ASIA', channels: [] },
            { title: 'AMÉRICA', channels: [] },
          ],
        },
      ],
      showMetrics: false,
    };
    const onChange = renderBuilder(layout);
    // Grupo activo por defecto: { col: 0, group: 0 } (ASIA). Clickear el
    // input de título del segundo grupo (AMÉRICA, no activo) es un click
    // real que burbujea por el DOM hasta el selector del grupo si no se
    // corta — no debe cambiar la selección: el "Agregar" siguiente debe
    // seguir cayendo en ASIA.
    fireEvent.click(screen.getByDisplayValue('AMÉRICA'));

    const limaRow = screen.getByText('Lima').closest('li')!;
    fireEvent.click(within(limaRow).getByRole('button'));
    const afterAdd = onChange.mock.calls[0][0] as WallLayout;
    expect(afterAdd.columns[0].groups[0].channels).toEqual([LIMA]);
    expect(afterAdd.columns[0].groups[1].channels).toEqual([]);
  });

  describe('affordances de arrastre y acciones visibles', () => {
    it('cada grupo y cada canal muestran un asa "Arrastrar …" sin hover, con los attributes de dnd-kit', () => {
      renderBuilder(THREE_COLUMNS);
      for (const name of ['ANDES', 'CENTRO', 'PACÍFICO', 'Santiago', 'Mendoza', 'Peldehue']) {
        const handle = screen.getByRole('button', { name: `Arrastrar ${name}` });
        expect(handle.getAttribute('aria-roledescription')).toBeTruthy();
        // El asa es la affordance principal: táctil de 44 px siempre y sin robar el scroll del resto.
        expect(handle.className).toContain('min-h-11');
        expect(handle.className).toContain('touch-none');
        expect(handle.className).not.toMatch(/opacity-0|group-hover/);
      }
    });

    it('"Mover a…" es visible en cada canal y "Mover grupo a…" en cada grupo, fuera de "Más acciones"', () => {
      renderBuilder(THREE_COLUMNS);
      const rows = screen.getAllByTestId('builder-channel-row');
      expect(rows).toHaveLength(3);
      for (const row of rows) {
        expect(within(row).getByRole('button', { name: W.moveTo })).toBeTruthy();
        expect(within(row).getByRole('button', { name: W.moreActions })).toBeTruthy();
      }
      for (const title of ['ANDES', 'CENTRO', 'PACÍFICO']) {
        expect(within(groupCard(title)).getByRole('button', { name: W.moveGroupTo })).toBeTruthy();
      }
      // Ningún botón de flecha/quitar suelto en la fila: van en el menú.
      expect(within(rows[0]).queryByRole('button', { name: W.moveUp })).toBeNull();
      expect(within(rows[0]).queryByRole('button', { name: W.remove })).toBeNull();
    });

    it('grupo vacío y columna vacía muestran "Suelte acá"', () => {
      renderBuilder(THREE_COLUMNS);
      // CENTRO (grupo sin canales) + columna 2 (sin grupos)
      expect(screen.getAllByText(W.dropHere)).toHaveLength(2);
      expect(within(groupCard('CENTRO')).getByText(W.dropHere)).toBeTruthy();
    });
  });

  describe('"Mover a…"', () => {
    it('mueve un grupo a "Columna 3" y queda último; la columna actual está deshabilitada', () => {
      const onChange = renderBuilder(THREE_COLUMNS);
      const menu = openMenu(within(groupCard('ANDES')).getByRole('button', { name: W.moveGroupTo }));
      expect(within(menu).getByRole('menuitem', { name: 'Columna 1' }).getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(within(menu).getByRole('menuitem', { name: 'Columna 3' }));
      const next = onChange.mock.calls[0][0] as WallLayout;
      expect(next.columns[0].groups.map((g) => g.title)).toEqual(['CENTRO']);
      expect(next.columns[2].groups.map((g) => g.title)).toEqual(['PACÍFICO', 'ANDES']);
      expect(next.columns[2].groups[1].channels).toEqual([C1, C2]);
    });

    it('mueve un canal a "Columna 3 · PACÍFICO" y queda último; su grupo actual está deshabilitado', () => {
      const onChange = renderBuilder(THREE_COLUMNS);
      const row = screen.getByText('Santiago').closest('[data-testid="builder-channel-row"]') as HTMLElement;
      const menu = openMenu(within(row).getByRole('button', { name: W.moveTo }));
      expect(within(menu).getByRole('menuitem', { name: 'Columna 1 · ANDES' }).getAttribute('aria-disabled')).toBe(
        'true',
      );
      fireEvent.click(within(menu).getByRole('menuitem', { name: 'Columna 3 · PACÍFICO' }));
      const next = onChange.mock.calls[0][0] as WallLayout;
      expect(next.columns[0].groups[0].channels).toEqual([C2]);
      expect(next.columns[2].groups[0].channels).toEqual([P1, C1]);
    });

    it('con una sola columna la única opción está deshabilitada y no emite onChange', () => {
      const onChange = renderBuilder(LAYOUT);
      const menu = openMenu(within(groupCard('ASIA')).getByRole('button', { name: W.moveGroupTo }));
      const items = within(menu).getAllByRole('menuitem');
      expect(items).toHaveLength(1);
      expect(items[0].getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(items[0]);
      expect(onChange).not.toHaveBeenCalled();
    });
  });

  describe('teclado (dnd-kit KeyboardSensor)', () => {
    // dnd-kit engancha el keydown de la ventana en un setTimeout(0) después de activar.
    const tick = () => act(async () => new Promise((r) => setTimeout(r, 0)));

    /* jsdom no hace layout: todos los rects miden 0×0, así que la navegación con
     * flechas de `sortableKeyboardCoordinates` no tiene a dónde ir y el destino
     * real de Espacio-flechas-Espacio NO es observable acá. Se cubre: que el asa
     * (y SOLO el asa) inicia el arrastre, que se anuncia en español, y que Escape
     * cancela sin onChange. El recorrido completo con flechas va al QA visual. */
    it('Espacio en el asa toma el canal y lo anuncia en español; Escape cancela sin onChange', async () => {
      const onChange = renderBuilder(THREE_COLUMNS);
      const handle = screen.getByRole('button', { name: 'Arrastrar Santiago' });
      handle.focus();
      fireEvent.keyDown(handle, { key: ' ', code: 'Space' });
      await tick();
      // dnd-kit refleja el arrastre en aria-pressed del asa; el anuncio de inicio
      // lo pisa enseguida el de "sobre…" (mismo live region), por eso se busca el nombre.
      expect(handle.getAttribute('aria-pressed')).toBe('true');
      expect(liveRegion().textContent).toMatch(/Santiago/);
      fireEvent.keyDown(handle, { key: 'Escape', code: 'Escape' });
      await tick();
      expect(liveRegion().textContent).toBe('Se canceló el arrastre. Santiago quedó donde estaba.');
      expect(handle.getAttribute('aria-pressed')).not.toBe('true');
      expect(onChange).not.toHaveBeenCalled();
    });

    it('Espacio sobre la fila (fuera del asa) NO inicia un arrastre', async () => {
      renderBuilder(THREE_COLUMNS);
      const row = screen.getByText('Santiago').closest('[data-testid="builder-channel-row"]') as HTMLElement;
      row.focus();
      fireEvent.keyDown(row, { key: ' ', code: 'Space' });
      await tick();
      expect(screen.getByRole('button', { name: 'Arrastrar Santiago' }).getAttribute('aria-pressed')).not.toBe('true');
    });
  });

  describe('mouse: el arrastre arranca SOLO desde el asa', () => {
    // MouseSensor con distance 5: mousedown + mousemove de 20 px activa.
    function dragFrom(el: HTMLElement) {
      fireEvent.mouseDown(el, { button: 0, clientX: 0, clientY: 0 });
      fireEvent.mouseMove(document, { clientX: 20, clientY: 0 });
    }
    // Tras soltar, dnd-kit deja ~50 ms un listener de captura que se traga todo
    // click del documento (anti-click accidental post-arrastre): se espera a que
    // lo quite para no contaminar a los tests siguientes.
    async function release() {
      fireEvent.mouseUp(document);
      await act(async () => new Promise((r) => setTimeout(r, 80)));
    }

    it('arrastrar desde el asa activa el arrastre', async () => {
      renderBuilder(THREE_COLUMNS);
      const handle = screen.getByRole('button', { name: 'Arrastrar Santiago' });
      dragFrom(handle);
      await act(async () => {});
      expect(handle.getAttribute('aria-pressed')).toBe('true');
      await release();
    });

    it('arrastrar desde el texto de la fila NO activa nada (la fila conserva scroll y clics)', async () => {
      renderBuilder(THREE_COLUMNS);
      dragFrom(screen.getByText('Santiago', { selector: '[data-testid="builder-channel-row"] span' }));
      await act(async () => {});
      const pressed = screen.getByRole('button', { name: 'Arrastrar Santiago' }).getAttribute('aria-pressed');
      await release(); // antes del expect: si falla, no deja el listener anti-click colgado
      expect(pressed).not.toBe('true');
    });
  });

  describe('pista de primer uso', () => {
    it('se muestra sin flag; "Entendido" la oculta y la recuerda en localStorage', () => {
      renderBuilder();
      expect(screen.getByText(W.dndHint)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: W.dndHintDismiss }));
      expect(screen.queryByText(W.dndHint)).toBeNull();
      expect(localStorage.getItem(HINT_KEY)).toBe('1');
    });

    it('con la flag guardada no aparece', () => {
      localStorage.setItem(HINT_KEY, '1');
      renderBuilder();
      expect(screen.queryByText(W.dndHint)).toBeNull();
    });

    it('si localStorage tira, se muestra, se oculta al descartar y no rompe', () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('SecurityError');
      });
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });
      renderBuilder();
      expect(screen.getByText(W.dndHint)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: W.dndHintDismiss }));
      expect(screen.queryByText(W.dndHint)).toBeNull();
    });
  });

  describe('móvil (useIsMobile = true)', () => {
    beforeEach(() => {
      viewport.mobile = true;
    });

    it('"Agregar canales (a: ASIA)" abre el catálogo en hoja y agregar cae en el grupo activo', () => {
      const onChange = renderBuilder();
      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Agregar canales (a: ASIA)' }));
      const sheet = screen.getByRole('dialog');
      const limaRow = within(within(sheet).getByTestId('wall-catalog')).getByText('Lima').closest('li')!;
      fireEvent.click(within(limaRow).getByRole('button', { name: W.add }));
      expect((onChange.mock.calls[0][0] as WallLayout).columns[0].groups[0].channels).toEqual([TOKYO, LIMA]);
    });

    it('"Mover a…" abre una hoja (no un menú): destino actual deshabilitado, elegir mueve y cierra', () => {
      const onChange = renderBuilder(THREE_COLUMNS);
      const row = screen.getByText('Santiago').closest('[data-testid="builder-channel-row"]') as HTMLElement;
      fireEvent.click(within(row).getByRole('button', { name: W.moveTo }));
      expect(screen.queryByRole('menu')).toBeNull();
      const sheet = screen.getByRole('dialog', { name: W.moveTo });
      expect((within(sheet).getByRole('button', { name: 'Columna 1 · ANDES' }) as HTMLButtonElement).disabled).toBe(true);
      const target = within(sheet).getByRole('button', { name: 'Columna 3 · PACÍFICO' });
      expect(target.className).toContain('min-h-11');
      fireEvent.click(target);
      const next = onChange.mock.calls[0][0] as WallLayout;
      expect(next.columns[0].groups[0].channels).toEqual([C2]);
      expect(next.columns[2].groups[0].channels).toEqual([P1, C1]);
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('"Más acciones" abre una hoja con Subir/Bajar/Quitar; Escape y "Cerrar" la cierran', () => {
      const onChange = renderBuilder(THREE_COLUMNS);
      const row = screen.getByText('Santiago').closest('[data-testid="builder-channel-row"]') as HTMLElement;
      const trigger = within(row).getByRole('button', { name: W.moreActions });
      fireEvent.click(trigger);
      let sheet = screen.getByRole('dialog', { name: W.moreActions });
      fireEvent.keyDown(sheet, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.click(trigger);
      sheet = screen.getByRole('dialog', { name: W.moreActions });
      fireEvent.click(within(sheet).getByRole('button', { name: W.closeSheet }));
      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.click(trigger);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: W.moveDown }));
      expect((onChange.mock.calls[0][0] as WallLayout).columns[0].groups[0].channels).toEqual([C2, C1]);
    });

    it('asa y "Mover a…" siguen visibles en cada fila', () => {
      renderBuilder(THREE_COLUMNS);
      for (const row of screen.getAllByTestId('builder-channel-row')) {
        expect(within(row).getByRole('button', { name: /^Arrastrar / })).toBeTruthy();
        expect(within(row).getByRole('button', { name: W.moveTo })).toBeTruthy();
      }
    });
  });

  describe('mobile-first (lo que jsdom sí puede afirmar: clases declaradas)', () => {
    it('asa, "Mover a…", "Más acciones", "Agregar" y "Entendido" declaran 44 px', () => {
      renderBuilder();
      const row = screen.getAllByTestId('builder-channel-row')[0];
      const limaRow = within(screen.getByTestId('wall-catalog')).getByText('Lima').closest('li')!;
      for (const el of [
        within(row).getByRole('button', { name: 'Arrastrar Tokyo' }),
        within(row).getByRole('button', { name: W.moveTo }),
        within(row).getByRole('button', { name: W.moreActions }),
        within(limaRow).getByRole('button', { name: W.add }),
        screen.getByRole('button', { name: W.dndHintDismiss }),
      ]) {
        expect(el.className).toContain('min-h-11');
      }
    });

    it('catálogo lateral solo desde lg (≥ 1024 px) y botón de hoja debajo; columnas en carrusel con snap', () => {
      renderBuilder(THREE_COLUMNS);
      expect(screen.getByTestId('wall-catalog').closest('.hidden.lg\\:block')).not.toBeNull();
      expect(screen.getByRole('button', { name: 'Agregar canales (a: ANDES)' }).className).toContain('lg:hidden');
      const column = screen.getByRole('region', { name: 'Columna 1' });
      for (const cls of ['w-[85vw]', 'shrink-0', 'snap-start', 'md:w-64', 'max-sm:w-full']) expect(column.className).toContain(cls);
      expect(column.parentElement!.className).toContain('snap-x');
      expect(column.parentElement!.className).toContain('snap-mandatory');
    });

    it('< 640 px: una columna por vez elegida con chips; las demás se ocultan solo en sm-', () => {
      renderBuilder(THREE_COLUMNS);
      const chips = screen.getByRole('group', { name: W.columnsNav });
      expect(chips.className).toContain('sm:hidden');
      const col = (n: number) => screen.getByRole('region', { name: `Columna ${n}` });
      expect(col(1).className).not.toContain('max-sm:hidden');
      expect(col(2).className).toContain('max-sm:hidden');
      expect(col(3).className).toContain('max-sm:hidden');

      fireEvent.click(within(chips).getByRole('button', { name: 'Columna 3' }));
      expect(within(chips).getByRole('button', { name: 'Columna 3' }).getAttribute('aria-pressed')).toBe('true');
      expect(col(3).className).not.toContain('max-sm:hidden');
      expect(col(1).className).toContain('max-sm:hidden');
      // La columna elegida es también el destino de "Agregar": su primer grupo.
      expect(screen.getByRole('button', { name: 'Agregar canales (a: PACÍFICO)' })).toBeTruthy();
    });
  });
});
