'use client';

import { useEffect } from 'react';

import { takePendingSharedWallUrl } from '@/lib/pending-shared-wall';

/**
 * Vuelta al enlace compartido tras el login con Google (F8): el callback de
 * OAuth aterriza en `/`, no en /login, así que el enlace guardado se retoma
 * acá. El login por password ya navega directo (app/login/page.tsx). No renderiza.
 */
export function ResumePendingSharedWall() {
  useEffect(() => {
    const url = takePendingSharedWallUrl();
    if (url) window.location.replace(url);
  }, []);
  return null;
}
