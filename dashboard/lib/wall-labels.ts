import { useTranslations } from 'next-intl';
import type es from '@/messages/es.json';

type RegionKey = keyof typeof es.charts.spectrogramsPage.regions;

/** Mismo slug que `_slug` de src/services/wall_service.py: "CENTROAMÉRICA Y CARIBE" -> "centroamerica-y-caribe". */
export function wallTextKey(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Traduce los títulos de región y nombres de plantilla que el backend sirve en
 * español (wall_service.py). Solo al mostrar: el dato guardado no cambia, y un
 * texto libre del usuario que no matchea una clave conocida se muestra tal cual.
 */
export function useWallLabel(): (text: string) => string {
  const t = useTranslations('charts.spectrogramsPage.regions');
  return (text) => {
    const key = wallTextKey(text) as RegionKey; // t.has valida la clave en runtime
    return key && t.has(key) ? t(key) : text;
  };
}
