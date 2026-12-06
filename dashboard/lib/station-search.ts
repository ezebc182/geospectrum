/**
 * Búsqueda de estaciones: filtrado del catálogo local y decisión de cuándo
 * consultar FDSN.
 *
 * El buscador es híbrido y a propósito no tiene selector de modo:
 *
 * - El CATÁLOGO (75 candidatas de las 27 ciudades del muro) se filtra en el
 *   cliente. Es instantáneo y —esto es lo importante— permite buscar por
 *   NOMBRE DE CIUDAD ("tokyo", "santiago"), que es justo lo que FDSN no
 *   puede hacer.
 * - FDSN llega a cualquier estación del mundo, pero SÓLO por código de
 *   estación. Verificado contra IRIS el 2026-08-23: `*USC*` devuelve 3
 *   estaciones, `NEV*` devuelve 204. El nombre del sitio viaja en la
 *   respuesta pero no es filtrable.
 *
 * Por eso las dos fuentes se muestran juntas: cada una cubre el agujero de la
 * otra.
 */

import { MAJOR_CITIES, type MajorCity } from './major-cities';
import { getCatalogCity } from './catalog-cities';
import { haversineKm } from './station-distance';

/** Entrada de `GET /spectrograms/station-catalog`. */
export interface CatalogStation {
  channel: string;
  city_id: string;
  network: string;
  station: string;
  is_live: boolean;
  is_primary: boolean;
}

/** Entrada de `GET /stations/search` (FDSN). */
export interface FdsnStation {
  channel: string;
  network: string;
  station: string;
  site_name: string | null;
  latitude: number | null;
  longitude: number | null;
  source_server: string | null;
}

export interface CityGroup {
  cityId: string;
  stations: CatalogStation[];
}

/**
 * Espeja `is_searchable_code` de `src/services/station_search.py`.
 *
 * Se duplica la regla en vez de preguntarle al backend porque la respuesta
 * tiene que ser inmediata en cada tecla: una ida y vuelta para saber si vale
 * la pena hacer una ida y vuelta no tiene sentido. Si la regla cambia allá,
 * hay que cambiarla acá — los tests de ambos lados usan los mismos casos.
 */
export function shouldQueryFdsn(term: string): boolean {
  const cleaned = term.trim();
  if (cleaned.length < 2 || cleaned.length > 5) return false;
  return /^[a-zA-Z0-9]+$/.test(cleaned);
}

/**
 * Minúsculas, sin tildes y sin espacios ni signos: "Los Ángeles" y
 * "losangeles" tienen que dar lo mismo, porque el id del catálogo viene pegado
 * y el usuario escribe como habla. El punto se conserva para el SCNL.
 */
function normalize(text: string): string {
  return text
    // NFD separa la tilde de la letra y el filtro de abajo la descarta.
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9.]/g, '');
}

/**
 * Nombres en español de lo que `seismic-cities` guarda en inglés. Solo los que
 * cambian: "Chile" o "Lima" ya matchean solos.
 */
const SPANISH_ALIASES: Record<string, string> = {
  Japan: 'Japón',
  USA: 'Estados Unidos EEUU EE.UU',
  Peru: 'Perú',
  Mexico: 'México',
  Canada: 'Canadá',
  Iran: 'Irán',
  Turkey: 'Turquía',
  Haiti: 'Haití',
  Philippines: 'Filipinas',
  'New Zealand': 'Nueva Zelanda',
  Taiwan: 'Taiwán',
  Tokyo: 'Tokio',
  Jakarta: 'Yakarta',
  Taipei: 'Taipéi',
  'Mexico City': 'Ciudad de México CDMX',
  Tehran: 'Teherán',
  Istanbul: 'Estambul',
  Kathmandu: 'Katmandú',
  'Port-au-Prince': 'Puerto Príncipe',
};

/** Texto buscable por ciudad del catálogo: id, nombre, país y sus alias. */
function cityHaystack(cityId: string): string {
  const city = getCatalogCity(cityId);
  if (!city) return cityId;
  return [cityId, city.name, city.country, city.aliases, SPANISH_ALIASES[city.name], SPANISH_ALIASES[city.country]]
    .filter(Boolean)
    .join(' ');
}

/**
 * Radio en el que una ciudad del catálogo cuenta como "cerca" de la que buscó
 * el usuario. 1000 km cubre Mendoza→Santiago o Osaka→Tokio sin arrastrar otro
 * continente.
 */
const NEARBY_RADIUS_KM = 1000;

/** Término mínimo para buscar por cercanía: "me" no es una ciudad todavía. */
const NEARBY_MIN_LENGTH = 3;

function directMatches(catalog: CatalogStation[], needle: string): CatalogStation[] {
  // Se normaliza cada término por separado: "japon tokyo" no debería existir,
  // pero "los angeles" sí, y sin espacios matchea el id pegado.
  return catalog.filter((s) =>
    normalize(`${s.channel} ${s.network} ${s.station} ${cityHaystack(s.city_id)}`).includes(needle),
  );
}

/**
 * Ciudad de `MAJOR_CITIES` que el usuario parece estar buscando cuando el
 * término no coincide con nada del catálogo. Matchea nombre o país en
 * cualquier posición ("guatemala" → "Ciudad de Guatemala"); con varias
 * candidatas ("argentina", "san") gana la más poblada: es la que más gente busca.
 *
 * La UI la usa para decir "estaciones cerca de X" en vez de mostrar
 * resultados que no contienen lo que el usuario tipeó sin explicar por qué.
 */
export function nearbyReferenceCity(catalog: CatalogStation[], term: string): MajorCity | null {
  const needle = normalize(term);
  if (needle.length < NEARBY_MIN_LENGTH || directMatches(catalog, needle).length > 0) return null;
  const candidates = MAJOR_CITIES.filter((c) => normalize(`${c.name} ${c.country}`).includes(needle));
  if (candidates.length === 0) return null;
  return candidates.reduce((a, b) => (b.population > a.population ? b : a));
}

/**
 * Filtra el catálogo por código de red, de estación, SCNL, ciudad o país (en
 * inglés o español, con o sin tildes).
 *
 * Si nada coincide y el término es una ciudad conocida que no está en el
 * catálogo ("mendoza"), devuelve las estaciones de las ciudades del catálogo
 * a menos de NEARBY_RADIUS_KM, de la más cercana a la más lejana; si ninguna
 * entra en el radio, las de la más cercana. Es todo local: sin geocoding.
 *
 * Un término vacío devuelve todo: el estado inicial del buscador muestra el
 * catálogo entero, no una pantalla en blanco.
 */
export function filterCatalog(catalog: CatalogStation[], term: string): CatalogStation[] {
  const needle = normalize(term);
  if (!needle) return catalog;

  const direct = directMatches(catalog, needle);
  if (direct.length > 0) return direct;

  const reference = nearbyReferenceCity(catalog, term);
  if (!reference) return [];

  const withDistance = catalog.flatMap((station) => {
    const city = getCatalogCity(station.city_id);
    if (!city) return [];
    return [{ station, km: haversineKm(reference.lat, reference.lon, city.lat, city.lon) }];
  });
  if (withDistance.length === 0) return [];

  withDistance.sort((a, b) => a.km - b.km);
  const nearestKm = withDistance[0].km;
  const limit = Math.max(NEARBY_RADIUS_KM, nearestKm);
  return withDistance.filter((d) => d.km <= limit).map((d) => d.station);
}

/**
 * Agrupa por ciudad, con la primaria arriba de cada grupo y las ciudades en
 * orden alfabético.
 *
 * La primaria es la que el muro eligió como representante de esa ciudad, así
 * que es la que el usuario espera encontrar primero.
 */
export function groupByCity(stations: CatalogStation[]): CityGroup[] {
  const byCity = new Map<string, CatalogStation[]>();

  for (const station of stations) {
    const bucket = byCity.get(station.city_id);
    if (bucket) {
      bucket.push(station);
    } else {
      byCity.set(station.city_id, [station]);
    }
  }

  return Array.from(byCity.entries())
    .map(([cityId, group]) => ({
      cityId,
      stations: [...group].sort((a, b) => {
        if (a.is_primary !== b.is_primary) return a.is_primary ? -1 : 1;
        return a.station.localeCompare(b.station);
      }),
    }))
    .sort((a, b) => a.cityId.localeCompare(b.cityId));
}
