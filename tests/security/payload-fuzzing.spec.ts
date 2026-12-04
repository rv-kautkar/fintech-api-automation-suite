import { INVALID_TRANSFER_CASES } from '../../src/builders/transferFactory';
import { expect, test } from '../fixtures';

test.describe('Transfer payload fuzzing, precision & injection guards @security', () => {
  for (const tc of INVALID_TRANSFER_CASES) {
    test(`rejects invalid transfer payload: ${tc.name}`, async ({ aaravClient }) => {
      const res = await aaravClient.post<any>('/api/v1/transfers', { data: tc.payload });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('VALIDATION_ERROR');
    });
  }

  test('returns 400 (never 500) on malformed JSON payload', async ({ aaravClient }) => {
    const res = await aaravClient.post<any>('/api/v1/transfers', {
      headers: { 'Content-Type': 'application/json' },
      rawBody: '{"fromWalletId": "wlt-aarav-01", "amount": ',
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('INVALID_JSON');
  });

  test('returns 415 when Content-Type is not application/json', async ({ aaravClient }) => {
    const res = await aaravClient.post<any>('/api/v1/transfers', {
      headers: { 'Content-Type': 'text/plain' },
      rawBody: 'fromWalletId=wlt-aarav-01&amount=10',
    });
    expect(res.status).toBe(415);
    expect(res.body.error).toBe('UNSUPPORTED_MEDIA_TYPE');
  });
});
