import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import es from '@/messages/es.json';
import { ApiStatusError } from '@/lib/auth';

const { getSharedWallMock, createWallMock, listWallsMock, routerMock, wallProps } = vi.hoisted(() => ({
  getSharedWallMock: vi.fn(),
  createWallMock: vi.fn(),
  listWallsMock: vi.fn(),
  routerMock: { push: vi.fn(), replace: vi.fn() },
  wallProps: [] as Array<{ maxLiveStrips?: number }>,
}));

vi.mock('next/navigation', () => ({ useRouter: () => routerMock }));
vi.mock('@/lib/walls', () => ({
  getSharedWall: getSharedWallMock,
  createWall: createWallMock,
  listWalls: listWallsMock,
}));
vi.mock('@/components/SpectronetWall', () => ({
  SpectronetWall: (props: { maxLiveStrips?: number }) => {
    wallProps.push(props);
    return <div data-testid="shared-preview-wall" />;
  },
}));

import SharedWallPage from './page';

const T = es.charts.spectrogramsPage.wall.sharedPage;
const TOKEN = 'AbCdEfGhIjKlMnOpQrSt_-';
const LAYOUT = {
  columns: [{ groups: [{ title: 'ASIA', channels: [{ channel: 'IU.MAJO.00.BHZ', label: 'Tokyo' }] }] }],
  showMetrics: false,
};

function renderPage(hash = `#${TOKEN}`) {
  window.location.hash = hash;
  render(
    <NextIntlClientProvider locale="es-AR" messages={es}>
      <SharedWallPage />
    </NextIntlClientProvider>
  );
}

beforeEach(() => listWallsMock.mockResolvedValue([]));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  wallProps.length = 0;
  window.location.hash = '';
});

describe('página del enlace compartido', () => {
  it('lee el token del FRAGMENTO y muestra nombre + preview sin tiras vivas', async () => {
    getSharedWallMock.mockResolvedValue({ name: 'Andes', layout: LAYOUT });
    renderPage();

    expect(await screen.findByTestId('shared-name')).toHaveTextContent('Andes');
    expect(getSharedWallMock).toHaveBeenCalledWith(TOKEN);
    expect(wallProps.at(-1)?.maxLiveStrips).toBe(0);
  });

  it('404 y 429 muestran mensajes DISTINTOS', async () => {
    expect(T.notFound).not.toBe(T.tooManyAttempts);

    getSharedWallMock.mockRejectedValue(new ApiStatusError(404, 'Shared wall not found'));
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent(T.notFound);
    cleanup();

    getSharedWallMock.mockRejectedValue(new ApiStatusError(429, 'Too many attempts'));
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent(T.tooManyAttempts);
  });

  it('fragmento con formato inválido: el mismo mensaje del 404, sin ir al servidor', async () => {
    renderPage('#no-es-un-token');
    expect(await screen.findByRole('alert')).toHaveTextContent(T.notFound);
    expect(getSharedWallMock).not.toHaveBeenCalled();
  });

  it('importa la copia SOLO al confirmar y abre el Editor en el muro nuevo', async () => {
    getSharedWallMock.mockResolvedValue({ name: 'Andes', layout: LAYOUT });
    createWallMock.mockResolvedValue({ id: 'w-new', name: 'Andes', layout: LAYOUT, created_at: '', updated_at: '' });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: T.import }));
    expect(createWallMock).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole('button', { name: T.importConfirm }));

    await waitFor(() => expect(createWallMock).toHaveBeenCalledWith({ name: 'Andes', layout: LAYOUT }));
    await waitFor(() => expect(routerMock.push).toHaveBeenCalledWith('/spectrograms?tab=editor&wall=w-new'));
    expect(listWallsMock).toHaveBeenCalled();
  });

  it('cancelar la confirmación no crea nada', async () => {
    getSharedWallMock.mockResolvedValue({ name: 'Andes', layout: LAYOUT });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: T.import }));
    fireEvent.click(await screen.findByRole('button', { name: T.cancel }));

    expect(createWallMock).not.toHaveBeenCalled();
    expect(routerMock.push).not.toHaveBeenCalled();
  });

  it('nombre tomado (409): lo explica y no navega', async () => {
    getSharedWallMock.mockResolvedValue({ name: 'Andes', layout: LAYOUT });
    createWallMock.mockRejectedValue(new ApiStatusError(409, "Wall 'Andes' already exists"));
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: T.import }));
    fireEvent.click(await screen.findByRole('button', { name: T.importConfirm }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Ya tiene un muro llamado «Andes»');
    expect(routerMock.push).not.toHaveBeenCalled();
  });
});
