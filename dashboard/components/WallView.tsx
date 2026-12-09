'use client';

/**
 * Pestaña Muro de /spectrograms (F3): selector + chips de columna + muro.
 * `?wall=` gana sobre lo guardado (clave PROPIA de la página, la cartelera
 * conserva la suya) e id desconocido cae al Global.
 */

import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import useSWR from 'swr';
import { seismicAPI } from '@/lib/api';
import { MOBILE_MAX_LIVE_STRIPS } from '@/lib/live-strip-scheduler';
import {
  SPECTROGRAMS_WALL_STORAGE_KEY,
  WALL_PARAM,
  readWallSelection,
  resolveWall,
} from '@/lib/wall-selection';
import { listWalls } from '@/lib/walls';
import { useMediaQuery } from '@/hooks/use-mobile';
import { ColumnChips } from './ColumnChips';
import { SpectronetWall } from './SpectronetWall';
import { WallPicker } from './WallPicker';

const STRIP_HEIGHT = 32;

export function WallView() {
  const t = useTranslations('charts.spectrogramsPage.wall');
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // Mismas claves SWR que el Editor: comparten caché.
  const { data: walls } = useSWR('walls-list', () => listWalls(), { revalidateOnFocus: false });
  const { data: globalWall } = useSWR('walls-global', () => seismicAPI.getGlobalWall(), {
    revalidateOnFocus: false,
  });

  // undefined = todavía sin leer. Por efecto: localStorage en el render rompe la hidratación.
  const [stored, setStored] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let value: string | null = null;
    try {
      value = window.localStorage.getItem(SPECTROGRAMS_WALL_STORAGE_KEY);
    } catch {
      // storage bloqueado: queda el default
    }
    setStored(value);
  }, []);

  const narrow = useMediaQuery('(max-width: 639px)');
  const isMobile = useMediaQuery('(max-width: 767px)');
  const [activeColumn, setActiveColumn] = useState(0);

  const wall =
    stored === undefined
      ? undefined
      : resolveWall(readWallSelection(searchParams.toString(), stored), walls, globalWall);

  function selectWall(id: string) {
    try {
      window.localStorage.setItem(SPECTROGRAMS_WALL_STORAGE_KEY, id);
    } catch {
      // storage bloqueado: la elección vive solo en la URL
    }
    setStored(id);
    setActiveColumn(0);
    const params = new URLSearchParams(searchParams.toString());
    params.set(WALL_PARAM, id);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  if (!wall) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {t('loadingWall')}
      </p>
    );
  }

  const labels = wall.layout.columns.map(
    (column, i) => column.groups[0]?.title ?? t('column', { number: i + 1 })
  );
  const column = Math.min(activeColumn, Math.max(0, labels.length - 1));

  return (
    <div className="min-w-0 space-y-3">
      <WallPicker
        walls={walls}
        selectedId={wall.id}
        selectedName={wall.name}
        globalName={globalWall?.name ?? 'Global'}
        onSelect={selectWall}
      />
      {narrow && labels.length > 1 && (
        <ColumnChips labels={labels} active={column} onSelect={setActiveColumn} />
      )}
      <div className="rounded-md border border-border bg-black">
        <SpectronetWall
          wall={wall}
          stripHeight={STRIP_HEIGHT}
          maxLiveStrips={isMobile ? MOBILE_MAX_LIVE_STRIPS : undefined}
          activeColumn={narrow ? column : undefined}
        />
      </div>
    </div>
  );
}
