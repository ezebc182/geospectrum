'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';

import { LiveSpectrogramCanvas } from '@/components/LiveSpectrogramCanvas';
import { useLazyStrips } from '@/hooks/use-lazy-strips';
import type { WallLayout } from '@/lib/types';
import { useWallLabel } from '@/lib/wall-labels';

interface BroadcastWallStripsProps {
  layout: WallLayout;
  width: number;
  height: number;
}

/** Muro elegido dentro del panel del globo: una columna, con los grupos del
 * usuario y todos sus canales. Scrollea por dentro para no empujar las
 * analíticas fuera de la vista; solo las tiras visibles abren WebSocket. */
export function BroadcastWallStrips({ layout, width, height }: BroadcastWallStripsProps) {
  const t = useTranslations('globe.broadcast');
  const wallLabel = useWallLabel();
  const groups = layout.columns.flatMap((c) => c.groups).filter((g) => g.channels.length > 0);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const { live, register } = useLazyStrips(
    groups.flatMap((g) => g.channels.map((c) => c.channel)),
    undefined,
    container
  );

  if (groups.length === 0) {
    return <p className="text-xs text-muted-foreground">{t('wallSelector.empty')}</p>;
  }

  return (
    <div
      ref={setContainer}
      data-testid="spectro-strips"
      role="region"
      aria-label={t('spectrograms')}
      tabIndex={0}
      className="max-h-96 space-y-2 overflow-y-auto"
    >
      {groups.map((group, i) => (
        <div key={group.key ?? `${group.title}-${i}`}>
          <h3 className="mb-1 truncate text-[10px] font-semibold uppercase tracking-wider text-foreground">
            {wallLabel(group.title)}
          </h3>
          <div className="space-y-1">
            {group.channels.map((c) => (
              <div key={c.channel} ref={register(c.channel)} style={{ height }} className="overflow-hidden">
                {live.has(c.channel) ? (
                  <LiveSpectrogramCanvas
                    channel={c.channel}
                    label={c.label}
                    width={width}
                    height={height}
                    variant="strip"
                  />
                ) : (
                  <div className="h-full bg-black px-1 text-[10px] text-white">{c.label}</div>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
