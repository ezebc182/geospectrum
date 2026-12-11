-- 022: enlace compartido de muros (change espectrogramas-muro-editor, F8).
--
-- Token opaco opt-in: NULL = muro no compartido (todos los previos quedan así).
-- Lo genera el servicio con secrets.token_urlsafe(16) (128 bits); rotar = nuevo
-- valor, revocar = NULL. Índice único PARCIAL: muchos NULL conviven y la
-- búsqueda por token va por índice. `IF NOT EXISTS` la vuelve idempotente.
--
-- Rollback:
--   DROP INDEX IF EXISTS walls_share_token_uq;
--   ALTER TABLE walls DROP COLUMN IF EXISTS share_token;
-- Corte de emergencia sin revert (invalida TODOS los enlaces):
--   UPDATE walls SET share_token = NULL;

ALTER TABLE walls ADD COLUMN IF NOT EXISTS share_token TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS walls_share_token_uq
    ON walls (share_token) WHERE share_token IS NOT NULL;
