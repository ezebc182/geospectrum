'use client';

/** Slides profesionales de la cartelera: los mismos paneles de /analytics,
 * sin controles, alimentados por el área activa y por el muro elegido. */

import { useEffect, useMemo, useState } from 'react';
import useSWR from 'swr';

import { BValueChart } from '@/components/analytics/BValueChart';
import { DepthSectionChart } from '@/components/analytics/DepthSectionChart';
import { HypocenterMap } from '@/components/analytics/HypocenterMap';
import { RsamTrendChart } from '@/components/analytics/RsamTrendChart';
import { MAX_PICKED_CHANNELS } from '@/components/analytics/StationPicker';
import { TremorPanel } from '@/components/analytics/TremorPanel';
import { getBValue, getHypocenters } from '@/lib/analytics';
import { signalWindowFromHours } from '@/lib/rsam-trend';
import type { Area } from '@/lib/types';
import { useAreaRefresh } from '@/lib/use-area-refresh';

const CATALOG_DAYS = 30;
const SIGNAL_HOURS = 24;
// Una transmisión queda abierta horas: sin esto los gráficos se congelan.
const REFRESH_MS = 30 * 60_000;

const SLIDE_CLASS =
  'mx-auto grid w-full max-w-7xl flex-1 content-start gap-4 overflow-y-auto p-4 md:grid-cols-2';
const CARD_CLASS = 'min-w-0 rounded-lg border border-border bg-card p-4 text-card-foreground';

export function SeismicitySlide({ area }: { area?: Area }) {
  const bValue = useSWR(['/analytics/b-value', CATALOG_DAYS], () => getBValue(CATALOG_DAYS), {
    refreshInterval: REFRESH_MS,
  });
  const hypocenters = useSWR(
    ['/analytics/hypocenters', CATALOG_DAYS],
    () => getHypocenters(CATALOG_DAYS),
    { refreshInterval: REFRESH_MS }
  );
  useAreaRefresh(() => Promise.all([bValue.mutate(), hypocenters.mutate()]));

  return (
    <div data-testid="billboard-seismicity" className={SLIDE_CLASS}>
      <BValueChart
        className={CARD_CLASS}
        data={bValue.data}
        error={bValue.error}
        isLoading={bValue.isLoading}
      />
      <HypocenterMap
        className={CARD_CLASS}
        data={hypocenters.data}
        error={hypocenters.error}
        isLoading={hypocenters.isLoading}
        areaGeometry={area?.geometry}
        areaBbox={area?.bbox}
      />
      {hypocenters.data && (
        <DepthSectionChart
          className={`${CARD_CLASS} md:col-span-2`}
          eventos={hypocenters.data.eventos}
        />
      )}
    </div>
  );
}

/** Queda montado y oculto entre rotaciones: cada montaje son hasta 5 pedidos
 * a FDSN, que tardan segundos. */
export function SignalSlide({ channels, hidden }: { channels: string[]; hidden: boolean }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), REFRESH_MS);
    return () => clearInterval(id);
  }, []);
  const signalWindow = useMemo(() => signalWindowFromHours(SIGNAL_HOURS, nowMs), [nowMs]);
  // shortcut: solo los primeros canales del muro (el orden lo decide el usuario
  // en el editor); rotar por todos cuando FDSN deje de costar segundos por canal.
  const picked = channels.slice(0, MAX_PICKED_CHANNELS);

  return (
    <div data-testid="billboard-signal" className={hidden ? 'hidden' : SLIDE_CLASS}>
      <RsamTrendChart className={CARD_CLASS} channels={picked} window={signalWindow} />
      <TremorPanel className={CARD_CLASS} channel={picked[0] ?? null} window={signalWindow} />
    </div>
  );
}
