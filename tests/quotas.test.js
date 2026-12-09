import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@aws-sdk/client-s3', async () => (await import('./r2Mock.js')).clientMock);
vi.mock('@aws-sdk/s3-request-presigner', async () => (await import('./r2Mock.js')).presignerMock);

import { app } from '../src/app.js';
import { config } from '../src/config.js';
import { Topic } from '../src/models/topic.model.js';
import { TopicItem } from '../src/models/topicItem.model.js';
import { UploadQuota } from '../src/models/uploadQuota.model.js';
import { UploadReservation } from '../src/models/uploadReservation.model.js';
import { useTestDb } from './db.js';
import { auth, makeUser, makeWall } from './helpers.js';
import { callsOf, resetR2, stubHead } from './r2Mock.js';

const api = request(app);
const base = (wallId, topicId) => `/api-backend/walls/${wallId}/topics/${topicId}`;
const MB = 1024 * 1024;

useTestDb();
beforeEach(resetR2);

async function setup() {
  const owner = await makeUser();
  const member = await makeUser();
  const wall = await makeWall(owner, [member]);
  const topic = await Topic.create({
    wall: wall.id, title: 'Tema', kind: 'normal', createdBy: owner.id,
  });
  return { owner, member, wall, topic };
}

const presign = (user, wall, topic, filename = 'a.pdf', size = 100) =>
  api
    .post(`${base(wall.id, topic.id)}/items/presign`)
    .set(auth(user))
    .send({ filename, contentType: 'application/pdf', size });

const confirm = (user, wall, topic, key) =>
  api
    .post(`${base(wall.id, topic.id)}/items/confirm`)
    .set(auth(user))
    .send({ key });

// Sube y confirma un archivo completo (como el frontend).
async function uploadOne(user, wall, topic, i) {
  const p = await presign(user, wall, topic, `f${i}.pdf`);
  if (p.status !== 200) return p;
  stubHead(100);
  return confirm(user, wall, topic, p.body.key);
}

describe('Cuota por usuario/ventana', () => {
  it('10 subidas confirmadas OK; la 11ª → 429 con Retry-After', async () => {
    const { member, wall, topic } = await setup();

    for (let i = 0; i < config.upload.maxFilesPerUser; i++) {
      const res = await uploadOne(member, wall, topic, i);
      expect(res.status, `subida ${i + 1}`).toBe(201);
    }

    const res = await presign(member, wall, topic, 'f11.pdf');
    expect(res.status).toBe(429);
    expect(res.headers['retry-after']).toBeTruthy();
    expect(res.body.reason).toBe('user_limit');
    expect(res.body.limit).toBe(config.upload.maxFilesPerUser);
    expect(new Date(res.body.resetsAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('11 reservas sin confirmar → la 11ª → 429', async () => {
    const { member, wall, topic } = await setup();

    for (let i = 0; i < config.upload.maxFilesPerUser; i++) {
      const res = await presign(member, wall, topic, `p${i}.pdf`);
      expect(res.status).toBe(200);
    }
    const res = await presign(member, wall, topic, 'p11.pdf');
    expect(res.status).toBe(429);
  });

  it('GET items/quota informa used/remaining/resetsAt', async () => {
    const { member, wall, topic } = await setup();

    await presign(member, wall, topic, 'a.pdf');
    await presign(member, wall, topic, 'b.pdf');

    const res = await api
      .get(`${base(wall.id, topic.id)}/items/quota`)
      .set(auth(member));

    expect(res.status).toBe(200);
    expect(res.body.used).toBe(2);
    expect(res.body.limit).toBe(config.upload.maxFilesPerUser);
    expect(res.body.remaining).toBe(config.upload.maxFilesPerUser - 2);
    expect(res.body.wallFiles).toBe(0);
    expect(new Date(res.body.resetsAt).getTime()).toBeGreaterThan(Date.now());
  });
});

describe('Confirmación con reserva', () => {
  it('confirmar una key sin reserva → 409', async () => {
    const { member, wall, topic } = await setup();
    const key = `walls/${wall.id}/topics/${topic.id}/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa-a.pdf`;

    const res = await confirm(member, wall, topic, key);
    expect(res.status).toBe(409);
  });

  it('confirmar dos veces la misma key → la segunda 409', async () => {
    const { member, wall, topic } = await setup();
    const p = await presign(member, wall, topic, 'a.pdf');
    stubHead(100);

    const first = await confirm(member, wall, topic, p.body.key);
    expect(first.status).toBe(201);

    const second = await confirm(member, wall, topic, p.body.key);
    expect(second.status).toBe(409);
  });

  it('confirmar reserva de otro usuario → 409', async () => {
    const { owner, member, wall, topic } = await setup();
    const p = await presign(member, wall, topic, 'a.pdf');
    stubHead(100);

    const res = await confirm(owner, wall, topic, p.body.key);
    expect(res.status).toBe(409);
  });

  it('confirmar con el tema ya cerrado → 423, borra objeto y reserva', async () => {
    const { member, wall, topic } = await setup();
    const p = await presign(member, wall, topic, 'a.pdf');
    stubHead(100);

    // El tema vence entre el presign y el confirm.
    await Topic.findByIdAndUpdate(topic.id, {
      kind: 'timer',
      closesAt: new Date(Date.now() - 1000),
    });

    const res = await confirm(member, wall, topic, p.body.key);
    expect(res.status).toBe(423);
    expect(callsOf('DeleteObject')).toHaveLength(1);
    expect(callsOf('DeleteObject')[0][0].input.Key).toBe(p.body.key);
    expect(await UploadReservation.findOne({ key: p.body.key })).toBeNull();
    expect(await TopicItem.countDocuments()).toBe(0);
  });
});

describe('Validaciones de entrada', () => {
  it('size ausente o "abc" → 400', async () => {
    const { member, wall, topic } = await setup();

    const missing = await api
      .post(`${base(wall.id, topic.id)}/items/presign`)
      .set(auth(member))
      .send({ filename: 'a.pdf', contentType: 'application/pdf' });
    expect(missing.status).toBe(400);

    const abc = await api
      .post(`${base(wall.id, topic.id)}/items/presign`)
      .set(auth(member))
      .send({ filename: 'a.pdf', contentType: 'application/pdf', size: 'abc' });
    expect(abc.status).toBe(400);
  });

  it('key con ../ o prefijo de otro tema → 400', async () => {
    const { member, wall, topic } = await setup();
    const other = await Topic.create({
      wall: wall.id, title: 'Otro', kind: 'normal', createdBy: member.id,
    });

    const traversal = await confirm(
      member, wall, topic,
      `walls/${wall.id}/topics/${topic.id}/../${other.id}/x.pdf`,
    );
    expect(traversal.status).toBe(400);

    const otherTopic = await confirm(
      member, wall, topic,
      `walls/${wall.id}/topics/${other.id}/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa-x.pdf`,
    );
    expect(otherTopic.status).toBe(400);
  });

  it('enlace con javascript: → 400 (anti-XSS)', async () => {
    const { member, wall, topic } = await setup();

    const res = await api
      .post(`${base(wall.id, topic.id)}/items/links`)
      .set(auth(member))
      .send({ name: 'XSS', url: 'javascript:alert(1)' });
    expect(res.status).toBe(400);

    const data = await api
      .post(`${base(wall.id, topic.id)}/items/links`)
      .set(auth(member))
      .send({ name: 'XSS', url: 'data:text/html,<script>alert(1)</script>' });
    expect(data.status).toBe(400);
  });

  it('listItems pagina con ?limit y ?cursor', async () => {
    const { member, wall, topic } = await setup();
    for (let i = 0; i < 5; i++) {
      await TopicItem.create({
        topic: topic.id, wall: wall.id, type: 'link',
        name: `L${i}`, url: `https://x${i}.cl`, author: member.id,
      });
    }

    const p1 = await api
      .get(`${base(wall.id, topic.id)}/items?limit=2`)
      .set(auth(member));
    expect(p1.body.items).toHaveLength(2);
    expect(p1.body.nextCursor).toBeTruthy();

    const p2 = await api
      .get(`${base(wall.id, topic.id)}/items?limit=2&cursor=${p1.body.nextCursor}`)
      .set(auth(member));
    expect(p2.body.items).toHaveLength(2);
    // Sin solape entre páginas
    const ids1 = p1.body.items.map((i) => i.id);
    expect(p2.body.items.every((i) => !ids1.includes(i.id))).toBe(true);
  });
});

describe('Cuotas agregadas del muro/tema', () => {
  it('muro que alcanza WALL_MAX_FILES → 429 con motivo wall_limit', async () => {
    const { member, wall, topic } = await setup();

    // Simula un muro lleno: WALL_MAX_FILES reservas confirmadas.
    await UploadReservation.insertMany(
      Array.from({ length: config.upload.wallMaxFiles }, (_, i) => ({
        user: member._id, wall: wall._id, topic: topic._id,
        key: `walls/${wall.id}/topics/${topic.id}/f${i}.pdf`,
        size: 100, status: 'confirmed',
      })),
    );

    const res = await presign(member, wall, topic, 'extra.pdf');
    expect(res.status).toBe(429);
    expect(res.body.reason).toBe('wall_limit');
  });

  it('muro que alcanza WALL_MAX_BYTES → 429 wall_limit', async () => {
    const { member, wall, topic } = await setup();

    await UploadReservation.create({
      user: member._id, wall: wall._id, topic: topic._id,
      key: `walls/${wall.id}/topics/${topic.id}/huge.pdf`,
      size: config.upload.wallMaxBytes, status: 'confirmed',
    });

    const res = await presign(member, wall, topic, 'extra.pdf', 100);
    expect(res.status).toBe(429);
    expect(res.body.reason).toBe('wall_limit');
  });

  it('tope por usuario en el tema → 429 topic_limit y libera el contador', async () => {
    const { member, wall, topic } = await setup();

    await UploadReservation.insertMany(
      Array.from({ length: config.upload.topicMaxFilesPerUser }, (_, i) => ({
        user: member._id, wall: wall._id, topic: topic._id,
        key: `walls/${wall.id}/topics/${topic.id}/t${i}.pdf`,
        size: 10, status: 'confirmed',
      })),
    );

    const res = await presign(member, wall, topic, 'extra.pdf');
    expect(res.status).toBe(429);
    expect(res.body.reason).toBe('topic_limit');

    // El contador de ventana se liberó: la cuota no quedó consumida.
    const quota = await UploadQuota.findOne({ user: member._id, wall: wall._id });
    expect(quota.count).toBe(0);
  });
});
