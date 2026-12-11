'use client';

import { useEffect, useState } from 'react';
import type { WallResponse } from '@/lib/types';
import { formatWallMetricsLine, type StationMetrics } from '@/lib/station-metrics';
import { useLazyStrips } from '@/hooks/use-lazy-strips';
import { useWallLabel } from '@/lib/wall-labels';
import { useMediaQuery } from '@/hooks/use-mobile';
import { SPECTRONET_LABEL_WIDTH, SpectronetStrip } from './SpectronetStrip';

// Deben coincidir con `p-3` y `gap-3` del contenedor.
const WALL_PADDING = 12;
const COLUMN_GAP = 12;
/** Columna más angosta legible entre 640 y 1279 px; debajo, scroll X dentro del muro. */
const MIN_COLUMN_WIDTH = 240;
/** Desde acá todas las columnas entran sin scroll X (design: ≥ 1280). */
const FIT_ALL_QUERY = '(min-width: 1280px)';
// Mismo corte que `max-md:` del contenedor de ancho fijo.
const MOBILE_QUERY = '(max-width: 767px)';

/** Ancho de tira (sin etiqueta) para que `columns` columnas llenen el contenedor. */
export function computeStripWidth({
  containerWidth,
  columns,
  fitAll,
}: {
  containerWidth: number;
  columns: number;
  fitAll: boolean;
}): number {
  // Sin medir (primer render, jsdom): ancho mínimo razonable, se corrige al medir.
  if (containerWidth <= 0) return MIN_COLUMN_WIDTH - SPECTRONET_LABEL_WIDTH;
  const n = Math.max(1, columns);
  const perColumn = (containerWidth - 2 * WALL_PADDING - (n - 1) * COLUMN_GAP) / n;
  const column = fitAll || n === 1 ? perColumn : Math.max(perColumn, MIN_COLUMN_WIDTH);
  return Math.max(1, Math.floor(column - SPECTRONET_LABEL_WIDTH));
}

interface SpectronetWallProps {
  wall: WallResponse;
  /**
   * Ancho fijo de tira (cartelera, preview del armador). Sin valor = fluido:
   * se mide el contenedor con ResizeObserver y scrollea la página, no el muro.
   */
  stripWidth?: number;
  stripHeight: number;
  /** Métricas por canal (PR-W3); solo se muestran si el muro lo pide. */
  metrics?: Record<string, StationMetrics>;
  /** Inyectable para tests; en la app es el instante del render. */
  nowMs?: number;
  /** Tope de tiras vivas simultáneas (móvil); sin valor = solo perezoso, sin tope. */
  maxLiveStrips?: number;
  /** Índice de la única columna a renderizar (< 640 px); sin valor = todas. */
  activeColumn?: number;
}

/** Muro estilo SPECTRONET: columnas verticales, grupos por región, tiras sin gap. */
export function SpectronetWall({
  wall,
  stripWidth,
  stripHeight,
  metrics,
  nowMs,
  maxLiveStrips,
  activeColumn,
}: SpectronetWallProps) {
  // El flag lo persiste el armador (W2) y acá por fin hace algo.
  const wallLabel = useWallLabel();
  const showMetrics = wall.layout.showMetrics;
  const now = nowMs ?? Date.now();
  const fluid = stripWidth === undefined;
  // Columnas fuera de la activa NO se montan: sin WS ni fetch, no solo ocultas.
  const columns = wall.layout.columns
    .map((column, index) => ({ column, index }))
    .filter(({ index }) => activeColumn === undefined || index === activeColumn);
  const order = columns.flatMap(({ column }) =>
    column.groups.flatMap((g) => g.channels.map((ch) => ch.channel))
  );

  // Estado (callback ref), no ref.current: el observer y el ResizeObserver
  // tienen que re-crearse cuando el elemento aparece.
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const fitAll = useMediaQuery(FIT_ALL_QUERY);
  // Con ancho fijo en móvil el muro es su propio scroller (max-md:overflow-y-auto):
  // el observer tiene que mirar ese contenedor para que el margen anticipe.
  const root = !fluid && isMobile ? container : null;
  const { live, register } = useLazyStrips(order, maxLiveStrips, root);

  const [containerWidth, setContainerWidth] = useState(0);
  useEffect(() => {
    if (!fluid || !container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => setContainerWidth(entry.contentRect.width));
    ro.observe(container);
    return () => ro.disconnect();
  }, [fluid, container]);
  const width = stripWidth ?? computeStripWidth({ containerWidth, columns: columns.length, fitAll });

  return (
    <div
      ref={setContainer}
      data-testid="spectronet-wall"
      className={
        fluid
          ? // Scroll X solo dentro del muro (640–1279); el vertical es de la página.
            'flex gap-3 overflow-x-auto p-3'
          : // Mobile: columnas apiladas con scroll vertical; cinco columnas de 336 px no entran en 360.
            'flex h-full justify-center gap-3 overflow-hidden p-3 max-md:flex-col max-md:justify-start max-md:overflow-y-auto'
      }
    >
      {columns.map(({ column, index }) => (
        <div
          key={index}
          className={
            fluid
              ? 'flex shrink-0 flex-col gap-2'
              : 'flex flex-col gap-2 overflow-hidden max-md:shrink-0 max-md:overflow-visible'
          }
          style={fluid ? { width: width + SPECTRONET_LABEL_WIDTH } : undefined}
        >
          {column.groups.map((group) => (
            <div key={group.key ?? group.title}>
              <div className="border-b border-gray-700 bg-black px-1 py-0.5 text-[10px] font-bold uppercase tracking-widest text-white">
                {wallLabel(group.title)}
              </div>
              <div data-testid={`wall-group-${group.title}`} className="flex flex-col gap-0">
                {group.channels.map((ch) => {
                  const channelMetrics = metrics?.[ch.channel];
                  return (
                    <div key={ch.channel} ref={register(ch.channel)}>
                      <SpectronetStrip
                        channel={ch.channel}
                        label={ch.label}
                        width={width}
                        height={stripHeight}
                        live={live.has(ch.channel)}
                        metricsLine={
                          showMetrics && channelMetrics
                            ? formatWallMetricsLine(channelMetrics, now)
                            : null
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
