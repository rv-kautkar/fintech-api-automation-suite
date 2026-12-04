import fs from 'fs';
import path from 'path';
import { buildTransferPayload } from '../../src/builders/transferFactory';
import { LoginResponseSchema } from '../../src/schemas/auth.schema';
import { ErrorResponseSchema } from '../../src/schemas/error.schema';
import {
  TransactionListResponseSchema,
  TransactionSchema,
  WalletSchema,
} from '../../src/schemas/ledger.schema';
import { expect, test, TEST_ACCOUNTS } from '../fixtures';

test.describe('Fintech API contract & Zod schema validation @contract', () => {
  test('login and wallet responses strictly match Zod schemas', async ({ apiClient }) => {
    const loginRes = await apiClient.login(TEST_ACCOUNTS.aarav.email, TEST_ACCOUNTS.aarav.password);
    expect(loginRes.status).toBe(200);
    expect(LoginResponseSchema.safeParse(loginRes.body).success).toBe(true);

    const walletRes = await apiClient.get(`/api/v1/wallets/${TEST_ACCOUNTS.aarav.walletId}`);
    expect(walletRes.status).toBe(200);
    expect(WalletSchema.safeParse(walletRes.body).success).toBe(true);
  });

  test('transfer receipt and paginated ledger list match strict schemas', async ({ aaravClient }) => {
    const txRes = await aaravClient.post('/api/v1/transfers', {
      data: buildTransferPayload({ amount: 35.5 }),
    });
    expect(txRes.status).toBe(201);
    expect(TransactionSchema.safeParse(txRes.body).success).toBe(true);

    const listRes = await aaravClient.get('/api/v1/transactions', {
      params: { page: 1, limit: 10 },
    });
    expect(listRes.status).toBe(200);
    expect(TransactionListResponseSchema.safeParse(listRes.body).success).toBe(true);
  });

  test('error responses conform to standardized ErrorResponseSchema', async ({ aaravClient }) => {
    const notFound = await aaravClient.get('/api/v1/transactions/tx-00000000');
    expect(notFound.status).toBe(404);
    expect(ErrorResponseSchema.safeParse(notFound.body).success).toBe(true);

    const invalidPayload = await aaravClient.post('/api/v1/transfers', {
      data: { fromWalletId: 'wlt-aarav-01', toWalletId: 'wlt-merch-01', amount: -5 },
    });
    expect(invalidPayload.status).toBe(400);
    expect(ErrorResponseSchema.safeParse(invalidPayload.body).success).toBe(true);
  });

  test('OpenAPI specification documents all live fintech routes', async () => {
    const specPath = path.resolve(process.cwd(), 'mock-api/openapi.yaml');
    const content = fs.readFileSync(specPath, 'utf-8');

    const expectedPaths = [
      '/health:',
      '/api/v1/public/fx-rates:',
      '/api/v1/auth/login:',
      '/api/v1/wallets/{walletId}:',
      '/api/v1/transfers:',
      '/api/v1/transactions:',
      '/api/v1/transactions/{txId}:',
      '/api/v1/transactions/{txId}/reverse:',
      '/api/v1/statements/export:',
      '/api/v1/statements/export/{jobId}:',
    ];
    for (const route of expectedPaths) {
      expect(content).toContain(route);
    }
  });
});
