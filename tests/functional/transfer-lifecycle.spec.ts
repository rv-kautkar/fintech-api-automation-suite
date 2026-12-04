import { buildTransferPayload } from '../../src/builders/transferFactory';
import { expect, test, TEST_ACCOUNTS } from '../fixtures';

test.describe('Wallet transfer & reversal lifecycle @functional', () => {
  test('completes Login -> Balance Check -> Transfer -> Receipt -> Reversal -> Double-Reverse Guard', async ({
    apiClient,
    priyaClient,
  }) => {
    const loginRes = await apiClient.login(TEST_ACCOUNTS.aarav.email, TEST_ACCOUNTS.aarav.password);
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.account.walletId).toBe(TEST_ACCOUNTS.aarav.walletId);

    const senderBefore = await apiClient.get<any>(`/api/v1/wallets/${TEST_ACCOUNTS.aarav.walletId}`);
    const receiverBefore = await priyaClient.get<any>(`/api/v1/wallets/${TEST_ACCOUNTS.priya.walletId}`);
    expect(senderBefore.status).toBe(200);
    expect(receiverBefore.status).toBe(200);

    const transferAmount = 245.75;
    const transferRes = await apiClient.post<any>('/api/v1/transfers', {
      data: buildTransferPayload({
        fromWalletId: TEST_ACCOUNTS.aarav.walletId,
        toWalletId: TEST_ACCOUNTS.priya.walletId,
        amount: transferAmount,
        category: 'P2P',
        referenceNote: 'Dinner split settlement',
      }),
    });
    expect(transferRes.status).toBe(201);
    expect(transferRes.body.status).toBe('COMPLETED');
    expect(transferRes.body.amount).toBe(transferAmount);

    const txId = transferRes.body.id as string;

    const senderAfter = await apiClient.get<any>(`/api/v1/wallets/${TEST_ACCOUNTS.aarav.walletId}`);
    const receiverAfter = await priyaClient.get<any>(`/api/v1/wallets/${TEST_ACCOUNTS.priya.walletId}`);
    expect(senderAfter.body.balance).toBe(Number((senderBefore.body.balance - transferAmount).toFixed(2)));
    expect(receiverAfter.body.balance).toBe(Number((receiverBefore.body.balance + transferAmount).toFixed(2)));

    const receiptRes = await apiClient.get<any>(`/api/v1/transactions/${txId}`);
    expect(receiptRes.status).toBe(200);
    expect(receiptRes.body.referenceNote).toBe('Dinner split settlement');

    const reverseRes = await apiClient.post<any>(`/api/v1/transactions/${txId}/reverse`, { data: {} });
    expect(reverseRes.status).toBe(200);
    expect(reverseRes.body.status).toBe('REVERSED');
    expect(reverseRes.body.reversedAt).not.toBeNull();

    const senderRefunded = await apiClient.get<any>(`/api/v1/wallets/${TEST_ACCOUNTS.aarav.walletId}`);
    expect(senderRefunded.body.balance).toBe(senderBefore.body.balance);

    // Second reversal on the same transaction must be rejected
    const secondReverse = await apiClient.post<any>(`/api/v1/transactions/${txId}/reverse`, { data: {} });
    expect(secondReverse.status).toBe(409);
    expect(secondReverse.body.error).toBe('ALREADY_REVERSED');
  });

  test('rejects invalid login credentials with 401', async ({ apiClient }) => {
    const res = await apiClient.login(TEST_ACCOUNTS.aarav.email, 'WrongSecret@99');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('INVALID_CREDENTIALS');
  });

  test('rejects self-transfer and unknown destination wallet', async ({ aaravClient }) => {
    const selfRes = await aaravClient.post<any>('/api/v1/transfers', {
      data: buildTransferPayload({
        fromWalletId: TEST_ACCOUNTS.aarav.walletId,
        toWalletId: TEST_ACCOUNTS.aarav.walletId,
        amount: 50,
      }),
    });
    expect(selfRes.status).toBe(400);
    expect(selfRes.body.error).toBe('VALIDATION_ERROR');

    const unknownDest = await aaravClient.post<any>('/api/v1/transfers', {
      data: buildTransferPayload({
        fromWalletId: TEST_ACCOUNTS.aarav.walletId,
        toWalletId: 'wlt-ghost-99',
        amount: 50,
      }),
    });
    expect(unknownDest.status).toBe(404);
    expect(unknownDest.body.error).toBe('WALLET_NOT_FOUND');
  });
});
