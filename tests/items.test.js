import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@aws-sdk/client-s3', async () => (await import('./r2Mock.js')).clientMock);
vi.mock('@aws-sdk/s3-request-presigner', async () => (await import('./r2Mock.js')).presignerMock);

import { app } from '../src/app.js';
import { Topic } from '../src/models/topic.model.js';
import { TopicItem } from '../src/models/topicItem.model.js';
import { UploadReservation } from '../src/models/uploadReservation.model.js';
import { Wall } from '../src/models/wall.model.js';
import { useTestDb } from './db.js';
import { auth, makeUser, makeWall } from './helpers.js';
import { callsOf, resetR2, s3Send, signedUrl, stubHead, stubHeadNotFound } from './r2Mock.js';

const api = request(app);
const base = (wallId, topicId) => `/api-backend/walls/${wallId}/topics/${topicId}`;
const MB = 1024 * 1024;

useTestDb();
beforeEach(resetR2);

async function setup({ kind = 'normal', closesAt = null } = {}) {
  const owner = await makeUser();
  const member = await makeUser();
  const other = await makeUser();
  const wall = await makeWall(owner, [member, other]);
  const topic = await Topic.create({
    wall: wall.id, title: 'Tema', kind, closesAt, createdBy: owner.id,
  });
  return { owner, member, other, wall, topic };
}

describe('Flujo de subida prefirmada', () => {
  it('presign devuelve url y key dentro del prefijo del tema', async () => {
    const { member, wall, topic } = await setup();

    const res = await api
      .post(`${base(wall.id, topic.id)}/items/presign`)
      .set(auth(member))
      .send({ filename: 'Tarea Final.PDF', contentType: 'application/pdf', size: 5 * MB });

    expect(res.status).toBe(200);
    expect(res.body.key).toMatch(
      new RegExp(`^walls/${wall.id}/topics/${topic.id}/[0-9a-f-]{36}-`),
    );
    expect(res.body.key).toContain('tarea-final.pdf');
    expect(res.body.url).toContain('https://r2.test/signed/');
    expect(res.body.expiresIn).toBe(3600);
    expect(res.body.reservationId).toBeTruthy();
  });

  it('presign con size > R2_MAX_UPLOAD_MB → 413', async () => {
    const { member, wall, topic } = await setup();

    const res = await api
      .post(`${base(wall.id, topic.id)}/items/presign`)
      .set(auth(member))
      .send({ filename: 'grande.pdf', contentType: 'application/pdf', size: 11 * MB });

    expect(res.status).toBe(413);
  });

  it('presign con extensión bloqueada → 415', async () => {
    const { member, wall, topic } = await setup();

    const res = await api
      .post(`${base(wall.id, topic.id)}/items/presign`)
      .set(auth(member))
      .send({ filename: 'virus.exe', contentType: 'application/octet-stream', size: 1024 });

    expect(res.status).toBe(415);
  });

  it('presign acepta formatos académicos: dwg, sql, rar, docx', async () => {
    const { member, wall, topic } = await setup();

    for (const filename of ['plano.dwg', 'bd.sql', 'backup.rar', 'informe.docx']) {
      const res = await api
        .post(`${base(wall.id, topic.id)}/items/presign`)
        .set(auth(member))
        .send({ filename, contentType: 'application/octet-stream', size: 1024 });
      expect(res.status, filename).toBe(200);
    }
  });

  it('un no-miembro no puede pedir presign', async () => {
    const { wall, topic } = await setup();
    const outsider = await makeUser();

    const res = await api
      .post(`${base(wall.id, topic.id)}/items/presign`)
      .set(auth(outsider))
      .send({ filename: 'a.pdf', contentType: 'application/pdf', size: 1024 });

    expect(res.status).toBe(403);
  });

  it('confirm con key fuera del prefijo → 400', async () => {
    const { member, wall, topic } = await setup();
    stubHead(100);

    const res = await api
      .post(`${base(wall.id, topic.id)}/items/confirm`)
      .set(auth(member))
      .send({ key: `walls/${wall.id}/topics/otro/../mal.pdf` });

    expect(res.status).toBe(400);
  });

  // Helper: hace el presign real para obtener key + reserva,
  // como haría el frontend antes del PUT a R2.
  async function presignKey(member, wall, topic, filename = 'a.pdf', size = 100) {
    const res = await api
      .post(`${base(wall.id, topic.id)}/items/presign`)
      .set(auth(member))
      .send({ filename, contentType: 'application/pdf', size });
    expect(res.status).toBe(200);
    return res.body.key;
  }

  it('confirm con objeto inexistente → 404 y borra la reserva', async () => {
    const { member, wall, topic } = await setup();
    const key = await presignKey(member, wall, topic);
    stubHeadNotFound();

    const res = await api
      .post(`${base(wall.id, topic.id)}/items/confirm`)
      .set(auth(member))
      .send({ key });

    expect(res.status).toBe(404);
    expect(
      await UploadReservation.findOne({ key }),
    ).toBeNull();
  });

  it('confirm con tamaño real > límite → 413 y borra el objeto', async () => {
    const { member, wall, topic } = await setup();
    const key = await presignKey(member, wall, topic, 'big.pdf', 5 * MB);
    stubHead(11 * MB); // el objeto real en R2 es más grande que lo declarado

    const res = await api
      .post(`${base(wall.id, topic.id)}/items/confirm`)
      .set(auth(member))
      .send({ key });

    expect(res.status).toBe(413);
    expect(callsOf('DeleteObject')).toHaveLength(1);
    expect(callsOf('DeleteObject')[0][0].input.Key).toBe(key);
    expect(await TopicItem.countDocuments()).toBe(0);
  });

  it('confirm OK crea el ítem con metadata real de R2', async () => {
    const { member, wall, topic } = await setup();
    const key = await presignKey(member, wall, topic, 'guia.pdf');
    stubHead(2048, 'application/pdf');

    const res = await api
      .post(`${base(wall.id, topic.id)}/items/confirm`)
      .set(auth(member))
      .send({ key });

    expect(res.status).toBe(201);
    expect(res.body.item.type).toBe('file');
    expect(res.body.item.name).toBe('guia.pdf');
    expect(res.body.item.fileSize).toBe(2048);
    expect(res.body.item.mimeType).toBe('application/pdf');
    expect(res.body.item.author.id ?? res.body.item.author._id ?? res.body.item.author).toBeDefined();
  });

  it('un error async de R2 llega al errorHandler (no cuelga la request)', async () => {
    const { member, wall, topic } = await setup();
    const p = await api
      .post(`${base(wall.id, topic.id)}/items/presign`)
      .set(auth(member))
      .send({ filename: 'a.pdf', contentType: 'application/pdf', size: 100 });

    s3Send.mockImplementation(async () => {
      const err = new Error('boom');
      err.$metadata = { httpStatusCode: 500 };
      throw err;
    });

    const res = await api
      .post(`${base(wall.id, topic.id)}/items/confirm`)
      .set(auth(member))
      .send({ key: p.body.key });

    // Express 5 enruta el error al errorHandler → 502, sin colgar.
    expect(res.status).toBe(502);
  });
});

describe('Enlaces', () => {
  it('miembro agrega un enlace a tema abierto', async () => {
    const { member, wall, topic } = await setup();

    const res = await api
      .post(`${base(wall.id, topic.id)}/items/links`)
      .set(auth(member))
      .send({ name: 'Drive del curso', url: 'https://drive.google.com/x' });

    expect(res.status).toBe(201);
    expect(res.body.item.type).toBe('link');
    expect(res.body.item.url).toBe('https://drive.google.com/x');
  });
});

describe('Permisos de renombrar/eliminar', () => {
  async function itemOf(author, wall, topic, overrides = {}) {
    return TopicItem.create({
      topic: topic.id, wall: wall.id, type: 'file', name: 'doc.pdf',
      fileKey: `walls/${wall.id}/topics/${topic.id}/dddddddd-dddd-dddd-dddd-dddddddddddd-doc.pdf`,
      fileSize: 10, mimeType: 'application/pdf', author: author.id, ...overrides,
    });
  }

  it('miembro SIN ventana activa no puede renombrar ni su propio ítem', async () => {
    const { member, wall, topic } = await setup();
    const item = await itemOf(member, wall, topic);

    const res = await api
      .patch(`${base(wall.id, topic.id)}/items/${item.id}`)
      .set(auth(member))
      .send({ name: 'nuevo.pdf' });

    expect(res.status).toBe(403);
  });

  it('con ventana activa el miembro renombra SOLO sus ítems', async () => {
    const { owner, member, other, wall, topic } = await setup();
    await Wall.findByIdAndUpdate(wall.id, {
      memberEditUntil: new Date(Date.now() + 15 * 60 * 1000),
    });
    const mine = await itemOf(member, wall, topic);
    const others = await itemOf(other, wall, topic);

    const ok = await api
      .patch(`${base(wall.id, topic.id)}/items/${mine.id}`)
      .set(auth(member))
      .send({ name: 'mi-doc-renombrado.pdf' });
    expect(ok.status).toBe(200);
    expect(ok.body.item.name).toBe('mi-doc-renombrado.pdf');

    const denied = await api
      .patch(`${base(wall.id, topic.id)}/items/${others.id}`)
      .set(auth(member))
      .send({ name: 'ajeno.pdf' });
    expect(denied.status).toBe(403);
  });

  it('owner siempre puede renombrar y eliminar aunque el tema esté cerrado', async () => {
    const { owner, member, wall } = await setup();
    const closed = await Topic.create({
      wall: wall.id, title: 'Vencido', kind: 'timer',
      closesAt: new Date(Date.now() - 1000), createdBy: owner.id,
    });
    const item = await itemOf(member, wall, closed);

    const renamed = await api
      .patch(`${base(wall.id, closed.id)}/items/${item.id}`)
      .set(auth(owner))
      .send({ name: 'renombrado-por-owner.pdf' });
    expect(renamed.status).toBe(200);

    const del = await api
      .delete(`${base(wall.id, closed.id)}/items/${item.id}`)
      .set(auth(owner));
    expect(del.status).toBe(204);
    expect(callsOf('DeleteObject')).toHaveLength(1);
  });

  it('eliminar ítem archivo borra registro y objeto en R2', async () => {
    const { owner, wall, topic } = await setup();
    const item = await itemOf(owner, wall, topic);

    const res = await api
      .delete(`${base(wall.id, topic.id)}/items/${item.id}`)
      .set(auth(owner));

    expect(res.status).toBe(204);
    expect(await TopicItem.findById(item.id)).toBeNull();
    expect(callsOf('DeleteObject')[0][0].input.Key).toBe(item.fileKey);
  });

  it('la ventana expirada vuelve a bloquear al miembro', async () => {
    const { member, wall, topic } = await setup();
    await Wall.findByIdAndUpdate(wall.id, {
      memberEditUntil: new Date(Date.now() - 1000), // ya expiró
    });
    const item = await itemOf(member, wall, topic);

    const res = await api
      .delete(`${base(wall.id, topic.id)}/items/${item.id}`)
      .set(auth(member));

    expect(res.status).toBe(403);
  });
});

describe('Tema cerrado por temporizador', () => {
  async function closedSetup() {
    const ctx = await setup();
    ctx.topic = await Topic.create({
      wall: ctx.wall.id, title: 'Vencido', kind: 'timer',
      closesAt: new Date(Date.now() - 60_000), createdBy: ctx.owner.id,
    });
    return ctx;
  }

  it('bloquea presign y enlaces aunque la ventana esté activa', async () => {
    const { member, wall, topic } = await closedSetup();
    await Wall.findByIdAndUpdate(wall.id, {
      memberEditUntil: new Date(Date.now() + 15 * 60 * 1000),
    });

    const presign = await api
      .post(`${base(wall.id, topic.id)}/items/presign`)
      .set(auth(member))
      .send({ filename: 'a.pdf', contentType: 'application/pdf', size: 100 });
    expect(presign.status).toBe(423);

    const link = await api
      .post(`${base(wall.id, topic.id)}/items/links`)
      .set(auth(member))
      .send({ name: 'L', url: 'https://x.cl' });
    expect(link.status).toBe(423);
  });

  it('bloquea gestión de miembros dentro del tema vencido', async () => {
    const { member, wall, topic } = await closedSetup();
    await Wall.findByIdAndUpdate(wall.id, {
      memberEditUntil: new Date(Date.now() + 15 * 60 * 1000),
    });
    const item = await TopicItem.create({
      topic: topic.id, wall: wall.id, type: 'link',
      name: 'L', url: 'https://x.cl', author: member.id,
    });

    const res = await api
      .delete(`${base(wall.id, topic.id)}/items/${item.id}`)
      .set(auth(member));
    expect(res.status).toBe(403);
  });
});

describe('Descarga', () => {
  it('devuelve URL prefirmada con Content-Disposition attachment', async () => {
    const { member, wall, topic } = await setup();
    const item = await TopicItem.create({
      topic: topic.id, wall: wall.id, type: 'file', name: ' página.html ',
      fileKey: `walls/${wall.id}/topics/${topic.id}/eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee-pagina.html`,
      fileSize: 10, mimeType: 'text/html', author: member.id,
    });

    const res = await api
      .get(`${base(wall.id, topic.id)}/items/${item.id}/url`)
      .set(auth(member));

    expect(res.status).toBe(200);
    expect(res.body.url).toContain('https://r2.test/signed/');
    const getCmd = signedUrl.mock.calls.at(-1)[1];
    expect(getCmd.input.ResponseContentDisposition).toMatch(/^attachment; filename=/);
    expect(getCmd.input.ResponseContentDisposition).toContain("filename*=UTF-8''");
  });

  it('para enlaces devuelve la URL guardada', async () => {
    const { member, wall, topic } = await setup();
    const item = await TopicItem.create({
      topic: topic.id, wall: wall.id, type: 'link',
      name: 'Link', url: 'https://ejemplo.cl', author: member.id,
    });

    const res = await api
      .get(`${base(wall.id, topic.id)}/items/${item.id}/url`)
      .set(auth(member));

    expect(res.status).toBe(200);
    expect(res.body.url).toBe('https://ejemplo.cl');
  });
});
