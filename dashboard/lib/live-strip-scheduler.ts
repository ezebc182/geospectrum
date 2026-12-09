/**
 * Planificador puro del montaje perezoso de tiras (F2 de espectrogramas-muro-editor).
 *
 * Decide qué tiras de un muro tienen WS + historial abiertos. Puro a propósito:
 * jsdom no hace layout, así que toda la lógica que importa se testea acá y el
 * hook (`use-lazy-strips`) solo cablea el IntersectionObserver y un timer.
 */

/** Margen vertical del viewport: la tira empieza a contar antes de entrar. */
export const ROOT_MARGIN = '200px 0px';
/** Tiempo visible antes de montar: un scroll rápido que pasa de largo no abre WS. */
export const ENTER_DWELL_MS = 300;
/** Gracia tras salir: volver a subir enseguida no reconecta. */
export const EXIT_GRACE_MS = 5000;
/** Tope duro de tiras vivas simultáneas en móvil (OQ5). */
export const MOBILE_MAX_LIVE_STRIPS = 12;

export interface ScheduleInput {
  /** Canales en orden de DOM. */
  order: string[];
  /** Instante en que entró al viewport ampliado; null o ausente = afuera. */
  visibleSince: Map<string, number | null>;
  /** Última vez que se lo vio (para la gracia de salida). */
  lastVisibleAt: Map<string, number>;
  /** Vivas ahora. */
  current: Set<string>;
  now: number;
  cap?: number;
}

export interface ScheduleResult {
  live: Set<string>;
  /** Milisegundos hasta el próximo vencimiento de dwell o gracia; null = nada pendiente. */
  nextWakeMs: number | null;
}

export function scheduleLiveStrips({
  order,
  visibleSince,
  lastVisibleAt,
  current,
  now,
  cap,
}: ScheduleInput): ScheduleResult {
  let nextWake: number | null = null;
  const wakeAt = (t: number) => {
    const ms = t - now;
    if (nextWake === null || ms < nextWake) nextWake = ms;
  };

  const candidates: string[] = [];
  for (const ch of order) {
    const since = visibleSince.get(ch) ?? null;
    if (since !== null) {
      const due = since + ENTER_DWELL_MS;
      if (now >= due || current.has(ch)) candidates.push(ch);
      else wakeAt(due);
    } else if (current.has(ch)) {
      const due = (lastVisibleAt.get(ch) ?? -Infinity) + EXIT_GRACE_MS;
      if (now < due) {
        candidates.push(ch);
        wakeAt(due);
      }
    }
  }

  // Estabilidad: primero las que ya están vivas (no se corta una para abrir otra),
  // después el resto en orden de DOM.
  const ranked =
    cap === undefined
      ? candidates
      : [...candidates.filter((c) => current.has(c)), ...candidates.filter((c) => !current.has(c))];
  const live = new Set(cap === undefined ? ranked : ranked.slice(0, Math.max(0, cap)));
  return { live, nextWakeMs: nextWake };
}
