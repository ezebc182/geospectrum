/**
 * Barra de filtros de la tabla de eventos.
 *
 * Es un componente controlado: no guarda estado propio, lo recibe y avisa los
 * cambios. Así cada página decide dónde vive el filtro y puede resetearlo (por
 * ejemplo, al cambiar de área de interés).
 *
 * El rango de fechas se acota al de los eventos cargados a propósito. Hoy
 * /report devuelve una ventana de horas y NO existe todavía la tabla histórica:
 * un calendario abierto haría creer que se puede pedir el mes pasado y
 * devolvería siempre vacío.
 */

'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown, Search, X } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FilterSheet, useFilterSheetSurface, type ActiveFilter } from '@/components/ui/filter-sheet';
import {
  EMPTY_FILTERS,
  TIME_PERIODS,
  hasActiveFilters,
  type EventFilters,
} from '@/lib/event-filters';
import { cn } from '@/lib/utils';

/** Filtros que cuentan para el badge "N activos" del toggle "Más filtros"
 * cuando ese bloque está colapsado — todo salvo la búsqueda de texto, que
 * queda siempre visible y no necesita ese aviso. */
function hasHiddenActiveFilters(filters: EventFilters): boolean {
  return (
    filters.minMagnitude !== null ||
    filters.maxMagnitude !== null ||
    filters.period !== 'all' ||
    filters.sources.length > 0 ||
    filters.onlyFelt
  );
}

/** En línea (md+) respeta el colapso de "Más filtros"; en la hoja, siempre. */
function SurfaceAware({
  collapsed,
  children,
}: {
  collapsed: boolean;
  children: (inSheet: boolean) => React.ReactNode;
}) {
  const inSheet = useFilterSheetSurface() === 'sheet';
  if (!inSheet && collapsed) return null;
  return <>{children(inSheet)}</>;
}

interface EventFiltersBarProps {
  filters: EventFilters;
  onChange: (filters: EventFilters) => void;
  /** Fuentes disponibles en los eventos cargados (USGS, EMSC…). */
  sources: string[];
  /** Rango de fechas cubierto por los eventos cargados, si hay alguno. */
  dateRange: { min: string; max: string } | null;
  /** Cuántos eventos quedaron tras filtrar, sobre el total. */
  matched: number;
  total: number;
  className?: string;
}

export function EventFiltersBar({
  filters,
  onChange,
  sources,
  dateRange,
  matched,
  total,
  className,
}: EventFiltersBarProps) {
  const t = useTranslations('events');
  const isFiltered = hasActiveFilters(filters);

  // Colapsado por defecto: en un panel angosto (la columna lateral del
  // Dashboard) Magnitud+Período+Fuente+Sólo sentidos apilados ocupaban más
  // alto que la propia tabla de eventos. Se abre solo si el usuario lo pide,
  // o si ya había un filtro de esos activo al montar (por ejemplo, volviendo
  // de otra pantalla con un filtro que quedó aplicado) — así nunca esconde
  // silenciosamente un filtro que ya está filtrando algo.
  const [showMoreFilters, setShowMoreFilters] = useState(() => hasHiddenActiveFilters(filters));

  const update = (patch: Partial<EventFilters>) => {
    onChange({ ...filters, ...patch });
  };

  // Un input de número vacío tiene que volver a "sin límite", no a 0: un 0
  // literal filtraría de verdad y escondería los eventos de magnitud negativa.
  const parseMagnitude = (value: string): number | null => {
    if (value.trim() === '') return null;
    const parsed = Number(value);
    return Number.isNaN(parsed) ? null : parsed;
  };

  const toggleSource = (source: string) => {
    const next = filters.sources.includes(source)
      ? filters.sources.filter((item) => item !== source)
      : [...filters.sources, source];
    update({ sources: next });
  };

  // Filtros escondidos en la hoja (mobile): contador y chips de FilterSheet
  // (design D24). La búsqueda no cuenta: queda siempre a la vista.
  const activeFilters: ActiveFilter[] = [];
  if (filters.minMagnitude !== null) {
    activeFilters.push({
      id: 'min-magnitude',
      label: t('chips.minMagnitude', { value: filters.minMagnitude }),
      onRemove: () => update({ minMagnitude: null }),
    });
  }
  if (filters.maxMagnitude !== null) {
    activeFilters.push({
      id: 'max-magnitude',
      label: t('chips.maxMagnitude', { value: filters.maxMagnitude }),
      onRemove: () => update({ maxMagnitude: null }),
    });
  }
  if (filters.period !== 'all') {
    activeFilters.push({
      id: 'period',
      label: t(`periods.${filters.period}`),
      onRemove: () => update({ period: 'all' }),
    });
  }
  for (const source of filters.sources) {
    activeFilters.push({ id: `source-${source}`, label: source, onRemove: () => toggleSource(source) });
  }
  if (filters.onlyFelt) {
    activeFilters.push({ id: 'only-felt', label: t('onlyFelt'), onRemove: () => update({ onlyFelt: false }) });
  }

  // El bloque de filtros: en línea (md+) solo con "Más filtros" abierto; en
  // la hoja, siempre (si no, la hoja abriría vacía).
  // Render prop y no un componente declarado acá adentro: un tipo nuevo en
  // cada render remontaría los inputs y se perdería el foco al tipear.
  const renderMoreFilters = (inSheet: boolean) => (
        <div
          className={
            inSheet
              ? 'flex flex-col gap-4'
              : 'flex flex-wrap items-end gap-3 border-t border-border pt-3'
          }
        >
          <div>
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t('magnitude')}
            </span>
            <div className="flex items-center gap-1">
              <Input
                aria-label={t('minMagnitude')}
                type="number"
                inputMode="decimal"
                step="0.1"
                value={filters.minMagnitude ?? ''}
                onChange={(event) =>
                  update({ minMagnitude: parseMagnitude(event.target.value) })
                }
                placeholder={t('minPlaceholder')}
                className="w-20 font-data"
              />
              <span className="text-muted-foreground">–</span>
              <Input
                aria-label={t('maxMagnitude')}
                type="number"
                inputMode="decimal"
                step="0.1"
                value={filters.maxMagnitude ?? ''}
                onChange={(event) =>
                  update({ maxMagnitude: parseMagnitude(event.target.value) })
                }
                placeholder={t('maxPlaceholder')}
                className="w-20 font-data"
              />
            </div>
          </div>

          <div>
            <span
              id="event-filter-period"
              className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            >
              {t('period')}
            </span>
            {/* Botones de período en vez de un calendario: /report trae una
                ventana de horas, así que un `<input type="date">` quedaba con
                casi todos los días deshabilitados y parecía roto. */}
            <div role="group" aria-labelledby="event-filter-period" className="flex flex-wrap gap-1">
              {TIME_PERIODS.map(({ value }) => {
                const isOn = filters.period === value;
                return (
                  <Button
                    key={value}
                    type="button"
                    variant={isOn ? 'default' : 'outline'}
                    size="sm"
                    aria-pressed={isOn}
                    onClick={() => update({ period: value })}
                  >
                    {t(`periods.${value}`)}
                  </Button>
                );
              })}
            </div>
          </div>

          {sources.length > 1 && (
            <div>
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t('source')}
              </span>
              <div className="flex flex-wrap gap-1">
                {sources.map((source) => {
                  const isOn = filters.sources.includes(source);
                  return (
                    <button
                      key={source}
                      type="button"
                      onClick={() => toggleSource(source)}
                      aria-pressed={isOn}
                      className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Badge
                        variant={isOn ? 'default' : 'secondary'}
                        className={cn('cursor-pointer font-data', !isOn && 'opacity-60')}
                      >
                        {source}
                      </Badge>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground pointer-coarse:min-h-11">
            <input
              type="checkbox"
              checked={filters.onlyFelt}
              onChange={(event) => update({ onlyFelt: event.target.checked })}
              className="h-4 w-4 cursor-pointer accent-seismic-600"
            />
            {t('onlyFelt')}
          </label>
        </div>
  );

  return (
    // En escritorio la fila de siempre (búsqueda, "Más filtros", "Limpiar",
    // conteo) va entera en el slot `search`; "Más filtros" y "Limpiar" se
    // ocultan debajo de md, donde los reemplazan el botón "Filtros" y el pie
    // de la hoja. "Limpiar" de la hoja conserva la búsqueda (spec FilterSheet).
    <FilterSheet
      // Debajo de md, buscador compacto sin caja; desde md, la caja de siempre.
      className={cn('md:gap-3 md:rounded-lg md:border-2 md:border-border md:bg-muted/30 md:p-3', className)}
      search={
        <div className="space-y-3">
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-0 flex-1 md:min-w-[200px]">
                  <label
                    htmlFor="event-filter-query"
                    className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground max-md:sr-only"
                  >
                    {t('searchByZone')}
                  </label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="event-filter-query"
                      type="search"
                      value={filters.query}
                      onChange={(event) => update({ query: event.target.value })}
                      placeholder={t('searchPlaceholder')}
                      className="pl-8"
                    />
                  </div>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowMoreFilters((open) => !open)}
                  aria-expanded={showMoreFilters}
                  className="hidden gap-1 md:inline-flex"
                >
                  <ChevronDown className={cn('h-4 w-4 transition-transform', showMoreFilters && 'rotate-180')} />
                  {t('moreFilters')}
                  {!showMoreFilters && hasHiddenActiveFilters(filters) && (
                    <Badge variant="default" className="ml-1 h-4 min-w-4 rounded-full px-1 font-data text-[10px]">
                      •
                    </Badge>
                  )}
                </Button>

                {isFiltered && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onChange(EMPTY_FILTERS)}
                    className="hidden gap-1 md:inline-flex"
                  >
                    <X className="h-4 w-4" />
                    {t('clear')}
                  </Button>
                )}

                {/* `aria-live` para que un lector de pantalla anuncie el resultado:
                    sin esto, quien no ve la tabla no se entera de que el filtro hizo
                    algo. Vive junto a la búsqueda (siempre visible) y no dentro del
                    bloque colapsable, para que el conteo se vea aunque "Más filtros"
                    esté cerrado. */}
                {/* Rich text de next-intl (<m>/<n>) en vez de partir la frase en
                    fragmentos: el orden de "N de M eventos" no es el mismo en inglés,
                    y concatenar pedazos deja la traducción atada al orden del español. */}
                <span aria-live="polite" className="ml-auto text-sm text-muted-foreground max-md:sr-only">
                  {isFiltered
                    ? t.rich('matchedOfTotal', {
                        matched,
                        total,
                        m: (chunks) => (
                          <span className="font-data font-semibold text-foreground">{chunks}</span>
                        ),
                        n: (chunks) => <span className="font-data">{chunks}</span>,
                      })
                    : t.rich('totalEvents', {
                        total,
                        n: (chunks) => <span className="font-data">{chunks}</span>,
                      })}
                </span>
              </div>

              {isFiltered && matched === 0 && (
                <p className="text-sm text-severity-moderate">
                  {t('noMatches')}
                  {dateRange && (
                    <>
                      {' '}
                      {t.rich('liveReportRange', {
                        min: dateRange.min,
                        max: dateRange.max,
                        d: (chunks) => <span className="font-data">{chunks}</span>,
                      })}
                    </>
                  )}
                </p>
              )}
        </div>
      }
      activeFilters={activeFilters}
      resultCount={matched}
      onClear={() => onChange({ ...EMPTY_FILTERS, query: filters.query })}
    >
      <SurfaceAware collapsed={!showMoreFilters}>{renderMoreFilters}</SurfaceAware>
    </FilterSheet>
  );
}
