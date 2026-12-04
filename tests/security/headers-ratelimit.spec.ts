import { maskSensitiveData } from '../../src/client/logger';
import { expect, test, TEST_ACCOUNTS } from '../fixtures';

test.describe('Security headers, financial PII masking & rate limits @security', () => {
  test('returns hardened HTTP headers and echoes X-Correlation-ID', async ({ aaravClient }) => {
    const res = await aaravClient.get(`/api/v1/wallets/${TEST_ACCOUNTS.aarav.walletId}`);
    expect(res.status).toBe(200);

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeTruthy();
    expect(res.headers['cache-control']).toContain('no-store');
    expect(res.headers['x-correlation-id']).toBe(res.correlationId);
  });

  test('enforces 429 Too Many Requests on public FX rate endpoint', async ({ apiClient }) => {
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) {
      const res = await apiClient.get('/api/v1/public/fx-rates');
      statuses.push(res.status);
    }

    expect(statuses.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(statuses).toContain(429);
  });

  test('masks credentials and banking PII before attaching logs to reports', async () => {
    const sanitized = maskSensitiveData({
      Authorization: 'Bearer live.jwt.payload',
      payload: {
        password: 'FinPay@2026!',
        accessToken: 'tok_abc123',
        accountNumber: '401100229901',
        currency: 'INR',
      },
    }) as any;

    expect(sanitized.Authorization).toBe('***MASKED***');
    expect(sanitized.payload.password).toBe('***MASKED***');
    expect(sanitized.payload.accessToken).toBe('***MASKED***');
    expect(sanitized.payload.accountNumber).toBe('***MASKED***');
    expect(sanitized.payload.currency).toBe('INR');
  });
});
