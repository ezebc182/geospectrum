/**
 * Página del enlace compartido (F8): `/spectrograms/shared#<token>`. El token
 * va en el FRAGMENTO (decisión 8.1): no llega a los logs de Vercel ni viaja en
 * Referer; se lee acá, en el cliente, y se manda a `GET /walls/shared/{token}`.
 * Muestra nombre + preview sin tiras vivas e "Importar copia" (solo al
 * confirmar) crea un muro propio vía `POST /walls` y abre el Editor.
 * Un único mensaje para todo 404 (no se distingue revocado de inexistente) y
 * otro distinto para el 429. Sin sesión, el middleware manda a /login y la
 * vuelta preserva el fragmento (lib/pending-shared-wall.ts).
 */

'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useSWRConfig } from 'swr';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { SpectronetWall } from '@/components/SpectronetWall';
import { ApiStatusError } from '@/lib/auth';
import { tokenFromHash } from '@/lib/pending-shared-wall';
import type { WallLayout } from '@/lib/types';
import { createWall, getSharedWall, listWalls } from '@/lib/walls';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; name: string; layout: WallLayout }
  | { kind: 'error'; key: 'notFound' | 'tooManyAttempts' | 'failed' | 'needSession' };

type ImportError = { key: 'nameConflict' | 'rejected' | 'needSession' | 'failed'; detail?: string };

export default function SharedWallPage() {
  const t = useTranslations('charts.spectrogramsPage.wall.sharedPage');
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [importError, setImportError] = useState<ImportError | null>(null);

  useEffect(() => {
    const token = tokenFromHash(window.location.hash);
    // Formato inválido: mismo mensaje que cualquier 404, sin ir al servidor
    if (!token) {
      setState({ kind: 'error', key: 'notFound' });
      return;
    }
    let cancelled = false;
    getSharedWall(token)
      .then((wall) => {
        if (cancelled) return;
        setState(wall ? { kind: 'ready', ...wall } : { kind: 'error', key: 'needSession' });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const status = err instanceof ApiStatusError ? err.status : 0;
        setState({ kind: 'error', key: status === 404 ? 'notFound' : status === 429 ? 'tooManyAttempts' : 'failed' });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleImport = async () => {
    if (state.kind !== 'ready') return;
    setBusy(true);
    setImportError(null);
    try {
      const created = await createWall({ name: state.name, layout: state.layout });
      if (!created) {
        setImportError({ key: 'needSession' });
        return;
      }
      // La lista cacheada del Editor no tiene la copia: sin refrescarla, el
      // deep link ?wall=<id> la tomaría por ajena y bajaría a "nuevo"
      await mutate('walls-list', listWalls(), { revalidate: false });
      void mutate('broadcast-user-walls');
      router.push(`/spectrograms?tab=editor&wall=${encodeURIComponent(created.id)}`);
    } catch (err) {
      if (err instanceof ApiStatusError && err.status === 409) setImportError({ key: 'nameConflict' });
      else if (err instanceof ApiStatusError && err.status === 422) setImportError({ key: 'rejected', detail: err.message });
      else setImportError({ key: 'failed' });
    } finally {
      setBusy(false);
    }
  };

  const channelCount =
    state.kind === 'ready'
      ? state.layout.columns.reduce((n, col) => n + col.groups.reduce((m, g) => m + g.channels.length, 0), 0)
      : 0;

  return (
    <div className="mx-auto min-w-0 max-w-5xl space-y-4 p-3 sm:p-6">
      <h1 className="text-lg font-semibold">{t('title')}</h1>

      {state.kind === 'loading' && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('loading')}
        </p>
      )}
      {state.kind === 'error' && (
        <p role="alert" className="text-sm text-destructive">
          {t(state.key)}
        </p>
      )}

      {state.kind === 'ready' && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <p className="min-w-0 flex-1 text-sm">
              <strong className="break-words" data-testid="shared-name">
                {state.name}
              </strong>{' '}
              <span className="text-muted-foreground">· {t('channels', { count: channelCount })}</span>
            </p>
            <button
              type="button"
              className="min-h-11 w-full rounded bg-teal-600 px-4 text-sm text-white disabled:opacity-40 sm:w-auto"
              disabled={busy}
              onClick={() => setConfirmOpen(true)}
            >
              {t('import')}
            </button>
          </div>
          {importError && (
            <p role="alert" className="text-sm text-destructive">
              {t(importError.key, { name: state.name, detail: importError.detail ?? '' })}
            </p>
          )}
          {/* Sin tiras vivas: la preview no abre WebSockets */}
          <div className="max-h-[70dvh] overflow-auto rounded-md border border-border bg-black">
            <SpectronetWall wall={{ id: 'shared-preview', name: state.name, layout: state.layout }} stripHeight={24} maxLiveStrips={0} />
          </div>

          <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t('importConfirmTitle', { name: state.name })}</AlertDialogTitle>
                <AlertDialogDescription>{t('importConfirmBody')}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel className="min-h-11">{t('cancel')}</AlertDialogCancel>
                <AlertDialogAction className="min-h-11" onClick={() => void handleImport()}>
                  {t('importConfirm')}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </div>
  );
}
