/**
 * Autoguardado del muro: debounce, un solo PUT en vuelo con coalescencia,
 * errores sin revertir y flush al salir. `updateWall` se mockea con promesas
 * resueltas a mano para controlar el orden exacto de las respuestas.
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiStatusError } from '@/lib/auth';
import type { Wall, WallLayout } from '@/lib/types';
import { updateWall } from '@/lib/walls';
import { moveGroupTo } from '@/lib/wall-editor';
import { useWallAutosave, type AutosaveStatus } from './use-wall-autosave';

vi.mock('@/lib/walls', () => ({ updateWall: vi.fn() }));
const put = vi.mocked(updateWall);

function layoutWith(title: string): WallLayout {
  return {
    columns: [
      { groups: [{ key: 'g-a', title, channels: [{ channel: 'C1.MT05..BHZ', label: 'Santiago' }] }] },
      { groups: [] },
    ],
    showMetrics: false,
  };
}

function wall(id: string, layout: WallLayout): Wall {
  return { id, name: 'Andes', layout, created_at: '', updated_at: '' } as Wall;
}

/** Promesa controlable: el test decide cuándo y cómo responde el PUT. */
function deferred() {
  let resolve!: (v: Wall | null) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<Wall | null>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface Props {
  wallId: string | null;
  savedName: string;
  layout: WallLayout;
}

function setup(initial: Partial<Props> = {}) {
  const onSaved = vi.fn();
  const props: Props = { wallId: 'w1', savedName: 'Andes', layout: layoutWith('ANDES'), ...initial };
  const hook = renderHook((p: Props) => useWallAutosave({ ...p, onSaved }), { initialProps: props });
  return { ...hook, onSaved, props };
}

/** Deja correr las microtareas (then/finally del PUT) bajo fake timers. */
async function flushPromises() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

const sentLayout = (call: number) => (put.mock.calls[call][1] as { layout: WallLayout }).layout;
const status = (r: { current: { status: AutosaveStatus } }) => r.current.status;

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  put.mockReset();
});

describe('useWallAutosave — debounce', () => {
  it('no hace PUT al montar ni ante un no-op (misma referencia)', () => {
    const { rerender, props } = setup();
    act(() => vi.advanceTimersByTime(5000));
    rerender({ ...props }); // mismo layout por referencia
    act(() => vi.advanceTimersByTime(5000));
    expect(put).not.toHaveBeenCalled();
  });

  it('nada a 799 ms, un PUT a 800 ms', () => {
    put.mockReturnValue(deferred().promise);
    const { rerender, props } = setup();
    rerender({ ...props, layout: layoutWith('CENTRO') });
    act(() => vi.advanceTimersByTime(799));
    expect(put).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('tres cambios a 300 ms entre sí ⇒ un solo PUT con el último', () => {
    put.mockReturnValue(deferred().promise);
    const { rerender, props } = setup();
    rerender({ ...props, layout: layoutWith('L1') });
    act(() => vi.advanceTimersByTime(300));
    rerender({ ...props, layout: layoutWith('L2') });
    act(() => vi.advanceTimersByTime(300));
    const last = layoutWith('L3');
    rerender({ ...props, layout: last });
    act(() => vi.advanceTimersByTime(800));
    expect(put).toHaveBeenCalledTimes(1);
    expect(sentLayout(0).columns[0].groups[0].title).toBe('L3');
  });

  it('wallId null (muro nuevo) ⇒ inerte', () => {
    const { rerender, props } = setup({ wallId: null });
    rerender({ ...props, layout: layoutWith('OTRO') });
    act(() => vi.advanceTimersByTime(5000));
    expect(put).not.toHaveBeenCalled();
  });

  it('el name enviado es savedName (el confirmado), no se renombra en silencio', () => {
    put.mockReturnValue(deferred().promise);
    const { rerender, props } = setup({ savedName: 'Andes confirmado' });
    rerender({ ...props, layout: layoutWith('X') });
    act(() => vi.advanceTimersByTime(800));
    expect(put.mock.calls[0][0]).toBe('w1');
    expect((put.mock.calls[0][1] as { name: string }).name).toBe('Andes confirmado');
  });
});

describe('useWallAutosave — un PUT en vuelo + coalescencia', () => {
  it('con un PUT en vuelo, dos cambios no disparan otro; al resolver sale UNO con el último', async () => {
    const first = deferred();
    const second = deferred();
    put.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { rerender, props, onSaved, result } = setup();
    const l1 = layoutWith('L1');
    rerender({ ...props, layout: l1 });
    act(() => vi.advanceTimersByTime(800));
    expect(put).toHaveBeenCalledTimes(1);

    rerender({ ...props, layout: layoutWith('L2') });
    rerender({ ...props, layout: layoutWith('L3') });
    act(() => vi.advanceTimersByTime(800));
    expect(put).toHaveBeenCalledTimes(1); // cero PUT concurrentes

    const savedL1 = wall('w1', l1);
    first.resolve(savedL1);
    await flushPromises();
    expect(onSaved).toHaveBeenCalledWith(savedL1);
    expect(put).toHaveBeenCalledTimes(2);
    expect(sentLayout(1).columns[0].groups[0].title).toBe('L3');

    second.resolve(wall('w1', layoutWith('L3')));
    await flushPromises();
    expect(put).toHaveBeenCalledTimes(2);
    expect(status(result)).toBe('saved');
  });
});

describe('useWallAutosave — errores (nunca revierte)', () => {
  async function failWith(outcome: () => Promise<Wall | null>) {
    put.mockImplementationOnce(outcome);
    const h = setup();
    const local = layoutWith('LOCAL');
    h.rerender({ ...h.props, layout: local });
    act(() => vi.advanceTimersByTime(800));
    await flushPromises();
    return { ...h, local };
  }

  it('updateWall null (401) ⇒ needSession', async () => {
    const { result } = await failWith(() => Promise.resolve(null));
    expect(status(result)).toBe('needSession');
  });

  it('ApiStatusError 404 ⇒ notFound', async () => {
    const { result } = await failWith(() => Promise.reject(new ApiStatusError(404, 'gone')));
    expect(status(result)).toBe('notFound');
  });

  it.each([
    ['422', () => Promise.reject(new ApiStatusError(422, 'bad')), 'invalid', 'bad'],
    ['500', () => Promise.reject(new ApiStatusError(500, 'boom')), 'error', null],
    ['red', () => Promise.reject(new TypeError('Failed to fetch')), 'error', null],
  ])('%s ⇒ estado de error (con el motivo solo en 422), y retry() reenvía el último layout no confirmado ⇒ saved', async (_n, outcome, expected, detail) => {
    const { result, local, onSaved } = await failWith(outcome as () => Promise<Wall | null>);
    expect(status(result)).toBe(expected);
    expect(result.current.detail).toBe(detail);
    expect(onSaved).not.toHaveBeenCalled();

    put.mockResolvedValueOnce(wall('w1', local));
    act(() => result.current.retry());
    await flushPromises();
    expect(put).toHaveBeenCalledTimes(2);
    expect(sentLayout(1).columns[0].groups[0].title).toBe('LOCAL');
    expect(status(result)).toBe('saved');
  });
});

describe('useWallAutosave — flush al salir', () => {
  it('desmontaje con pendiente ⇒ PUT inmediato con keepalive', () => {
    put.mockReturnValue(deferred().promise);
    const { rerender, props, unmount } = setup();
    rerender({ ...props, layout: layoutWith('PEND') });
    unmount();
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0][2]).toEqual({ keepalive: true });
    expect(sentLayout(0).columns[0].groups[0].title).toBe('PEND');
  });

  it('cambio de wallId con pendiente ⇒ PUT con el layout y el id de A, nunca de B', () => {
    put.mockReturnValue(deferred().promise);
    const { rerender, props } = setup();
    rerender({ ...props, layout: layoutWith('DE-A') });
    rerender({ wallId: 'w2', savedName: 'Otro', layout: layoutWith('DE-B') });
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0][0]).toBe('w1');
    expect((put.mock.calls[0][1] as { name: string }).name).toBe('Andes');
    expect(sentLayout(0).columns[0].groups[0].title).toBe('DE-A');
    // El layout de B al cargar es la nueva base: no se guarda.
    act(() => vi.advanceTimersByTime(5000));
    expect(put).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['visibilitychange hidden', () => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    }],
    ['pagehide', () => window.dispatchEvent(new Event('pagehide'))],
  ])('%s ⇒ flush con keepalive', (_n, fire) => {
    put.mockReturnValue(deferred().promise);
    const { rerender, props } = setup();
    rerender({ ...props, layout: layoutWith('PEND') });
    act(() => fire());
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0][2]).toEqual({ keepalive: true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  });

  it('sin pendiente ⇒ ninguna petición al desmontar ni al ocultar', () => {
    const { unmount } = setup();
    act(() => window.dispatchEvent(new Event('pagehide')));
    unmount();
    expect(put).not.toHaveBeenCalled();
  });

  it('el payload pasa por stripGroupKeys: ningún grupo con key', () => {
    put.mockReturnValue(deferred().promise);
    const { rerender, props } = setup();
    // Movimiento real con keys: el grupo viaja a la columna 2 conservando su key.
    rerender({ ...props, layout: moveGroupTo(props.layout, { col: 0, group: 0 }, { col: 1, index: 0 }) });
    act(() => vi.advanceTimersByTime(800));
    const groups = sentLayout(0).columns.flatMap((c) => c.groups);
    expect(groups).toHaveLength(1);
    for (const g of groups) expect(g).not.toHaveProperty('key');
  });
});
