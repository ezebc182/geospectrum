import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import es from '@/messages/es.json';
import { ApiStatusError } from '@/lib/auth';
import { ImportDialog } from './ImportDialog';

const LAYOUT = {
  columns: [{ groups: [{ title: 'ASIA', channels: [{ channel: 'IU.MAJO.00.BHZ', label: 'Tokyo' }] }] }],
  showMetrics: false,
};

const { importWallMock, wallProps } = vi.hoisted(() => ({
  importWallMock: vi.fn(),
  wallProps: [] as Array<{ maxLiveStrips?: number }>,
}));

vi.mock('@/lib/walls', () => ({ importWall: importWallMock }));
vi.mock('./SpectronetWall', () => ({
  SpectronetWall: (props: { maxLiveStrips?: number }) => {
    wallProps.push(props);
    return <div data-testid="import-preview-wall" />;
  },
}));

const onImported = vi.fn();
const onOpenChange = vi.fn();

function renderDialog() {
  render(
    <NextIntlClientProvider locale="es-AR" messages={es}>
      <ImportDialog open onOpenChange={onOpenChange} onImported={onImported} />
    </NextIntlClientProvider>
  );
}

/** Un File mínimo: `text` es espía para probar que un archivo grande NO se lee. */
function fakeFile(text: string, size = text.length) {
  return { name: 'muro.json', size, text: vi.fn(() => Promise.resolve(text)) } as unknown as File & {
    text: ReturnType<typeof vi.fn>;
  };
}

function pick(file: File) {
  fireEvent.change(screen.getByLabelText('Archivo del muro'), { target: { files: [file] } });
}

const fileText = (name = 'Andes') =>
  JSON.stringify({ format: 'geospectrum.wall', version: 1, name, layout: LAYOUT });

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  wallProps.length = 0;
});

describe('ImportDialog', () => {
  it('archivo > 64 KB: error sin leerlo ni llamar al servidor', async () => {
    renderDialog();
    const file = fakeFile('{}', 64 * 1024 + 1);
    pick(file);
    expect(await screen.findByRole('alert')).toHaveTextContent('El archivo supera 64 KB.');
    expect(file.text).not.toHaveBeenCalled();
    expect(importWallMock).not.toHaveBeenCalled();
  });

  it('JSON roto: error legible, no lanza, no llama al servidor', async () => {
    renderDialog();
    pick(fakeFile('{roto'));
    expect(await screen.findByRole('alert')).toHaveTextContent('El archivo no es un JSON válido.');
    expect(importWallMock).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Crear muro' })).toBeDisabled();
  });

  it('preview con rechazos (dry_run), sin tiras vivas; crea SOLO al confirmar', async () => {
    importWallMock.mockResolvedValueOnce({
      name: 'Andes',
      layout: LAYOUT,
      rejected: [
        { channel: 'XX.NADA..BHZ', reason: 'notAllowed' },
        { channel: 'IU.MAJO.00.BHZ', reason: 'duplicate' },
      ],
    });
    renderDialog();
    pick(fakeFile(fileText()));

    expect(await screen.findByText('2 canales no se importarán')).toBeTruthy();
    expect(screen.getByText('XX.NADA..BHZ').parentElement).toHaveTextContent('fuera del catálogo');
    expect(screen.getByText('IU.MAJO.00.BHZ').parentElement).toHaveTextContent('duplicado');
    expect(importWallMock).toHaveBeenCalledTimes(1);
    expect(importWallMock).toHaveBeenCalledWith(expect.objectContaining({ name: 'Andes' }), { dryRun: true });
    expect(wallProps.at(-1)?.maxLiveStrips).toBe(0);

    const created = { id: 'w9', name: 'Andes', layout: LAYOUT, created_at: '', updated_at: '', rejected: [] };
    importWallMock.mockResolvedValueOnce(created);
    fireEvent.click(screen.getByRole('button', { name: 'Crear muro' }));

    await waitFor(() => expect(onImported).toHaveBeenCalledWith(created));
    expect(importWallMock).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Andes' }), { dryRun: false });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('cancelar después de la preview no crea nada', async () => {
    importWallMock.mockResolvedValueOnce({ name: 'Andes', layout: LAYOUT, rejected: [] });
    renderDialog();
    pick(fakeFile(fileText()));
    expect(await screen.findByText('Todos los canales se importarán.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(importWallMock).toHaveBeenCalledTimes(1);
    expect(importWallMock).not.toHaveBeenCalledWith(expect.anything(), { dryRun: false });
    expect(onImported).not.toHaveBeenCalled();
  });

  it('el nombre del archivo se muestra como texto literal, nunca como HTML', async () => {
    const evil = '<img src=x onerror=alert(1)>';
    importWallMock.mockResolvedValueOnce({ name: evil, layout: LAYOUT, rejected: [] });
    renderDialog();
    pick(fakeFile(fileText(evil)));

    const name = await screen.findByTestId('import-name');
    expect(name.textContent).toBe(evil);
    expect(document.querySelector('img')).toBeNull();
  });

  it('422 del servidor: muestra el motivo y no habilita crear', async () => {
    importWallMock.mockRejectedValueOnce(new ApiStatusError(422, 'layout inválido en columns'));
    renderDialog();
    pick(fakeFile(fileText()));
    expect(await screen.findByRole('alert')).toHaveTextContent('layout inválido en columns');
    expect(screen.getByRole('button', { name: 'Crear muro' })).toBeDisabled();
  });
});
