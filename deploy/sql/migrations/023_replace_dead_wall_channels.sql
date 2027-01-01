-- Migration 023: reemplaza en los muros guardados las estaciones que salieron
-- del catálogo el 2027-01-01 (ver LIVE_CANDIDATES_BY_CITY). Sin esto esos muros
-- muestran tiras mudas y la whitelist rechaza volver a guardarlos.
--
-- Idempotente: tras la primera pasada ningún layout contiene los canales viejos.
-- Los canales nuevos no estaban en la whitelist, así que no puede duplicar.
--
-- El primer replace cambia también la etiqueta "Ciudad · ESTACIÓN". Se apoya en
-- que JSONB serializa las claves por longitud: "label" queda antes de "channel".

DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT * FROM (VALUES
            ('AY.PAPH1..HHZ', 'LO.LONE3.00.EHZ'),
            ('C1.MT02..BHZ', 'C.ROC1..BHZ'),
            ('PS.INU..BHZ', 'JP.JGF..BHZ'),
            ('G.INU.00.BHZ', 'JP.JMN..BHZ'),
            ('GE.BOAB..BHZ', 'NU.HERN.00.EHZ'),
            ('GE.TIRR..BHZ', 'KO.MDUB..HHZ'),
            ('IU.SDV.00.BHZ', 'CM.OCA.00.HHZ'),
            ('MG.TXMV..HHZ', 'MX.MOIG..BHZ'),
            ('MX.SRIG..BHZ', 'MX.HSIG..BHZ'),
            ('NU.NANN..HHZ', 'NU.MASN.00.EHZ'),
            ('OV.VPCC..HHZ', 'TC.TEXA..HHZ'),
            ('WA.ZON..HHZ', 'C1.CO03..BHZ'),
            ('ZC.JIDR..BHZ', 'LO.LOBH.00.EHZ')
        ) AS m(old_ch, new_ch)
    LOOP
        UPDATE walls
        SET layout = replace(
            replace(
                layout::text,
                ' · ' || split_part(r.old_ch, '.', 2) || '", "channel": "' || r.old_ch || '"',
                ' · ' || split_part(r.new_ch, '.', 2) || '", "channel": "' || r.new_ch || '"'
            ),
            '"' || r.old_ch || '"',
            '"' || r.new_ch || '"'
        )::jsonb
        WHERE position('"' || r.old_ch || '"' in layout::text) > 0;
    END LOOP;
END $$;

-- Rollback: la misma pasada con old_ch y new_ch invertidos.
