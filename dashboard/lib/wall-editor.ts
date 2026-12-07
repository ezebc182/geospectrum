/**
 * Operaciones puras de edición del layout de un muro (armador PR-W2).
 * Todas inmutables; un no-op devuelve el MISMO objeto (los componentes
 * pueden comparar por referencia y saltarse el re-render). Los límites
 * espejan la validación server-side de wall_service.py.
 */

import type { WallChannel, WallColumn, WallGroup, WallLayout } from './types';

export const MAX_WALL_COLUMNS = 8;
export const MAX_WALL_CHANNELS = 120;
/** Espejo del backend (MAX_WALL_TEXT_LEN en wall_service.py): largo máximo
 * de títulos de grupo. */
export const MAX_WALL_TEXT_LEN = 40;

export function createEmptyLayout(): WallLayout {
  return { columns: [{ groups: [] }], showMetrics: false };
}

export function countChannels(layout: WallLayout): number {
  return layout.columns.reduce(
    (total, col) => total + col.groups.reduce((n, g) => n + g.channels.length, 0),
    0
  );
}

export function hasChannel(layout: WallLayout, channel: string): boolean {
  return layout.columns.some((col) =>
    col.groups.some((g) => g.channels.some((ch) => ch.channel === channel))
  );
}

function mapColumn(layout: WallLayout, col: number, fn: (c: WallColumn) => WallColumn): WallLayout {
  return { ...layout, columns: layout.columns.map((c, i) => (i === col ? fn(c) : c)) };
}

function mapGroup(layout: WallLayout, col: number, group: number, fn: (g: WallGroup) => WallGroup): WallLayout {
  return mapColumn(layout, col, (c) => ({
    ...c,
    groups: c.groups.map((g, i) => (i === group ? fn(g) : g)),
  }));
}

/** Índice final de inserción (semántica de `arrayMove` de dnd-kit),
 * clampeado a `[0, length]` del destino ya sin el ítem movido. */
function clampIndex(index: number, length: number): number {
  return Math.max(0, Math.min(index, length));
}

export function addColumn(layout: WallLayout): WallLayout {
  if (layout.columns.length >= MAX_WALL_COLUMNS) return layout;
  return { ...layout, columns: [...layout.columns, { groups: [] }] };
}

export function removeColumn(layout: WallLayout, col: number): WallLayout {
  if (layout.columns.length <= 1) return layout;
  return { ...layout, columns: layout.columns.filter((_, i) => i !== col) };
}

export function addGroup(layout: WallLayout, col: number, title: string): WallLayout {
  return mapColumn(layout, col, (c) => ({ ...c, groups: [...c.groups, { title, channels: [] }] }));
}

export function renameGroup(layout: WallLayout, col: number, group: number, title: string): WallLayout {
  return mapGroup(layout, col, group, (g) => ({ ...g, title }));
}

export function removeGroup(layout: WallLayout, col: number, group: number): WallLayout {
  return mapColumn(layout, col, (c) => ({ ...c, groups: c.groups.filter((_, i) => i !== group) }));
}

export function moveGroup(layout: WallLayout, col: number, group: number, dir: -1 | 1): WallLayout {
  const target = group + dir;
  if (target < 0 || target >= (layout.columns[col]?.groups.length ?? 0)) return layout;
  return moveGroupTo(layout, { col, group }, { col, index: target });
}

/** Mueve un grupo (con su `key` y sus canales) a `to.index` como posición
 * final en la columna destino. Origen/destino inexistente o mismo lugar ⇒
 * devuelve el MISMO layout. */
export function moveGroupTo(
  layout: WallLayout,
  from: { col: number; group: number },
  to: { col: number; index: number },
): WallLayout {
  const moving = layout.columns[from.col]?.groups[from.group];
  if (!moving || !layout.columns[to.col]) return layout;
  const columns = layout.columns.map((c) => ({ ...c, groups: [...c.groups] }));
  columns[from.col].groups.splice(from.group, 1);
  const index = clampIndex(to.index, columns[to.col].groups.length);
  if (from.col === to.col && index === from.group) return layout;
  columns[to.col].groups.splice(index, 0, moving);
  return { ...layout, columns };
}

export function addChannel(layout: WallLayout, col: number, group: number, ch: WallChannel): WallLayout {
  if (hasChannel(layout, ch.channel) || countChannels(layout) >= MAX_WALL_CHANNELS) return layout;
  return mapGroup(layout, col, group, (g) => ({ ...g, channels: [...g.channels, ch] }));
}

export function removeChannel(layout: WallLayout, col: number, group: number, index: number): WallLayout {
  return mapGroup(layout, col, group, (g) => ({
    ...g,
    channels: g.channels.filter((_, i) => i !== index),
  }));
}

export function moveChannel(layout: WallLayout, col: number, group: number, index: number, dir: -1 | 1): WallLayout {
  const target = index + dir;
  if (target < 0 || target >= (layout.columns[col]?.groups[group]?.channels.length ?? 0)) return layout;
  return moveChannelTo(layout, { col, group, index }, { col, group, index: target });
}

/** Mueve un canal (con su `label`) a `to.index` como posición final en el
 * grupo destino. Origen/destino inexistente o mismo lugar ⇒ MISMO layout. */
export function moveChannelTo(
  layout: WallLayout,
  from: { col: number; group: number; index: number },
  to: { col: number; group: number; index: number },
): WallLayout {
  const moving = layout.columns[from.col]?.groups[from.group]?.channels[from.index];
  if (!moving || !layout.columns[to.col]?.groups[to.group]) return layout;
  const columns = layout.columns.map((c) => ({
    ...c,
    groups: c.groups.map((g) => ({ ...g, channels: [...g.channels] })),
  }));
  columns[from.col].groups[from.group].channels.splice(from.index, 1);
  const dest = columns[to.col].groups[to.group].channels;
  const index = clampIndex(to.index, dest.length);
  if (from.col === to.col && from.group === to.group && index === from.index) return layout;
  dest.splice(index, 0, moving);
  return { ...layout, columns };
}

export function toggleMetrics(layout: WallLayout): WallLayout {
  return { ...layout, showMetrics: !layout.showMetrics };
}

// --- Keys efímeras de grupo (solo cliente) ---------------------------------

let groupKeySeq = 0;

/** Asigna `key` (`g1`, `g2`…) a los grupos que no la tienen. Si ya todos
 * tienen, devuelve el MISMO layout (así el `onChange` no re-renderiza). */
export function withGroupKeys(layout: WallLayout): WallLayout {
  if (layout.columns.every((c) => c.groups.every((g) => g.key))) return layout;
  return {
    ...layout,
    columns: layout.columns.map((c) => ({
      ...c,
      groups: c.groups.map((g) => (g.key ? g : { ...g, key: `g${++groupKeySeq}` })),
    })),
  };
}

/** Quita las keys antes de persistir: el backend las aceptaría en silencio. */
export function stripGroupKeys(layout: WallLayout): WallLayout {
  return {
    ...layout,
    columns: layout.columns.map((c) => ({
      ...c,
      groups: c.groups.map(({ title, channels }) => ({ title, channels })),
    })),
  };
}

// --- Drag & drop: decisión pura del drop (molde resolveDrop del kanban) ----

export type WallDragData =
  | { type: 'group'; col: number; group: number }
  | { type: 'channel'; col: number; group: number; index: number }
  | { type: 'column'; col: number }
  | { type: 'groupBody'; col: number; group: number };

export type WallMove =
  | { kind: 'group'; from: { col: number; group: number }; to: { col: number; index: number } }
  | {
      kind: 'channel';
      from: { col: number; group: number; index: number };
      to: { col: number; group: number; index: number };
    };

/** Tipado laxo, como DropLike del kanban: testeable sin fabricar el DragEndEvent. */
export interface WallDropLike {
  active: { data: { current?: unknown } };
  over: { data: { current?: unknown } } | null;
}

/** "Al final" del destino: lo clampean moveGroupTo/moveChannelTo. */
const END_INDEX = Number.MAX_SAFE_INTEGER;

function isIndex(v: unknown): v is number {
  return Number.isInteger(v) && (v as number) >= 0;
}

/** Valida la `data` que viene de dnd-kit; cualquier forma inesperada ⇒ null. */
function parseDragData(raw: unknown): WallDragData | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const d = raw as Record<string, unknown>;
  if (!isIndex(d.col)) return null;
  switch (d.type) {
    case 'column':
      return { type: 'column', col: d.col };
    case 'group':
    case 'groupBody':
      return isIndex(d.group) ? { type: d.type, col: d.col, group: d.group } : null;
    case 'channel':
      return isIndex(d.group) && isIndex(d.index)
        ? { type: 'channel', col: d.col, group: d.group, index: d.index }
        : null;
    default:
      return null;
  }
}

export function resolveWallDrop({ active, over }: WallDropLike): WallMove | null {
  if (over === null) return null;
  const a = parseDragData(active.data.current);
  const o = parseDragData(over.data.current);
  if (!a || !o) return null;

  if (a.type === 'group') {
    const from = { col: a.col, group: a.group };
    if (o.type === 'column') return { kind: 'group', from, to: { col: o.col, index: END_INDEX } };
    return { kind: 'group', from, to: { col: o.col, index: o.group } };
  }
  if (a.type === 'channel') {
    const from = { col: a.col, group: a.group, index: a.index };
    if (o.type === 'column') return null; // un canal no vive suelto en una columna
    const index = o.type === 'channel' ? o.index : END_INDEX;
    return { kind: 'channel', from, to: { col: o.col, group: o.group, index } };
  }
  return null; // columnas y cuerpos no se arrastran
}

export function applyWallMove(layout: WallLayout, move: WallMove): WallLayout {
  return move.kind === 'group'
    ? moveGroupTo(layout, move.from, move.to)
    : moveChannelTo(layout, move.from, move.to);
}
