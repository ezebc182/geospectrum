/**
 * Ciudad de un `city_id` del catálogo de estaciones, con nombre, país y
 * coordenadas.
 *
 * `seismic-cities` cubre las 30 ciudades de riesgo, pero el mega wall
 * (src/services/wall_service.py, Fase 4) sumó 19 lugares más —volcanes,
 * observatorios, Ushuaia— que no son "ciudades de riesgo" y no deben entrar
 * en esa lista porque la consumen otras pantallas. Viven acá aparte.
 *
 * Los nombres son los de CITY_DISPLAY_NAMES del backend. Las coordenadas son a
 * nivel de lugar (alcanzan para "cerca de" y para orientar), no del sensor.
 * `aliases` agrega cómo lo busca la gente: región, tipo de lugar, país en
 * español.
 */

import { getCityById } from './seismic-cities';

export interface CatalogCity {
  name: string;
  country: string;
  lat: number;
  lon: number;
  aliases?: string;
}

const MEGA_WALL_CITIES: Record<string, CatalogCity> = {
  sanjuan: { name: 'San Juan', country: 'Argentina', lat: -31.5375, lon: -68.5364 },
  ushuaia: { name: 'Ushuaia', country: 'Argentina', lat: -54.8019, lon: -68.303, aliases: 'Tierra del Fuego' },
  // El canal es IU.SDV (Santo Domingo, Venezuela): es la Mérida venezolana, no la mexicana.
  merida: { name: 'Mérida', country: 'Venezuela', lat: 8.5897, lon: -71.1561 },
  aguadilla: { name: 'Aguadilla', country: 'Puerto Rico', lat: 18.4274, lon: -67.1541, aliases: 'Caribe' },
  santarosalia: { name: 'Santa Rosalía', country: 'México', lat: 27.3389, lon: -112.2667, aliases: 'Mexico Baja California' },
  tuxtla: { name: 'Tuxtla Gutiérrez', country: 'México', lat: 16.7516, lon: -93.1029, aliases: 'Mexico Chiapas' },
  mountshasta: { name: 'Mount Shasta', country: 'USA', lat: 41.4092, lon: -122.1949, aliases: 'California volcán volcano' },
  longvalley: { name: 'Long Valley', country: 'USA', lat: 37.65, lon: -118.87, aliases: 'California caldera volcán volcano' },
  mountrainier: { name: 'Mount Rainier', country: 'USA', lat: 46.8523, lon: -121.7603, aliases: 'Washington volcán volcano' },
  sthelens: { name: 'St. Helens', country: 'USA', lat: 46.1912, lon: -122.1944, aliases: 'Saint Santa Helena Washington volcán volcano' },
  yellowstone: { name: 'Yellowstone', country: 'USA', lat: 44.428, lon: -110.5885, aliases: 'Wyoming caldera volcán volcano' },
  texas: { name: 'Texas', country: 'USA', lat: 31.9686, lon: -99.9018 },
  redoubt: { name: 'Volcán Redoubt', country: 'USA', lat: 60.4852, lon: -152.7438, aliases: 'Alaska volcano' },
  maunaloa: { name: 'Mauna Loa', country: 'USA', lat: 19.4721, lon: -155.5922, aliases: 'Hawaii Hawái volcán volcano' },
  kilauea: { name: 'Kilauea', country: 'USA', lat: 19.4069, lon: -155.2834, aliases: 'Hawaii Hawái volcán volcano' },
  sharjah: { name: 'Sharjah', country: 'United Arab Emirates', lat: 25.3463, lon: 55.4209, aliases: 'Emiratos Árabes Unidos EAU Sharjá' },
  magadan: { name: 'Magadán', country: 'Russia', lat: 59.5638, lon: 150.8035, aliases: 'Rusia Siberia' },
  davao: { name: 'Davao', country: 'Philippines', lat: 7.1907, lon: 125.4553, aliases: 'Filipinas Mindanao' },
  santaelena: { name: 'Santa Elena', country: 'Saint Helena', lat: -15.965, lon: -5.7089, aliases: 'isla Atlántico' },
};

export function getCatalogCity(cityId: string): CatalogCity | undefined {
  return getCityById(cityId) ?? MEGA_WALL_CITIES[cityId];
}
