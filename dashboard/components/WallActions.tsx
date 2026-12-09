'use client';

/**
 * Acciones sobre el muro del Editor (F5). Escritorio (md+): barra de botones.
 * Móvil: un botón que abre una hoja inferior con las mismas acciones de 48 px.
 * La elección es por CSS, no por JS: nada depende del viewport en el render
 * (sin parpadeo al hidratar). Eliminar SIEMPRE pasa por una confirmación.
 */

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { MoreHorizontal } from 'lucide-react';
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
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

interface WallActionsProps {
  /** Hay un muro propio seleccionado (no "nuevo"): habilita Renombrar/Eliminar. */
  canEdit: boolean;
  wallName: string;
  onNew: () => void;
  onRename: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  /** Hay un muro elegido (propio o plantilla): habilita Exportar. */
  canExport: boolean;
  onExport: () => void;
  onImport: () => void;
  /** Enlace compartido: solo para un muro propio (misma condición que canEdit). */
  onShare: () => void;
}

const BAR_BUTTON = 'inline-flex min-h-11 items-center rounded-md border px-3 text-sm';
const SHEET_BUTTON = 'flex min-h-12 w-full items-center rounded-md px-3 text-left text-base hover:bg-muted';

export function WallActions({
  canEdit,
  wallName,
  onNew,
  onRename,
  onDuplicate,
  onDelete,
  canExport,
  onExport,
  onImport,
  onShare,
}: WallActionsProps) {
  const t = useTranslations('charts.spectrogramsPage.wall');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const actions = [
    { key: 'new', label: t('newWall'), onSelect: onNew },
    ...(canEdit ? [{ key: 'rename', label: t('rename'), onSelect: onRename }] : []),
    { key: 'duplicate', label: t('duplicate'), onSelect: onDuplicate },
    ...(canExport ? [{ key: 'export', label: t('export'), onSelect: onExport }] : []),
    { key: 'import', label: t('import'), onSelect: onImport },
    ...(canEdit ? [{ key: 'share', label: t('share'), onSelect: onShare }] : []),
    ...(canEdit ? [{ key: 'delete', label: t('delete'), onSelect: () => setConfirmOpen(true), destructive: true }] : []),
  ];

  return (
    <>
      <div className="hidden flex-wrap items-center gap-2 md:flex">
        {actions.map((action) => (
          <button
            key={action.key}
            type="button"
            className={cn(BAR_BUTTON, action.destructive ? 'border-destructive text-destructive' : 'border-border')}
            onClick={action.onSelect}
          >
            {action.label}
          </button>
        ))}
      </div>

      <button
        type="button"
        className={cn(BAR_BUTTON, 'gap-2 border-border font-medium md:hidden')}
        onClick={() => setSheetOpen(true)}
      >
        <MoreHorizontal aria-hidden className="h-4 w-4" />
        {t('wallActions')}
      </button>
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="bottom" showCloseButton={false} aria-describedby={undefined} className="gap-0 p-0 pb-safe">
          <SheetHeader>
            <SheetTitle>{t('wallActions')}</SheetTitle>
          </SheetHeader>
          <div className="flex flex-col px-2 pb-2">
            {actions.map((action) => (
              <button
                key={action.key}
                type="button"
                className={cn(SHEET_BUTTON, action.destructive && 'text-destructive')}
                onClick={() => {
                  setSheetOpen(false);
                  action.onSelect();
                }}
              >
                {action.label}
              </button>
            ))}
            {/* La X por defecto mide 32 px: "Cerrar" de 44 px como en el armador. */}
            <SheetClose asChild>
              <button type="button" className="mt-1 min-h-11 rounded-md border border-border text-sm font-medium hover:bg-muted">
                {t('closeSheet')}
              </button>
            </SheetClose>
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('deleteConfirmTitle', { name: wallName })}</AlertDialogTitle>
            <AlertDialogDescription>{t('deleteConfirmBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" className="min-h-11" onClick={onDelete}>
              {t('deleteConfirmAction')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
