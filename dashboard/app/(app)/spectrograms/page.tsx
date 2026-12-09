/**
 * Espectrogramas sísmicos — buscador de ciudades + drag & drop, con toggle
 * Vivo/24h por tarjeta. "Vivo" (streaming SeedLink por WebSocket) solo está
 * disponible en las ciudades que src/services/seedlink_ingestor.py tiene
 * suscriptas (GET /spectrograms/live-channels); el resto muestra el
 * histórico estático de 24h (imagen FDSN vía matplotlib).
 *
 * Pestañas Muro/Editor/Tarjetas (F3; Tarjetas es transitoria hasta F4): la
 * pestaña activa vive en la URL (?tab=wall|editor|cards, default y valor
 * desconocido → wall) junto con ?wall=<id>, para que los deep-links
 * funcionen. Un tab inactivo NO se monta: el Muro escondido tendría tiras
 * vivas abriendo WebSockets. useSearchParams exige un límite de Suspense en Next 15 (mismo
 * patrón que globe/page.tsx).
 */

'use client';

import { Suspense, useState, useEffect, useMemo } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { SortableSpectrogramCard } from '@/components/SortableSpectrogramCard';
import { WallManager } from '@/components/WallManager';
import { WallView } from '@/components/WallView';
import {
  HIGH_RISK_SEISMIC_CITIES,
  type SeismicCity,
  createCustomLocation,
} from '@/lib/seismic-cities';
import { searchPlace, type GeocodingResult } from '@/lib/geocoding';
import { seismicAPI } from '@/lib/api';
import { useStationMetrics } from '@/lib/use-station-metrics';
import { Activity, Grid3x3, Plus, Search, X, MapPin, Loader2 } from 'lucide-react';

type ViewMode = 'grid' | 'list';
type GridSize = 1 | 2 | 3 | 4 | 6;
const GRID_SIZES: GridSize[] = [1, 2, 3, 4, 6];
const GRID_STORAGE_KEY = 'geospectrum:spectrogram-grid-cols';
type PageTab = 'wall' | 'editor' | 'cards';
const PAGE_TABS: PageTab[] = ['wall', 'editor', 'cards'];
const TAB_LABEL_KEYS = { wall: 'wall.tabWall', editor: 'wall.tabEditor', cards: 'wall.tabCards' } as const;

const STORAGE_KEY = 'spectrograms.selectedCities.v1';

function loadStoredCities(): SeismicCity[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** useSearchParams obliga a un límite de Suspense en Next 15 (patrón globe/page.tsx). */
export default function SpectrogramsLivePage() {
  return (
    <Suspense fallback={null}>
      <SpectrogramsLiveView />
    </Suspense>
  );
}

function SpectrogramsLiveView() {
  const t = useTranslations('charts.spectrogramsPage');
  const tSpectrogram = useTranslations('charts.spectrogram');
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const rawTab = searchParams.get('tab');
  const tab: PageTab = PAGE_TABS.find((candidate) => candidate === rawTab) ?? 'wall';

  function selectTab(next: PageTab) {
    // Se conservan los demás params (?wall=) al cambiar de pestaña.
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', next);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }
  const [selectedCities, setSelectedCities] = useState<SeismicCity[]>(
    HIGH_RISK_SEISMIC_CITIES.slice(0, 12)
  );
  const [hydrated, setHydrated] = useState(false);
  const [gridCols, setGridCols] = useState<GridSize>(3);
  // Columnas: la elección guardada; si no hay, 1 en un teléfono (< 640 px) y
  // 3 en pantallas más anchas. Por efecto, no en el useState: localStorage y
  // matchMedia en el render rompen la hidratación.
  useEffect(() => {
    const stored = Number(window.localStorage.getItem(GRID_STORAGE_KEY));
    if ((GRID_SIZES as number[]).includes(stored)) setGridCols(stored as GridSize);
    else if (window.matchMedia?.('(max-width: 639px)').matches) setGridCols(1);
  }, []);
  const chooseGridCols = (cols: GridSize) => {
    setGridCols(cols);
    window.localStorage.setItem(GRID_STORAGE_KEY, String(cols));
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [showCitySelector, setShowCitySelector] = useState(false);
  const [liveChannelsByCity, setLiveChannelsByCity] = useState<Record<string, string>>({});

  // Métricas de dominio (PR-W3): solo los canales de las tarjetas EN PANTALLA
  // — pedir las 27 ciudades del catálogo cuando el usuario tiene 12 tarjetas
  // sería tráfico por nada. El polling se apaga fuera del tab de tarjetas.
  const visibleLiveChannels = useMemo(
    () =>
      selectedCities
        .map((city) => liveChannelsByCity[city.id])
        .filter((channel): channel is string => Boolean(channel)),
    [selectedCities, liveChannelsByCity]
  );
  const metricsByChannel = useStationMetrics(visibleLiveChannels, tab === 'cards');

  const [placeQuery, setPlaceQuery] = useState('');
  const [placeResults, setPlaceResults] = useState<GeocodingResult[]>([]);
  const [placeSearching, setPlaceSearching] = useState(false);
  // Se guarda la CLAVE del error (no el texto) para que se re-traduzca si
  // el usuario cambia de idioma con el error visible (patrón del repo).
  const [customError, setCustomError] = useState<'alreadyAdded' | null>(null);

  // Qué ciudades tienen streaming en vivo disponible — determina en qué
  // tarjetas aparece el toggle Vivo/24h.
  useEffect(() => {
    seismicAPI
      .getLiveChannels()
      .then((channels) => {
        const map: Record<string, string> = {};
        for (const c of channels) map[c.city_id] = c.channel;
        setLiveChannelsByCity(map);
      })
      .catch(() => setLiveChannelsByCity({}));
  }, []);

  useEffect(() => {
    if (!placeQuery.trim() || placeQuery.trim().length < 3) {
      setPlaceResults([]);
      setPlaceSearching(false);
      return;
    }

    const controller = new AbortController();
    setPlaceSearching(true);
    const timer = setTimeout(() => {
      searchPlace(placeQuery, controller.signal)
        .then(setPlaceResults)
        .catch(() => setPlaceResults([]))
        .finally(() => setPlaceSearching(false));
    }, 400);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [placeQuery]);

  // Mismo criterio que WallBuilder: long-press táctil para no pelear con el scroll.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  useEffect(() => {
    const stored = loadStoredCities();
    if (stored && stored.length > 0) {
      setSelectedCities(stored);
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(selectedCities));
  }, [selectedCities, hydrated]);

  const availableCities = HIGH_RISK_SEISMIC_CITIES.filter(
    (city) => !selectedCities.find((c) => c.id === city.id)
  );

  const filteredCities = availableCities.filter(
    (city) =>
      city.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      city.country.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const addCity = (city: SeismicCity) => {
    setSelectedCities((prev) => [...prev, city]);
  };

  const removeCity = (cityId: string) => {
    setSelectedCities((prev) => prev.filter((c) => c.id !== cityId));
  };

  const addPlaceResult = (result: GeocodingResult) => {
    setCustomError(null);
    const parts = result.displayName.split(',').map((p) => p.trim());
    const shortName = parts[0];
    const countryName = parts[parts.length - 1];
    const location = createCustomLocation({
      name: shortName,
      country: countryName,
      lat: result.lat,
      lon: result.lon,
    });

    if (selectedCities.find((c) => c.id === location.id)) {
      setCustomError('alreadyAdded');
      return;
    }

    addCity(location);
    setPlaceQuery('');
    setPlaceResults([]);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    setSelectedCities((prev) => {
      const oldIndex = prev.findIndex((c) => c.id === active.id);
      const newIndex = prev.findIndex((c) => c.id === over.id);
      if (oldIndex === -1 || newIndex === -1) return prev;
      return arrayMove(prev, oldIndex, newIndex);
    });
  };

  const gridColsClass = {
    1: 'grid-cols-1',
    2: 'grid-cols-2',
    3: 'grid-cols-3',
    4: 'grid-cols-4',
    6: 'grid-cols-6',
  };

  const liveCount = selectedCities.filter((c) => liveChannelsByCity[c.id]).length;

  return (
    <div>
      {/* Header */}
      <div className="mb-6">
        {/* Debajo de sm: título arriba y controles en su propia fila, a todo
            el ancho (antes quedaban pegados al título y se perdían). */}
        <div className="mb-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="font-heading mb-2 flex items-center gap-3 text-2xl font-bold text-foreground sm:text-3xl">
              <Activity className="h-7 w-7 shrink-0 text-primary sm:h-8 sm:w-8" />
              {t('title')}
            </h1>
            {tab === 'cards' && (
              <p className="text-muted-foreground">
                {t('subtitle', { count: selectedCities.length, live: liveCount })}
              </p>
            )}
          </div>

          {tab === 'cards' && (
          <div data-testid="spectrogram-controls" className="flex items-stretch gap-3 max-sm:w-full">
            <label className="flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-3 max-sm:flex-1">
              <Grid3x3 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <select
                aria-label={t('columnsLabel')}
                value={gridCols}
                onChange={(e) => chooseGridCols(Number(e.target.value) as GridSize)}
                className="w-full cursor-pointer border-none bg-transparent text-base font-medium text-foreground outline-none sm:text-sm"
              >
                {GRID_SIZES.map((cols) => (
                  <option key={cols} value={cols}>
                    {t('columns', { count: cols })}
                  </option>
                ))}
              </select>
            </label>

            <button
              onClick={() => setShowCitySelector(!showCitySelector)}
              className="flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground transition-opacity hover:opacity-90 max-sm:flex-1"
            >
              <Plus className="h-4 w-4" />
              {t('addCity')}
            </button>
          </div>
          )}
        </div>

        {tab === 'cards' && (
        <>
        <div className="flex items-center justify-between bg-accent border border-border rounded-lg p-3 sm:p-4">
          <div className="flex flex-col gap-2 text-sm font-data sm:flex-row sm:items-center sm:gap-4">
            <div>
              <span className="text-accent-foreground font-semibold font-sans">{t('liveLegendLabel')}</span>
              <span className="text-muted-foreground ml-2">{t('liveLegendDescription')}</span>
            </div>
            <div className="hidden h-4 w-px bg-border sm:block"></div>
            <div>
              <span className="text-accent-foreground font-semibold font-sans">{t('historyLegendLabel')}</span>
              <span className="text-muted-foreground ml-2">{t('historyLegendDescription')}</span>
            </div>
          </div>
        </div>

        <p className="mb-3 text-xs text-muted-foreground">{tSpectrogram('notAllLive')}</p>
        </>
        )}
      </div>

      {/* Pestañas (F3): la activa vive en ?tab=; triggers ≥ 44 px. */}
      <div role="tablist" className="mb-6 flex gap-1 border-b border-border">
        {PAGE_TABS.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => selectTab(value)}
            className={`-mb-px min-h-11 border-b-2 px-4 text-sm font-medium transition-colors ${
              tab === value
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {t(TAB_LABEL_KEYS[value])}
          </button>
        ))}
      </div>

      {tab === 'wall' && <WallView />}
      {tab === 'editor' && <WallManager initialWallId={searchParams.get('wall') ?? undefined} />}

      {tab === 'cards' && (
        <>
      {/* Selector de Ciudades */}
      {showCitySelector && (
        <div className="mb-6 bg-card border border-border rounded-lg p-4">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
              <Plus className="h-5 w-5" />
              {t('addLocation')}
            </h3>
            <button
              onClick={() => setShowCitySelector(false)}
              aria-label={t('closeSelector')}
              className="p-1 hover:bg-accent rounded"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="mb-4 relative">
            <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              placeholder={t('searchPlacePlaceholder')}
              value={placeQuery}
              onChange={(e) => setPlaceQuery(e.target.value)}
              className="w-full pl-10 pr-10 py-2 border border-border rounded-lg bg-background text-foreground"
            />
            {placeSearching && (
              <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground animate-spin" />
            )}

            {placeResults.length > 0 && (
              <div className="absolute z-40 mt-1 w-full bg-popover border border-border rounded-lg shadow-lg overflow-hidden">
                {placeResults.map((result, idx) => (
                  <button
                    key={idx}
                    onClick={() => addPlaceResult(result)}
                    className="w-full text-left px-3 py-2 hover:bg-accent transition-colors text-sm border-b border-border last:border-0"
                  >
                    <div className="font-medium text-popover-foreground">
                      {result.displayName.split(',')[0]}
                    </div>
                    <div className="text-xs text-muted-foreground truncate">
                      {result.displayName}
                    </div>
                  </button>
                ))}
              </div>
            )}
            {customError && (
              <p className="text-xs text-destructive mt-2">{t(customError)}</p>
            )}
          </div>

          <div className="pt-2 border-t border-border mt-2">
            <div className="relative my-3">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <input
                type="text"
                placeholder={t('searchPresetPlaceholder')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-border rounded-lg bg-background text-foreground"
              />
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 max-h-60 overflow-y-auto">
              {filteredCities.map((city) => (
                <button
                  key={city.id}
                  onClick={() => {
                    addCity(city);
                    setSearchQuery('');
                  }}
                  className="flex items-center justify-between p-3 border border-border hover:border-primary rounded-lg transition-colors text-left"
                >
                  <div>
                    <div className="font-medium text-foreground text-sm flex items-center gap-1.5">
                      {city.name}
                      {liveChannelsByCity[city.id] && (
                        <span className="text-[9px] uppercase font-bold text-severity-low">
                          {t('livePill')}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">{city.country}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Grid de Espectrogramas (arrastrable para reordenar) */}
      {selectedCities.length > 0 ? (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={selectedCities.map((c) => c.id)} strategy={rectSortingStrategy}>
            <div className={`grid ${gridColsClass[gridCols]} gap-4`}>
              {selectedCities.map((city) => {
                const liveChannel = liveChannelsByCity[city.id];
                return (
                  <SortableSpectrogramCard
                    key={city.id}
                    city={city}
                    liveChannel={liveChannel}
                    metrics={liveChannel ? metricsByChannel[liveChannel] : undefined}
                    onRemove={removeCity}
                  />
                );
              })}
            </div>
          </SortableContext>
        </DndContext>
      ) : (
        <div className="flex flex-col items-center justify-center h-96 bg-card border border-dashed border-border rounded-lg">
          <Activity className="h-16 w-16 text-muted-foreground mb-4" />
          <h3 className="text-xl font-semibold text-foreground mb-2">{t('emptyTitle')}</h3>
          <p className="text-muted-foreground mb-4">{t('emptyHint')}</p>
          <button
            onClick={() => setShowCitySelector(true)}
            className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:opacity-90 transition-opacity font-semibold"
          >
            <Plus className="h-4 w-4" />
            {t('addCities')}
          </button>
        </div>
      )}
        </>
      )}
    </div>
  );
}
