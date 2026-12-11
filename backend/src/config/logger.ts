import pino from 'pino';
import { env } from './env';

export const LOGGER_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["proxy-authorization"]',
  'req.headers["x-api-key"]',
  'req.headers["x-auth-token"]',
  'req.headers["x-access-token"]',
  'req.headers["x-csrf-token"]',
  'req.headers["x-internal-token"]',
  'password',
  'passwordHash',
  'token',
  'refreshToken',
  'accessToken',
  'bankAccountNumber',
  'apiKey',
  'secret',
];

export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: LOGGER_REDACT_PATHS,
    censor: '[REDACTED]',
  },
});
