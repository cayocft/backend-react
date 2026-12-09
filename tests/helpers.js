import jwt from 'jsonwebtoken';
import { config } from '../src/config.js';
import { User } from '../src/models/user.model.js';
import { Wall } from '../src/models/wall.model.js';

// Helpers de datos para tests (sin mocks: los vi.mock viven en
// cada archivo de test y comparten estado via ./r2Mock.js).

let seq = 0;

export async function makeUser(overrides = {}) {
  seq += 1;
  return User.create({
    name: `User${seq}`,
    lastName: 'Test',
    rut: `1111111-${seq}`,
    email: `user${seq}@test.cl`,
    passwordHash: 'hash',
    ...overrides,
  });
}

export function tokenFor(user) {
  return jwt.sign({ sub: user.id, email: user.email }, config.jwtSecret);
}

export async function makeWall(owner, members = [], overrides = {}) {
  seq += 1;
  return Wall.create({
    name: `Muro ${seq}`,
    inviteCode: `W${seq.toString().padStart(5, '0')}`.slice(0, 6),
    owner: owner.id,
    members: [owner.id, ...members.map((m) => m.id ?? m)],
    ...overrides,
  });
}

export const auth = (user) => ({ Authorization: `Bearer ${tokenFor(user)}` });
