'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { SlidersHorizontal } from 'lucide-react';

import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { MAGNITUDE_CATEGORIES, cn, type MagnitudeCategory } from '@/lib/utils';

interface MapMagnitudeLegendProps {
  hiddenCategories: Set<MagnitudeCategory>;
  onToggle: (category: MagnitudeCategory) => void;
}

/**
 * Leyenda de magnitud del mapa (design D22). Cada categoría es un toggle que
 * oculta/muestra esos eventos. Desde md, la fila de siempre sobre el mapa;
 * debajo de md taparía un tercio del mapa, así que queda un chip en la esquina
 * que abre los mismos toggles en una hoja inferior. Se posiciona dentro del
 * contenedor `relative` del mapa.
 */
export function MapMagnitudeLegend({ hiddenCategories, onToggle }: MapMagnitudeLegendProps) {
  const t = useTranslations('map');
  const [open, setOpen] = useState(false);
  const hiddenCount = hiddenCategories.size;

  return (
    <>
      <div
        data-testid="magnitude-legend-inline"
        className="pointer-events-none absolute bottom-4 left-4 right-4 z-[1000] hidden justify-center sm:right-auto sm:justify-start md:flex"
      >
        <div className="pointer-events-auto rounded-lg border-2 border-gray-300 bg-white p-3 shadow-lg dark:border-gray-700 dark:bg-gray-900">
          <div className="flex flex-wrap gap-3 text-xs">
            {MAGNITUDE_CATEGORIES.map(({ id, label, color }) => {
              const isHidden = hiddenCategories.has(id);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onToggle(id)}
                  aria-pressed={!isHidden}
                  className={cn(
                    'flex items-center gap-2 rounded px-1 transition-opacity hover:bg-gray-100 pointer-coarse:min-h-11 dark:hover:bg-gray-800',
                    isHidden && 'opacity-40'
                  )}
                >
                  <div
                    className="h-4 w-4 rounded-full border-2 border-white"
                    style={{ backgroundColor: color }}
                  />
                  <span className={cn('text-gray-900 dark:text-white', isHidden && 'line-through')}>
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={t('magnitudeLegend')}
        className="absolute bottom-3 left-3 z-[1000] inline-flex min-h-11 items-center gap-2 rounded-full border-2 border-gray-300 bg-white px-3 text-sm font-medium text-gray-900 shadow-lg md:hidden dark:border-gray-700 dark:bg-gray-900 dark:text-white"
      >
        <span className="flex -space-x-1" aria-hidden="true">
          {MAGNITUDE_CATEGORIES.map(({ id, color }) => (
            <span
              key={id}
              className="h-3 w-3 rounded-full border border-white"
              style={{ backgroundColor: color }}
            />
          ))}
        </span>
        <span aria-hidden="true">{t('magnitudeLegend')}</span>
        {/* Categorías ocultas: con el chip cerrado, un filtro de leyenda
            activo no tiene que parecer falta de datos. */}
        {hiddenCount > 0 ? (
          <span
            className="rounded-full bg-primary px-1.5 font-data text-xs text-primary-foreground"
            aria-hidden="true"
          >
            {hiddenCount}
          </span>
        ) : (
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
        )}
      </button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" aria-describedby={undefined} className="gap-0 p-0">
          <SheetHeader className="pr-14">
            <SheetTitle>{t('magnitudeLegend')}</SheetTitle>
          </SheetHeader>
          <div className="flex flex-col gap-1 px-2 pb-2">
            {MAGNITUDE_CATEGORIES.map(({ id, label, color }) => {
              const isHidden = hiddenCategories.has(id);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onToggle(id)}
                  aria-pressed={!isHidden}
                  className={cn(
                    'flex min-h-12 w-full items-center gap-3 rounded-md px-3 text-base text-foreground hover:bg-accent',
                    isHidden && 'text-muted-foreground line-through'
                  )}
                >
                  <span
                    className={cn('h-5 w-5 shrink-0 rounded-full border-2 border-white', isHidden && 'opacity-40')}
                    style={{ backgroundColor: color }}
                    aria-hidden="true"
                  />
                  {label}
                </button>
              );
            })}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
