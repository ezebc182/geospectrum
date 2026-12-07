import { describe, expect, it } from 'vitest';
import type { WallLayout } from './types';
import {
  addChannel,
  applyWallMove,
  addColumn,
  addGroup,
  countChannels,
  createEmptyLayout,
  hasChannel,
  MAX_WALL_CHANNELS,
  MAX_WALL_COLUMNS,
  moveChannel,
  moveChannelTo,
  moveGroup,
  moveGroupTo,
  removeChannel,
  removeColumn,
  removeGroup,
  renameGroup,
  resolveWallDrop,
  stripGroupKeys,
  toggleMetrics,
  withGroupKeys,
  type WallDragData,
} from './wall-editor';

const TOKYO = { channel: 'IU.MAJO.00.BHZ', label: 'Tokyo' };
const LIMA = { channel: 'II.NNA.00.BHZ', label: 'Lima' };

function baseLayout(): WallLayout {
  return {
    columns: [{ groups: [{ title: 'ASIA', channels: [TOKYO] }] }],
    showMetrics: false,
  };
}

describe('wall-editor', () => {
  it('createEmptyLayout arranca con una columna vacía', () => {
    expect(createEmptyLayout()).toEqual({ columns: [{ groups: [] }], showMetrics: false });
  });

  it('addChannel agrega al final del grupo sin mutar el original', () => {
    const layout = baseLayout();
    const next = addChannel(layout, 0, 0, LIMA);
    expect(next.columns[0].groups[0].channels).toEqual([TOKYO, LIMA]);
    expect(layout.columns[0].groups[0].channels).toEqual([TOKYO]); // inmutable
  });

  it('addChannel es no-op (misma referencia) si el canal ya está en CUALQUIER grupo', () => {
    const layout = addGroup(baseLayout(), 0, 'OTRA');
    expect(addChannel(layout, 0, 1, TOKYO)).toBe(layout);
  });

  it('addChannel es no-op al llegar al máximo de canales', () => {
    let layout = createEmptyLayout();
    layout = addGroup(layout, 0, 'BULK');
    for (let i = 0; i < MAX_WALL_CHANNELS; i++) {
      layout = addChannel(layout, 0, 0, { channel: `IU.S${String(i).padStart(3, '0')}.00.BHZ`, label: `s${i}` });
    }
    expect(countChannels(layout)).toBe(MAX_WALL_CHANNELS);
    expect(addChannel(layout, 0, 0, { channel: 'IU.FULL.00.BHZ', label: 'full' })).toBe(layout);
  });

  it('removeChannel y hasChannel', () => {
    const layout = baseLayout();
    const next = removeChannel(layout, 0, 0, 0);
    expect(next.columns[0].groups[0].channels).toEqual([]);
    expect(hasChannel(layout, TOKYO.channel)).toBe(true);
    expect(hasChannel(next, TOKYO.channel)).toBe(false);
  });

  it('moveChannel intercambia con el vecino y respeta los bordes', () => {
    const layout = addChannel(baseLayout(), 0, 0, LIMA);
    const down = moveChannel(layout, 0, 0, 0, 1);
    expect(down.columns[0].groups[0].channels).toEqual([LIMA, TOKYO]);
    expect(moveChannel(layout, 0, 0, 0, -1)).toBe(layout); // borde: no-op
    expect(moveChannel(layout, 0, 0, 1, 1)).toBe(layout);
  });

  it('grupos: agregar, renombrar, mover, quitar', () => {
    let layout = addGroup(baseLayout(), 0, 'OCEANÍA');
    expect(layout.columns[0].groups.map((g) => g.title)).toEqual(['ASIA', 'OCEANÍA']);
    layout = renameGroup(layout, 0, 1, 'PACÍFICO');
    expect(layout.columns[0].groups[1].title).toBe('PACÍFICO');
    layout = moveGroup(layout, 0, 1, -1);
    expect(layout.columns[0].groups.map((g) => g.title)).toEqual(['PACÍFICO', 'ASIA']);
    layout = removeGroup(layout, 0, 0);
    expect(layout.columns[0].groups.map((g) => g.title)).toEqual(['ASIA']);
  });

  it('columnas: agrega hasta el máximo y nunca deja cero', () => {
    let layout = createEmptyLayout();
    for (let i = 0; i < MAX_WALL_COLUMNS + 2; i++) layout = addColumn(layout);
    expect(layout.columns).toHaveLength(MAX_WALL_COLUMNS);
    for (let i = 0; i < MAX_WALL_COLUMNS + 2; i++) layout = removeColumn(layout, 0);
    expect(layout.columns).toHaveLength(1);
  });

  it('removeColumn descarta la columna con sus canales', () => {
    let layout = addColumn(baseLayout());
    layout = removeColumn(layout, 0);
    expect(countChannels(layout)).toBe(0);
  });

  it('toggleMetrics invierte showMetrics', () => {
    expect(toggleMetrics(baseLayout()).showMetrics).toBe(true);
  });
});

// --- Fase 1 del change muro-dnd-autoguardado -------------------------------

const C1 = { channel: 'C1.STA.00.HHZ', label: 'Uno' };
const C2 = { channel: 'C1.STB.00.HHZ', label: 'Dos' };
const C3 = { channel: 'C1.STC.00.HHZ', label: 'Tres' };
const P1 = { channel: 'C1.PA1.00.HHZ', label: 'Pac1' };
const P2 = { channel: 'C1.PA2.00.HHZ', label: 'Pac2' };

/** Escenario de la spec: columna 0 = [ANDES, CENTRO], columna 1 vacía, columna 2 = [PACÍFICO]. */
function threeColumns(): WallLayout {
  return {
    columns: [
      {
        groups: [
          { title: 'ANDES', channels: [C1, C2, C3], key: 'k-andes' },
          { title: 'CENTRO', channels: [], key: 'k-centro' },
        ],
      },
      { groups: [] },
      { groups: [{ title: 'PACÍFICO', channels: [P1, P2], key: 'k-pac' }] },
    ],
    showMetrics: true,
  };
}

const titles = (l: WallLayout, col: number) => l.columns[col].groups.map((g) => g.title);
const scnls = (l: WallLayout, col: number, group: number) =>
  l.columns[col].groups[group].channels.map((c) => c.channel);
/** Multiconjunto de SCNL de todo el muro (ordenado para comparar). */
const allScnls = (l: WallLayout) =>
  l.columns.flatMap((c) => c.groups.flatMap((g) => g.channels.map((ch) => ch.channel))).sort();

describe('moveGroupTo', () => {
  it('mueve ANDES a la columna 2 al final, con sus canales en el mismo orden', () => {
    const layout = threeColumns();
    const next = moveGroupTo(layout, { col: 0, group: 0 }, { col: 2, index: 1 });
    expect(titles(next, 0)).toEqual(['CENTRO']);
    expect(titles(next, 2)).toEqual(['PACÍFICO', 'ANDES']);
    expect(scnls(next, 2, 1)).toEqual([C1.channel, C2.channel, C3.channel]);
  });

  it('mueve a una columna vacía', () => {
    const next = moveGroupTo(threeColumns(), { col: 0, group: 1 }, { col: 1, index: 0 });
    expect(titles(next, 0)).toEqual(['ANDES']);
    expect(titles(next, 1)).toEqual(['CENTRO']);
  });

  it('mismo contenedor: el índice es la posición FINAL (hacia abajo y hacia arriba)', () => {
    const layout: WallLayout = {
      columns: [{ groups: ['A', 'B', 'C'].map((title) => ({ title, channels: [] })) }],
      showMetrics: false,
    };
    expect(titles(moveGroupTo(layout, { col: 0, group: 0 }, { col: 0, index: 2 }), 0)).toEqual(['B', 'C', 'A']);
    expect(titles(moveGroupTo(layout, { col: 0, group: 2 }, { col: 0, index: 0 }), 0)).toEqual(['C', 'A', 'B']);
    expect(titles(moveGroupTo(layout, { col: 0, group: 0 }, { col: 0, index: 1 }), 0)).toEqual(['B', 'A', 'C']);
  });

  it('un índice mayor al largo se clampea al final', () => {
    const next = moveGroupTo(threeColumns(), { col: 0, group: 0 }, { col: 2, index: 99 });
    expect(titles(next, 2)).toEqual(['PACÍFICO', 'ANDES']);
  });

  it('origen inexistente, destino inexistente o mismo lugar ⇒ misma referencia', () => {
    const layout = threeColumns();
    expect(moveGroupTo(layout, { col: 0, group: 5 }, { col: 2, index: 0 })).toBe(layout);
    expect(moveGroupTo(layout, { col: 9, group: 0 }, { col: 2, index: 0 })).toBe(layout);
    expect(moveGroupTo(layout, { col: 0, group: 0 }, { col: 7, index: 0 })).toBe(layout);
    expect(moveGroupTo(layout, { col: 0, group: 0 }, { col: 0, index: 0 })).toBe(layout);
  });

  it('no muta el original y conserva la key del grupo', () => {
    const layout = threeColumns();
    const snapshot = structuredClone(layout);
    const next = moveGroupTo(layout, { col: 0, group: 0 }, { col: 2, index: 0 });
    expect(layout).toEqual(snapshot);
    expect(next.columns[2].groups[0].key).toBe('k-andes');
    expect(next.showMetrics).toBe(true);
  });
});

describe('moveChannelTo', () => {
  it('mueve un canal a un grupo de otra columna con el label intacto', () => {
    const layout = threeColumns();
    const next = moveChannelTo(layout, { col: 0, group: 0, index: 0 }, { col: 2, group: 0, index: 1 });
    expect(scnls(next, 0, 0)).toEqual([C2.channel, C3.channel]);
    expect(next.columns[2].groups[0].channels).toEqual([P1, C1, P2]);
  });

  it('mueve a un grupo vacío', () => {
    const next = moveChannelTo(threeColumns(), { col: 0, group: 0, index: 1 }, { col: 0, group: 1, index: 0 });
    expect(next.columns[0].groups[1].channels).toEqual([C2]);
    expect(scnls(next, 0, 0)).toEqual([C1.channel, C3.channel]);
  });

  it('mismo grupo: [A,B,C] A→2 ⇒ [B,C,A] y C→0 ⇒ [C,A,B]', () => {
    const layout = threeColumns();
    expect(scnls(moveChannelTo(layout, { col: 0, group: 0, index: 0 }, { col: 0, group: 0, index: 2 }), 0, 0)).toEqual([
      C2.channel,
      C3.channel,
      C1.channel,
    ]);
    expect(scnls(moveChannelTo(layout, { col: 0, group: 0, index: 2 }, { col: 0, group: 0, index: 0 }), 0, 0)).toEqual([
      C3.channel,
      C1.channel,
      C2.channel,
    ]);
  });

  it('índice mayor al largo se clampea al final', () => {
    const next = moveChannelTo(threeColumns(), { col: 0, group: 0, index: 0 }, { col: 2, group: 0, index: 99 });
    expect(scnls(next, 2, 0)).toEqual([P1.channel, P2.channel, C1.channel]);
  });

  it('no-op ⇒ misma referencia (mismo lugar, origen o destino inexistente)', () => {
    const layout = threeColumns();
    expect(moveChannelTo(layout, { col: 0, group: 0, index: 1 }, { col: 0, group: 0, index: 1 })).toBe(layout);
    expect(moveChannelTo(layout, { col: 0, group: 0, index: 9 }, { col: 2, group: 0, index: 0 })).toBe(layout);
    expect(moveChannelTo(layout, { col: 1, group: 0, index: 0 }, { col: 2, group: 0, index: 0 })).toBe(layout);
    expect(moveChannelTo(layout, { col: 0, group: 0, index: 0 }, { col: 2, group: 3, index: 0 })).toBe(layout);
  });

  it('el multiconjunto de SCNL del muro es idéntico antes y después', () => {
    const layout = threeColumns();
    const snapshot = structuredClone(layout);
    const next = moveChannelTo(layout, { col: 0, group: 0, index: 2 }, { col: 2, group: 0, index: 0 });
    expect(allScnls(next)).toEqual(allScnls(layout));
    expect(layout).toEqual(snapshot); // inmutable
    expect(next.columns[2].groups[0].key).toBe('k-pac');
    expect(next.columns[0].groups[0].key).toBe('k-andes');
  });
});

describe('withGroupKeys / stripGroupKeys', () => {
  const unkeyed = (): WallLayout => ({
    columns: [
      { groups: [{ title: 'A', channels: [C1] }, { title: 'B', channels: [], key: 'ya' }] },
      { groups: [{ title: 'A', channels: [] }] },
    ],
    showMetrics: true,
  });

  it('asigna keys únicas solo a los grupos que no tienen', () => {
    const next = withGroupKeys(unkeyed());
    const keys = next.columns.flatMap((c) => c.groups.map((g) => g.key));
    expect(keys.every((k) => typeof k === 'string' && k.length > 0)).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
    expect(next.columns[0].groups[1].key).toBe('ya');
  });

  it('misma referencia si ya todos tienen key, e idempotente', () => {
    const keyed = withGroupKeys(unkeyed());
    expect(withGroupKeys(keyed)).toBe(keyed);
    const layout = threeColumns();
    expect(withGroupKeys(layout)).toBe(layout);
  });

  it('stripGroupKeys: ningún grupo conserva key, solo title y channels; showMetrics se preserva', () => {
    const stripped = stripGroupKeys(threeColumns());
    for (const col of stripped.columns) {
      for (const g of col.groups) expect(Object.keys(g).sort()).toEqual(['channels', 'title']);
    }
    expect(stripped.showMetrics).toBe(true);
    expect(allScnls(stripped)).toEqual(allScnls(threeColumns()));
  });
});

describe('resolveWallDrop / applyWallMove', () => {
  const drop = (active: WallDragData | unknown, over: WallDragData | unknown | null) =>
    resolveWallDrop({
      active: { data: { current: active } },
      over: over === null ? null : { data: { current: over } },
    });
  const END = Number.MAX_SAFE_INTEGER;

  const grp: WallDragData = { type: 'group', col: 0, group: 0 };
  const ch: WallDragData = { type: 'channel', col: 0, group: 0, index: 1 };

  it('grupo sobre grupo / canal / cuerpo ⇒ a esa posición; sobre columna ⇒ al final', () => {
    const toPos = { kind: 'group', from: { col: 0, group: 0 }, to: { col: 2, index: 0 } };
    expect(drop(grp, { type: 'group', col: 2, group: 0 })).toEqual(toPos);
    expect(drop(grp, { type: 'channel', col: 2, group: 0, index: 1 })).toEqual(toPos);
    expect(drop(grp, { type: 'groupBody', col: 2, group: 0 })).toEqual(toPos);
    expect(drop(grp, { type: 'column', col: 1 })).toEqual({
      kind: 'group',
      from: { col: 0, group: 0 },
      to: { col: 1, index: END },
    });
  });

  it('canal sobre canal ⇒ a ese índice; sobre grupo o cuerpo ⇒ al final; sobre columna ⇒ null', () => {
    const from = { col: 0, group: 0, index: 1 };
    expect(drop(ch, { type: 'channel', col: 2, group: 0, index: 1 })).toEqual({
      kind: 'channel',
      from,
      to: { col: 2, group: 0, index: 1 },
    });
    const toEnd = { kind: 'channel', from, to: { col: 2, group: 0, index: END } };
    expect(drop(ch, { type: 'group', col: 2, group: 0 })).toEqual(toEnd);
    expect(drop(ch, { type: 'groupBody', col: 2, group: 0 })).toEqual(toEnd);
    expect(drop(ch, { type: 'column', col: 1 })).toBeNull();
  });

  it('over null o data inválida/ausente ⇒ null', () => {
    expect(drop(grp, null)).toBeNull();
    expect(drop(undefined, { type: 'group', col: 0, group: 0 })).toBeNull();
    expect(drop(grp, undefined)).toBeNull();
    expect(drop({ type: 'column', col: 0 }, { type: 'group', col: 0, group: 0 })).toBeNull(); // columna no se arrastra
    expect(drop({ type: 'channel', col: 0, group: 0 }, { type: 'group', col: 0, group: 0 })).toBeNull(); // sin index
    expect(drop(grp, { type: 'group', col: '2', group: 0 })).toBeNull();
    expect(drop(grp, { type: 'nada', col: 0 })).toBeNull();
  });

  it('títulos duplicados: mover el primer ANDES no toca el segundo', () => {
    const layout: WallLayout = {
      columns: [
        { groups: [{ title: 'ANDES', channels: [C1], key: 'a1' }] },
        { groups: [{ title: 'ANDES', channels: [C2], key: 'a2' }] },
      ],
      showMetrics: false,
    };
    const move = drop({ type: 'group', col: 0, group: 0 }, { type: 'column', col: 1 });
    const next = applyWallMove(layout, move!);
    expect(next.columns[0].groups).toEqual([]);
    expect(next.columns[1].groups.map((g) => g.key)).toEqual(['a2', 'a1']);
    expect(next.columns[1].groups[0].channels).toEqual([C2]);
  });

  it('applyWallMove delega en moveGroupTo / moveChannelTo', () => {
    const layout = threeColumns();
    expect(
      applyWallMove(layout, { kind: 'group', from: { col: 0, group: 0 }, to: { col: 2, index: 1 } }),
    ).toEqual(moveGroupTo(layout, { col: 0, group: 0 }, { col: 2, index: 1 }));
    expect(
      applyWallMove(layout, {
        kind: 'channel',
        from: { col: 0, group: 0, index: 0 },
        to: { col: 2, group: 0, index: END },
      }),
    ).toEqual(moveChannelTo(layout, { col: 0, group: 0, index: 0 }, { col: 2, group: 0, index: END }));
    // no-op ⇒ misma referencia
    expect(applyWallMove(layout, { kind: 'group', from: { col: 0, group: 0 }, to: { col: 0, index: 0 } })).toBe(layout);
  });
});
