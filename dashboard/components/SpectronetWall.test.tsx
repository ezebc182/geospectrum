import { act, render as rtlRender, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ENTER_DWELL_MS, EXIT_GRACE_MS, MOBILE_MAX_LIVE_STRIPS } from '@/lib/live-strip-scheduler';
import { IntlTestProvider } from '@/lib/test-intl';
import en from '@/messages/en.json';
import { SpectronetWall, computeStripWidth } from './SpectronetWall';

// useWallLabel necesita el provider de next-intl (traduce los títulos de región)
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: IntlTestProvider });

/** Cuenta canvases montados a la vez (cada uno = un WS + fetch en la app real). */
const mounts = { now: 0, max: 0 };
function CanvasCounter({ channel }: { channel: string }) {
  useEffect(() => {
    mounts.now += 1;
    mounts.max = Math.max(mounts.max, mounts.now);
    return () => {
      mounts.now -= 1;
    };
  }, []);
  return <div data-testid="live-canvas" data-channel={channel} />;
}

vi.mock('./SpectronetStrip', () => ({
  SPECTRONET_LABEL_WIDTH: 96,
  SpectronetStrip: ({
    channel,
    label,
    metricsLine,
    live = true,
  }: {
    channel: string;
    label: string;
    metricsLine?: string | null;
    live?: boolean;
  }) => (
    <div data-testid="strip" data-channel={channel} data-metrics-line={metricsLine ?? ''}>
      {label}
      {live ? <CanvasCounter channel={channel} /> : null}
    </div>
  ),
}));

const METRICS = {
  'IU.LCO..BHZ': {
    channel: 'IU.LCO..BHZ',
    endtime: '2026-08-21T14:32:10.000000Z',
    rsam: 123.4,
    freq_hz: 2.4,
    fi: -0.12,
    peak_db: 87.3,
    events_hour: 3,
  },
};

/** Fijo para que la latencía del formateo sea determinista (8 s). */
const NOW_MS = Date.parse('2026-08-21T14:32:18.000Z');

const wall = {
  id: 'global',
  name: 'Global',
  layout: {
    columns: [
      {
        groups: [
          {
            title: 'SUDAMÉRICA',
            channels: [
              { channel: 'IU.LCO..BHZ', label: 'Santiago' },
              { channel: 'II.NNA.00.BHZ', label: 'Lima' },
            ],
          },
        ],
      },
      { groups: [{ title: 'OCEANÍA', channels: [{ channel: 'NZ.BKZ.10.HHZ', label: 'Auckland' }] }] },
    ],
    showMetrics: false,
  },
};

/** El mismo muro con el flag showMetrics parametrizado. */
const makeWall = (showMetrics: boolean) => ({
  ...wall,
  layout: { ...wall.layout, showMetrics },
});

describe('SpectronetWall — banda de métricas', () => {
  it('con showMetrics pasa la banda formateada a la tira que tiene métricas', () => {
    render(
      <SpectronetWall
        wall={makeWall(true)}
        stripWidth={240}
        stripHeight={28}
        metrics={METRICS}
        nowMs={NOW_MS}
      />
    );

    const strips = screen.getAllByTestId('strip');
    const lco = strips.find((s) => s.getAttribute('data-channel') === 'IU.LCO..BHZ');
    expect(lco?.getAttribute('data-metrics-line')).toBe('RSAM 123 · FI -0.12 · 8s');
  });

  it('los canales sin métricas quedan sin banda, no rompen el muro', () => {
    render(
      <SpectronetWall
        wall={makeWall(true)}
        stripWidth={240}
        stripHeight={28}
        metrics={METRICS}
        nowMs={NOW_MS}
      />
    );

    const strips = screen.getAllByTestId('strip');
    const lima = strips.find((s) => s.getAttribute('data-channel') === 'II.NNA.00.BHZ');
    expect(lima?.getAttribute('data-metrics-line')).toBe('');
  });

  it('sin showMetrics no pasa banda aunque haya métricas', () => {
    render(
      <SpectronetWall
        wall={makeWall(false)}
        stripWidth={240}
        stripHeight={28}
        metrics={METRICS}
        nowMs={NOW_MS}
      />
    );

    const strips = screen.getAllByTestId('strip');
    const lco = strips.find((s) => s.getAttribute('data-channel') === 'IU.LCO..BHZ');
    expect(lco?.getAttribute('data-metrics-line')).toBe('');
  });
});

describe('SpectronetWall', () => {
  it('renderiza columnas con encabezados de grupo y una tira por canal', () => {
    render(<SpectronetWall wall={wall} stripWidth={240} stripHeight={28} />);
    expect(screen.getByText('SUDAMÉRICA')).toBeTruthy();
    expect(screen.getByText('OCEANÍA')).toBeTruthy();
    expect(screen.getAllByTestId('strip')).toHaveLength(3);
  });

  it('las tiras de un grupo van apiladas sin gap (contenedor gap-0)', () => {
    render(<SpectronetWall wall={wall} stripWidth={240} stripHeight={28} />);
    const group = screen.getByTestId('wall-group-SUDAMÉRICA');
    expect(group.className).toContain('gap-0');
  });
});

/** IO falso mínimo: jsdom no tiene IntersectionObserver ni layout. */
class FakeIO {
  static last: FakeIO;
  observed: Element[] = [];
  constructor(
    public cb: (e: Array<{ target: Element; isIntersecting: boolean }>) => void,
    public options?: { root?: Element | null }
  ) {
    FakeIO.last = this;
  }
  observe = (el: Element) => void this.observed.push(el);
  unobserve = (el: Element) => void (this.observed = this.observed.filter((x) => x !== el));
  disconnect = () => void (this.observed = []);
  fire(targets: Element[], isIntersecting: boolean) {
    act(() => this.cb(targets.map((target) => ({ target, isIntersecting }))));
  }
}

/** Muro de 120 canales en 6 columnas de 20, como el tope del layout. */
const BIG_WALL = {
  id: 'big',
  name: 'Big',
  layout: {
    showMetrics: false,
    columns: Array.from({ length: 6 }, (_, c) => ({
      groups: [
        {
          title: `COL${c}`,
          channels: Array.from({ length: 20 }, (_, i) => ({
            channel: `XX.S${c * 20 + i}..BHZ`,
            label: `S${c * 20 + i}`,
          })),
        },
      ],
    })),
  },
};

describe('SpectronetWall — montaje perezoso y tope', () => {
  beforeEach(() => {
    mounts.now = 0;
    mounts.max = 0;
    vi.useFakeTimers();
    vi.stubGlobal('IntersectionObserver', FakeIO);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('muro de 120 todo visible con maxLiveStrips=12 → nunca más de 12 canvases', () => {
    render(<SpectronetWall wall={BIG_WALL} stripWidth={240} stripHeight={28} maxLiveStrips={MOBILE_MAX_LIVE_STRIPS} />);
    expect(FakeIO.last.observed).toHaveLength(120);
    FakeIO.last.fire(FakeIO.last.observed, true);
    act(() => vi.advanceTimersByTime(ENTER_DWELL_MS));
    expect(screen.getAllByTestId('live-canvas')).toHaveLength(12);
    expect(screen.getAllByTestId('strip')).toHaveLength(120);
    expect(mounts.max).toBe(12);
  });

  it('una tira que sale y vence la gracia se desmonta', () => {
    render(<SpectronetWall wall={BIG_WALL} stripWidth={240} stripHeight={28} />);
    const all = [...FakeIO.last.observed];
    FakeIO.last.fire(all.slice(0, 3), true);
    act(() => vi.advanceTimersByTime(ENTER_DWELL_MS));
    expect(screen.getAllByTestId('live-canvas')).toHaveLength(3);
    FakeIO.last.fire([all[0]], false);
    act(() => vi.advanceTimersByTime(EXIT_GRACE_MS));
    const live = screen.getAllByTestId('live-canvas').map((n) => n.getAttribute('data-channel'));
    expect(live).toEqual(['XX.S1..BHZ', 'XX.S2..BHZ']);
  });

  it('sin maxLiveStrips (cartelera) no hay tope: todo lo visible se monta', () => {
    render(<SpectronetWall wall={BIG_WALL} stripWidth={240} stripHeight={28} />);
    FakeIO.last.fire(FakeIO.last.observed, true);
    act(() => vi.advanceTimersByTime(ENTER_DWELL_MS));
    expect(screen.getAllByTestId('live-canvas')).toHaveLength(120);
  });
});

describe('SpectronetWall — columna activa (móvil < 640 px)', () => {
  beforeEach(() => {
    mounts.now = 0;
    mounts.max = 0;
    vi.useFakeTimers();
    vi.stubGlobal('IntersectionObserver', FakeIO);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('con columna activa 3 solo se montan las tiras de esa columna', () => {
    render(<SpectronetWall wall={BIG_WALL} stripHeight={28} activeColumn={2} />);
    FakeIO.last.fire(FakeIO.last.observed, true);
    act(() => vi.advanceTimersByTime(ENTER_DWELL_MS));
    const channels = screen.getAllByTestId('strip').map((n) => n.getAttribute('data-channel'));
    expect(channels).toHaveLength(20);
    expect(channels.every((ch) => /^XX\.S(4\d|5\d)\.\.BHZ$/.test(ch ?? ''))).toBe(true);
    // Ninguna tira de la columna 1 abre WS.
    const live = screen.getAllByTestId('live-canvas').map((n) => n.getAttribute('data-channel'));
    expect(live.some((ch) => ch === 'XX.S0..BHZ')).toBe(false);
    expect(live).toHaveLength(20);
  });

  it('sin columna activa se renderizan todas', () => {
    render(<SpectronetWall wall={BIG_WALL} stripHeight={28} />);
    expect(screen.getAllByTestId('strip')).toHaveLength(120);
  });
});

describe('SpectronetWall — raíz del observer', () => {
  beforeEach(() => vi.stubGlobal('IntersectionObserver', FakeIO));
  afterEach(() => vi.unstubAllGlobals());

  function stubMobile() {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: true,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    );
  }

  it('ancho fijo en móvil: el muro scrollea solo, el observer usa su contenedor como root', () => {
    stubMobile();
    render(<SpectronetWall wall={wall} stripWidth={240} stripHeight={28} />);
    const root = FakeIO.last.options?.root;
    expect(root).toBeInstanceOf(HTMLElement);
    expect(root).toBe(screen.getByTestId('spectronet-wall'));
  });

  it('ancho fluido (página): scrollea la página, root = viewport', () => {
    stubMobile();
    render(<SpectronetWall wall={wall} stripHeight={28} />);
    expect(FakeIO.last.options?.root ?? null).toBeNull();
  });

  it('ancho fijo en desktop: root = viewport', () => {
    render(<SpectronetWall wall={wall} stripWidth={240} stripHeight={28} />);
    expect(FakeIO.last.options?.root ?? null).toBeNull();
  });
});

describe('computeStripWidth', () => {
  // padding 12*2 y gap 12 del contenedor; etiqueta de 96 px.
  it('una columna ocupa todo el ancho del contenedor', () => {
    expect(computeStripWidth({ containerWidth: 360, columns: 1, fitAll: false })).toBe(360 - 24 - 96);
  });
  it('pantalla grande: todas las columnas entran sin scroll X aunque queden angostas', () => {
    const w = computeStripWidth({ containerWidth: 1200, columns: 8, fitAll: true });
    expect((w + 96) * 8 + 12 * 7 + 24).toBeLessThanOrEqual(1200);
  });
  it('tablet: las columnas no bajan del mínimo (scroll X dentro del contenedor)', () => {
    const w = computeStripWidth({ containerWidth: 700, columns: 5, fitAll: false });
    expect(w + 96).toBeGreaterThanOrEqual(240);
  });
  it('sin medir todavía devuelve un ancho positivo', () => {
    expect(computeStripWidth({ containerWidth: 0, columns: 3, fitAll: false })).toBeGreaterThan(0);
  });
});

describe('SpectronetWall — títulos de región traducidos', () => {
  const wall = {
    id: 'global',
    name: 'Global',
    layout: {
      showMetrics: false,
      columns: [{ groups: [{ title: 'SUDAMÉRICA', channels: [] }, { title: 'Mis volcanes', channels: [] }] }],
    },
  } as unknown as Parameters<typeof SpectronetWall>[0]['wall'];

  it('en inglés traduce la región del sistema y deja el título libre tal cual', () => {
    rtlRender(<SpectronetWall wall={wall} stripWidth={240} stripHeight={28} />, {
      wrapper: ({ children }) => (
        <IntlTestProvider locale="en-US" messages={en}>
          {children}
        </IntlTestProvider>
      ),
    });
    expect(screen.getByText('SOUTH AMERICA')).toBeTruthy();
    expect(screen.getByText('Mis volcanes')).toBeTruthy();
    expect(screen.queryByText('SUDAMÉRICA')).toBeNull();
  });
});
