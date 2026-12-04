import crypto from 'crypto';
import { buildTransferPayload } from '../../src/builders/transferFactory';
import { ledgerDbClient } from '../../src/db/ledgerDbClient';
import { expect, test, TEST_ACCOUNTS } from '../fixtures';

test.describe('Idempotency & double-spend concurrency protection @advanced', () => {
  test('prevents duplicate debit when same Idempotency-Key is retried', async ({ aaravClient }) => {
    const key = `pay-${crypto.randomUUID()}`;
    const balanceBefore = await ledgerDbClient.getWalletBalanceMinor(TEST_ACCOUNTS.aarav.walletId);

    const payload = buildTransferPayload({
      fromWalletId: TEST_ACCOUNTS.aarav.walletId,
      toWalletId: TEST_ACCOUNTS.merchant.walletId,
      amount: 120.5,
      referenceNote: 'Idempotent electricity bill',
    });

    const first = await aaravClient.post<any>('/api/v1/transfers', {
      headers: { 'Idempotency-Key': key },
      data: payload,
    });
    expect(first.status).toBe(201);

    const retry = await aaravClient.post<any>('/api/v1/transfers', {
      headers: { 'Idempotency-Key': key },
      data: payload,
    });
    expect(retry.status).toBe(200);
    expect(retry.headers['x-idempotent-replay']).toBe('true');
    expect(retry.body.id).toBe(first.body.id);

    const balanceAfter = await ledgerDbClient.getWalletBalanceMinor(TEST_ACCOUNTS.aarav.walletId);
    expect(balanceAfter).toBe(balanceBefore! - 12050);

    const rowCount = await ledgerDbClient.countTransactionsById(first.body.id);
    expect(rowCount).toBe(1);
  });

  test('blocks double-spending under 10 concurrent transfer requests', async ({ aaravClient }) => {
    // Seed exactly 500.00 INR so only five 100.00 INR debits can legally clear
    const resetRes = await aaravClient.post(
      `/api/v1/wallets/${TEST_ACCOUNTS.aarav.walletId}/reset-balance`,
      { data: { balance: 500 } }
    );
    expect(resetRes.status).toBe(200);

    const burst = Array.from({ length: 10 }, (_, idx) =>
      aaravClient.post<any>('/api/v1/transfers', {
        data: buildTransferPayload({
          fromWalletId: TEST_ACCOUNTS.aarav.walletId,
          toWalletId: TEST_ACCOUNTS.merchant.walletId,
          amount: 100,
          referenceNote: `Concurrent debit attempt ${idx + 1}`,
        }),
      })
    );

    const responses = await Promise.all(burst);
    const succeeded = responses.filter((r) => r.status === 201).length;
    const rejected = responses.filter((r) => r.status === 409).length;

    expect(succeeded).toBe(5);
    expect(rejected).toBe(5);

    const finalMinor = await ledgerDbClient.getWalletBalanceMinor(TEST_ACCOUNTS.aarav.walletId);
    expect(finalMinor).toBe(0);

    // Restore working balance for any subsequent tests
    await aaravClient.post(`/api/v1/wallets/${TEST_ACCOUNTS.aarav.walletId}/reset-balance`, {
      data: { balance: 10000 },
    });
  });
});
