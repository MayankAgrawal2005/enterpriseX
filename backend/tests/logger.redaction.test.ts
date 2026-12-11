import { Writable } from 'node:stream';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { LOGGER_REDACT_PATHS } from '../src/config/logger';

describe('logger authentication header redaction', () => {
  it('redacts common authentication headers while retaining safe headers', () => {
    const output: string[] = [];
    const destination = new Writable({
      write(chunk, _encoding, callback) {
        output.push(chunk.toString());
        callback();
      },
    });
    const testLogger = pino(
      { redact: { paths: LOGGER_REDACT_PATHS, censor: '[REDACTED]' } },
      destination
    );

    testLogger.info({
      req: {
        headers: {
          authorization: 'Bearer access-secret',
          cookie: 'session-secret',
          'x-api-key': 'api-secret',
          'x-internal-token': 'internal-secret',
          'x-auth-token': 'auth-secret',
          'x-access-token': 'access-secret',
          'x-csrf-token': 'csrf-secret',
          'proxy-authorization': 'proxy-secret',
          'x-request-id': 'request-123',
        },
      },
    });

    const record = JSON.parse(output.join(''));
    const headers = record.req.headers as Record<string, string>;
    expect(headers.authorization).toBe('[REDACTED]');
    expect(headers.cookie).toBe('[REDACTED]');
    expect(headers['x-api-key']).toBe('[REDACTED]');
    expect(headers['x-internal-token']).toBe('[REDACTED]');
    expect(headers['x-auth-token']).toBe('[REDACTED]');
    expect(headers['x-access-token']).toBe('[REDACTED]');
    expect(headers['x-csrf-token']).toBe('[REDACTED]');
    expect(headers['proxy-authorization']).toBe('[REDACTED]');
    expect(headers['x-request-id']).toBe('request-123');
    expect(output.join('')).not.toContain('access-secret');
  });
});
