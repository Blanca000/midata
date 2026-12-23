import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { HttpError } from '../../middlewares/error.middleware';
import { LoginInput } from './auth.schema';

export async function login(input: LoginInput) {
  const user = await prisma.user.findUnique({
    where: { username: input.username },
  });

  if (!user) {
    throw new HttpError(401, 'Usuario o contraseña incorrectos.');
  }

  const isPasswordValid = await bcrypt.compare(input.password, user.passwordHash);

  if (!isPasswordValid) {
    throw new HttpError(401, 'Usuario o contraseña incorrectos.');
  }

  const token = jwt.sign(
    {
      sub: user.id,
      username: user.username,
    },
    env.JWT_SECRET,
    {
      expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    }
  );

  return {
    token,
    user: {
      id: user.id,
      username: user.username,
      createdAt: user.createdAt,
    },
  };
}
