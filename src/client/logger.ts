import { TestInfo } from '@playwright/test';

const SENSITIVE_KEYS = new Set([
  'authorization',
  'password',
  'accesstoken',
  'token',
  'apikey',
  'x-api-key',
  'secret',
  'accountnumber',
  'cardnumber',
  'cvv',
]);

export function maskSensitiveData(input: unknown): unknown {
  if (input === null || input === undefined) {
    return input;
  }

  if (Array.isArray(input)) {
    return input.map((item) => maskSensitiveData(item));
  }

  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(key.toLowerCase())) {
        out[key] = '***MASKED***';
      } else {
        out[key] = maskSensitiveData(value);
      }
    }
    return out;
  }

  if (typeof input === 'string' && input.startsWith('Bearer ')) {
    return 'Bearer ***MASKED***';
  }

  return input;
}

export interface ApiExchangeLog {
  method: string;
  url: string;
  correlationId: string;
  durationMs: number;
  requestHeaders: Record<string, string>;
  requestBody?: unknown;
  status: number;
  responseHeaders: Record<string, string>;
  responseBody: unknown;
}

export async function attachExchangeLog(
  testInfo: TestInfo | undefined,
  log: ApiExchangeLog
): Promise<void> {
  if (!testInfo) return;

  const sanitized = {
    method: log.method,
    url: log.url,
    correlationId: log.correlationId,
    durationMs: log.durationMs,
    request: {
      headers: maskSensitiveData(log.requestHeaders),
      body: maskSensitiveData(log.requestBody),
    },
    response: {
      status: log.status,
      headers: maskSensitiveData(log.responseHeaders),
      body: maskSensitiveData(log.responseBody),
    },
  };

  await testInfo.attach(`${log.method} ${log.url} (${log.status})`, {
    body: Buffer.from(JSON.stringify(sanitized, null, 2)),
    contentType: 'application/json',
  });
}
