import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@aws-sdk/client-s3', async () => (await import('./r2Mock.js')).clientMock);
vi.mock('@aws-sdk/s3-request-presigner', async () => (await import('./r2Mock.js')).presignerMock);

import { app } from '../src/app.js';
import { Topic } from '../src/models/topic.model.js';
import { TopicItem } from '../src/models/topicItem.model.js';
import { useTestDb } from './db.js';
import { auth, makeUser, makeWall } from './helpers.js';
import { callsOf, resetR2 } from './r2Mock.js';

const api = request(app);
const base = (wallId, topicId = '') =>
  `/api-backend/walls/${wallId}/topics${topicId ? `/${topicId}` : ''}`;

useTestDb();
beforeEach(resetR2);

describe('Temas del muro', () => {
  it('el owner crea un tema normal', async () => {
    const owner = await makeUser();
    const wall = await makeWall(owner);

    const res = await api
      .post(base(wall.id))
      .set(auth(owner))
      .send({ title: 'Guía 1', kind: 'normal' });

    expect(res.status).toBe(201);
    expect(res.body.topic.title).toBe('Guía 1');
    expect(res.body.topic.closed).toBe(false);
  });

  it('un miembro que no es owner no puede crear temas', async () => {
    const owner = await makeUser();
    const member = await makeUser();
    const wall = await makeWall(owner, [member]);

    const res = await api
      .post(base(wall.id))
      .set(auth(member))
      .send({ title: 'Tema de miembro' });

    expect(res.status).toBe(403);
  });

  it('un no-miembro recibe 403', async () => {
    const owner = await makeUser();
    const outsider = await makeUser();
    const wall = await makeWall(owner);

    const res = await api
      .post(base(wall.id))
      .set(auth(outsider))
      .send({ title: 'X' });

    expect(res.status).toBe(403);
  });

  it('tema timer sin closesAt → 400', async () => {
    const owner = await makeUser();
    const wall = await makeWall(owner);

    const res = await api
      .post(base(wall.id))
      .set(auth(owner))
      .send({ title: 'Con timer', kind: 'timer' });

    expect(res.status).toBe(400);
  });

  it('tema timer con closesAt pasado nace cerrado', async () => {
    const owner = await makeUser();
    const wall = await makeWall(owner);

    const res = await api
      .post(base(wall.id))
      .set(auth(owner))
      .send({
        title: 'Vencido',
        kind: 'timer',
        closesAt: new Date(Date.now() - 1000).toISOString(),
      });

    expect(res.status).toBe(201);
    expect(res.body.topic.closed).toBe(true);
  });

  it('GET topics lista temas con ítems anidados', async () => {
    const owner = await makeUser();
    const member = await makeUser();
    const wall = await makeWall(owner, [member]);
    const topic = await Topic.create({
      wall: wall.id, title: 'Material', kind: 'normal', createdBy: owner.id,
    });
    await TopicItem.create({
      topic: topic.id, wall: wall.id, type: 'link',
      name: 'Link útil', url: 'https://ejemplo.cl', author: member.id,
    });

    const res = await api.get(base(wall.id)).set(auth(member));

    expect(res.status).toBe(200);
    expect(res.body.topics).toHaveLength(1);
    expect(res.body.topics[0].items).toHaveLength(1);
    expect(res.body.topics[0].items[0].name).toBe('Link útil');
    expect(res.body.topics[0].items[0].author.name).toBe(member.name);
  });

  it('owner extiende closesAt y reabre el tema', async () => {
    const owner = await makeUser();
    const wall = await makeWall(owner);
    const topic = await Topic.create({
      wall: wall.id, title: 'Timer', kind: 'timer',
      closesAt: new Date(Date.now() - 1000), createdBy: owner.id,
    });

    const res = await api
      .patch(base(wall.id, topic.id))
      .set(auth(owner))
      .send({ closesAt: new Date(Date.now() + 3600_000).toISOString() });

    expect(res.status).toBe(200);
    expect(res.body.topic.closed).toBe(false);
  });

  it('eliminar tema borra ítems y objetos de R2', async () => {
    const owner = await makeUser();
    const wall = await makeWall(owner);
    const topic = await Topic.create({
      wall: wall.id, title: 'A borrar', kind: 'normal', createdBy: owner.id,
    });
    await TopicItem.create({
      topic: topic.id, wall: wall.id, type: 'file', name: 'a.pdf',
      fileKey: `walls/${wall.id}/topics/${topic.id}/uuid-a.pdf`,
      fileSize: 100, mimeType: 'application/pdf', author: owner.id,
    });

    const res = await api.delete(base(wall.id, topic.id)).set(auth(owner));

    expect(res.status).toBe(204);
    expect(await TopicItem.countDocuments({ topic: topic.id })).toBe(0);
    expect(await Topic.findById(topic.id)).toBeNull();
    expect(callsOf('DeleteObject')).toHaveLength(1);
  });

  it('POST /walls/:id/manage activa ventana y rechaza reactivación', async () => {
    const owner = await makeUser();
    const member = await makeUser();
    const wall = await makeWall(owner, [member]);

    const denied = await api
      .post(`/api-backend/walls/${wall.id}/manage`)
      .set(auth(member));
    expect(denied.status).toBe(403);

    const ok = await api
      .post(`/api-backend/walls/${wall.id}/manage`)
      .set(auth(owner));
    expect(ok.status).toBe(200);
    expect(new Date(ok.body.memberEditUntil).getTime()).toBeGreaterThan(Date.now());

    const again = await api
      .post(`/api-backend/walls/${wall.id}/manage`)
      .set(auth(owner));
    expect(again.status).toBe(409);
  });
});
