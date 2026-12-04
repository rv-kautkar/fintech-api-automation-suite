import { buildTransferPayload } from '../../src/builders/transferFactory';
import { ledgerDbClient } from '../../src/db/ledgerDbClient';
import { expect, test, TEST_ACCOUNTS } from '../fixtures';

test.describe('API-to-SQLite ledger integrity & audit trail @advanced', () => {
  test('records exact minor-unit balances and preserves reversed audit row in SQLite', async ({
    aaravClient,
  }) => {
    const senderBeforeMinor = await ledgerDbClient.getWalletBalanceMinor(TEST_ACCOUNTS.aarav.walletId);
    const merchBeforeMinor = await ledgerDbClient.getWalletBalanceMinor(TEST_ACCOUNTS.merchant.walletId);
    expect(senderBeforeMinor).not.toBeNull();
    expect(merchBeforeMinor).not.toBeNull();

    // 19.99 tests fractional precision in minor units (1999 paise)
    const transferRes = await aaravClient.post<any>('/api/v1/transfers', {
      data: buildTransferPayload({
        fromWalletId: TEST_ACCOUNTS.aarav.walletId,
        toWalletId: TEST_ACCOUNTS.merchant.walletId,
        amount: 19.99,
        referenceNote: 'Exact precision DB check',
      }),
    });
    expect(transferRes.status).toBe(201);
    const txId = transferRes.body.id as string;

    const dbTx = await ledgerDbClient.getTransactionById(txId);
    expect(dbTx).not.toBeNull();
    expect(dbTx!.amount_minor).toBe(1999);
    expect(dbTx!.status).toBe('COMPLETED');
    expect(dbTx!.reversed_at).toBeNull();

    const senderAfterMinor = await ledgerDbClient.getWalletBalanceMinor(TEST_ACCOUNTS.aarav.walletId);
    const merchAfterMinor = await ledgerDbClient.getWalletBalanceMinor(TEST_ACCOUNTS.merchant.walletId);
    expect(senderAfterMinor).toBe(senderBeforeMinor! - 1999);
    expect(merchAfterMinor).toBe(merchBeforeMinor! + 1999);

    const revRes = await aaravClient.post(`/api/v1/transactions/${txId}/reverse`, { data: {} });
    expect(revRes.status).toBe(200);

    // Financial ledger rows are never deleted; status transitions to REVERSED with timestamp
    const reversedDbTx = await ledgerDbClient.getTransactionById(txId);
    expect(reversedDbTx).not.toBeNull();
    expect(reversedDbTx!.status).toBe('REVERSED');
    expect(reversedDbTx!.reversed_at).not.toBeNull();

    const senderRestoredMinor = await ledgerDbClient.getWalletBalanceMinor(TEST_ACCOUNTS.aarav.walletId);
    const merchRestoredMinor = await ledgerDbClient.getWalletBalanceMinor(TEST_ACCOUNTS.merchant.walletId);
    expect(senderRestoredMinor).toBe(senderBeforeMinor);
    expect(merchRestoredMinor).toBe(merchBeforeMinor);
  });
});
