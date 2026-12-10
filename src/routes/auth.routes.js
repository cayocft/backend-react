import { Router } from 'express';
import { login, me, register, updateMe, changePassword } from '../controllers/auth.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import {
  loginSchema,
  registerSchema,
  updateMeSchema,
  changePasswordSchema,
} from '../validations/auth.validation.js';

export const authRouter = Router();

authRouter.post('/register', validate(registerSchema), register);
authRouter.post('/login', validate(loginSchema), login);
authRouter.get('/me', requireAuth, me);
authRouter.put('/me', requireAuth, validate(updateMeSchema), updateMe);
authRouter.put('/me/password', requireAuth, validate(changePasswordSchema), changePassword);
