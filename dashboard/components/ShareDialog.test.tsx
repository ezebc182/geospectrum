import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import es from '@/messages/es.json';
import { ShareDialog } from './ShareDialog';

const { shareWallMock, unshareWallMock } = vi.hoisted(() => ({
  shareWallMock: vi.fn(),
  unshareWallMock: vi.fn(),
}));

vi.mock('@/lib/walls', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/walls')>()),
  shareWall: shareWallMock,
  unshareWall: unshareWallMock,
}));

const T = es.charts.spectrogramsPage.wall.shareDialog;
const TOKEN_A = 'A'.repeat(22);
const TOKEN_B = 'B'.repeat(22);
const onSharedChange = vi.fn();

function renderDialog(isShared = false) {
  render(
    <NextIntlClientProvider locale="es-AR" messages={es}>
      <ShareDialog open onOpenChange={vi.fn()} wallId="w1" isShared={isShared} onSharedChange={onSharedChange} />
    </NextIntlClientProvider>
  );
}

const status = () => screen.getByTestId('share-status').textContent;
const link = () => (screen.getByLabelText(T.linkLabel) as HTMLInputElement).value;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ShareDialog', () => {
  it('activar → muestra el enlace con el token en el fragmento y el estado activo', async () => {
    shareWallMock.mockResolvedValue({ token: TOKEN_A });
    renderDialog();
    expect(status()).toBe(T.statusOff);

    fireEvent.click(screen.getByRole('button', { name: T.activate }));

    await waitFor(() => expect(status()).toBe(T.statusOn));
    expect(link()).toBe(`${window.location.origin}/spectrograms/shared#${TOKEN_A}`);
    expect(shareWallMock).toHaveBeenCalledWith('w1');
    expect(onSharedChange).toHaveBeenCalledWith(true);
  });

  it('copiar escribe el enlace en el portapapeles', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    shareWallMock.mockResolvedValue({ token: TOKEN_A });
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: T.activate }));
    await screen.findByLabelText(T.linkLabel);

    fireEvent.click(screen.getByRole('button', { name: T.copy }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/spectrograms/shared#${TOKEN_A}`));
    expect(await screen.findByRole('button', { name: T.copied })).toBeTruthy();
  });

  it('rotar reemplaza el enlace por uno nuevo', async () => {
    shareWallMock.mockResolvedValueOnce({ token: TOKEN_A }).mockResolvedValueOnce({ token: TOKEN_B });
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: T.activate }));
    await screen.findByLabelText(T.linkLabel);

    fireEvent.click(screen.getByRole('button', { name: T.rotate }));

    await waitFor(() => expect(link()).toContain(TOKEN_B));
    expect(shareWallMock).toHaveBeenCalledTimes(2);
  });

  it('ya compartido al abrir: estado activo sin token visible, ofrece rotar y revocar', () => {
    renderDialog(true);
    expect(status()).toBe(T.statusOnNoToken);
    expect(screen.queryByLabelText(T.linkLabel)).toBeNull();
    expect(screen.getByRole('button', { name: T.rotate })).toBeTruthy();
    expect(screen.getByRole('button', { name: T.revoke })).toBeTruthy();
  });

  it('revocar desactiva y avisa el nuevo estado', async () => {
    unshareWallMock.mockResolvedValue(true);
    renderDialog(true);

    fireEvent.click(screen.getByRole('button', { name: T.revoke }));

    await waitFor(() => expect(onSharedChange).toHaveBeenCalledWith(false));
    expect(unshareWallMock).toHaveBeenCalledWith('w1');
  });

  it('sin sesión o con error lo dice y no cambia el estado', async () => {
    shareWallMock.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('x'));
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: T.activate }));
    expect(await screen.findByRole('alert')).toHaveTextContent(T.needSession);

    fireEvent.click(screen.getByRole('button', { name: T.activate }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(T.failed));
    expect(status()).toBe(T.statusOff);
    expect(onSharedChange).not.toHaveBeenCalled();
  });
});
