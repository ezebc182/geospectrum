"""Validación server-side del layout de muro (spec §2: 8 columnas, 120 canales, SCNL)."""

import pytest

from src.services.wall_service import (
    MAX_WALL_CHANNELS,
    MAX_WALL_COLUMNS,
    InvalidWallLayoutError,
    validate_wall_layout,
)


def _layout(columns=None, show_metrics=False):
    if columns is None:
        columns = [
            {"groups": [{"title": "ASIA", "channels": [{"channel": "IU.MAJO.00.BHZ", "label": "Tokyo"}]}]}
        ]
    return {"columns": columns, "showMetrics": show_metrics}


def test_layout_valido_pasa():
    validate_wall_layout(_layout())  # no levanta


def test_loc_vacio_es_valido():
    # JP.JYT..BHZ existe en LIVE_CANDIDATES_BY_CITY: LOC vacío es legal en SCNL
    validate_wall_layout(
        _layout([{"groups": [{"title": "ASIA", "channels": [{"channel": "JP.JYT..BHZ", "label": "Tokyo"}]}]}])
    )


def test_muro_vacio_es_valido():
    # Un muro a medio armar se puede guardar (columna con grupo sin canales)
    validate_wall_layout(_layout([{"groups": [{"title": "NUEVO", "channels": []}]}]))
    validate_wall_layout(_layout([{"groups": []}]))


@pytest.mark.parametrize(
    "bad",
    ["", "IU.MAJO.00", "iu.majo.00.bhz", "IU.MAJO.00.BHZZ", "IU MAJO 00 BHZ", "TOOLONG.MAJO.00.BHZ", "IU.MAJO.00.BHZ.EXTRA"],
)
def test_canal_no_scnl_rechazado(bad):
    with pytest.raises(InvalidWallLayoutError):
        validate_wall_layout(_layout([{"groups": [{"title": "X", "channels": [{"channel": bad, "label": "x"}]}]}]))


def test_canal_como_string_pelado_rechazado():
    # Decisión de contrato: channels son objetos {channel, label}, no strings
    with pytest.raises(InvalidWallLayoutError):
        validate_wall_layout(_layout([{"groups": [{"title": "X", "channels": ["IU.MAJO.00.BHZ"]}]}]))


def test_mas_de_ocho_columnas_rechazado():
    cols = [{"groups": []} for _ in range(MAX_WALL_COLUMNS + 1)]
    with pytest.raises(InvalidWallLayoutError):
        validate_wall_layout(_layout(cols))


def test_mas_de_120_canales_rechazado():
    chans = [{"channel": f"IU.S{i:03d}.00.BHZ", "label": f"s{i}"} for i in range(MAX_WALL_CHANNELS + 1)]
    with pytest.raises(InvalidWallLayoutError):
        validate_wall_layout(_layout([{"groups": [{"title": "X", "channels": chans}]}]))


def test_estructura_rota_rechazada():
    with pytest.raises(InvalidWallLayoutError):
        validate_wall_layout({"showMetrics": False})  # sin columns
    with pytest.raises(InvalidWallLayoutError):
        validate_wall_layout({"columns": [], "showMetrics": False})  # columns vacía
    with pytest.raises(InvalidWallLayoutError):
        validate_wall_layout(_layout(show_metrics="yes"))  # showMetrics no bool
    with pytest.raises(InvalidWallLayoutError):
        validate_wall_layout(_layout([{"sin_groups": True}]))
    with pytest.raises(InvalidWallLayoutError):
        validate_wall_layout("no soy un dict")


def test_titulo_de_grupo_y_label_obligatorios_y_acotados():
    with pytest.raises(InvalidWallLayoutError):
        validate_wall_layout(_layout([{"groups": [{"title": "  ", "channels": []}]}]))
    with pytest.raises(InvalidWallLayoutError):
        validate_wall_layout(
            _layout([{"groups": [{"title": "X", "channels": [{"channel": "IU.MAJO.00.BHZ", "label": ""}]}]}])
        )
    with pytest.raises(InvalidWallLayoutError):
        validate_wall_layout(
            _layout([{"groups": [{"title": "X", "channels": [{"channel": "IU.MAJO.00.BHZ", "label": "x" * 41}]}]}])
        )


# --- F1 (espectrogramas-muro-editor): esquema cerrado, whitelist, dedupe y modos ---

from src.services.spectrogram_service import (  # noqa: E402
    LIVE_CANDIDATES_BY_CITY,
    LIVE_CANDIDATES_GEOFON_BY_CITY,
)
from src.services.wall_service import ALLOWED_WALL_CHANNELS  # noqa: E402

# Candidato NO primario de tokyo (el primario es JP.JYT..BHZ)
NON_PRIMARY = LIVE_CANDIDATES_BY_CITY["tokyo"][1]
GEOFON_ONLY = next(
    c
    for cands in LIVE_CANDIDATES_GEOFON_BY_CITY.values()
    for c in cands
    if not any(c in v for v in LIVE_CANDIDATES_BY_CITY.values())
)
# Matchea el regex SCNL pero no está en ningún catálogo
OUTSIDE = "XX.NADA..BHZ"


def _one_group(*channels):
    return _layout(
        [{"groups": [{"title": "G", "channels": [{"channel": c, "label": "x"} for c in channels]}]}]
    )


def test_whitelist_es_la_union_de_todos_los_candidatos():
    expected = {
        c
        for catalog in (LIVE_CANDIDATES_BY_CITY, LIVE_CANDIDATES_GEOFON_BY_CITY)
        for cands in catalog.values()
        for c in cands
    }
    assert ALLOWED_WALL_CHANNELS == expected
    assert isinstance(ALLOWED_WALL_CHANNELS, frozenset)


@pytest.mark.parametrize("where", ["root", "column", "group", "channel"])
def test_clave_extra_en_cualquier_nivel_rechazada(where):
    layout = _one_group("IU.MAJO.00.BHZ")
    target = {
        "root": layout,
        "column": layout["columns"][0],
        "group": layout["columns"][0]["groups"][0],
        "channel": layout["columns"][0]["groups"][0]["channels"][0],
    }[where]
    target["foo"] = 1
    with pytest.raises(InvalidWallLayoutError):
        validate_wall_layout(layout)


def test_duplicado_entre_columnas_rechazado_e_identificado():
    layout = _layout(
        [
            {"groups": [{"title": "A", "channels": [{"channel": "IU.MAJO.00.BHZ", "label": "a"}]}]},
            {"groups": [{"title": "B", "channels": [{"channel": "IU.MAJO.00.BHZ", "label": "b"}]}]},
        ]
    )
    with pytest.raises(InvalidWallLayoutError, match=r"IU\.MAJO\.00\.BHZ"):
        validate_wall_layout(layout)


def test_canal_fuera_de_whitelist_rechazado_e_identificado():
    with pytest.raises(InvalidWallLayoutError, match=r"XX\.NADA\.\.BHZ"):
        validate_wall_layout(_one_group(OUTSIDE))


def test_candidato_geofon_y_no_primario_aceptados():
    layout, rejected = validate_wall_layout(_one_group(GEOFON_ONLY, NON_PRIMARY))
    assert rejected == []
    assert [c["channel"] for c in layout["columns"][0]["groups"][0]["channels"]] == [
        GEOFON_ONLY,
        NON_PRIMARY,
    ]


@pytest.mark.parametrize("value", ["true", 1, 0, None])
def test_show_metrics_no_booleano_estricto_rechazado(value):
    with pytest.raises(InvalidWallLayoutError):
        validate_wall_layout(_layout(show_metrics=value))


def test_textos_no_string_rechazados():
    # Pydantic en modo laxo convertiría 123 → "123": el contrato exige string
    with pytest.raises(InvalidWallLayoutError):
        validate_wall_layout(_layout([{"groups": [{"title": 123, "channels": []}]}]))


def test_strict_devuelve_layout_sin_rechazos():
    layout, rejected = validate_wall_layout(_one_group("IU.MAJO.00.BHZ"), mode="strict")
    assert rejected == []
    assert layout == _one_group("IU.MAJO.00.BHZ")


def test_sanitize_quita_y_reporta_canales_invalidos():
    layout, rejected = validate_wall_layout(
        _one_group("IU.MAJO.00.BHZ", OUTSIDE, "IU.MAJO.00.BHZ"), mode="sanitize"
    )
    assert [c["channel"] for c in layout["columns"][0]["groups"][0]["channels"]] == [
        "IU.MAJO.00.BHZ"
    ]
    assert rejected == [
        {"channel": OUTSIDE, "reason": "notAllowed"},
        {"channel": "IU.MAJO.00.BHZ", "reason": "duplicate"},
    ]


def test_sanitize_no_perdona_errores_estructurales():
    layout = _one_group("IU.MAJO.00.BHZ")
    layout["columns"][0]["groups"][0]["foo"] = 1
    with pytest.raises(InvalidWallLayoutError):
        validate_wall_layout(layout, mode="sanitize")


def test_modo_desconocido_rechazado():
    with pytest.raises(ValueError):
        validate_wall_layout(_one_group("IU.MAJO.00.BHZ"), mode="lenient")
