"""
Servicio para obtener datos de ondas sísmicas desde FDSN y generar espectrogramas
Usa ObsPy para procesar datos reales de estaciones sísmicas
"""

import io
import base64
import asyncio
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Optional, Dict, List
import logging

from obspy.clients.fdsn import Client
from obspy import UTCDateTime
import matplotlib

matplotlib.use("Agg")  # Backend sin GUI
import matplotlib.pyplot as plt
from src.services.swarm_spectra import MAX_POWER_DB, MIN_POWER_DB, swarm_spectrogram_db

logger = logging.getLogger(__name__)

# Thread pool para operaciones bloqueantes de ObsPy
_executor = ThreadPoolExecutor(max_workers=4)

# Mapeo de códigos de red por país/región
NETWORK_CODES = {
    "US": "US",  # United States National Network
    "CI": "CI",  # California Integrated Seismic Network
    "NC": "NC",  # Northern California Seismic Network
    "UW": "UW",  # Pacific Northwest Seismic Network
    "AK": "AK",  # Alaska Seismic Network
    "JP": "JP",  # Japanese National Network
    "CL": "C",  # Chile National Network
    "PE": "PE",  # Peru National Network
    "NZ": "NZ",  # GeoNet New Zealand
    "TW": "TW",  # Taiwan Seismic Network
    "TU": "TU",  # Turkish National Network
    "IR": "IR",  # Iranian Seismic Network
}

# Canales SEED completos (con location code) para las ciudades que además
# tienen streaming en vivo vía SeedLink (ver src/services/seedlink_ingestor.py,
# DEFAULT_CHANNELS). El location code no se puede derivar de antemano —
# ObsPy lo resuelve recién con el primer paquete real — así que estos valores
# están verificados contra la red real. city_id debe coincidir con
# dashboard/lib/seismic-cities.ts.
#
# Cómo se armó esta lista (2026-08-03, ampliación de 3 a 26 ciudades)
# -------------------------------------------------------------------
# NO se escribió a mano. El precedente de KNOWN_STATIONS abajo muestra por qué:
# las estaciones originales (JP.TNPH, C.GO01, PE.LIMA…) devolvían HTTP 204
# porque alguien las dedujo del código de país en vez de consultarlas.
#
# El procedimiento fue, para cada ciudad de seismic-cities.ts:
#   1. `Client("rtserve.earthscope.org").get_info(level="station")` → las 4326
#      estaciones que el servidor SeedLink de EarthScope transmite en vivo.
#   2. FDSN `get_stations(maxradius=3°, channel="BHZ,HHZ")` → las estaciones de
#      banda ancha cercanas, con sus coordenadas reales.
#   3. Intersección de las dos, ordenada por distancia a la ciudad.
#   4. `get_waveforms()` sobre la más cercana: si devuelve muestras, el canal
#      sirve, y el location code sale de `trace.stats.location`.
#
# El paso 4 no es opcional: 4 estaciones que figuraban en el catálogo del
# servidor NO transmitían (CM.RUS, UW.SEA, KO.BALB, NU.MASN). Estar listado y
# estar emitiendo son cosas distintas.
#
# Los tres formatos de location code que aparecen abajo —"00", "10" y vacío—
# son reales y salieron del paso 4. Adivinarlos es justamente lo que rompe.
#
# Ausencias conocidas (re-verificadas 2026-08-20):
#   - manila y jakarta: sin estación en vivo a menos de 333 km.
#   - tehran: IRIS no devuelve inventario para esa zona (FDSN 204).
#   - istanbul: la más cercana que transmite (HT.ALN, Alexandroupoli) está a
#     247 km. Sirve para sismicidad regional, no para eventos locales de la
#     falla Norte de Anatolia.
# Candidatas por ciudad, en orden de preferencia (primaria primero). Las
# estaciones se caen de a una y perseguir a la "viva de hoy" editando el
# catálogo es un juego perdido: el failover lo resuelve resolve_live_catalog
# contra las columnas frescas de TimescaleDB. Toda candidata nueva se agrega
# VERIFICADA contra rtserve (INFO + get_waveforms), nunca desde el mapa FDSN.
# Respaldos verificados el 2026-08-20 contra rtserve (get_waveforms con
# muestras y lag < 90s). Primarias promovidas solo con mejora dramática:
# valparaiso (VA01 a 4 km vs 50), portauprince (PAPH1 a 3,7 km vs 116),
# istanbul (ALN a 247 km vs 388), managua (NANN a 26 km vs 72) y santiago
# (MT18 llevaba >12h muda; queda última como candidata histórica).
# Recambio 2027-01-01: 12 candidatas ya no figuraban en
# https://rtserve.earthscope.org/streams y ZC.JIDR casi no emitía. Se
# reemplazaron por la más cercana con atraso < 1 min; los muros guardados los
# migra deploy/sql/migrations/023. Cobertura REGIONAL, no local: sanjuan
# (Chile, 219 km), merida (Colombia, ~240 km), santarosalia (Hermosillo, 227).
LIVE_CANDIDATES_BY_CITY: Dict[str, List[str]] = {
    # Asia-Pacífico
    "tokyo": ["JP.JYT..BHZ", "IU.MAJO.00.BHZ", "JP.JSG..BHZ"],
    "osaka": ["JP.JWT..BHZ", "JP.JGF..BHZ", "JP.JMN..BHZ"],
    "taipei": ["IU.TATO.00.BHZ", "TW.YHNB..BHZ", "TW.NACB..BHZ"],
    "guam": ["IU.GUMO.00.BHZ", "MI.FLX..BHZ"],
    "kathmandu": ["NK.KKN..BHZ", "IO.EVN..BHZ"],
    # Sudamérica
    "lima": ["II.NNA.00.BHZ"],
    "arequipa": ["C1.AP01..BHZ"],
    "santiago": ["C1.MT05..BHZ", "C1.MT14..BHZ", "C1.MT16..BHZ", "C1.MT18..BHZ"],
    "valparaiso": ["C1.VA01..BHZ", "C.ROC1..BHZ", "C1.VA06..BHZ"],
    "antofagasta": ["C.GO02..BHZ", "C1.AF02..BHZ", "C1.AF01..BHZ"],
    "quito": ["EC.PULU..HHZ", "EC.ANTS..HHZ", "EC.SLOR..HHZ"],
    # CM.RUS revivió: en julio no transmitía (por eso Bogotá no estaba) y el
    # 20/8 verificó con lag 25s. La cobertura es regional (170 km).
    "bogota": ["CM.RUS.00.HHZ", "CM.HEL.00.HHZ"],
    # Centroamérica y Caribe
    "mexicocity": ["G.UNM.00.BHZ", "MX.MOIG..BHZ", "MX.TLIG..BHZ"],
    "sanjose": ["G.HDC.00.BHZ", "TC.TCS1..HHZ", "TC.TEXA..HHZ"],
    "managua": ["NU.MASN.00.EHZ", "NU.HERN.00.EHZ", "OV.VRBA..HHZ"],
    "portauprince": ["LO.LONE3.00.EHZ", "CU.SDDR.00.BHZ", "LO.LOBH.00.EHZ"],
    # Norteamérica
    "losangeles": ["CI.USC..BHZ", "CI.PASC.00.BHZ", "CI.DJJ..BHZ"],
    # Barrett (46 km de San Diego): la red AZ entera no existe en
    # rtserve.earthscope.org — AZ.SIO5 nunca transmitió ni una columna.
    # Verificado 2026-08-19 con INFO + get_waveforms contra el servidor real.
    # BAR es intermitente (viva el 19/8, muda el 20/8): por eso los respaldos.
    "sandiego": ["CI.BAR..BHZ", "CI.PLM..BHZ", "CI.MUR..BHZ"],
    "sanfrancisco": ["BK.MCCM.00.BHZ", "BK.SAO.00.BHZ", "BK.CMB.00.BHZ"],
    "portland": ["UO.PF27..HHZ", "UO.COOPR..HHZ", "UO.GRESH..HHZ"],
    "seattle": ["UW.LON..HHZ", "UW.SP2..HHZ", "UW.MORSE..HHZ"],
    "vancouver": ["CN.QEPB..HHZ", "CN.BOIB..HHZ", "CN.GOBB..HHZ"],
    "anchorage": ["AK.RC01..BHZ", "AK.FIRE..BHZ", "AT.PMR..BHZ"],
    # Europa / Mediterráneo
    "istanbul": ["HT.ALN..HHZ", "KO.MDUB..HHZ", "HL.RDO..HHZ"],
    # Oceanía
    "wellington": ["IU.SNZO.00.BHZ", "NZ.BFZ.10.HHZ", "NZ.KHZ.10.HHZ"],
    "auckland": ["NZ.HIZ.10.HHZ", "NZ.OUZ.10.HHZ", "NZ.URZ.10.HHZ"],
    "christchurch": ["NZ.KHZ.10.HHZ", "NZ.RPZ.10.HHZ", "NZ.ODZ.10.HHZ"],
    # ------------------------------------------------------------------
    # Mega wall — subconjunto de PRUEBA DE HUMO (tareas 4.1/4.2, 2026-09-01).
    # Una sola candidata por zona A PROPÓSITO: esta fase mide la carga
    # agregada sobre el cliente SeedLink único de rtserve, no la resiliencia
    # por zona — los respaldos se cargan en la Fase 6 con el catálogo
    # completo. SEED IDs medidos contra INFO STREAMS el 2026-09-01 18:11 UTC
    # (sanity check del parser 5/5): todas vivas con atraso < 4 min.
    # Bajas respecto de la Fase 1 (el catálogo rota en minutos):
    #   - Canarias: IU.MACI desapareció del catálogo (era única candidata).
    #   - Puerto Rico: PR.CG01 desapareció; la reemplaza PR.AGPR (Aguadilla).
    #   - Pakistán: II.NIL solo tiene vivo el LHZ de 1 Hz — afuera por la
    #     misma regla de sample rate del catálogo GEOFON (muere en 0,5 Hz).
    "sanjuan": ["C1.CO03..BHZ"],
    "ushuaia": ["C1.MG01..BHZ"],
    "merida": ["CM.OCA.00.HHZ"],
    "aguadilla": ["PR.AGPR.00.HHZ", "PR.PRSN.00.HHZ"],
    "santarosalia": ["MX.HSIG..BHZ"],
    "tuxtla": ["MX.CCIG..BHZ"],
    "mountshasta": ["PB.B039..EHZ"],
    "longvalley": ["CI.MLAC..HHZ"],
    "mountrainier": ["UW.STAR.01.EHZ"],
    "sthelens": ["PB.B201..EHZ"],
    "yellowstone": ["US.LKWY.00.HHZ"],
    "texas": ["TX.PH02.00.HNZ"],
    "redoubt": ["AV.RDJH..BHZ"],
    "maunaloa": ["PT.KHU..HNZ"],
    "kilauea": ["HV.DEVL..HHZ"],
    "santaelena": ["II.SHEL.10.BHZ"],
    "sharjah": ["II.UOSS.10.BHZ"],
    "magadan": ["IU.MA2.10.BHZ"],
    "davao": ["IU.DAV.00.BHZ"],
}

# Catálogo del SEGUNDO servidor SeedLink: geofon.gfz-potsdam.de (GFZ Potsdam).
#
# Vive en un dict aparte y no como un campo extra del de arriba porque el
# servidor NO es un atributo de la estación: es un atributo del PROCESO que la
# consume. Cada ingestor de Railway arranca con su propio catálogo desde su
# propio __main__ (seedlink_ingestor.py lee el de arriba,
# seedlink_ingestor_geofon.py lee este) y ningún consumidor existente
# (resolve_live_catalog, station_catalog, channels_from_catalog,
# WallManager.build_global_wall) tiene que enterarse de que hay dos servidores:
# todos reciben el dict por parámetro, no lo leen como global.
#
# Los dos catálogos son DISJUNTOS: se verificó que ninguna de estas estaciones
# aparece en rtserve.earthscope.org, y que II.UOSS (Emiratos), que sí está en
# rtserve, está ausente de GEOFON. No hay solapamiento que dedupear.
#
# Respaldos: acá las candidatas de una zona son OTROS CANALES de la misma
# estación, no otras estaciones. No es una elección de diseño, es lo que hay:
# el bounding box sobre el catálogo GEOFON vivo (2026-08-31) no devolvió una
# segunda estación en ninguna de las tres zonas (el vecino más cercano de
# WM.AVE es WM.SFS, que está en San Fernando, ESPAÑA, cruzando el estrecho).
# Los canales sí son redundancia real: son digitalizadores y sensores distintos
# del mismo sitio, y si el flujo HHZ se corta, BHZ sigue llegando.
#
# LHZ/LLZ están vivos en KBU y AVE y quedan AFUERA a propósito: son banda larga
# a 1 Hz de muestreo, así que el espectrograma daría un eje de frecuencia que
# muere en 0,5 Hz. El filtro es el sample rate, no el estar vivo.
#
# Trieste queda con UNA sola candidata, medido y a propósito: MN.TRI no tiene
# segundo canal vertical ni segunda estación en la zona. Es la primera que se
# va a apagar cuando GEOFON rote — riesgo conocido, no se rellena con una
# estación de otro país para que la tabla se vea completa.
LIVE_CANDIDATES_GEOFON_BY_CITY: Dict[str, List[str]] = {
    "trieste": ["MN.TRI..HHZ"],
    "kabul": ["GE.KBU..BHZ", "GE.KBU..SHZ"],
    "casablanca": ["WM.AVE..HHZ", "WM.AVE..BHZ"],
    # Mega wall — subconjunto de PRUEBA DE HUMO (tareas 4.1/4.2, 2026-09-01).
    # Mismo criterio que arriba: respaldo = otro canal de la MISMA estación,
    # LHZ/LLZ afuera por sample rate. Medido contra INFO STREAMS el
    # 2026-09-01 18:11 UTC, todas vivas con atraso < 6 min.
    # OJO Palembang: el location importa — GE.PMBI.00.BHZ está viva y
    # GE.PMBI..BHZ (location vacío, la misma estación) lleva 4,5 días muerta.
    "salta": ["GE.SALTA..HHZ", "GE.SALTA..BHZ"],
    "cartagena": ["WM.CART..HHZ", "WM.CART..BHZ"],
    "naxos": ["GE.APE..HHZ", "GE.APE..BHZ"],
    "palembang": ["GE.PMBI.00.BHZ", "GE.PMBI.10.BHZ"],
    "madagascar": ["GE.VOI..SHZ", "GE.VOI..BHZ"],
}

def resolve_live_catalog(
    candidates_by_city: Dict[str, List[str]], active_channels: Optional[set]
) -> List[Dict[str, str]]:
    """Resuelve el canal vivo de cada ciudad entre sus candidatas.

    Perseguir a la estación "viva de hoy" editando el catálogo es un juego
    perdido (CI.BAR transmitía el 19/8 y estaba muda el 20/8): cada ciudad
    lista candidatas VERIFICADAS en orden de preferencia y gana la primera
    con columnas frescas en TimescaleDB.

    `active_channels=None` significa "no se pudo consultar la base": se
    devuelve la primaria de cada ciudad — mejor ofrecer de más que esconder
    canales que sí transmiten. Un set vacío es una respuesta real ("nada
    fresco") y no devuelve ninguna ciudad.
    """
    result = []
    for city_id, candidates in candidates_by_city.items():
        if active_channels is None:
            chosen = candidates[0] if candidates else None
        else:
            chosen = next((c for c in candidates if c in active_channels), None)
        if chosen is not None:
            result.append({"city_id": city_id, "channel": chosen})
    return result


def station_catalog(
    candidates_by_city: Dict[str, List[str]], active_channels: Optional[set]
) -> List[Dict[str, object]]:
    """Catálogo COMPLETO de subestaciones: una entrada por candidata.

    resolve_live_catalog devuelve la ganadora de cada ciudad (lo que el
    dashboard consume por default); esto expone las 75 que el ingestor
    realmente está ingestando, para que el usuario elija subestación como
    en SWARM (comparar MT05 vs MT14 de Santiago, por ejemplo).

    `is_live` es informativo: una candidata muda se ofrece igual, con el
    badge en gris. active_channels=None ("no se pudo consultar la base",
    misma semántica que resolve_live_catalog) no marca nada como vivo en
    vez de mentir.
    """
    catalog: List[Dict[str, object]] = []
    for city_id, candidates in candidates_by_city.items():
        for index, channel in enumerate(candidates):
            parts = channel.split(".")
            catalog.append(
                {
                    "channel": channel,
                    "city_id": city_id,
                    "network": parts[0] if len(parts) > 0 else "",
                    "station": parts[1] if len(parts) > 1 else "",
                    "is_live": bool(active_channels) and channel in active_channels,
                    "is_primary": index == 0,
                }
            )
    return catalog


class SpectrogramService:
    """Servicio para generar espectrogramas desde datos FDSN"""

    # Lista de servidores FDSN con sus características (ordenados por confiabilidad)
    FDSN_SERVERS = [
        {
            "name": "IRIS",
            "coverage": "global",
            "priority": 1,
        },  # IRIS DMC - Más confiable y completo
        {"name": "USGS", "coverage": "global", "priority": 2},  # US Geological Survey
        {
            "name": "GEOFON",
            "coverage": "global",
            "priority": 3,
        },  # GFZ Potsdam - Bueno para Europa/Asia
        {"name": "ORFEUS", "coverage": "europe", "priority": 4},  # ORFEUS - Europa
        {"name": "RESIF", "coverage": "europe", "priority": 5},  # RESIF - Francia/Europa
        {"name": "INGV", "coverage": "mediterranean", "priority": 6},  # INGV - Italia/Mediterráneo
    ]

    # Estaciones pre-configuradas para ciudades importantes (para acelerar búsqueda)
    # Verificadas contra IRIS (get_waveforms, ventana 24h) el 2026-07-08.
    # Las originales (JP.TNPH, JP.TKSB, C.GO01, C1.PB01, PE.LIMA, NZ.WEL, MX.PPIG, etc.)
    # no devolvían datos (HTTP 204) — estaciones dadas de baja o códigos incorrectos.
    KNOWN_STATIONS = {
        # Japón - red GSN (IU) e II, más confiables que la red nacional JP en IRIS
        "tokyo": [
            {"network": "IU", "station": "MAJO", "channel": "BHZ"},
            {"network": "IU", "station": "TATO", "channel": "BHZ"},
        ],
        "osaka": [{"network": "II", "station": "ERM", "channel": "BHZ"}],
        # USA - USGS/IRIS excelente cobertura
        # NOTA: los IDs deben coincidir con dashboard/lib/seismic-cities.ts (sin guión bajo)
        "losangeles": [
            {"network": "CI", "station": "USC", "channel": "BHZ"},
            {"network": "AZ", "station": "FRD", "channel": "BHZ"},
        ],
        "sanfrancisco": [
            {"network": "BK", "station": "CMB", "channel": "BHZ"},
            {"network": "BK", "station": "SAO", "channel": "BHZ"},
        ],
        "seattle": [{"network": "UW", "station": "LON", "channel": "HHZ"}],
        # Chile - Red nacional
        "santiago": [
            {"network": "C1", "station": "CO01", "channel": "HHZ"},
            {"network": "IU", "station": "LCO", "channel": "BHZ"},
        ],
        # Perú - II.NNA (verificado, reemplaza al IU.NNA original que fallaba)
        "lima": [{"network": "II", "station": "NNA", "channel": "BHZ"}],
        "arequipa": [{"network": "BV", "station": "SOEP", "channel": "EHZ"}],
        # Nueva Zelanda - GeoNet (vía IU/GSN, la red nacional NZ no respondía)
        "wellington": [{"network": "IU", "station": "SNZO", "channel": "BHZ"}],
        "christchurch": [{"network": "IU", "station": "SNZO", "channel": "BHZ"}],
        "auckland": [{"network": "NZ", "station": "BKZ", "channel": "HHZ"}],
        # México
        "mexicocity": [
            {"network": "IU", "station": "TEIG", "channel": "BHZ"},
            {"network": "G", "station": "UNM", "channel": "BHZ"},
        ],
        # Resto de ciudades de alto riesgo (dashboard/lib/seismic-cities.ts).
        # Sin estación verificada con datos recientes -> quedan en fallback sintético:
        # manila, jakarta, tehran, valparaiso.
        "taipei": [{"network": "IU", "station": "TATO", "channel": "BHZ"}],
        "quito": [{"network": "EC", "station": "ANTS", "channel": "HHZ"}],
        "bogota": [{"network": "CM", "station": "HEL", "channel": "HHZ"}],
        "vancouver": [{"network": "AM", "station": "R195D", "channel": "EHZ"}],
        "istanbul": [{"network": "HL", "station": "RDO", "channel": "HHZ"}],
        "kathmandu": [{"network": "IO", "station": "EVN", "channel": "BHZ"}],
        "anchorage": [{"network": "AK", "station": "BAE", "channel": "BHZ"}],
        "antofagasta": [{"network": "C", "station": "GO02", "channel": "BHZ"}],
        "guam": [{"network": "IU", "station": "GUMO", "channel": "BHZ"}],
        "portauprince": [{"network": "AY", "station": "CAPH", "channel": "HHZ"}],
        "sandiego": [{"network": "AE", "station": "113A", "channel": "HHZ"}],
        "portland": [{"network": "AM", "station": "R195D", "channel": "EHZ"}],
        "managua": [{"network": "CU", "station": "TGUH", "channel": "BHZ"}],
        "sanjose": [{"network": "G", "station": "HDC", "channel": "BHZ"}],
    }

    def __init__(self, fdsn_servers: Optional[list] = None):
        """
        Initialize spectrogram service with multiple FDSN servers

        Args:
            fdsn_servers: Lista de servidores FDSN a utilizar (default: usa todos)
        """
        self.servers = fdsn_servers or [s["name"] for s in self.FDSN_SERVERS]
        self.clients = {}

        # Inicializar clientes para cada servidor
        for server in self.servers:
            try:
                self.clients[server] = Client(server)
                logger.info(f"Connected to FDSN server: {server}")
            except Exception as e:
                logger.warning(f"Failed to connect to {server}: {e}")

        if not self.clients:
            logger.error("No FDSN servers available!")
        else:
            logger.info(
                f"Initialized with {len(self.clients)} FDSN servers: {list(self.clients.keys())}"
            )

    def _get_stations_sync(
        self,
        latitude: float,
        longitude: float,
        max_radius: float = 5.0,  # Incrementado de 2.0 a 5.0 grados
        network: Optional[str] = None,
    ) -> list:
        """
        Synchronous wrapper for ObsPy get_stations (for thread executor)
        Intenta múltiples servidores FDSN hasta encontrar estaciones
        """
        if not self.clients:
            return []

        all_stations = []

        # Intentar con cada servidor FDSN disponible
        for server_name, client in self.clients.items():
            try:
                logger.info(f"Trying {server_name} for stations near ({latitude}, {longitude})...")

                inventory = client.get_stations(
                    latitude=latitude,
                    longitude=longitude,
                    maxradius=max_radius,
                    network=network,
                    level="channel",
                    channel="BHZ,HHZ,EHZ,SHZ",  # Más tipos de canales
                )

                for net in inventory:
                    for sta in net:
                        station_info = {
                            "network": net.code,
                            "station": sta.code,
                            "latitude": sta.latitude,
                            "longitude": sta.longitude,
                            "channels": [ch.code for ch in sta],
                            "source_server": server_name,
                        }
                        # Evitar duplicados
                        if not any(
                            s["network"] == station_info["network"]
                            and s["station"] == station_info["station"]
                            for s in all_stations
                        ):
                            all_stations.append(station_info)

                logger.info(
                    f"{server_name}: Found {len([s for s in all_stations if s['source_server'] == server_name])} stations"
                )

                # Si encontramos suficientes estaciones, podemos detenernos
                if len(all_stations) >= 5:
                    break

            except Exception as e:
                logger.warning(f"{server_name}: Error getting stations: {e}")
                continue

        logger.info(
            f"Total: Found {len(all_stations)} unique stations near ({latitude}, {longitude}) from {len(self.clients)} servers"
        )
        return all_stations

    async def get_stations_near_location(
        self,
        latitude: float,
        longitude: float,
        max_radius: float = 5.0,  # Incrementado de 2.0 a 5.0
        network: Optional[str] = None,
        timeout: int = 30,  # Incrementado timeout para múltiples servidores
    ) -> list:
        """
        Obtener estaciones sísmicas cerca de una ubicación

        Args:
            latitude: Latitud
            longitude: Longitud
            max_radius: Radio máximo en grados
            network: Código de red (opcional)
            timeout: Timeout en segundos

        Returns:
            Lista de estaciones disponibles
        """
        if not self.clients:
            return []

        try:
            # Run blocking ObsPy call in thread pool with timeout
            loop = asyncio.get_event_loop()
            stations = await asyncio.wait_for(
                loop.run_in_executor(
                    _executor, self._get_stations_sync, latitude, longitude, max_radius, network
                ),
                timeout=timeout,
            )
            return stations

        except asyncio.TimeoutError:
            logger.error(f"Timeout getting stations near ({latitude}, {longitude})")
            return []
        except Exception as e:
            logger.error(f"Error getting stations: {e}")
            return []

    # Servidores que se consultan al buscar por código, en orden. Es un
    # subconjunto deliberado de FDSN_SERVERS (que tiene 6): medido el
    # 2026-08-23, un término sin coincidencias recorría los 6 a ~1,3 s cada
    # uno y tardaba 8,2 s en responder "no hay nada" — inaceptable mientras
    # el usuario tipea. IRIS es global y el más completo; si IRIS no tiene el
    # código, los regionales casi nunca aportan algo distinto. GEOFON queda
    # como respaldo por si IRIS está caído, no por cobertura.
    SEARCH_SERVERS = ("IRIS", "GEOFON")

    def _search_stations_sync(self, pattern: str, limit: int) -> list:
        """Wrapper síncrono de get_stations por patrón de código (para el executor).

        A diferencia de `_get_stations_sync`, que busca por coordenadas, esto
        busca por CÓDIGO de estación con wildcards (`*USC*`). Ver
        `src/services/station_search.py` para la limitación verificada: FDSN no
        filtra por nombre de sitio, y el patrón no puede pasar de 5 caracteres.

        Corta en el primer servidor que devuelve algo: recorrerlos todos para
        juntar más resultados multiplicaría la latencia en un buscador
        interactivo.
        """
        if not self.clients:
            return []

        candidates = [(n, self.clients[n]) for n in self.SEARCH_SERVERS if n in self.clients]
        if not candidates:
            # Ningún servidor preferido disponible: se cae al primero que haya
            # antes que devolver vacío por configuración.
            candidates = list(self.clients.items())[:1]

        for server_name, client in candidates:
            try:
                inventory = client.get_stations(
                    station=pattern,
                    level="channel",
                    channel="BHZ,HHZ,EHZ,SHZ",
                )
            except Exception as e:
                # Un 204 (sin coincidencias) llega acá como excepción de ObsPy:
                # es un resultado vacío legítimo, no una falla del servidor.
                logger.debug(f"{server_name}: sin resultados para '{pattern}': {e}")
                continue

            found = []
            for net in inventory:
                for sta in net:
                    site_name = None
                    if getattr(sta, "site", None) is not None:
                        site_name = getattr(sta.site, "name", None)
                    found.append(
                        {
                            "network": net.code,
                            "station": sta.code,
                            "channels": [ch.code for ch in sta],
                            "site_name": site_name,
                            "latitude": sta.latitude,
                            "longitude": sta.longitude,
                            "source_server": server_name,
                        }
                    )
                    if len(found) >= limit:
                        break
                if len(found) >= limit:
                    break

            if found:
                logger.info(f"{server_name}: {len(found)} estaciones para '{pattern}'")
                return found

        return []

    async def search_stations_by_code(
        self,
        pattern: str,
        limit: int = 25,
        timeout: int = 15,
    ) -> list:
        """Estaciones cuyo código coincide con `pattern` (ej. `*USC*`).

        Devuelve lista vacía (nunca lanza) ante timeout o error: el buscador
        del frontend ya muestra los resultados del catálogo local, y una
        excepción acá dejaría sin respuesta una búsqueda que sí tenía algo
        que mostrar.

        El timeout es más corto que el de `get_stations_near_location` (15 s
        contra 30 s) porque esto corre mientras el usuario escribe: una espera
        de 30 s en un buscador es una pantalla colgada.
        """
        if not self.clients:
            return []

        try:
            loop = asyncio.get_event_loop()
            return await asyncio.wait_for(
                loop.run_in_executor(_executor, self._search_stations_sync, pattern, limit),
                timeout=timeout,
            )
        except asyncio.TimeoutError:
            logger.warning(f"Timeout buscando estaciones con patrón '{pattern}'")
            return []
        except Exception as e:
            logger.error(f"Error buscando estaciones con patrón '{pattern}': {e}")
            return []

    def _get_waveform_sync(
        self,
        network: str,
        station: str,
        location: str = "*",
        channel: str = "BHZ",
        duration_hours: int = 24,
        source_server: Optional[str] = None,
        starttime: Optional[datetime] = None,
        endtime: Optional[datetime] = None,
    ) -> Optional[any]:
        """
        Synchronous wrapper for ObsPy get_waveforms (for thread executor)
        Intenta múltiples servidores FDSN si no se especifica uno

        Dos modos de ventana, excluyentes:
        - ABSOLUTA: con `starttime`/`endtime` se piden esos límites tal cual. Es
          el flujo de SWARM (descargar una ventana pasada y analizarla) y lo que
          hace posible mirar un evento de ayer.
        - RELATIVA (default): sin ellos, la ventana es `duration_hours` hacia
          atrás desde AHORA, idéntico al comportamiento histórico.

        El loop de failover entre servidores es el MISMO para los dos modos: sólo
        cambia de dónde salen `start_time`/`end_time`.
        """
        if not self.clients:
            logger.error("No FDSN clients available")
            return None

        if starttime is not None and endtime is not None:
            # Ventana absoluta: se respeta lo pedido sin anclar a "ahora".
            start_time = UTCDateTime(starttime)
            end_time = UTCDateTime(endtime)
        else:
            end_time = UTCDateTime()
            start_time = end_time - (duration_hours * 3600)

        logger.info(f"Fetching waveform: {network}.{station}.{location}.{channel}")
        logger.info(f"Time range: {start_time} to {end_time}")

        # Si se especificó un servidor fuente, intentar primero con ese
        servers_to_try = []
        if source_server and source_server in self.clients:
            servers_to_try.append(source_server)
            # Agregar los demás como fallback
            servers_to_try.extend([s for s in self.clients.keys() if s != source_server])
        else:
            servers_to_try = list(self.clients.keys())

        # Intentar con cada servidor hasta obtener datos
        for server_name in servers_to_try:
            try:
                client = self.clients[server_name]
                logger.info(f"Trying {server_name} for waveform data...")

                stream = client.get_waveforms(
                    network=network,
                    station=station,
                    location=location,
                    channel=channel,
                    starttime=start_time,
                    endtime=end_time,
                )

                if len(stream) > 0:
                    logger.info(f"{server_name}: Retrieved {len(stream)} trace(s)")
                    return stream
                else:
                    logger.warning(f"{server_name}: No data retrieved")

            except Exception as e:
                logger.warning(f"{server_name}: Error fetching waveform data: {e}")
                continue

        logger.error(f"Failed to retrieve waveform from all servers for {network}.{station}")
        return None

    async def get_waveform_data(
        self,
        network: str,
        station: str,
        location: str = "*",
        channel: str = "BHZ",
        duration_hours: int = 24,
        # 90 y no 30: medido en Railway el 2026-08-26, EarthScope entrega las
        # 24 h de un canal BHZ en ~60 s ("Retrieved 2 trace(s)" en el log 30 s
        # DESPUÉS del timeout). Con 30 el resultado completo se tiraba a la
        # basura y cada reintento volvía a morir — círculo vicioso.
        timeout: int = 90,
        source_server: Optional[str] = None,
        starttime: Optional[datetime] = None,
        endtime: Optional[datetime] = None,
    ) -> Optional[any]:
        """
        Obtener datos de forma de onda desde FDSN

        Args:
            network: Código de red (e.g., 'CI', 'US')
            station: Código de estación
            location: Código de ubicación (default: '*' = cualquiera)
            channel: Código de canal (default: 'BHZ' = vertical broadband)
            duration_hours: Duración en horas hacia atrás (modo RELATIVO)
            timeout: Timeout en segundos
            source_server: Servidor FDSN preferido (opcional)
            starttime: Inicio de la ventana ABSOLUTA (UTC-aware). Con `endtime`,
                ignora `duration_hours` y no ancla la ventana a "ahora".
            endtime: Fin de la ventana absoluta (UTC-aware).

        Returns:
            Stream de ObsPy con datos de onda o None
        """
        if not self.clients:
            logger.error("No FDSN clients available")
            return None

        try:
            # Run blocking ObsPy call in thread pool with timeout
            loop = asyncio.get_event_loop()
            stream = await asyncio.wait_for(
                loop.run_in_executor(
                    # `run_in_executor` sólo pasa argumentos POSICIONALES: este
                    # orden debe coincidir con la firma de `_get_waveform_sync`.
                    _executor,
                    self._get_waveform_sync,
                    network,
                    station,
                    location,
                    channel,
                    duration_hours,
                    source_server,
                    starttime,
                    endtime,
                ),
                timeout=timeout,
            )
            return stream

        except asyncio.TimeoutError:
            logger.error(f"Timeout fetching waveform {network}.{station}.{channel}")
            return None
        except Exception as e:
            logger.error(f"Error fetching waveform data: {e}")
            return None

    def generate_spectrogram_image(
        self,
        stream: any,
        width: int = 800,
        height: int = 400,
        fmin: float = 0.1,
        fmax: float = 20.0,
    ) -> Optional[str]:
        """
        Generar imagen de espectrograma desde stream de ObsPy

        Args:
            stream: Stream de ObsPy
            width: Ancho de la imagen en pixels
            height: Alto de la imagen en pixels
            fmin: Frecuencia mínima en Hz
            fmax: Frecuencia máxima en Hz

        Returns:
            Imagen en base64 o None si hay error
        """
        if stream is None or len(stream) == 0:
            return None

        try:
            # Un stream puede venir partido en varios traces si hay gaps de datos.
            # Usamos el más largo para maximizar la ventana de señal continua.
            trace = max(stream, key=lambda tr: tr.stats.npts)

            # Cálculo con paridad SWARM (Kaiser beta=5, 20*log10 de la FFT
            # cruda, sin bandpass): la escala fija 20-120 dB aplica tal cual.
            # max_columns limita las posiciones temporales a lo que la imagen
            # puede mostrar sin cambiar los dB de cada bin.
            fs = trace.stats.sampling_rate
            f, t, Sxx_db = swarm_spectrogram_db(trace.data, fs, max_columns=width * 2)

            # Crear figura
            fig, ax = plt.subplots(figsize=(width / 100, height / 100), dpi=100)

            # Plot espectrograma
            im = ax.pcolormesh(
                t / 3600,  # Convertir a horas
                f,
                Sxx_db,
                cmap="jet",  # paleta estilo SWARM (Jet2); ver dashboard/lib/jet2-palette.ts
                shading="auto",
                vmin=MIN_POWER_DB,  # escala fija de SWARM: el rojo es 120 dB
                vmax=MAX_POWER_DB,  # reales, no "el 5% más alto de la imagen"
            )

            # Configurar ejes
            ax.set_ylabel("Frecuencia [Hz]")
            ax.set_xlabel("Tiempo [horas desde ahora]")
            ax.set_ylim([fmin, fmax])
            ax.set_xlim([t[0] / 3600, t[-1] / 3600])

            # Ajustar para que se vea limpio
            plt.tight_layout(pad=0.5)

            # Convertir a imagen
            buf = io.BytesIO()
            plt.savefig(buf, format="png", bbox_inches="tight", dpi=100)
            buf.seek(0)
            plt.close(fig)

            # Convertir a base64
            img_base64 = base64.b64encode(buf.read()).decode("utf-8")

            return img_base64

        except Exception as e:
            logger.error(f"Error generating spectrogram: {e}")
            return None

    async def generate_spectrogram_for_location(
        self,
        latitude: float,
        longitude: float,
        network_code: Optional[str] = None,
        duration_hours: int = 24,
        city_id: Optional[str] = None,
    ) -> Dict:
        """
        Generar espectrograma para una ubicación geográfica.

        Intenta datos reales vía FDSN (estaciones conocidas para city_id,
        si no hay match usa búsqueda por radio). Sin estación real no se
        inventa señal: se devuelve el error directo.

        Args:
            latitude: Latitud
            longitude: Longitud
            network_code: Código de red preferido (opcional)
            duration_hours: Duración en horas
            city_id: ID de la ciudad (opcional, para usar estaciones conocidas)

        Returns:
            Dict con espectrogram base64 y metadata
        """
        real_result = await self._try_real_spectrogram(
            latitude, longitude, network_code, duration_hours, city_id
        )
        if real_result:
            return real_result

        # Antes acá había un fallback que generaba ruido con matplotlib
        # cuando no había estación real. El frontend lo descartaba SIEMPRE
        # (dashboard/components/SpectrogramViewReal.tsx:74) y mostraba este
        # mismo error. Era CPU gastada en una imagen que nadie llegó a ver.
        logger.warning(f"No real spectrogram available for {city_id or 'location'}")
        return {
            "success": False,
            "error": "Failed to generate spectrogram",
            "image": None,
            "metadata": None,
        }

    async def _try_real_spectrogram(
        self,
        latitude: float,
        longitude: float,
        network_code: Optional[str],
        duration_hours: int,
        city_id: Optional[str],
    ) -> Optional[Dict]:
        """
        Intenta generar un espectrograma con datos reales de FDSN.
        Devuelve None si no hay estaciones/datos disponibles (caller cae a sintético).
        """
        candidates = self.KNOWN_STATIONS.get(city_id, []) if city_id else []

        if not candidates:
            # Ubicación libre (no está en KNOWN_STATIONS): buscar estaciones
            # cercanas en vivo. Más lento (get_stations + get_waveforms) pero
            # cubre cualquier lat/lon en vez de limitarse a la lista fija.
            nearby = await self.get_stations_near_location(
                latitude, longitude, max_radius=3.0, network=network_code
            )
            candidates = [
                {"network": s["network"], "station": s["station"], "channel": s["channels"][0]}
                for s in nearby[:5]
                if s.get("channels")
            ]

        for candidate in candidates:
            stream = await self.get_waveform_data(
                network=candidate["network"],
                station=candidate["station"],
                channel=candidate["channel"],
                duration_hours=duration_hours,
            )
            if stream is None or len(stream) == 0:
                continue

            loop = asyncio.get_event_loop()
            image = await loop.run_in_executor(_executor, self.generate_spectrogram_image, stream)
            if not image:
                continue

            trace = max(stream, key=lambda tr: tr.stats.npts)
            return {
                "success": True,
                "image": image,
                "metadata": {
                    "network": trace.stats.network,
                    "station": trace.stats.station,
                    "channel": trace.stats.channel,
                    "latitude": latitude,
                    "longitude": longitude,
                    "duration_hours": duration_hours,
                    # tz-aware a propósito: `utcnow()` devuelve un naive y su
                    # ISO sale sin offset, así que `new Date()` en el navegador
                    # lo lee como hora LOCAL y lo corre por el offset del
                    # usuario (rotulaba 5:10 "UTC" siendo las 02:10 en -03).
                    "generated_at": datetime.now(timezone.utc).isoformat(),
                    "data_type": "real",
                },
            }

        return None


# Singleton
_spectrogram_service: Optional[SpectrogramService] = None


def get_spectrogram_service() -> SpectrogramService:
    """
    Get singleton spectrogram service
    Inicializa con múltiples servidores FDSN: USGS, IRIS, GEOFON, ORFEUS
    """
    global _spectrogram_service
    if _spectrogram_service is None:
        # Usar todos los servidores disponibles
        _spectrogram_service = SpectrogramService()
    return _spectrogram_service
