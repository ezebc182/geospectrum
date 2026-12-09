import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ENTER_DWELL_MS, EXIT_GRACE_MS, ROOT_MARGIN } from '@/lib/live-strip-scheduler';
import { useLazyStrips } from './use-lazy-strips';

/** IO falso: guarda la instancia para disparar entradas a mano (jsdom no tiene IO). */
class FakeIO {
  static instances: FakeIO[] = [];
  observed = new Set<Element>();
  constructor(
    public cb: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void,
    public options?: { rootMargin?: string; root?: Element | null }
  ) {
    FakeIO.instances.push(this);
  }
  observe = (el: Element) => void this.observed.add(el);
  unobserve = (el: Element) => void this.observed.delete(el);
  disconnect = vi.fn(() => this.observed.clear());
  fire(entries: Array<[Element, boolean]>) {
    act(() => this.cb(entries.map(([target, isIntersecting]) => ({ target, isIntersecting }))));
  }
}

const ORDER = ['A', 'B', 'C'];

/** Monta el hook y registra un elemento por canal, como hace el muro. */
function setup(order = ORDER, cap?: number, root: Element | null = null) {
  const hook = renderHook(({ o, c, r }) => useLazyStrips(o, c, r), {
    initialProps: { o: order, c: cap, r: root },
  });
  const els = Object.fromEntries(order.map((ch) => [ch, document.createElement('div')]));
  act(() => {
    for (const ch of order) hook.result.current.register(ch)(els[ch]);
  });
  return { hook, els, io: () => FakeIO.instances[FakeIO.instances.length - 1] };
}

describe('useLazyStrips con IntersectionObserver', () => {
  beforeEach(() => {
    FakeIO.instances = [];
    vi.useFakeTimers();
    vi.stubGlobal('IntersectionObserver', FakeIO);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('usa UN solo observer por muro, con el margen del design, y observa cada tira', () => {
    const { io } = setup();
    expect(FakeIO.instances).toHaveLength(1);
    expect(io().options?.rootMargin).toBe(ROOT_MARGIN);
    expect(io().observed.size).toBe(3);
  });

  it('sin root explícito observa contra el viewport (root null)', () => {
    const { io } = setup();
    expect(io().options?.root ?? null).toBeNull();
  });

  it('con root (muro que scrollea solo) crea el observer sobre ese contenedor y re-observa las tiras', () => {
    const { hook, io } = setup();
    const scroller = document.createElement('div');
    hook.rerender({ o: ORDER, c: undefined, r: scroller });
    expect(io().options?.root).toBe(scroller);
    expect(io().options?.rootMargin).toBe(ROOT_MARGIN);
    expect(io().observed.size).toBe(3);
  });

  it('nada vivo hasta que se cumple el dwell', () => {
    const { hook, els, io } = setup();
    expect(hook.result.current.live.size).toBe(0);
    io().fire([[els.A, true]]);
    expect(hook.result.current.live.has('A')).toBe(false);
    act(() => vi.advanceTimersByTime(ENTER_DWELL_MS));
    expect(hook.result.current.live.has('A')).toBe(true);
  });

  it('scroll rápido que pasa de largo no monta', () => {
    const { hook, els, io } = setup();
    io().fire([[els.A, true]]);
    act(() => vi.advanceTimersByTime(120));
    io().fire([[els.A, false]]);
    act(() => vi.advanceTimersByTime(EXIT_GRACE_MS * 2));
    expect(hook.result.current.live.has('A')).toBe(false);
  });

  it('sale y vuelve antes de la gracia sin caer; vencida la gracia cae', () => {
    const { hook, els, io } = setup();
    io().fire([[els.B, true]]);
    act(() => vi.advanceTimersByTime(ENTER_DWELL_MS));
    io().fire([[els.B, false]]);
    act(() => vi.advanceTimersByTime(2000));
    expect(hook.result.current.live.has('B')).toBe(true);
    io().fire([[els.B, true]]);
    expect(hook.result.current.live.has('B')).toBe(true);
    io().fire([[els.B, false]]);
    act(() => vi.advanceTimersByTime(EXIT_GRACE_MS - 1));
    expect(hook.result.current.live.has('B')).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(hook.result.current.live.has('B')).toBe(false);
  });

  it('respeta el cap', () => {
    const { hook, els, io } = setup(ORDER, 2);
    io().fire(ORDER.map((ch) => [els[ch], true]));
    act(() => vi.advanceTimersByTime(ENTER_DWELL_MS));
    expect([...hook.result.current.live].sort()).toEqual(['A', 'B']);
  });

  it('al desmontar desconecta el observer', () => {
    const { hook, io } = setup();
    const instance = io();
    hook.unmount();
    expect(instance.disconnect).toHaveBeenCalled();
  });
});

describe('useLazyStrips sin IntersectionObserver', () => {
  beforeEach(() => vi.stubGlobal('IntersectionObserver', undefined));
  afterEach(() => vi.unstubAllGlobals());

  it('marca todo visible de entrada', () => {
    const { hook } = setup();
    expect(hook.result.current.live.size).toBe(3);
  });

  it('el cap sigue rigiendo', () => {
    const { hook } = setup(ORDER, 1);
    expect([...hook.result.current.live]).toEqual(['A']);
  });
});
