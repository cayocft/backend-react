import { z } from 'zod';

export const createWallSchema = z.object({
  name: z
    .string()
    .min(3, 'El nombre del muro debe tener al menos 3 caracteres')
    .max(60, 'El nombre del muro no puede superar los 60 caracteres'),
});

export const joinWallSchema = z.object({
  code: z
    .string()
    .min(1, 'Debes ingresar el código de invitación')
    .max(10, 'El código no puede superar los 10 caracteres'),
});
