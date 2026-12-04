import { buildTransferPayload } from '../../src/builders/transferFactory';
import { StatementQueuedSchema, StatementStatusSchema } from '../../src/schemas/ledger.schema';
import { expect, test, TEST_ACCOUNTS } from '../fixtures';

test.describe('Async statement export polling & ledger pagination @advanced', () => {
  test('queues 202 Accepted statement export and polls until READY', async ({ aaravClient }) => {
    const startRes = await aaravClient.post<any>('/api/v1/statements/export', { data: {} });
    expect(startRes.status).toBe(202);
    expect(StatementQueuedSchema.safeParse(startRes.body).success).toBe(true);

    const pollUrl = startRes.body.pollUrl as string;

    await expect
      .poll(
        async () => {
          const pollRes = await aaravClient.get<any>(pollUrl);
          expect(pollRes.status).toBe(200);
          expect(StatementStatusSchema.safeParse(pollRes.body).success).toBe(true);
          return pollRes.body.status;
        },
        { intervals: [150, 250, 400], timeout: 5000 }
      )
      .toBe('READY');
  });

  test('supports ledger filtering, sorting, pagination, and rejects invalid query bounds', async ({
    priyaClient,
  }) => {
    const amounts = [15, 95, 45];
    for (let i = 0; i < amounts.length; i++) {
      const tx = await priyaClient.post<any>('/api/v1/transfers', {
        data: buildTransferPayload({
          fromWalletId: TEST_ACCOUNTS.priya.walletId,
          toWalletId: TEST_ACCOUNTS.merchant.walletId,
          amount: amounts[i],
          referenceNote: `Ledger page entry ${i + 1}`,
        }),
      });
      expect(tx.status).toBe(201);

      if (i === 1) {
        await priyaClient.post(`/api/v1/transactions/${tx.body.id}/reverse`, { data: {} });
      }
    }

    const sortedPage = await priyaClient.get<any>('/api/v1/transactions', {
      params: { page: 1, limit: 2, direction: 'DEBIT', sortBy: 'amount', sortDir: 'desc' },
    });
    expect(sortedPage.status).toBe(200);
    expect(sortedPage.body.data.length).toBeLessThanOrEqual(2);
    expect(sortedPage.body.data[0].amount).toBeGreaterThanOrEqual(sortedPage.body.data[1].amount);

    const reversedOnly = await priyaClient.get<any>('/api/v1/transactions', {
      params: { status: 'REVERSED' },
    });
    expect(reversedOnly.status).toBe(200);
    expect(reversedOnly.body.data.length).toBeGreaterThanOrEqual(1);
    expect(reversedOnly.body.data.every((t: any) => t.status === 'REVERSED')).toBe(true);

    // Invalid query boundaries
    const zeroPage = await priyaClient.get('/api/v1/transactions', { params: { page: 0 } });
    expect(zeroPage.status).toBe(400);

    const excessLimit = await priyaClient.get('/api/v1/transactions', { params: { limit: 5000 } });
    expect(excessLimit.status).toBe(400);

    const badSort = await priyaClient.get('/api/v1/transactions', { params: { sortBy: 'accountNumber' } });
    expect(badSort.status).toBe(400);
  });
});
