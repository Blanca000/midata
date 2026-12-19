import { Router } from 'express';
import { validateBody } from '../../middlewares/validate.middleware';
import { loginSchema } from './auth.schema';
import { loginController } from './auth.controller';

const router = Router();

router.post('/login', validateBody(loginSchema), loginController);

export const authRoutes = router;
