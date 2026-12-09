import { z } from 'zod';

const title = z
  .string()
  .min(1, 'El título del tema es obligatorio')
  .max(120, 'El título del tema no puede superar los 120 caracteres');

export const createTopicSchema = z.object({
  title,
  kind: z.enum(['normal', 'timer']).default('normal'),
  // Obligatorio solo para kind "timer" (se valida en el controller,
  // porque z.enum + refine condicional complica el mensaje).
  closesAt: z.iso.datetime({ offset: true }).nullish(),
});

export const updateTopicSchema = z
  .object({
    title: title.optional(),
    kind: z.enum(['normal', 'timer']).optional(),
    closesAt: z.iso.datetime({ offset: true }).nullish(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'Debes enviar al menos un campo para actualizar',
  });

export const createLinkSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'El nombre del enlace es obligatorio')
    .max(200, 'El nombre del enlace no puede superar los 200 caracteres'),
  url: z
    .url('La URL del enlace no es válida')
    .max(2048)
    .refine((u) => /^https?:\/\//i.test(u), {
      message: 'Solo se permiten enlaces http o https',
    }),
});

export const presignSchema = z.object({
  filename: z
    .string()
    .min(1, 'El nombre del archivo es obligatorio')
    .max(255, 'El nombre del archivo es demasiado largo'),
  contentType: z.string().max(120).optional(),
  size: z
    .number()
    .int('El tamaño debe ser un entero en bytes')
    .positive('El tamaño debe ser mayor que 0'),
});

export const confirmSchema = z.object({
  key: z.string().min(1).max(1024),
  name: z
    .string()
    .min(1)
    .max(200, 'El nombre no puede superar los 200 caracteres')
    .optional(),
});

export const renameItemSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'El nombre es obligatorio')
    .max(200, 'El nombre no puede superar los 200 caracteres'),
});
