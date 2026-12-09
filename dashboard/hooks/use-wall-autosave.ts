'use client';

/**
 * Autoguardado del layout de un muro ya creado (design: "Hook
 * useWallAutosave"). Debounce, como máximo UN PUT en vuelo y uno pendiente
 * (siempre el último), flush con `keepalive` al salir. Nunca revierte el
 * layout local: ante un error solo cambia `status` y ofrece `retry`.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiStatusError } from '@/lib/auth';
import type { Wall, WallLayout } from '@/lib/types';
import { stripGroupKeys } from '@/lib/wall-editor';
import { updateWall } from '@/lib/walls';

export type AutosaveStatus = 'idle' | 'saving' | 'saved' | 'error' | 'invalid' | 'needSession' | 'notFound';

interface Pending {
  wallId: string;
  name: string;
  layout: WallLayout;
}

export function useWallAutosave({
  wallId,
  savedName,
  layout,
  onSaved,
  debounceMs = 800,
}: {
  /** null ⇒ inerte (muro "nuevo": se crea con el botón Guardar). */
  wallId: string | null;
  /** Último nombre confirmado por el servidor: el autoguardado NO renombra. */
  savedName: string;
  layout: WallLayout;
  onSaved: (wall: Wall) => void;
  debounceMs?: number;
}): { status: AutosaveStatus; detail: string | null; retry: () => void } {
  const [status, setStatus] = useState<AutosaveStatus>('idle');
  // Motivo del 422 (el `detail` del backend): el layout local NO se toca.
  const [detail, setDetail] = useState<string | null>(null);
  const lastLayoutRef = useRef(layout);
  const pendingRef = useRef<Pending | null>(null);
  const failedRef = useRef<Pending | null>(null);
  const inFlightRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wallIdRef = useRef(wallId);
  const onSavedRef = useRef(onSaved);
  useEffect(() => {
    onSavedRef.current = onSaved;
  });

  const send = useCallback(async (p: Pending, init?: RequestInit) => {
    // Una respuesta de un muro que ya no está en el editor no pinta su estado.
    const live = () => p.wallId === wallIdRef.current;
    inFlightRef.current = true;
    if (live()) setStatus('saving');
    try {
      const saved = await updateWall(p.wallId, { name: p.name, layout: stripGroupKeys(p.layout) }, init);
      if (!saved) {
        failedRef.current = p;
        if (live()) setStatus('needSession');
      } else {
        failedRef.current = null;
        onSavedRef.current(saved);
        if (live()) setStatus(pendingRef.current ? 'saving' : 'saved');
      }
    } catch (error) {
      failedRef.current = p;
      if (!live()) return;
      const code = error instanceof ApiStatusError ? error.status : null;
      setDetail(code === 422 ? (error as ApiStatusError).message : null);
      setStatus(code === 404 ? 'notFound' : code === 422 ? 'invalid' : 'error');
    } finally {
      inFlightRef.current = false;
      // Coalescencia: lo que se acumuló durante el vuelo sale ahora, si el
      // debounce ya venció (si no, lo envía el timer).
      const next = pendingRef.current;
      if (next && !timerRef.current) {
        pendingRef.current = null;
        void send(next);
      }
    }
  }, []);

  const flush = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    const p = pendingRef.current;
    if (!p) return;
    pendingRef.current = null;
    // shortcut: al salir no se espera al PUT en vuelo (la página puede morir);
    // ambos llegan en orden de envío, que es el caso normal.
    void send(p, { keepalive: true });
  }, [send]);

  // Cambio de muro (y montaje): el layout actual es la base ya guardada.
  // El cleanup corre con el pendiente del muro ANTERIOR (lleva su wallId).
  useEffect(() => {
    wallIdRef.current = wallId;
    lastLayoutRef.current = layout;
    failedRef.current = null;
    setStatus('idle');
    return flush;
    // Deliberadamente solo wallId: el layout se toma como base al cambiar de muro.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallId, flush]);

  useEffect(() => {
    if (wallId === null || layout === lastLayoutRef.current) return;
    lastLayoutRef.current = layout;
    pendingRef.current = { wallId, name: savedName, layout };
    setStatus('saving');
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      if (inFlightRef.current) return; // lo retoma el finally del PUT en vuelo
      const p = pendingRef.current;
      if (!p) return;
      pendingRef.current = null;
      void send(p);
    }, debounceMs);
    // savedName se lee al encolar; su cambio se aplica en el efecto de abajo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, wallId, debounceMs, send]);

  // Un renombre confirmado mientras hay algo encolado: que no lo revierta.
  useEffect(() => {
    for (const ref of [pendingRef, failedRef]) {
      if (ref.current && ref.current.wallId === wallId) ref.current = { ...ref.current, name: savedName };
    }
  }, [savedName, wallId]);

  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', flush);
    };
  }, [flush]);

  const retry = useCallback(() => {
    if (inFlightRef.current) return;
    const p = pendingRef.current ?? failedRef.current;
    if (!p) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    pendingRef.current = null;
    void send(p);
  }, [send]);

  return { status, detail, retry };
}
