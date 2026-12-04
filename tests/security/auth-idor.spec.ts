import jwt from 'jsonwebtoken';
import { buildTransferPayload } from '../../src/builders/transferFactory';
import { env } from '../../src/config/env';
import { expect, test, TEST_ACCOUNTS } from '../fixtures';

test.describe('JWT authentication & cross-account IDOR/BOLA checks @security', () => {
  test('rejects unauthenticated access with 401', async ({ apiClient }) => {
    const res = await apiClient.get<any>('/api/v1/transactions');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
  });

  test('rejects expired JWT with 401', async ({ apiClient }) => {
    const expired = jwt.sign(
      { id: 'user-aarav', email: 'aarav@finpay.test', walletId: 'wlt-aarav-01', role: 'customer' },
      env.JWT_SECRET,
      { expiresIn: -10 }
    );
    apiClient.setToken(expired);

    const res = await apiClient.get<any>('/api/v1/transactions');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('INVALID_TOKEN');
  });

  test('rejects forged JWT signed with wrong secret', async ({ apiClient }) => {
    const forged = jwt.sign(
      { id: 'user-aarav', email: 'aarav@finpay.test', walletId: 'wlt-aarav-01', role: 'customer' },
      'untrusted-signing-secret',
      { expiresIn: '1h' }
    );
    apiClient.setToken(forged);

    const res = await apiClient.get<any>('/api/v1/transactions');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('INVALID_TOKEN');
  });

  test('blocks cross-account IDOR on wallets, transfers, transactions, and statement jobs', async ({
    aaravClient,
    priyaClient,
  }) => {
    // Priya cannot inspect Aarav's wallet balance
    const walletAttempt = await priyaClient.get<any>(`/api/v1/wallets/${TEST_ACCOUNTS.aarav.walletId}`);
    expect(walletAttempt.status).toBe(403);
    expect(walletAttempt.body.error).toBe('FORBIDDEN');

    // Priya cannot debit Aarav's wallet
    const debitAttempt = await priyaClient.post<any>('/api/v1/transfers', {
      data: buildTransferPayload({
        fromWalletId: TEST_ACCOUNTS.aarav.walletId,
        toWalletId: TEST_ACCOUNTS.priya.walletId,
        amount: 100,
      }),
    });
    expect(debitAttempt.status).toBe(403);

    // Aarav pays merchant; Priya must not be able to read or reverse that receipt
    const txRes = await aaravClient.post<any>('/api/v1/transfers', {
      data: buildTransferPayload({
        fromWalletId: TEST_ACCOUNTS.aarav.walletId,
        toWalletId: TEST_ACCOUNTS.merchant.walletId,
        amount: 40,
      }),
    });
    expect(txRes.status).toBe(201);
    const txId = txRes.body.id;

    const readTxAttempt = await priyaClient.get<any>(`/api/v1/transactions/${txId}`);
    expect(readTxAttempt.status).toBe(403);

    const reverseAttempt = await priyaClient.post<any>(`/api/v1/transactions/${txId}/reverse`, {
      data: {},
    });
    expect(reverseAttempt.status).toBe(403);

    // Aarav requests a statement export; Priya cannot poll it
    const stmtRes = await aaravClient.post<any>('/api/v1/statements/export', { data: {} });
    expect(stmtRes.status).toBe(202);

    const pollAttempt = await priyaClient.get<any>(stmtRes.body.pollUrl);
    expect(pollAttempt.status).toBe(403);
  });
});
