'use client';

import { Check, ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useWallLabel } from '@/lib/wall-labels';
import {
  ResponsiveMenu,
  ResponsiveMenuContent,
  ResponsiveMenuItem,
  ResponsiveMenuLabel,
  ResponsiveMenuSeparator,
  ResponsiveMenuTrigger,
} from '@/components/ui/responsive-menu';
import type { Wall, WallResponse } from '@/lib/types';
import { GLOBAL_WALL_ID } from '@/lib/wall-selection';

interface WallPickerProps {
  /** null = sin sesión (solo Global). */
  walls: Wall[] | null | undefined;
  /** Plantillas del sistema (F6); el Global ya tiene su propia sección. */
  templates?: WallResponse[] | null;
  selectedId: string;
  selectedName: string;
  globalName: string;
  onSelect: (id: string) => void;
}

/** Selector de muro: desplegable en desktop, hoja inferior en el teléfono (ResponsiveMenu). */
export function WallPicker({ walls, templates, selectedId, selectedName, globalName, onSelect }: WallPickerProps) {
  const regionTemplates = (templates ?? []).filter((tpl) => tpl.id !== GLOBAL_WALL_ID);
  const t = useTranslations('charts.spectrogramsPage.wall');
  const wallLabel = useWallLabel();
  const item = (id: string, name: string) => (
    <ResponsiveMenuItem key={id} onSelect={() => onSelect(id)}>
      <span className="truncate">{wallLabel(name)}</span>
      {id === selectedId && <Check className="ml-auto" aria-hidden="true" />}
    </ResponsiveMenuItem>
  );

  return (
    <ResponsiveMenu title={t('pickWall')}>
      <ResponsiveMenuTrigger className="flex min-h-11 max-w-full items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground">
        <span className="sr-only">{t('pickWall')}: </span>
        <span className="truncate">{wallLabel(selectedName)}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </ResponsiveMenuTrigger>
      <ResponsiveMenuContent align="start">
        <ResponsiveMenuLabel>{t('globalSection')}</ResponsiveMenuLabel>
        {item(GLOBAL_WALL_ID, globalName)}
        {regionTemplates.length > 0 && (
          <>
            <ResponsiveMenuSeparator />
            <ResponsiveMenuLabel>{t('templatesSection')}</ResponsiveMenuLabel>
            {regionTemplates.map((tpl) => item(tpl.id, tpl.name))}
          </>
        )}
        {walls && walls.length > 0 && (
          <>
            <ResponsiveMenuSeparator />
            <ResponsiveMenuLabel>{t('wallsTitle')}</ResponsiveMenuLabel>
            {walls.map((wall) => item(wall.id, wall.name))}
          </>
        )}
      </ResponsiveMenuContent>
    </ResponsiveMenu>
  );
}
