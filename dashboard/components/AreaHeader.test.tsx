/**
 * AreaHeader a 360 px (F1 de app-mobile-first): la raíz se puede encoger para
 * que el nombre del área se recorte en vez de empujar al resto del header, y
 * el rótulo "Estación de monitoreo" solo aparece desde sm. jsdom no hace
 * layout: se afirman las clases que cada pieza DECLARA.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import es from '@/messages/es.json';

vi.mock('next/navigation', () => ({
  useRouter: () => routerStub,
}));
const routerStub = { refresh: () => {} };

// El selector tiene su propio test; acá solo importa el contenedor.
vi.mock('@/components/AreaSelector', () => ({
  AreaSelector: () => <button type="button">Sismicidad del Cinturón de Fuego del Pacífico Sur</button>,
}));

import { AreaHeader } from './AreaHeader';

afterEach(() => {
  cleanup();
});

function renderHeader() {
  return render(
    <NextIntlClientProvider locale="es-AR" messages={es}>
      <AreaHeader />
    </NextIntlClientProvider>,
  );
}

describe('AreaHeader — mobile', () => {
  it('con un área de más de 30 caracteres, la raíz puede encogerse', () => {
    const { container } = renderHeader();
    expect(container.firstElementChild).toHaveClass('min-w-0');
  });

  it('el rótulo "Estación de monitoreo" solo se muestra desde sm', () => {
    renderHeader();
    expect(screen.getByText(es.areas.monitoringStation)).toHaveClass('hidden', 'sm:inline');
  });
});
