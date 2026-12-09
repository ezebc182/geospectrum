'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ROOT_MARGIN, scheduleLiveStrips } from '@/lib/live-strip-scheduler';

const hasIO = () => typeof IntersectionObserver !== 'undefined';

function sameSet(a: Set<string>, b: Set<string>) {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

/**
 * Montaje perezoso de las tiras de UN muro: un único IntersectionObserver y un
 * único setTimeout agendado con el próximo vencimiento del planificador.
 *
 * Devuelve `live` (canales que pueden abrir WS + historial) y `register(ch)`,
 * un callback ref estable por canal para el elemento de cada tira.
 * Sin IntersectionObserver (navegador viejo / SSR) todo cuenta como visible y
 * el cap sigue rigiendo.
 *
 * `root`: el contenedor que scrollea cuando el muro es su propio scroller
 * (null = viewport). Sin esto el `rootMargin` no anticipa nada dentro de él.
 * Debe llegar como estado (callback ref), no como `ref.current`.
 */
export function useLazyStrips(order: string[], cap?: number, root: Element | null = null) {
  // Refs para que el callback del observer (creado una sola vez) lea siempre lo último.
  const orderRef = useRef(order);
  orderRef.current = order;
  const capRef = useRef(cap);
  capRef.current = cap;

  const visibleSince = useRef(new Map<string, number | null>());
  const lastVisibleAt = useRef(new Map<string, number>());
  const elToChannel = useRef(new Map<Element, string>());
  const channelToEl = useRef(new Map<string, Element>());
  const refCallbacks = useRef(new Map<string, (el: Element | null) => void>());
  const ioRef = useRef<IntersectionObserver | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const compute = (current: Set<string>) =>
    scheduleLiveStrips({
      order: orderRef.current,
      // Sin IO: todo visible desde siempre, así no hay dwell que esperar.
      visibleSince: hasIO()
        ? visibleSince.current
        : new Map(orderRef.current.map((ch) => [ch, -Infinity])),
      lastVisibleAt: lastVisibleAt.current,
      current,
      now: Date.now(),
      cap: capRef.current,
    });

  const [live, setLive] = useState<Set<string>>(() => compute(new Set()).live);
  const liveRef = useRef(live);

  const recompute = useCallback(() => {
    const next = compute(liveRef.current);
    clearTimeout(timer.current);
    if (next.nextWakeMs !== null) timer.current = setTimeout(recompute, Math.max(0, next.nextWakeMs));
    if (!sameSet(next.live, liveRef.current)) {
      liveRef.current = next.live;
      setLive(next.live);
    }
    // compute solo lee refs: estable a propósito.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!hasIO()) return;
    const io = new IntersectionObserver(
      (entries) => {
        const now = Date.now();
        for (const entry of entries) {
          const ch = elToChannel.current.get(entry.target);
          if (!ch) continue;
          if (entry.isIntersecting) {
            if (visibleSince.current.get(ch) == null) visibleSince.current.set(ch, now);
          } else {
            if (visibleSince.current.get(ch) != null) lastVisibleAt.current.set(ch, now);
            visibleSince.current.set(ch, null);
          }
        }
        recompute();
      },
      { root, rootMargin: ROOT_MARGIN }
    );
    ioRef.current = io;
    // Las tiras se registraron en el commit, antes de este efecto.
    for (const el of elToChannel.current.keys()) io.observe(el);
    return () => {
      io.disconnect();
      ioRef.current = null;
    };
  }, [recompute, root]);

  // Cambió el muro o el tope: replanificar (la clave evita depender de la identidad del array).
  const orderKey = order.join('\n');
  useEffect(() => {
    recompute();
  }, [orderKey, cap, recompute]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const register = useCallback((ch: string) => {
    let cb = refCallbacks.current.get(ch);
    if (!cb) {
      cb = (el: Element | null) => {
        const prev = channelToEl.current.get(ch);
        if (prev) {
          ioRef.current?.unobserve(prev);
          elToChannel.current.delete(prev);
          channelToEl.current.delete(ch);
        }
        if (el) {
          elToChannel.current.set(el, ch);
          channelToEl.current.set(ch, el);
          ioRef.current?.observe(el);
        }
      };
      refCallbacks.current.set(ch, cb);
    }
    return cb;
  }, []);

  return { live, register };
}
