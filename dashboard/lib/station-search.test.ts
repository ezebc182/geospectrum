import { describe, expect, it } from 'vitest';

import {
  filterCatalog,
  groupByCity,
  nearbyReferenceCity,
  shouldQueryFdsn,
  type CatalogStation,
} from './station-search';

const CATALOG: CatalogStation[] = [
  {
    channel: 'CI.USC..BHZ',
    city_id: 'losangeles',
    network: 'CI',
    station: 'USC',
    is_live: false,
    is_primary: true,
  },
  {
    channel: 'IU.MAJO.00.BHZ',
    city_id: 'tokyo',
    network: 'IU',
    station: 'MAJO',
    is_live: true,
    is_primary: false,
  },
  {
    channel: 'JP.JYT..BHZ',
    city_id: 'tokyo',
    network: 'JP',
    station: 'JYT',
    is_live: false,
    is_primary: true,
  },
  {
    channel: 'C1.CO01..HHZ',
    city_id: 'santiago',
    network: 'C1',
    station: 'CO01',
    is_live: false,
    is_primary: true,
  },
];

describe('filterCatalog', () => {
  it('sin término devuelve el catálogo entero', () => {
    expect(filterCatalog(CATALOG, '')).toHaveLength(4);
    expect(filterCatalog(CATALOG, '   ')).toHaveLength(4);
  });

  it('filtra por código de estación', () => {
    const result = filterCatalog(CATALOG, 'usc');
    expect(result.map((s) => s.channel)).toEqual(['CI.USC..BHZ']);
  });

  it('filtra por código de red', () => {
    const result = filterCatalog(CATALOG, 'JP');
    expect(result.map((s) => s.station)).toEqual(['JYT']);
  });

  it('filtra por nombre de ciudad', () => {
    // Este es el caso que FDSN NO puede hacer (no indexa nombres de sitio) y
    // por eso el catálogo local es imprescindible, no un mero atajo.
    const result = filterCatalog(CATALOG, 'tokyo');
    expect(result.map((s) => s.station).sort()).toEqual(['JYT', 'MAJO']);
  });

  it('filtra por el SCNL completo', () => {
    const result = filterCatalog(CATALOG, 'C1.CO01');
    expect(result.map((s) => s.channel)).toEqual(['C1.CO01..HHZ']);
  });

  it('ignora mayúsculas y minúsculas', () => {
    expect(filterCatalog(CATALOG, 'MaJo')).toHaveLength(1);
    expect(filterCatalog(CATALOG, 'SANTIAGO')).toHaveLength(1);
  });

  it('recorta espacios alrededor del término', () => {
    expect(filterCatalog(CATALOG, '  usc  ')).toHaveLength(1);
  });

  it('sin coincidencias devuelve lista vacía', () => {
    expect(filterCatalog(CATALOG, 'zzzz')).toEqual([]);
  });

  // Beta testers: la mayoría no conoce códigos; busca por su ciudad o país,
  // escrito como lo escribe un humano (con tildes, espacios, en español).
  it('matchea el nombre visible con espacios, no solo el id', () => {
    expect(filterCatalog(CATALOG, 'los angeles').map((s) => s.station)).toEqual(['USC']);
  });

  it('ignora tildes en ambos sentidos', () => {
    expect(filterCatalog(CATALOG, 'Santiágo')).toHaveLength(1);
    expect(filterCatalog(CATALOG, 'Los Ángeles')).toHaveLength(1);
  });

  it('busca por país en inglés y en español', () => {
    expect(filterCatalog(CATALOG, 'chile').map((s) => s.station)).toEqual(['CO01']);
    expect(filterCatalog(CATALOG, 'japan')).toHaveLength(2);
    expect(filterCatalog(CATALOG, 'Japón')).toHaveLength(2);
    expect(filterCatalog(CATALOG, 'estados unidos').map((s) => s.station)).toEqual(['USC']);
    expect(filterCatalog(CATALOG, 'EEUU').map((s) => s.station)).toEqual(['USC']);
  });

  it('busca por el nombre de la ciudad en español', () => {
    expect(filterCatalog(CATALOG, 'tokio')).toHaveLength(2);
  });

  it('una ciudad fuera del catálogo devuelve las estaciones más cercanas, por distancia', () => {
    // Mendoza no tiene estación en el catálogo; Santiago está a ~360 km.
    expect(filterCatalog(CATALOG, 'mendoza').map((s) => s.station)).toEqual(['CO01']);
    // Osaka → Tokio (~400 km); Los Ángeles queda fuera del radio.
    expect(filterCatalog(CATALOG, 'osaka').map((s) => s.city_id)).toEqual(['tokyo', 'tokyo']);
  });

  it('sin ciudad del catálogo dentro del radio, devuelve la más cercana igual', () => {
    // Buenos Aires → Santiago ~1140 km: lejos, pero es lo más útil que hay.
    expect(filterCatalog(CATALOG, 'buenos aires').map((s) => s.station)).toEqual(['CO01']);
  });

  it('un país sin estaciones en el catálogo devuelve las más cercanas', () => {
    expect(filterCatalog(CATALOG, 'argentina').map((s) => s.station)).toEqual(['CO01']);
  });

  it('una coincidencia directa gana sobre la búsqueda por cercanía', () => {
    // "san" matchea "santiago" directo; no debe disparar la ciudad San Juan.
    expect(filterCatalog(CATALOG, 'santiago').map((s) => s.station)).toEqual(['CO01']);
  });
});

describe('ciudades del catálogo fuera de seismic-cities (mega wall)', () => {
  const entry = (channel: string, city_id: string): CatalogStation => ({
    channel,
    city_id,
    network: channel.split('.')[0],
    station: channel.split('.')[1],
    is_live: false,
    is_primary: true,
  });
  const MEGA: CatalogStation[] = [
    ...CATALOG,
    entry('WA.ZON..HHZ', 'sanjuan'),
    entry('C1.MG01..BHZ', 'ushuaia'),
    entry('HV.DEVL..HHZ', 'kilauea'),
  ];

  it('se encuentran por país y por nombre visible', () => {
    expect(filterCatalog(MEGA, 'argentina').map((s) => s.station).sort()).toEqual(['MG01', 'ZON']);
    expect(filterCatalog(MEGA, 'San Juan').map((s) => s.station)).toEqual(['ZON']);
  });

  it('se encuentran por región o tipo de lugar', () => {
    expect(filterCatalog(MEGA, 'hawái').map((s) => s.station)).toEqual(['DEVL']);
    expect(filterCatalog(MEGA, 'volcan').map((s) => s.station)).toEqual(['DEVL']);
  });

  it('participan de la cercanía: Mendoza ofrece San Juan primero', () => {
    expect(filterCatalog(MEGA, 'mendoza')[0].station).toBe('ZON');
  });
});

describe('nearbyReferenceCity', () => {
  it('devuelve la ciudad de referencia cuando el término no matchea el catálogo', () => {
    expect(nearbyReferenceCity(CATALOG, 'mendoza')?.name).toBe('Mendoza');
  });

  it('matchea por país o por cualquier parte del nombre, no solo el comienzo', () => {
    expect(nearbyReferenceCity(CATALOG, 'guatemala')?.name).toBe('Ciudad de Guatemala');
    // Por país gana la más poblada: es la que más gente busca.
    expect(nearbyReferenceCity(CATALOG, 'Argentina')?.name).toBe('Buenos Aires');
    expect(nearbyReferenceCity(CATALOG, 'honduras')?.name).toBe('Tegucigalpa');
    expect(nearbyReferenceCity(CATALOG, 'Panamá')?.name).toBe('Ciudad de Panamá');
  });

  it('es null cuando hay coincidencia directa, término corto o ciudad desconocida', () => {
    expect(nearbyReferenceCity(CATALOG, 'tokyo')).toBeNull();
    expect(nearbyReferenceCity(CATALOG, 'me')).toBeNull();
    expect(nearbyReferenceCity(CATALOG, 'zzzz')).toBeNull();
  });
});

describe('shouldQueryFdsn', () => {
  // Espeja is_searchable_code del backend (src/services/station_search.py).
  // Si divergen, el frontend dispara consultas que el backend rechaza con 422
  // o —peor— se calla búsquedas que sí habrían dado resultados.

  it('acepta códigos plausibles de 2 a 5 caracteres', () => {
    for (const term of ['ab', 'usc', 'MAJO', 'R195D', '113A']) {
      expect(shouldQueryFdsn(term), term).toBe(true);
    }
  });

  it('rechaza términos de menos de 2 o más de 5 caracteres', () => {
    for (const term of ['', 'a', 'nevado', 'santiago']) {
      expect(shouldQueryFdsn(term), term).toBe(false);
    }
  });

  it('rechaza términos con caracteres no alfanuméricos', () => {
    // Entran por longitud pero no son códigos: mandarlos sería gastar ~1,2 s
    // de red para nada. El backend los rechaza igual.
    for (const term of ['US.', 'a b', 'U-C', 'CI..', 'US*']) {
      expect(shouldQueryFdsn(term), term).toBe(false);
    }
  });

  it('ignora espacios alrededor', () => {
    expect(shouldQueryFdsn('  usc  ')).toBe(true);
  });
});

describe('groupByCity', () => {
  it('agrupa las estaciones por ciudad', () => {
    const groups = groupByCity(CATALOG);
    const tokyo = groups.find((g) => g.cityId === 'tokyo');

    expect(tokyo?.stations).toHaveLength(2);
  });

  it('pone la primaria primero dentro de cada ciudad', () => {
    // La primaria es la que el muro eligió como representante: es la que el
    // usuario espera ver arriba.
    const groups = groupByCity(CATALOG);
    const tokyo = groups.find((g) => g.cityId === 'tokyo');

    expect(tokyo?.stations[0].station).toBe('JYT');
    expect(tokyo?.stations[0].is_primary).toBe(true);
  });

  it('ordena las ciudades alfabéticamente', () => {
    const groups = groupByCity(CATALOG);
    expect(groups.map((g) => g.cityId)).toEqual(['losangeles', 'santiago', 'tokyo']);
  });

  it('con lista vacía devuelve lista vacía', () => {
    expect(groupByCity([])).toEqual([]);
  });
});
