'use client';

/**
 * Pestaña Muro de /spectrograms (F3): selector + chips de columna + muro.
 * `?wall=` gana sobre lo guardado (clave PROPIA de la página, la cartelera
 * conserva la suya) e id desconocido cae al Global.
 *
 * F4: al primer montaje con sesión migra las tarjetas viejas al muro
 * "Mis estaciones" (ver lib/cards-migration.ts). La marca se escribe SOLO
 * tras el 201; la clave de tarjetas nunca se toca.
 */

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useWallLabel } from '@/lib/wall-labels';
import useSWR from 'swr';
import { seismicAPI } from '@/lib/api';
import { ApiStatusError } from '@/lib/auth';
import {
  CARDS_MIGRATED_KEY,
  CARDS_STORAGE_KEY,
  MIGRATION_MAX_ATTEMPTS,
  migrationWallName,
  isDefaultSelection,
  parseStoredCities,
  planCardsMigration,
} from '@/lib/cards-migration';
import { MOBILE_MAX_LIVE_STRIPS } from '@/lib/live-strip-scheduler';
import {
  SPECTROGRAMS_WALL_STORAGE_KEY,
  WALL_PARAM,
  readWallSelection,
  resolveWall,
} from '@/lib/wall-selection';
import type { Wall } from '@/lib/types';
import { createWall, getWallTemplates, listWalls } from '@/lib/walls';
import { useMediaQuery } from '@/hooks/use-mobile';
import { CardsMigrationNotice, type CardsMigrationOutcome } from './CardsMigrationNotice';
import { ColumnChips } from './ColumnChips';
import { SpectronetWall } from './SpectronetWall';
import { WallPicker } from './WallPicker';

const STRIP_HEIGHT = 32;

export function WallView() {
  const t = useTranslations('charts.spectrogramsPage.wall');
  const wallLabel = useWallLabel();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // Mismas claves SWR que el Editor: comparten caché.
  const { data: walls, mutate: mutateWalls } = useSWR('walls-list', () => listWalls(), {
    revalidateOnFocus: false,
  });
  const { data: globalWall } = useSWR('walls-global', () => seismicAPI.getGlobalWall(), {
    revalidateOnFocus: false,
  });
  const { data: templates } = useSWR('walls-templates', () => getWallTemplates(), {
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

  const [migration, setMigration] = useState<CardsMigrationOutcome | null>(null);
  // Ref y no estado: sobrevive al efecto doble de StrictMode y a revalidaciones de SWR.
  const migrationStarted = useRef(false);
  useEffect(() => {
    // Sin sesión listWalls da null: no hay dónde crear el muro.
    if (!Array.isArray(walls) || migrationStarted.current) return;
    migrationStarted.current = true;
    let cards: string | null;
    try {
      if (window.localStorage.getItem(CARDS_MIGRATED_KEY) !== null) return;
      cards = window.localStorage.getItem(CARDS_STORAGE_KEY);
    } catch {
      return; // storage bloqueado: ni se lee ni se marca
    }
    const markMigrated = (wallId: string | null) =>
      window.localStorage.setItem(CARDS_MIGRATED_KEY, JSON.stringify({ wallId, at: new Date().toISOString() }));

    const cities = parseStoredCities(cards);
    if (cities.length === 0 || isDefaultSelection(cities)) {
      markMigrated(null);
      return;
    }
    void (async () => {
      try {
        let live: { city_id: string; channel: string }[] = await seismicAPI.getLiveChannels();
        // Ingesta caída: se usa la estación primaria de cada ciudad; esperar datos escondía las tarjetas sin aviso.
        if (live.length === 0) live = (await seismicAPI.getStationCatalog()).filter((s) => s.is_primary);
        // Catálogo vacío = respuesta rota: sin marca, para no dar por perdidas las tarjetas.
        if (live.length === 0) throw new Error('empty catalog');
        const plan = planCardsMigration(cities, new Map(live.map((c) => [c.city_id, c.channel])));
        if (plan.migrated.length === 0) {
          markMigrated(null);
          setMigration({ status: 'nothing', skipped: plan.skipped });
          return;
        }
        let createdWall: Wall | null = null;
        for (let attempt = 1; attempt <= MIGRATION_MAX_ATTEMPTS && !createdWall; attempt++) {
          try {
            createdWall = await createWall({ name: migrationWallName(t('migrationWallName'), attempt), layout: plan.layout });
            // null = la sesión venció en el medio: sin marca, se reintenta en el próximo ingreso.
            if (!createdWall) throw new Error('no session');
          } catch (err) {
            if (!(err instanceof ApiStatusError && err.status === 409)) throw err;
          }
        }
        if (!createdWall) throw new Error('name taken');
        markMigrated(createdWall.id);
        const newWall = createdWall;
        await mutateWalls((current) => [...(current ?? []), newWall], { revalidate: false });
        selectWall(newWall.id);
        setMigration({ status: 'done', wallName: newWall.name, migrated: plan.migrated.length, skipped: plan.skipped });
      } catch {
        setMigration({ status: 'error' });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- corre una vez cuando la sesión se confirma
  }, [walls]);

  const wall =
    stored === undefined
      ? undefined
      : resolveWall(readWallSelection(searchParams.toString(), stored), walls, globalWall, templates);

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
    (column, i) => (column.groups[0] ? wallLabel(column.groups[0].title) : t('column', { number: i + 1 }))
  );
  const column = Math.min(activeColumn, Math.max(0, labels.length - 1));

  return (
    <div className="min-w-0 space-y-3">
      <WallPicker
        walls={walls}
        templates={templates}
        selectedId={wall.id}
        selectedName={wall.name}
        globalName={globalWall?.name ?? 'Global'}
        onSelect={selectWall}
      />
      {migration && <CardsMigrationNotice outcome={migration} onDismiss={() => setMigration(null)} />}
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
