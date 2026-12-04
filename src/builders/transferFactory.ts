import { faker } from '@faker-js/faker';

export interface TransferPayload {
  fromWalletId: string;
  toWalletId: string;
  amount: number;
  currency: 'INR' | 'USD' | 'EUR';
  category: 'P2P' | 'MERCHANT' | 'BILL_PAY' | 'REFUND';
  referenceNote: string;
}

export function buildTransferPayload(
  overrides: Partial<TransferPayload> = {}
): TransferPayload {
  const cleanTag = faker.finance.transactionDescription().replace(/[^a-zA-Z0-9 ]/g, '').trim();
  const note = cleanTag.length >= 4 ? cleanTag.slice(0, 60) : 'Monthly utility settlement';

  return {
    fromWalletId: 'wlt-aarav-01',
    toWalletId: 'wlt-merch-01',
    amount: Number(faker.finance.amount({ min: 10, max: 250, dec: 2 })),
    currency: 'INR',
    category: 'MERCHANT',
    referenceNote: note,
    ...overrides,
  };
}

export const INVALID_TRANSFER_CASES: Array<{ name: string; payload: Record<string, unknown> }> = [
  {
    name: 'zero amount',
    payload: {
      fromWalletId: 'wlt-aarav-01',
      toWalletId: 'wlt-merch-01',
      amount: 0,
      currency: 'INR',
      category: 'P2P',
      referenceNote: 'Zero test',
    },
  },
  {
    name: 'negative amount',
    payload: {
      fromWalletId: 'wlt-aarav-01',
      toWalletId: 'wlt-merch-01',
      amount: -50,
      currency: 'INR',
      category: 'P2P',
      referenceNote: 'Negative test',
    },
  },
  {
    name: 'more than two decimal places',
    payload: {
      fromWalletId: 'wlt-aarav-01',
      toWalletId: 'wlt-merch-01',
      amount: 19.995,
      currency: 'INR',
      category: 'P2P',
      referenceNote: 'Precision overflow',
    },
  },
  {
    name: 'amount above single transfer cap',
    payload: {
      fromWalletId: 'wlt-aarav-01',
      toWalletId: 'wlt-merch-01',
      amount: 150000,
      currency: 'INR',
      category: 'P2P',
      referenceNote: 'Over limit',
    },
  },
  {
    name: 'unsupported currency code',
    payload: {
      fromWalletId: 'wlt-aarav-01',
      toWalletId: 'wlt-merch-01',
      amount: 25,
      currency: 'BTC',
      category: 'P2P',
      referenceNote: 'Crypto attempt',
    },
  },
  {
    name: 'XSS payload in referenceNote',
    payload: {
      fromWalletId: 'wlt-aarav-01',
      toWalletId: 'wlt-merch-01',
      amount: 25,
      currency: 'INR',
      category: 'P2P',
      referenceNote: '<script>alert(1)</script>',
    },
  },
  {
    name: 'SQL injection pattern in referenceNote',
    payload: {
      fromWalletId: 'wlt-aarav-01',
      toWalletId: 'wlt-merch-01',
      amount: 25,
      currency: 'INR',
      category: 'P2P',
      referenceNote: "Rent'; DROP TABLE wallets--",
    },
  },
  {
    name: 'oversized referenceNote',
    payload: {
      fromWalletId: 'wlt-aarav-01',
      toWalletId: 'wlt-merch-01',
      amount: 25,
      currency: 'INR',
      category: 'P2P',
      referenceNote: 'X'.repeat(150),
    },
  },
];
