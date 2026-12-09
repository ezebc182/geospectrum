import { describe, expect, it } from 'vitest';
import {
  ENTER_DWELL_MS,
  EXIT_GRACE_MS,
  MOBILE_MAX_LIVE_STRIPS,
  ROOT_MARGIN,
  scheduleLiveStrips,
} from './live-strip-scheduler';

const NOW = 100_000;

/** Atajo: arma la entrada con mapas vacíos y pisa lo que pida el caso. */
function run(input: {
  order: string[];
  visibleSince?: Record<string, number | null>;
  lastVisibleAt?: Record<string, number>;
  current?: string[];
  now?: number;
  cap?: number;
}) {
  return scheduleLiveStrips({
    order: input.order,
    visibleSince: new Map(Object.entries(input.visibleSince ?? {})),
    lastVisibleAt: new Map(Object.entries(input.lastVisibleAt ?? {})),
    current: new Set(input.current ?? []),
    now: input.now ?? NOW,
    cap: input.cap,
  });
}

describe('constantes del montaje perezoso', () => {
  it('son las del design', () => {
    expect(ROOT_MARGIN).toBe('200px 0px');
    expect(ENTER_DWELL_MS).toBe(300);
    expect(EXIT_GRACE_MS).toBe(5000);
    expect(MOBILE_MAX_LIVE_STRIPS).toBe(12);
  });
});

describe('scheduleLiveStrips', () => {
  it('dwell no cumplido → la tira NO está viva y se agenda el vencimiento', () => {
    const r = run({ order: ['A'], visibleSince: { A: NOW - 120 } });
    expect(r.live.has('A')).toBe(false);
    expect(r.nextWakeMs).toBe(ENTER_DWELL_MS - 120);
  });

  it('dwell cumplido → viva', () => {
    const r = run({ order: ['A'], visibleSince: { A: NOW - ENTER_DWELL_MS } });
    expect(r.live.has('A')).toBe(true);
    expect(r.nextWakeMs).toBeNull();
  });

  it('una tira ya viva y visible sigue viva aunque su dwell se haya reiniciado', () => {
    const r = run({ order: ['A'], visibleSince: { A: NOW - 10 }, current: ['A'] });
    expect(r.live.has('A')).toBe(true);
  });

  it('viva y fuera de vista hace menos que la gracia → sigue viva, despierta al vencer', () => {
    const r = run({
      order: ['B'],
      visibleSince: { B: null },
      lastVisibleAt: { B: NOW - 2000 },
      current: ['B'],
    });
    expect(r.live.has('B')).toBe(true);
    expect(r.nextWakeMs).toBe(EXIT_GRACE_MS - 2000);
  });

  it('vencida la gracia → cae', () => {
    const r = run({
      order: ['B'],
      visibleSince: { B: null },
      lastVisibleAt: { B: NOW - EXIT_GRACE_MS },
      current: ['B'],
    });
    expect(r.live.has('B')).toBe(false);
  });

  it('una tira que nunca estuvo viva y está fuera de vista no revive por la gracia', () => {
    const r = run({ order: ['C'], visibleSince: { C: null }, lastVisibleAt: { C: NOW - 100 } });
    expect(r.live.has('C')).toBe(false);
  });

  it('con cap se priorizan las ya vivas y después el orden del DOM', () => {
    const visible = Object.fromEntries(['A', 'B', 'C', 'D'].map((c) => [c, NOW - 1000]));
    const r = run({ order: ['A', 'B', 'C', 'D'], visibleSince: visible, current: ['D'], cap: 2 });
    expect([...r.live].sort()).toEqual(['A', 'D']);
  });

  it('el cap es exacto: con cap igual a las candidatas entran todas', () => {
    const visible = Object.fromEntries(['A', 'B', 'C'].map((c) => [c, NOW - 1000]));
    const r = run({ order: ['A', 'B', 'C'], visibleSince: visible, cap: 3 });
    expect(r.live.size).toBe(3);
  });

  it('nunca live.size > cap, aunque haya más vivas que el cap', () => {
    const chans = Array.from({ length: 30 }, (_, i) => `CH${i}`);
    const visible = Object.fromEntries(chans.map((c) => [c, NOW - 1000]));
    const r = run({ order: chans, visibleSince: visible, current: chans, cap: 12 });
    expect(r.live.size).toBe(12);
  });

  it('sin cap entran todas las candidatas', () => {
    const chans = Array.from({ length: 120 }, (_, i) => `CH${i}`);
    const visible = Object.fromEntries(chans.map((c) => [c, NOW - 1000]));
    expect(run({ order: chans, visibleSince: visible }).live.size).toBe(120);
  });

  it('nextWakeMs es el vencimiento MÁS próximo entre dwell y gracia', () => {
    const r = run({
      order: ['A', 'B'],
      visibleSince: { A: NOW - 100, B: null },
      lastVisibleAt: { B: NOW - 4900 },
      current: ['B'],
    });
    expect(r.nextWakeMs).toBe(100); // gracia de B vence en 100, dwell de A en 200
  });
});
