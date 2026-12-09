'use client';

import type { WallResponse } from '@/lib/types';
import { formatWallMetricsLine, type StationMetrics } from '@/lib/station-metrics';
import { useLazyStrips } from '@/hooks/use-lazy-strips';
import { SpectronetStrip } from './SpectronetStrip';

interface SpectronetWallProps {
  wall: WallResponse;
  stripWidth: number;
  stripHeight: number;
  /** Métricas por canal (PR-W3); solo se muestran si el muro lo pide. */
  metrics?: Record<string, StationMetrics>;
  /** Inyectable para tests; en la app es el instante del render. */
  nowMs?: number;
  /** Tope de tiras vivas simultáneas (móvil); sin valor = solo perezoso, sin tope. */
  maxLiveStrips?: number;
}

/** Muro estilo SPECTRONET: columnas verticales, grupos por región, tiras sin gap. */
export function SpectronetWall({
  wall,
  stripWidth,
  stripHeight,
  metrics,
  nowMs,
  maxLiveStrips,
}: SpectronetWallProps) {
  // El flag lo persiste el armador (W2) y acá por fin hace algo.
  const showMetrics = wall.layout.showMetrics;
  const now = nowMs ?? Date.now();
  const order = wall.layout.columns.flatMap((col) =>
    col.groups.flatMap((g) => g.channels.map((ch) => ch.channel))
  );
  const { live, register } = useLazyStrips(order, maxLiveStrips);

  return (
    // Mobile: columnas apiladas con scroll vertical; cinco columnas de 336 px no entran en 360.
    <div className="flex h-full justify-center gap-3 overflow-hidden p-3 max-md:flex-col max-md:justify-start max-md:overflow-y-auto">
      {wall.layout.columns.map((column, ci) => (
        <div key={ci} className="flex flex-col gap-2 overflow-hidden max-md:shrink-0 max-md:overflow-visible">
          {column.groups.map((group) => (
            <div key={group.key ?? group.title}>
              <div className="border-b border-gray-700 bg-black px-1 py-0.5 text-[10px] font-bold uppercase tracking-widest text-white">
                {group.title}
              </div>
              <div data-testid={`wall-group-${group.title}`} className="flex flex-col gap-0">
                {group.channels.map((ch) => {
                  const channelMetrics = metrics?.[ch.channel];
                  return (
                    <div key={ch.channel} ref={register(ch.channel)}>
                      <SpectronetStrip
                        channel={ch.channel}
                        label={ch.label}
                        width={stripWidth}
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
