import { vi } from 'vitest';

// Estado compartido del "R2 falso". Los vi.mock de cada test file
// hacen `await import('./r2Mock.js')` dentro de su factory, así que
// siempre llegan a este mismo módulo (misma instancia de estado).

export const s3Send = vi.fn();

export const signedUrl = vi.fn(
  async (client, cmd) =>
    `https://r2.test/signed/${encodeURIComponent(cmd.input.Key)}`,
);

// Forma del módulo @aws-sdk/client-s3 mockeado
const command = (name) =>
  class {
    constructor(input) {
      this.input = input;
      this.commandName = name;
    }
  };

export const clientMock = {
  S3Client: class {
    send = s3Send;
  },
  PutObjectCommand: command('PutObject'),
  GetObjectCommand: command('GetObject'),
  HeadObjectCommand: command('HeadObject'),
  DeleteObjectCommand: command('DeleteObject'),
};

export const presignerMock = { getSignedUrl: signedUrl };

// Simula que HeadObject encuentra un objeto con ese tamaño/MIME
// y que DeleteObject siempre funciona.
export function stubHead(size, contentType = 'application/pdf') {
  s3Send.mockImplementation(async (cmd) => {
    if (cmd.commandName === 'HeadObject') {
      return { ContentLength: size, ContentType: contentType };
    }
    return {};
  });
}

export function stubHeadNotFound() {
  const err = new Error('NotFound');
  err.name = 'NotFound';
  err.$metadata = { httpStatusCode: 404 };
  s3Send.mockImplementation(async (cmd) => {
    if (cmd.commandName === 'HeadObject') throw err;
    return {};
  });
}

export function resetR2() {
  s3Send.mockReset();
  s3Send.mockImplementation(async () => ({}));
  signedUrl.mockClear();
}

export const callsOf = (name) =>
  s3Send.mock.calls.filter(([cmd]) => cmd.commandName === name);
