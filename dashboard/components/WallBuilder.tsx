'use client';

/**
 * Armador manual de muros: catálogo con búsqueda, estructura de columnas/
 * grupos/canales y drag & drop (dnd-kit) entre columnas y grupos. Componente
 * controlado: el layout vive en el padre (que también renderiza la preview);
 * acá solo hay selección de grupo activo, texto de búsqueda, la pista de
 * primer uso y el estado efímero del arrastre.
 *
 * Toda forma de mover (asa con mouse/táctil/teclado, "Mover a…", Subir/Bajar)
 * pasa por las funciones puras de `lib/wall-editor.ts`; la decisión del drop
 * es `resolveWallDrop`, la misma que decide qué destinos se resaltan.
 */

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowRightLeft, Check, GripVertical, MoreHorizontal, Plus, Trash2 } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { useIsMobile } from '@/hooks/use-mobile';
import { ColumnChips } from './ColumnChips';
import type { WallChannel, WallLayout } from '@/lib/types';
import { cn } from '@/lib/utils';
import {
  addChannel,
  addColumn,
  addGroup,
  applyWallMove,
  hasChannel,
  MAX_WALL_TEXT_LEN,
  moveChannel,
  moveChannelTo,
  moveGroup,
  moveGroupTo,
  removeChannel,
  removeColumn,
  removeGroup,
  renameGroup,
  resolveWallDrop,
  toggleMetrics,
  type WallDragData,
} from '@/lib/wall-editor';

/**
 * Entrada del catálogo del armador (PR-W3): un WallChannel más lo que se
 * necesita para elegir subestación como en SWARM — el código de estación
 * (buscable) y si está transmitiendo ahora (informativo, no filtra).
 */
export interface CatalogItem extends WallChannel {
  station: string;
  isLive: boolean;
}

interface WallBuilderProps {
  layout: WallLayout;
  onChange: (layout: WallLayout) => void;
  catalog: CatalogItem[];
}

/** Flag de la pista de primer uso (por navegador). */
export const DND_HINT_KEY = 'wall-builder:dnd-hint-dismissed';

/** Botón táctil: 44 px por defecto (mobile-first), más chico solo con puntero fino. */
const TAP = 'inline-flex min-h-11 min-w-11 items-center justify-center rounded-md [@media(pointer:fine)]:min-h-8 [@media(pointer:fine)]:min-w-8';
/** El asa queda 44 px SIEMPRE y `touch-none` solo acá: el resto de la fila conserva el scroll. */
const HANDLE =
  'inline-flex min-h-11 min-w-11 shrink-0 touch-none cursor-grab items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground active:cursor-grabbing';
const DROP_ZONE =
  'flex min-h-16 items-center justify-center rounded-md border-2 border-dashed border-muted-foreground/30 text-xs text-muted-foreground';

/** Clases de un contenedor destino durante un arrastre: compatible ⇒ punteado tenue; bajo el puntero ⇒ más fuerte. */
function targetClasses(compatible: boolean, isOver: boolean) {
  if (!compatible) return undefined;
  return isOver
    ? 'outline-dashed outline-2 outline-offset-2 outline-primary bg-primary/10'
    : 'outline-dashed outline-2 outline-offset-2 outline-primary/40 bg-primary/5';
}

/** `true` si soltar el `active` sobre ese contenedor produce un movimiento: misma regla que el drop. */
function accepts(active: { data: { current?: unknown } } | null, data: WallDragData) {
  return active !== null && resolveWallDrop({ active, over: { data: { current: data } } }) !== null;
}

/** prefers-reduced-motion (patrón LandingHero); jsdom no trae matchMedia. */
function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!media) return;
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return reduced;
}

/** Id dnd-kit del grupo: la `key` efímera (WallEditor la asigna); sin ella, la posición. */
function groupId(key: string | undefined, ci: number, gi: number) {
  return `grp:${key ?? `${ci}-${gi}`}`;
}

export function WallBuilder({ layout, onChange, catalog }: WallBuilderProps) {
  const t = useTranslations('charts.spectrogramsPage.wall');
  const [search, setSearch] = useState('');
  // Grupo activo: destino de "Agregar" desde el catálogo
  const [active, setActive] = useState<{ col: number; group: number }>({ col: 0, group: 0 });
  const [dragging, setDragging] = useState<WallDragData | null>(null);
  const [hintVisible, setHintVisible] = useState(false);
  const reducedMotion = useReducedMotion();
  // Solo decide hoja vs. dropdown de los menús de acciones; el layout es CSS
  // (el hook arranca en false y un layout por JS parpadearía al hidratar).
  const mobile = useIsMobile();

  // Se lee en un efecto (no en el render) para no romper la hidratación; Safari
  // privado/cuota tiran ⇒ se muestra igual.
  useEffect(() => {
    try {
      setHintVisible(localStorage.getItem(DND_HINT_KEY) !== '1');
    } catch {
      setHintVisible(true);
    }
  }, []);

  const dismissHint = () => {
    setHintVisible(false);
    try {
      localStorage.setItem(DND_HINT_KEY, '1');
    } catch {
      // sin storage: se oculta solo en esta sesión
    }
  };

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    // Long-press en el asa: no compite con el scroll del carrusel ni de la columna.
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return catalog;
    // El código de estación se busca aparte del label: con 75 candidatas el
    // usuario que quiere MT14 lo escribe tal cual, no "Santiago".
    return catalog.filter(
      (ch) =>
        ch.label.toLowerCase().includes(query) ||
        ch.channel.toLowerCase().includes(query) ||
        ch.station.toLowerCase().includes(query)
    );
  }, [catalog, search]);

  const activeGroup = layout.columns[active.col]?.groups[active.group];
  // < 640 px se ve una columna por vez: la del grupo activo (acotada si se borró).
  const shownCol = Math.min(active.col, Math.max(0, layout.columns.length - 1));
  const activeGroupExists = Boolean(activeGroup);

  /** Nombre legible de un nodo dnd-kit para los anuncios y el overlay. */
  const nameOf = (raw: unknown): string => {
    const d = raw as WallDragData | undefined;
    if (!d) return '';
    if (d.type === 'column') return t('column', { number: d.col + 1 });
    const group = layout.columns[d.col]?.groups[d.group];
    if (d.type === 'channel') return group?.channels[d.index]?.label ?? '';
    return group?.title ?? '';
  };
  /** Destino legible: "Columna N" o "Columna N · TÍTULO". */
  const targetOf = (raw: unknown): string => {
    const d = raw as WallDragData | undefined;
    if (!d) return '';
    if (d.type === 'column') return t('column', { number: d.col + 1 });
    return t('groupTarget', { number: d.col + 1, title: layout.columns[d.col]?.groups[d.group]?.title ?? '' });
  };

  const announcements: Announcements = {
    onDragStart: ({ active: a }) => t('dndStart', { name: nameOf(a.data.current) }),
    onDragOver: ({ active: a, over }) =>
      over
        ? t('dndOver', { name: nameOf(a.data.current), target: targetOf(over.data.current) })
        : t('dndOverNone', { name: nameOf(a.data.current) }),
    onDragEnd: ({ active: a, over }) =>
      over
        ? t('dndEnd', { name: nameOf(a.data.current), target: targetOf(over.data.current) })
        : t('dndEndNone', { name: nameOf(a.data.current) }),
    onDragCancel: ({ active: a }) => t('dndCancel', { name: nameOf(a.data.current) }),
  };

  const handleDragStart = (event: DragStartEvent) => {
    setDragging((event.active.data.current as WallDragData | undefined) ?? null);
  };
  const handleDragEnd = (event: DragEndEvent) => {
    setDragging(null);
    const move = resolveWallDrop(event);
    if (!move) return;
    const next = applyWallMove(layout, move);
    // no-op (mismo lugar) ⇒ misma referencia ⇒ no se dispara autoguardado
    if (next !== layout) onChange(next);
  };

  /** Destinos de "Mover a…" de un canal: todos los grupos de todas las columnas. */
  const groupTargets = layout.columns.flatMap((column, ci) =>
    column.groups.map((group, gi) => ({ col: ci, group: gi, label: t('groupTarget', { number: ci + 1, title: group.title }) }))
  );

  const catalogProps = {
    search,
    onSearch: setSearch,
    items: filtered,
    layout,
    canAdd: activeGroupExists,
    // Solo {channel, label} se persiste: station/isLive son del catálogo del
    // armador, meterlos en el layout guardaría frescura vieja como si fuera
    // parte del muro.
    onAdd: (ch: CatalogItem) =>
      onChange(addChannel(layout, active.col, active.group, { channel: ch.channel, label: ch.label })),
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setDragging(null)}
      accessibility={{ announcements, screenReaderInstructions: { draggable: t('dndInstructions') } }}
    >
    <div className="space-y-3">
      {hintVisible && (
        <div className="flex items-center gap-3 rounded-md border border-border bg-muted/50 p-3 text-sm">
          <GripVertical aria-hidden className="h-5 w-5 shrink-0 text-muted-foreground" />
          <p className="flex-1">{t('dndHint')}</p>
          <button
            type="button"
            className="inline-flex min-h-11 shrink-0 items-center rounded-md border border-border bg-background px-3 text-sm font-medium hover:bg-muted"
            onClick={dismissHint}
          >
            {t('dndHintDismiss')}
          </button>
        </div>
      )}
    <div className="flex flex-col gap-4 lg:flex-row">
      {/* Catálogo: lateral desde lg (≥ 1024 px); debajo, detrás de un botón que abre una hoja inferior */}
      <div className="hidden w-64 shrink-0 rounded-md border border-border p-2 lg:block">
        <div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
          {t('catalogTitle')}
        </div>
        <CatalogPanel {...catalogProps} listClassName="max-h-80 overflow-y-auto" />
      </div>
      <Sheet>
        <SheetTrigger asChild>
          <button
            type="button"
            disabled={!activeGroupExists}
            className="flex min-h-11 w-full items-center justify-center gap-1 rounded-md border border-border px-3 text-sm font-medium hover:bg-muted disabled:opacity-40 lg:hidden"
          >
            <Plus className="h-4 w-4" /> {t('addChannelsTo', { group: activeGroup?.title ?? '' })}
          </button>
        </SheetTrigger>
        <BottomSheet title={t('catalogTitle')}>
          <CatalogPanel {...catalogProps} />
        </BottomSheet>
      </Sheet>

      {/* Estructura del muro; en el teléfono, chips para elegir la columna visible */}
      <ColumnChips
        labels={layout.columns.map((_, ci) => t('column', { number: ci + 1 }))}
        active={shownCol}
        onSelect={(ci) => setActive({ col: ci, group: 0 })}
      />
      {/* Carrusel: una columna por vista a 360 px; min-w-0 evita que la página scrollee en horizontal */}
      <div className="flex min-w-0 flex-1 snap-x snap-mandatory gap-4 overflow-x-auto pb-2 md:gap-6">
        {layout.columns.map((column, ci) => (
          <BuilderColumn
            key={ci}
            col={ci}
            hiddenOnPhone={ci !== shownCol}
            title={t('column', { number: ci + 1 })}
            count={t('channelsCount', { count: column.groups.reduce((n, g) => n + g.channels.length, 0) })}
            removeLabel={t('removeColumn')}
            onRemove={() => onChange(removeColumn(layout, ci))}
            emptyLabel={column.groups.length === 0 ? t('dropHere') : null}
            groupIds={column.groups.map((g, gi) => groupId(g.key, ci, gi))}
            footer={
              <button
                type="button"
                className="flex min-h-11 w-full items-center justify-center gap-1 rounded-md border border-dashed border-border text-xs text-muted-foreground hover:bg-muted"
                onClick={() => onChange(addGroup(layout, ci, t('newGroupTitle')))}
              >
                <Plus className="h-3.5 w-3.5" /> {t('addGroup')}
              </button>
            }
          >
            {column.groups.map((group, gi) => {
              const isActive = active.col === ci && active.group === gi;
              const selectThisGroup = () => setActive({ col: ci, group: gi });
              return (
                <SortableGroup
                  key={groupId(group.key, ci, gi)}
                  id={groupId(group.key, ci, gi)}
                  bodyId={`body:${group.key ?? `${ci}-${gi}`}`}
                  col={ci}
                  group={gi}
                  reducedMotion={reducedMotion}
                  isActive={isActive}
                  selectLabel={t('selectGroup')}
                  onSelect={selectThisGroup}
                  handleLabel={t('dragHandle', { name: group.title })}
                  emptyLabel={group.channels.length === 0 ? t('dropHere') : null}
                  channelIds={group.channels.map((ch) => `ch:${ch.channel}`)}
                  title={
                    <input
                      aria-label={t('groupTitleLabel')}
                      className="min-w-0 flex-1 bg-transparent font-mono text-xs font-bold uppercase"
                      value={group.title}
                      maxLength={MAX_WALL_TEXT_LEN}
                      onChange={(e) => onChange(renameGroup(layout, ci, gi, e.target.value))}
                    />
                  }
                  actions={
                    <MoreActions
                      mobile={mobile}
                      label={t('moreActions')}
                      items={[
                        { label: t('moveUp'), onSelect: () => onChange(moveGroup(layout, ci, gi, -1)) },
                        { label: t('moveDown'), onSelect: () => onChange(moveGroup(layout, ci, gi, 1)) },
                        { label: t('removeGroup'), destructive: true, onSelect: () => onChange(removeGroup(layout, ci, gi)) },
                      ]}
                    />
                  }
                  footer={
                    <MoveToMenu
                      mobile={mobile}
                      label={t('moveGroupTo')}
                      withText
                      targets={layout.columns.map((_, c) => ({ key: String(c), label: t('column', { number: c + 1 }), current: c === ci }))}
                      onPick={(c) => {
                        const to = Number(c);
                        onChange(moveGroupTo(layout, { col: ci, group: gi }, { col: to, index: layout.columns[to].groups.length }));
                      }}
                    />
                  }
                >
                  {group.channels.map((ch, chi) => (
                    <SortableChannel
                      key={ch.channel}
                      id={`ch:${ch.channel}`}
                      col={ci}
                      group={gi}
                      index={chi}
                      reducedMotion={reducedMotion}
                      handleLabel={t('dragHandle', { name: ch.label })}
                    >
                      <span className="min-w-0 flex-1 truncate" title={ch.channel}>{ch.label}</span>
                      <MoveToMenu
                        mobile={mobile}
                        label={t('moveTo')}
                        targets={groupTargets.map((g) => ({
                          key: `${g.col}:${g.group}`,
                          label: g.label,
                          current: g.col === ci && g.group === gi,
                        }))}
                        onPick={(key) => {
                          const [c, g] = key.split(':').map(Number);
                          onChange(
                            moveChannelTo(
                              layout,
                              { col: ci, group: gi, index: chi },
                              { col: c, group: g, index: layout.columns[c].groups[g].channels.length }
                            )
                          );
                        }}
                      />
                      <MoreActions
                        mobile={mobile}
                        label={t('moreActions')}
                        items={[
                          { label: t('moveUp'), onSelect: () => onChange(moveChannel(layout, ci, gi, chi, -1)) },
                          { label: t('moveDown'), onSelect: () => onChange(moveChannel(layout, ci, gi, chi, 1)) },
                          { label: t('remove'), destructive: true, onSelect: () => onChange(removeChannel(layout, ci, gi, chi)) },
                        ]}
                      />
                    </SortableChannel>
                  ))}
                </SortableGroup>
              );
            })}
          </BuilderColumn>
        ))}
        <button
          type="button"
          className="min-h-11 shrink-0 snap-start self-start rounded-md border border-dashed border-border px-3 text-xs text-muted-foreground hover:bg-muted"
          onClick={() => onChange(addColumn(layout))}
        >
          <span className="flex items-center gap-1"><Plus className="h-3.5 w-3.5" /> {t('addColumn')}</span>
        </button>
      </div>

      <label className="sr-only flex items-center gap-2 text-xs">
        <input type="checkbox" checked={layout.showMetrics} onChange={() => onChange(toggleMetrics(layout))} />
        {t('showMetrics')}
      </label>
    </div>
    </div>
      {/* La vista arrastrada es un chip de texto: nunca se monta un espectrograma en vivo durante el arrastre. */}
      <DragOverlay dropAnimation={reducedMotion ? null : undefined}>
        {dragging && (
          <div className="flex min-h-11 items-center gap-2 rounded-md bg-background px-3 py-2 text-sm font-medium shadow-lg ring-1 ring-border motion-safe:rotate-[0.5deg] motion-safe:scale-[1.03]">
            <GripVertical aria-hidden className="h-4 w-4 text-muted-foreground" />
            <span className="truncate">{nameOf(dragging)}</span>
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}

/** Columna: destino de grupos (`col:<ci>`) con su lista ordenable. */
function BuilderColumn({
  col,
  hiddenOnPhone,
  title,
  count,
  removeLabel,
  onRemove,
  emptyLabel,
  groupIds,
  footer,
  children,
}: {
  col: number;
  /** < 640 px solo se muestra la columna elegida con los chips. */
  hiddenOnPhone: boolean;
  title: string;
  count: string;
  removeLabel: string;
  onRemove: () => void;
  emptyLabel: string | null;
  groupIds: string[];
  footer: ReactNode;
  children: ReactNode;
}) {
  const data: WallDragData = { type: 'column', col };
  const { setNodeRef, isOver, active } = useDroppable({ id: `col:${col}`, data });
  return (
    <section
      ref={setNodeRef}
      aria-label={title}
      className={cn(
        'w-[85vw] max-w-xs shrink-0 snap-start space-y-4 rounded-lg border border-border p-3 max-sm:w-full max-sm:max-w-none md:w-64',
        hiddenOnPhone && 'max-sm:hidden',
        targetClasses(accepts(active, data), isOver)
      )}
    >
      <header className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold uppercase text-muted-foreground">{title}</h3>
          <p className="text-[11px] text-muted-foreground">{count}</p>
        </div>
        <button type="button" aria-label={removeLabel} className={cn(TAP, 'text-muted-foreground hover:bg-muted')} onClick={onRemove}>
          <Trash2 className="h-4 w-4" />
        </button>
      </header>
      <SortableContext items={groupIds} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
      {emptyLabel && <div className={DROP_ZONE}>{emptyLabel}</div>}
      {footer}
    </section>
  );
}

/** Línea de inserción: marca dónde cae el elemento (posición final = índice del `over`). */
function InsertionLine() {
  return <div aria-hidden className="absolute -top-1.5 left-0 right-0 h-0.5 rounded-full bg-primary" />;
}

function SortableGroup({
  id,
  bodyId,
  col,
  group,
  reducedMotion,
  isActive,
  selectLabel,
  onSelect,
  handleLabel,
  emptyLabel,
  channelIds,
  title,
  actions,
  footer,
  children,
}: {
  id: string;
  bodyId: string;
  col: number;
  group: number;
  reducedMotion: boolean;
  isActive: boolean;
  selectLabel: string;
  onSelect: () => void;
  handleLabel: string;
  emptyLabel: string | null;
  channelIds: string[];
  title: ReactNode;
  actions: ReactNode;
  footer: ReactNode;
  children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging, isOver, active } =
    useSortable({ id, data: { type: 'group', col, group }, transition: reducedMotion ? null : undefined });
  const bodyData: WallDragData = { type: 'groupBody', col, group };
  const body = useDroppable({ id: bodyId, data: bodyData });
  const draggingGroup = (active?.data.current as WallDragData | undefined)?.type === 'group';
  const draggingChannel = (active?.data.current as WallDragData | undefined)?.type === 'channel';
  const style: CSSProperties = { transform: CSS.Transform.toString(transform), transition };

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-testid="builder-group"
      className={cn(
        'relative space-y-2 rounded-lg border bg-card p-3',
        isActive ? 'border-primary' : 'border-border',
        isDragging && 'border-dashed opacity-40'
      )}
      // Atajo táctil sin rol: el control accesible es el botón "Elegir grupo" del encabezado,
      // así la tarjeta no es un role=button con controles interactivos anidados.
      onClick={onSelect}
    >
      {isOver && draggingGroup && !isDragging && <InsertionLine />}
      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={handleLabel}
          title={handleLabel}
          className={HANDLE}
        >
          <GripVertical className="h-5 w-5" />
        </button>
        {title}
        <button
          type="button"
          aria-pressed={isActive}
          aria-label={selectLabel}
          title={selectLabel}
          className={cn(TAP, isActive ? 'text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}
          onClick={onSelect}
        >
          <Check className={cn('h-4 w-4', !isActive && 'opacity-30')} />
        </button>
        {actions}
      </div>
      <ul
        ref={body.setNodeRef}
        className={cn('space-y-1.5 rounded-md', draggingChannel && targetClasses(accepts(active ?? null, bodyData), body.isOver))}
        onClick={(e) => e.stopPropagation()}
      >
        <SortableContext items={channelIds} strategy={verticalListSortingStrategy}>
          {children}
        </SortableContext>
        {emptyLabel && <li className={DROP_ZONE}>{emptyLabel}</li>}
      </ul>
      <div onClick={(e) => e.stopPropagation()}>{footer}</div>
    </div>
  );
}

function SortableChannel({
  id,
  col,
  group,
  index,
  reducedMotion,
  handleLabel,
  children,
}: {
  id: string;
  col: number;
  group: number;
  index: number;
  reducedMotion: boolean;
  handleLabel: string;
  children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging, isOver, active } =
    useSortable({ id, data: { type: 'channel', col, group, index }, transition: reducedMotion ? null : undefined });
  const draggingChannel = (active?.data.current as WallDragData | undefined)?.type === 'channel';
  const style: CSSProperties = { transform: CSS.Transform.toString(transform), transition };
  return (
    <li
      ref={setNodeRef}
      style={style}
      tabIndex={-1}
      data-testid="builder-channel-row"
      className={cn(
        'relative flex min-h-11 items-center gap-2 rounded-md border border-transparent px-3 py-2 text-xs hover:bg-muted/50',
        isDragging && 'border-dashed border-border opacity-40'
      )}
    >
      {isOver && draggingChannel && !isDragging && <InsertionLine />}
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={handleLabel}
        title={handleLabel}
        className={cn(HANDLE, '-ml-2')}
      >
        <GripVertical className="h-5 w-5" />
      </button>
      {children}
    </li>
  );
}

/** "Mover a…": el destino actual aparece deshabilitado (Radix ⇒ aria-disabled, onSelect no dispara). */
function MoveToMenu({
  label,
  targets,
  onPick,
  withText = false,
  mobile,
}: {
  label: string;
  targets: { key: string; label: string; current: boolean }[];
  onPick: (key: string) => void;
  withText?: boolean;
  mobile: boolean;
}) {
  const trigger = (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        TAP,
        'shrink-0 gap-1.5 text-muted-foreground hover:bg-muted hover:text-foreground',
        withText && 'w-full border border-border px-3 text-xs'
      )}
    >
      <ArrowRightLeft className="h-4 w-4" />
      {withText && <span>{label}</span>}
    </button>
  );
  if (mobile) {
    return (
      <SheetMenu
        label={label}
        trigger={trigger}
        options={targets.map((target) => ({
          key: target.key,
          label: target.label,
          disabled: target.current,
          checked: target.current,
          onSelect: () => onPick(target.key),
        }))}
      />
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>{label}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {targets.map((target) => (
          <DropdownMenuItem key={target.key} className="min-h-11" disabled={target.current} onSelect={() => onPick(target.key)}>
            <span className="flex-1">{target.label}</span>
            {target.current && <Check aria-hidden="true" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** "Más acciones" (⋯): solo lo secundario — Subir, Bajar, Quitar. */
function MoreActions({
  label,
  items,
  mobile,
}: {
  label: string;
  items: { label: string; onSelect: () => void; destructive?: boolean }[];
  mobile: boolean;
}) {
  const trigger = (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(TAP, 'shrink-0 text-muted-foreground hover:bg-muted hover:text-foreground')}
    >
      <MoreHorizontal className="h-4 w-4" />
    </button>
  );
  if (mobile) {
    return <SheetMenu label={label} trigger={trigger} options={items.map((item) => ({ key: item.label, ...item }))} />;
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {items.map((item) => (
          <DropdownMenuItem
            key={item.label}
            className="min-h-11"
            variant={item.destructive ? 'destructive' : 'default'}
            onSelect={item.onSelect}
          >
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Hoja inferior del armador: título, contenido con scroll propio y "Cerrar" de 44 px (Escape lo da Radix). */
function BottomSheet({ title, children }: { title: string; children: ReactNode }) {
  const t = useTranslations('charts.spectrogramsPage.wall');
  return (
    <SheetContent
      side="bottom"
      showCloseButton={false}
      aria-describedby={undefined}
      className="max-h-[80dvh] gap-3 p-4 pb-safe"
    >
      <SheetTitle>{title}</SheetTitle>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      <SheetClose asChild>
        <button type="button" className="min-h-11 shrink-0 rounded-md border border-border text-sm font-medium hover:bg-muted">
          {t('closeSheet')}
        </button>
      </SheetClose>
    </SheetContent>
  );
}

/** Versión móvil de "Mover a…" / "Más acciones": las mismas opciones como botones de 44 px en hoja. */
function SheetMenu({
  label,
  trigger,
  options,
}: {
  label: string;
  trigger: ReactNode;
  options: { key: string; label: string; onSelect: () => void; disabled?: boolean; checked?: boolean; destructive?: boolean }[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <BottomSheet title={label}>
        <ul className="space-y-1">
          {options.map((option) => (
            <li key={option.key}>
              <button
                type="button"
                disabled={option.disabled}
                className={cn(
                  'flex min-h-11 w-full items-center gap-2 rounded-md px-3 text-left text-sm hover:bg-muted disabled:opacity-50',
                  option.destructive && 'text-destructive'
                )}
                onClick={() => {
                  setOpen(false);
                  option.onSelect();
                }}
              >
                <span className="flex-1">{option.label}</span>
                {option.checked && <Check aria-hidden="true" className="h-4 w-4" />}
              </button>
            </li>
          ))}
        </ul>
      </BottomSheet>
    </Sheet>
  );
}

/** Catálogo con búsqueda: el mismo markup inline (md+) y dentro de la hoja (móvil). */
function CatalogPanel({
  search,
  onSearch,
  items,
  layout,
  canAdd,
  onAdd,
  listClassName,
}: {
  search: string;
  onSearch: (value: string) => void;
  items: CatalogItem[];
  layout: WallLayout;
  canAdd: boolean;
  onAdd: (ch: CatalogItem) => void;
  listClassName?: string;
}) {
  const t = useTranslations('charts.spectrogramsPage.wall');
  return (
    <>
      <input
        className="mb-2 min-h-11 w-full rounded border border-border bg-background px-2 py-1 text-sm [@media(pointer:fine)]:min-h-8"
        placeholder={t('searchPlaceholder')}
        value={search}
        onChange={(e) => onSearch(e.target.value)}
      />
      <ul className={cn('space-y-1', listClassName)} data-testid="wall-catalog">
        {items.map((ch, i) => {
          const present = hasChannel(layout, ch.channel);
          return (
            // El canal solo NO es único en el catálogo crudo (estaciones
            // compartidas entre ciudades): el índice blinda la key aunque
            // aguas arriba se cuele otro duplicado.
            <li key={`${ch.channel}:${i}`} className="flex items-center justify-between gap-2 text-sm">
              <span className="truncate" title={ch.channel}>
                <span
                  aria-hidden
                  title={ch.isLive ? t('channelLive') : t('channelSilent')}
                  className={`mr-1 inline-block h-1.5 w-1.5 rounded-full ${
                    ch.isLive ? 'bg-teal-500' : 'bg-muted-foreground/50'
                  }`}
                />
                {ch.label}
                <span className="ml-1 font-mono text-[10px] text-muted-foreground">{ch.channel}</span>
              </span>
              <button
                type="button"
                className={cn(TAP, 'shrink-0 border border-border px-3 text-xs disabled:opacity-40')}
                disabled={present || !canAdd}
                title={present ? t('alreadyInWall') : t('add')}
                onClick={() => onAdd(ch)}
              >
                {t('add')}
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
