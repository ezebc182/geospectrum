'use client';

/**
 * Enlace compartido de un muro propio (F8): activar / copiar / rotar / revocar
 * con el estado siempre visible. El token solo existe en la respuesta del POST
 * (el CRUD expone `is_shared`, nunca el token): un muro ya compartido que se
 * reabre muestra "activo" y ofrece rotar para obtener un enlace nuevo.
 * Hoja desde abajo en móvil (DialogContent con mobileSheet, como ImportDialog).
 */

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { shareWall, sharedWallUrl, unshareWall } from '@/lib/walls';

interface ShareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  wallId: string;
  isShared: boolean;
  /** Avisa el nuevo estado para refrescar la lista de muros. */
  onSharedChange: (isShared: boolean) => void;
}

const BUTTON = 'min-h-11 rounded border border-border px-3 text-sm disabled:opacity-40';

export function ShareDialog({ open, onOpenChange, wallId, isShared, onSharedChange }: ShareDialogProps) {
  const t = useTranslations('charts.spectrogramsPage.wall.shareDialog');
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'needSession' | 'failed' | null>(null);
  const [copied, setCopied] = useState(false);

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      // El token no se guarda más allá del diálogo
      setToken(null);
      setError(null);
      setCopied(false);
    }
    onOpenChange(next);
  };

  const run = async (action: () => Promise<boolean>) => {
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      if (!(await action())) setError('needSession');
    } catch {
      setError('failed');
    } finally {
      setBusy(false);
    }
  };

  const activateOrRotate = () =>
    run(async () => {
      const result = await shareWall(wallId);
      if (!result) return false;
      setToken(result.token);
      onSharedChange(true);
      return true;
    });

  const revoke = () =>
    run(async () => {
      if (!(await unshareWall(wallId))) return false;
      setToken(null);
      onSharedChange(false);
      return true;
    });

  const url = token ? sharedWallUrl(window.location.origin, token) : null;
  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Sin permiso de portapapeles: el enlace queda seleccionable en el campo
    }
  };

  const active = isShared || token !== null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="md:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>

        <p role="status" className="text-sm font-medium" data-testid="share-status">
          {!active ? t('statusOff') : url ? t('statusOn') : t('statusOnNoToken')}
        </p>

        {url && (
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
            <input
              readOnly
              value={url}
              aria-label={t('linkLabel')}
              className="min-h-11 min-w-0 flex-1 rounded border border-border bg-transparent px-2 text-sm"
              onFocus={(e) => e.currentTarget.select()}
            />
            <button type="button" className={BUTTON} onClick={copy}>
              {copied ? t('copied') : t('copy')}
            </button>
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {t(error)}
          </p>
        )}
        {active && <p className="text-xs text-muted-foreground">{t('rotateHint')}</p>}

        <DialogFooter>
          <button type="button" className={BUTTON} onClick={() => handleOpenChange(false)}>
            {t('close')}
          </button>
          {active && (
            <button type="button" className={`${BUTTON} border-destructive text-destructive`} disabled={busy} onClick={revoke}>
              {t('revoke')}
            </button>
          )}
          <button
            type="button"
            className="min-h-11 rounded bg-teal-600 px-3 text-sm text-white disabled:opacity-40"
            disabled={busy}
            onClick={activateOrRotate}
          >
            {active ? t('rotate') : t('activate')}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
