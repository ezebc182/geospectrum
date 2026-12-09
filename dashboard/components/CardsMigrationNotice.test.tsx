/**
 * Aviso de la migración Tarjetas → "Mis estaciones" (F4): lista lo NO
 * migrado con su motivo y se puede descartar. Texto plano, nunca HTML.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import es from '@/messages/es.json';
import type { SeismicCity } from '@/lib/seismic-cities';
import { CardsMigrationNotice, type CardsMigrationOutcome } from './CardsMigrationNotice';

const city = (id: string, name: string): SeismicCity => ({
  id,
  name,
  country: 'X',
  lat: 0,
  lon: 0,
  population: 0,
  riskLevel: 'high',
});

function renderNotice(outcome: CardsMigrationOutcome, onDismiss = vi.fn()) {
  render(
    <NextIntlClientProvider locale="es-AR" messages={es}>
      <CardsMigrationNotice outcome={outcome} onDismiss={onDismiss} />
    </NextIntlClientProvider>
  );
  return onDismiss;
}

afterEach(cleanup);

describe('CardsMigrationNotice', () => {
  it('3 con canal + 1 sin canal + 1 lugar libre: cuenta lo migrado y lista lo que no, con motivo', () => {
    renderNotice({
      status: 'done',
      wallName: 'Mis estaciones',
      migrated: 3,
      skipped: [
        { city: city('quito', 'Quito'), reason: 'noLiveChannel' },
        { city: city('custom-casa', 'Mi casa'), reason: 'customPlace' },
      ],
    });
    const notice = screen.getByRole('status');
    expect(notice.textContent).toContain('Mis estaciones');
    expect(notice.textContent).toContain('3 estaciones');
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toEqual([
      expect.stringMatching(/Quito.*sin canal en vivo/),
      expect.stringMatching(/Mi casa.*lugar libre/),
    ]);
  });

  it('un nombre con HTML se muestra como texto', () => {
    renderNotice({
      status: 'nothing',
      skipped: [{ city: city('custom-x', '<img src=x onerror=alert(1)>'), reason: 'customPlace' }],
    });
    expect(screen.getByRole('status').querySelector('img')).toBeNull();
    expect(screen.getByRole('listitem').textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('error: avisa que se reintenta y no lista nada', () => {
    renderNotice({ status: 'error' });
    expect(screen.getByRole('status').textContent).toMatch(/próximo ingreso/);
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('se descarta con un botón táctil', () => {
    const onDismiss = renderNotice({ status: 'error' });
    const button = screen.getByRole('button', { name: 'Cerrar aviso' });
    expect(button.className).toMatch(/min-h-11/);
    fireEvent.click(button);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
