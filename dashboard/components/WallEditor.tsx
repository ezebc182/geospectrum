'use client';

/**
 * Editor de muros (F5, ex WallManager): lista + acciones + armador, y la
 * preview en vivo solo en escritorio (≥ 1024 px) y con carga perezosa: en el
 * teléfono no se abre ningún WebSocket desde el Editor.
 * El outcome de guardado se guarda como CLAVE i18n (patrón del repo), no
 * como texto resuelto. El muro "Global" no es editable: solo se duplica.
 * F6: `?wall=global|region-*` abre la plantilla en SOLO LECTURA (sin armador
 * ni nombre editable, sin autoguardado) con CTA "Usar plantilla".
 */

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useToast } from '@/components/ui/toast';
import useSWR, { useSWRConfig } from 'swr';
import { seismicAPI } from '@/lib/api';
import { ApiStatusError } from '@/lib/auth';
import { HIGH_RISK_SEISMIC_CITIES } from '@/lib/seismic-cities';
import { useMediaQuery } from '@/hooks/use-mobile';
import { useWallAutosave } from '@/hooks/use-wall-autosave';
import type { Wall, WallLayout } from '@/lib/types';
import { createEmptyLayout, stripGroupKeys, withGroupKeys } from '@/lib/wall-editor';
import { serializeWall } from '@/lib/wall-file';
import { useWallLabel } from '@/lib/wall-labels';
import { WALL_PARAM } from '@/lib/wall-selection';
import { copyWallTemplate, createWall, deleteWall, getWallTemplates, listWalls, updateWall } from '@/lib/walls';
import { ImportDialog } from './ImportDialog';
import { ShareDialog } from './ShareDialog';
import { WallActions } from './WallActions';
import { WallBuilder, type CatalogItem } from './WallBuilder';

const SpectronetWall = lazy(() => import('./SpectronetWall').then((m) => ({ default: m.SpectronetWall })));

const CITY_NAME_BY_ID = new Map(HIGH_RISK_SEISMIC_CITIES.map((c) => [c.id, c.name]));

type SaveOutcome = 'saved' | 'nameTaken' | 'invalidLayout' | 'saveError' | 'needSession' | 'useTemplateError' | null;

/** Copia pendiente de aplicar en el próximo pase del efecto de selección
 * (spec §2 duplicar): evitar un setTimeout(0), frágil en jsdom, para pisar
 * el reset de "nuevo" con el contenido copiado. */
interface PendingDuplicate {
  name: string;
  layout: WallLayout;
}

export function WallEditor({ initialWallId }: { initialWallId?: string } = {}) {
  const { notify } = useToast();
  const t = useTranslations('charts.spectrogramsPage.wall');
  const wallLabel = useWallLabel();
  const { data: walls, mutate } = useSWR('walls-list', () => listWalls(), {
    revalidateOnFocus: false,
  });
  const { mutate: globalMutate } = useSWRConfig();
  const { data: globalWall } = useSWR('walls-global', () => seismicAPI.getGlobalWall(), {
    revalidateOnFocus: false,
  });
  const { data: templates, error: templatesError } = useSWR('walls-templates', () => getWallTemplates(), {
    revalidateOnFocus: false,
  });
  // Catálogo COMPLETO de subestaciones (PR-W3): las 75 candidatas que el
  // ingestor ya recibe, no las 27 ganadoras del failover. Sin esto un
  // usuario no puede comparar MT05 vs MT14 de Santiago.
  const { data: stationCatalog } = useSWR(
    'walls-catalog',
    () => seismicAPI.getStationCatalog(),
    { revalidateOnFocus: false }
  );

  // Deep link ?tab=editor&wall=<id>: si no es un muro propio, el efecto de
  // carga lo baja a "nuevo" cuando llega la lista.
  const [selectedId, setSelectedId] = useState<'new' | string>(initialWallId ?? 'new');
  const [name, setName] = useState('');
  const [layout, setLayout] = useState<WallLayout>(createEmptyLayout);
  const [saving, setSaving] = useState(false);
  const [outcome, setOutcome] = useState<SaveOutcome>(null);
  const [pendingDuplicate, setPendingDuplicate] = useState<PendingDuplicate | null>(null);
  // Qué muro está sembrado en el editor. Separa "el usuario eligió otro muro"
  // de "llegó data nueva de la lista": una revalidación de SWR NUNCA pisa lo
  // local. Es estado (no ref) porque además habilita el autoguardado recién
  // cuando el editor ya tiene el layout de ESE muro.
  const [loadedId, setLoadedId] = useState<'new' | string | null>(null);

  const noSession = walls === null;
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const nameInputRef = useRef<HTMLInputElement>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  /** Abre un muro recién creado y lo fija en `?wall=`: recargar abre la copia
   * propia, no la plantilla de solo lectura (mismo patrón que WallView). */
  const openCreatedWall = (id: string) => {
    setSelectedId(id);
    const params = new URLSearchParams(searchParams.toString());
    params.set(WALL_PARAM, id);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  // El label es lo que ve el usuario Y lo que se persiste en el muro, por eso
  // incluye la estación: dos tiras de Santiago que dijeran solo "Santiago"
  // serían indistinguibles. Orden: la primaria viva de cada ciudad arriba de
  // todo (el usuario que solo quiere "la de Tokyo" no cambia de flujo), y
  // después el resto respetando el orden del backend (primarias primero
  // dentro de cada ciudad).
  const catalog: CatalogItem[] = useMemo(() => {
    const entries = (stationCatalog ?? []).map((entry) => {
      const city = CITY_NAME_BY_ID.get(entry.city_id) ?? entry.city_id;
      return {
        channel: entry.channel,
        label: entry.station ? `${city} · ${entry.station}` : city,
        station: entry.station,
        isLive: entry.is_live,
        isPrimary: entry.is_primary,
      };
    });
    // La clave única del CATÁLOGO es (ciudad, canal) — NZ.KHZ.10.HHZ existe
    // dos veces a propósito (respaldo de Wellington, primaria de
    // Christchurch) y el backend NO debe dedupearlo: romperia el failover.
    // Acá se elige UNA cara por canal (gana la primaria) porque el armador
    // ofrece canales, no coberturas de ciudad: dos filas del mismo canal
    // daban key duplicada de React y una fila muerta.
    const byChannel = new Map<string, (typeof entries)[number]>();
    for (const entry of entries) {
      const existing = byChannel.get(entry.channel);
      if (!existing || (entry.isPrimary && !existing.isPrimary)) {
        byChannel.set(entry.channel, entry);
      }
    }
    const unique = entries.filter((e) => byChannel.get(e.channel) === e);
    const featured = unique.filter((e) => e.isPrimary && e.isLive);
    const rest = unique.filter((e) => !(e.isPrimary && e.isLive));
    return [...featured, ...rest];
  }, [stationCatalog]);

  // Cargar el muro elegido en el editor (o resetear en "nuevo"). Ojo: NO
  // depende de `pendingDuplicate` — si dependiera, consumirlo (setearlo a
  // null) dispararía el efecto de nuevo con selectedId aún en 'new' y
  // pisaría el nombre recién cargado con el reset vacío. En su lugar, este
  // efecto solo resetea cuando el cambio de selección NO trae una copia
  // pendiente (ver el efecto siguiente, que aplica la copia una única vez).
  useEffect(() => {
    if (loadedId === selectedId) return;
    if (selectedId === 'new') {
      setName((prev) => (pendingDuplicate ? prev : ''));
      setLayout((prev) => (pendingDuplicate ? prev : createEmptyLayout()));
      setLoadedId('new');
      return;
    }
    const wall = walls?.find((w) => w.id === selectedId) ?? templates?.find((w) => w.id === selectedId);
    if (wall) {
      setName(wall.name);
      setLayout(withGroupKeys(wall.layout));
      setLoadedId(selectedId);
    } else if (walls !== undefined && (templates !== undefined || templatesError)) {
      // Id ajeno o borrado: nunca editar algo que no es propio.
      setSelectedId('new');
    }
    // Deliberadamente sin `pendingDuplicate` en deps (ver comentario arriba).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, walls, templates, templatesError, loadedId]);

  // Aplica la copia pendiente (si hay) UNA vez que selectedId ya está en
  // 'new' y el efecto de arriba corrió (o no hizo nada por haber copia
  // pendiente). Se consume acá, en un efecto separado, para no competir con
  // el reset del efecto anterior.
  useEffect(() => {
    if (selectedId !== 'new' || !pendingDuplicate) return;
    setName(pendingDuplicate.name);
    setLayout(withGroupKeys(pendingDuplicate.layout));
    setPendingDuplicate(null);
  }, [selectedId, pendingDuplicate]);

  // Plantilla del sistema elegida: solo lectura (los ids propios son UUID, nunca chocan).
  const template = walls?.some((w) => w.id === selectedId) ? undefined : templates?.find((w) => w.id === selectedId);
  const ownWall = walls?.find((w) => w.id === selectedId);
  const savedName = ownWall?.name ?? '';
  const onAutosaved = useCallback(
    (saved: Wall) => {
      // Sin revalidar: el editor ya tiene lo último y la lista solo refleja.
      void mutate((list) => list?.map((w) => (w.id === saved.id ? saved : w)), { revalidate: false });
      // La cartelera del globo no revalida por foco: avisarle del cambio.
      void globalMutate('broadcast-user-walls');
    },
    [mutate, globalMutate]
  );
  const autosave = useWallAutosave({
    wallId: selectedId !== 'new' && !template && loadedId === selectedId ? selectedId : null,
    savedName,
    layout,
    onSaved: onAutosaved,
  });
  const handleLayoutChange = useCallback((next: WallLayout) => setLayout(withGroupKeys(next)), []);

  const handleSave = async () => {
    setSaving(true);
    setOutcome(null);
    try {
      const payload = { name: name.trim(), layout: stripGroupKeys(layout) };
      const saved = selectedId === 'new' ? await createWall(payload) : await updateWall(selectedId, payload);
      if (!saved) {
        // 401: la sesión venció mientras se editaba. No hubo persistencia —
        // mostrar "Guardado" acá sería una mentira de UX.
        setOutcome('needSession');
        return;
      }
      // Mismo batch: el editor conserva su layout local (con sus keys) en vez
      // de re-sembrarse con la respuesta del servidor.
      setLoadedId(saved.id);
      setSelectedId(saved.id);
      setOutcome('saved');
      await mutate();
    } catch (error) {
      if (error instanceof ApiStatusError && error.status === 409) setOutcome('nameTaken');
      else if (error instanceof ApiStatusError && error.status === 422) setOutcome('invalidLayout');
      else setOutcome('saveError');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (selectedId === 'new') return;
    try {
      const ok = await deleteWall(selectedId);
      if (!ok) {
        // 401: sesión vencida, el muro sigue existiendo del lado del
        // servidor. Mismo criterio que abajo — no resetear selección ni
        // revalidar, y avisar con la clave honesta en vez de "Eliminado".
        setOutcome('needSession');
        return;
      }
      setSelectedId('new');
      await mutate();
      // El borrado era mudo: la fila desaparecía de la lista y esa era
      // toda la confirmación.
      notify('success', 'charts.spectrogramsPage.wall.deleted');
    } catch {
      // Mismo criterio: se reusa la clave genérica de error de guardado (no
      // hay una dedicada a "no se pudo borrar") y NO se resetea la
      // selección ni se revalida la lista — el muro sigue existiendo del
      // lado del servidor, así que seguir mostrándolo seleccionado es lo
      // correcto.
      setOutcome('saveError');
    }
  };

  const handleDuplicate = () => {
    // Duplica el muro seleccionado; con "nuevo" seleccionado duplica el Global
    // (spec §2: "duplicar un muro existente (incluido duplicar el default)")
    const source = selectedId === 'new' ? globalWall : (walls?.find((w) => w.id === selectedId) ?? template);
    if (!source) return;
    setPendingDuplicate({ name: t('copyOf', { name: wallLabel(source.name) }), layout: source.layout });
    setSelectedId('new');
  };

  const handleUseTemplate = async () => {
    if (!template) return;
    setSaving(true);
    setOutcome(null);
    try {
      const created = await copyWallTemplate(template.id);
      if (!created) {
        setOutcome('needSession');
        return;
      }
      await mutate((list) => [...(list ?? []), created], { revalidate: false });
      void globalMutate('broadcast-user-walls');
      openCreatedWall(created.id);
    } catch {
      setOutcome('useTemplateError');
    } finally {
      setSaving(false);
    }
  };

  const handleImported = async (created: Wall) => {
    await mutate((list) => [...(list ?? []), created], { revalidate: false });
    void globalMutate('broadcast-user-walls');
    openCreatedWall(created.id);
  };

  const handleExport = () => {
    const blob = new Blob([serializeWall({ name, layout })], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${name.trim() || 'muro'}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{t('wallsTitle')}</span>
        {(walls ?? []).map((wall) => (
          <button
            key={wall.id}
            type="button"
            aria-pressed={selectedId === wall.id}
            className={`min-h-11 max-w-full truncate rounded border px-3 text-sm ${selectedId === wall.id ? 'border-teal-500' : 'border-border'}`}
            onClick={() => setSelectedId(wall.id)}
          >
            {wallLabel(wall.name)}
          </button>
        ))}
      </div>

      <WallActions
        canEdit={selectedId !== 'new' && !template}
        wallName={savedName}
        onNew={() => setSelectedId('new')}
        onRename={() => nameInputRef.current?.focus()}
        onDuplicate={handleDuplicate}
        onDelete={handleDelete}
        canExport={selectedId !== 'new' && loadedId === selectedId}
        onExport={handleExport}
        onImport={() => setImportOpen(true)}
        onShare={() => setShareOpen(true)}
      />
      <ImportDialog open={importOpen} onOpenChange={setImportOpen} onImported={handleImported} />
      {ownWall && (
        <ShareDialog
          open={shareOpen}
          onOpenChange={setShareOpen}
          wallId={ownWall.id}
          isShared={ownWall.is_shared === true}
          onSharedChange={(isShared) =>
            void mutate((list) => list?.map((w) => (w.id === ownWall.id ? { ...w, is_shared: isShared } : w)), {
              revalidate: false,
            })
          }
        />
      )}

      {noSession && <p className="text-sm text-amber-500">{t('needSession')}</p>}

      {template && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-border p-3">
          <p className="min-w-0 flex-1 text-sm text-muted-foreground">{t('templateReadOnly')}</p>
          <button
            type="button"
            className="min-h-11 rounded bg-teal-600 px-3 py-1 text-sm text-white disabled:opacity-40"
            disabled={noSession || saving}
            onClick={handleUseTemplate}
          >
            {t('useTemplate')}
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={nameInputRef}
          className="min-h-11 w-full rounded border border-border bg-background px-2 py-1 text-base sm:w-56 sm:text-sm"
          aria-label={t('name')}
          placeholder={t('namePlaceholder')}
          value={template ? wallLabel(name) : name}
          readOnly={Boolean(template)}
          maxLength={120}
          onChange={(e) => setName(e.target.value)}
        />
        {!template && (
          <button
            type="button"
            className="min-h-11 rounded bg-teal-600 px-3 py-1 text-sm text-white disabled:opacity-40"
            disabled={
              noSession || saving || !name.trim() || (selectedId !== 'new' && name.trim() === savedName)
            }
            onClick={handleSave}
          >
            {saving ? t('saving') : t('save')}
          </button>
        )}
        <span data-testid="autosave-status" role="status" aria-live="polite" className="flex items-center gap-2 text-xs">
          {autosave.status === 'saving' && <span className="text-muted-foreground">{t('saving')}</span>}
          {autosave.status === 'saved' && <span className="text-muted-foreground">{t('saved')}</span>}
          {autosave.status === 'needSession' && <span className="text-destructive">{t('needSession')}</span>}
          {autosave.status === 'notFound' && <span className="text-destructive">{t('wallGone')}</span>}
          {/* 422: el motivo del servidor, como texto; lo editado sigue en pantalla y el próximo cambio reintenta. */}
          {autosave.status === 'invalid' && (
            <span className="text-destructive">{t('autosaveInvalid', { detail: autosave.detail ?? '' })}</span>
          )}
          {autosave.status === 'error' && (
            <>
              <span className="text-destructive">{t('autosaveError')}</span>
              <button
                type="button"
                className="min-h-11 min-w-11 rounded border border-border px-2 text-xs"
                onClick={autosave.retry}
              >
                {t('autosaveRetry')}
              </button>
            </>
          )}
        </span>
        {outcome === 'saved' && <span className="text-xs text-teal-500">{t('saved')}</span>}
        {outcome && outcome !== 'saved' && <span className="text-xs text-destructive">{t(outcome)}</span>}
      </div>

      {template ? (
        // Solo lectura: lista estática, sin DnD ni WebSockets (también en el teléfono).
        <ul className="space-y-2 text-sm" aria-label={wallLabel(template.name)}>
          {template.layout.columns.flatMap((column) => column.groups).map((group, i) => (
            <li key={`${group.title}-${i}`}>
              <span className="font-semibold">{wallLabel(group.title)}</span>
              <span className="text-muted-foreground"> · {group.channels.map((c) => c.label).join(', ')}</span>
            </li>
          ))}
        </ul>
      ) : (
        <WallBuilder layout={layout} onChange={handleLayoutChange} catalog={catalog} />
      )}

      {isDesktop && (
        <div>
          <div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">{t('preview')}</div>
          <div className="rounded-md border border-border bg-black">
            <Suspense fallback={null}>
              <SpectronetWall wall={{ id: 'preview', name: name || t('namePlaceholder'), layout }} stripWidth={240} stripHeight={28} />
            </Suspense>
          </div>
        </div>
      )}
    </div>
  );
}
