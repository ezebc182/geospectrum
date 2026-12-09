'use client';

/**
 * Importar un muro desde un archivo `.json` (F7). Flujo: elegir archivo →
 * filtro local (tamaño ANTES de leer, luego parseWallFile) → `dry_run` del
 * servidor → preview sin tiras vivas + reporte de rechazados → crear SOLO al
 * confirmar. Hoja desde abajo en móvil (DialogContent con mobileSheet).
 * Todo texto que viene del archivo se renderiza como texto, nunca como HTML.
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
import { ApiStatusError } from '@/lib/auth';
import type { Wall } from '@/lib/types';
import { MAX_WALL_FILE_BYTES, parseWallFile, type WallFileV1 } from '@/lib/wall-file';
import { importWall, type WallImportPreview } from '@/lib/walls';
import { SpectronetWall } from './SpectronetWall';

type ImportError =
  | 'tooLarge'
  | 'notJson'
  | 'badFormat'
  | 'badVersion'
  | 'badShape'
  | 'needSession'
  | 'rejectedByServer'
  | 'failed';

interface ImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (wall: Wall) => void;
}

export function ImportDialog({ open, onOpenChange, onImported }: ImportDialogProps) {
  const t = useTranslations('charts.spectrogramsPage.wall.importDialog');
  const [file, setFile] = useState<WallFileV1 | null>(null);
  const [preview, setPreview] = useState<WallImportPreview | null>(null);
  const [error, setError] = useState<{ key: ImportError; detail?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setFile(null);
    setPreview(null);
    setError(null);
    setBusy(false);
  };
  const handleOpenChange = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const fail = (err: unknown) => {
    if (err instanceof ApiStatusError && (err.status === 413 || err.status === 422)) {
      setError({ key: 'rejectedByServer', detail: err.message });
    } else {
      setError({ key: 'failed' });
    }
  };

  const handleFile = async (selected: File | undefined) => {
    reset();
    if (!selected) return;
    // Antes de leer: un archivo enorme no se carga en memoria
    if (selected.size > MAX_WALL_FILE_BYTES) {
      setError({ key: 'tooLarge' });
      return;
    }
    const parsed = parseWallFile(await selected.text());
    if (!parsed.ok) {
      setError({ key: parsed.reason });
      return;
    }
    setBusy(true);
    try {
      const result = await importWall(parsed.file, { dryRun: true });
      if (!result) {
        setError({ key: 'needSession' });
        return;
      }
      setFile(parsed.file);
      setPreview(result);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const created = await importWall(file, { dryRun: false });
      if (!created) {
        setError({ key: 'needSession' });
        return;
      }
      onImported(created);
      handleOpenChange(false);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="md:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>

        <input
          type="file"
          accept="application/json,.json"
          aria-label={t('fileLabel')}
          className="min-h-11 text-sm"
          onChange={(e) => void handleFile(e.target.files?.[0])}
        />

        {busy && <p role="status" className="text-sm text-muted-foreground">{t('loading')}</p>}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {t(`errors.${error.key}`, { detail: error.detail ?? '' })}
          </p>
        )}

        {preview && (
          <div className="min-w-0 space-y-2">
            <p className="text-sm">
              {t('previewName')} <strong data-testid="import-name">{preview.name}</strong>
            </p>
            {preview.rejected.length > 0 ? (
              <div className="text-sm">
                <p className="font-medium text-amber-600">{t('rejectedTitle', { count: preview.rejected.length })}</p>
                <ul className="list-disc pl-5" aria-label={t('rejectedTitle', { count: preview.rejected.length })}>
                  {preview.rejected.map((r, i) => (
                    <li key={`${r.channel}-${i}`}>
                      <code>{r.channel}</code> — {t(`reasons.${r.reason}`)}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t('noneRejected')}</p>
            )}
            {/* Sin tiras vivas: la preview no abre WebSockets */}
            <div className="max-h-64 overflow-auto rounded-md border border-border bg-black">
              <SpectronetWall
                wall={{ id: 'import-preview', name: preview.name, layout: preview.layout }}
                stripHeight={24}
                maxLiveStrips={0}
              />
            </div>
          </div>
        )}

        <DialogFooter>
          <button
            type="button"
            className="min-h-11 rounded border border-border px-3 text-sm"
            onClick={() => handleOpenChange(false)}
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            className="min-h-11 rounded bg-teal-600 px-3 text-sm text-white disabled:opacity-40"
            disabled={!preview || busy}
            onClick={handleConfirm}
          >
            {t('confirm')}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
