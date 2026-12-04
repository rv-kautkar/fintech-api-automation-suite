import { test as base } from '@playwright/test';
import { ApiClient } from '../src/client/ApiClient';

export const TEST_ACCOUNTS = {
  aarav: { email: 'aarav@finpay.test', password: 'FinPay@2026!', walletId: 'wlt-aarav-01' },
  priya: { email: 'priya@finpay.test', password: 'FinPay@2026!', walletId: 'wlt-priya-01' },
  merchant: { email: 'merchant@finpay.test', password: 'FinPay@2026!', walletId: 'wlt-merch-01' },
};

interface ApiFixtures {
  apiClient: ApiClient;
  aaravClient: ApiClient;
  priyaClient: ApiClient;
}

export const test = base.extend<ApiFixtures>({
  apiClient: async ({ request }, use, testInfo) => {
    await use(new ApiClient(request, testInfo));
  },

  aaravClient: async ({ request }, use, testInfo) => {
    const client = new ApiClient(request, testInfo);
    const res = await client.login(TEST_ACCOUNTS.aarav.email, TEST_ACCOUNTS.aarav.password);
    if (res.status !== 200) {
      throw new Error(`Aarav login failed with status ${res.status}`);
    }
    await use(client);
  },

  priyaClient: async ({ request }, use, testInfo) => {
    const client = new ApiClient(request, testInfo);
    const res = await client.login(TEST_ACCOUNTS.priya.email, TEST_ACCOUNTS.priya.password);
    if (res.status !== 200) {
      throw new Error(`Priya login failed with status ${res.status}`);
    }
    await use(client);
  },
});

export { expect } from '@playwright/test';
