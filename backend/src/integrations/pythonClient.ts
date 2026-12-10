import { env } from '../config/env';
import { logger } from '../config/logger';

export async function callPythonService<TResponse>(
  path: string,
  payload: unknown,
  requestId: string
): Promise<TResponse | null> {
  const url = `${env.PYTHON_SERVICE_URL.replace(/\/$/, '')}${path}`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': env.INTERNAL_SERVICE_TOKEN,
        'X-Request-Id': requestId,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      logger.warn({ path, status: res.status, requestId }, 'Python service returned non-OK status');
      return null;
    }

    return (await res.json()) as TResponse;
  } catch (err) {
    logger.warn(
      { path, requestId, err: err instanceof Error ? err.message : 'unknown' },
      'Python service unavailable; falling back to Express deterministic handler'
    );
    return null;
  }
}

export async function isPythonServiceHealthy(): Promise<boolean> {
  try {
    const url = `${env.PYTHON_SERVICE_URL.replace(/\/$/, '')}/health/ready`;
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch {
    return false;
  }
}
