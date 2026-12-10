import { z } from 'zod';

// Formato esperado: 12.345.678-9 (puntos y guion obligatorios)
const RUT_FORMAT = /^\d{1,2}\.\d{3}\.\d{3}-[\dkK]$/;

export const registerSchema = z.object({
  name: z.string().min(2, 'El nombre debe tener al menos 2 caracteres'),
  lastName: z.string().min(2, 'El apellido debe tener al menos 2 caracteres'),
  rut: z.string().regex(RUT_FORMAT, 'El RUT debe tener el formato 12.345.678-9'),
  email: z.email('Debe ser un email válido'),
  password: z.string().min(6, 'La contraseña debe tener al menos 6 caracteres'),
});

export const loginSchema = z.object({
  email: z.email('Debe ser un email válido'),
  password: z.string().min(1, 'La contraseña es obligatoria'),
});

// Edición del perfil propio: solo estos campos. z.strictObject
// RECHAZA cualquier otra clave (incluido email) con 400 — el correo
// es el identificador de login y no se puede cambiar.
export const updateMeSchema = z
  .strictObject({
    name: z.string().min(2, 'El nombre debe tener al menos 2 caracteres').optional(),
    lastName: z.string().min(2, 'El apellido debe tener al menos 2 caracteres').optional(),
    rut: z.string().regex(RUT_FORMAT, 'El RUT debe tener el formato 12.345.678-9').optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Envía al menos un campo para actualizar',
  });

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'La contraseña actual es obligatoria'),
  newPassword: z.string().min(6, 'La nueva contraseña debe tener al menos 6 caracteres'),
});
