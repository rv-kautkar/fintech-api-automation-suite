import { z } from 'zod';

export const WalletSchema = z.object({
  id: z.string().startsWith('wlt-'),
  ownerId: z.string().min(1),
  accountNumber: z.string().regex(/^[0-9]{12}$/),
  currency: z.enum(['INR', 'USD', 'EUR']),
  balance: z.number().min(0),
  status: z.enum(['ACTIVE', 'FROZEN']),
  updatedAt: z.string().datetime(),
});

export const TransactionSchema = z.object({
  id: z.string().regex(/^tx-[a-f0-9]{8}$/),
  fromWalletId: z.string().startsWith('wlt-'),
  toWalletId: z.string().startsWith('wlt-'),
  initiatedBy: z.string().min(1),
  amount: z.number().positive(),
  currency: z.enum(['INR', 'USD', 'EUR']),
  category: z.enum(['P2P', 'MERCHANT', 'BILL_PAY', 'REFUND']),
  referenceNote: z.string().min(2).max(120),
  status: z.enum(['COMPLETED', 'REVERSED']),
  createdAt: z.string().datetime(),
  reversedAt: z.string().datetime().nullable(),
});

export const PaginationMetaSchema = z.object({
  page: z.number().int().min(1),
  limit: z.number().int().min(1).max(100),
  total: z.number().int().min(0),
  totalPages: z.number().int().min(0),
});

export const TransactionListResponseSchema = z.object({
  data: z.array(TransactionSchema),
  pagination: PaginationMetaSchema,
});

export const StatementQueuedSchema = z.object({
  jobId: z.string().regex(/^stmt-[a-f0-9]{8}$/),
  status: z.literal('QUEUED'),
  pollUrl: z.string().startsWith('/api/v1/statements/export/'),
});

export const StatementStatusSchema = z.object({
  jobId: z.string().regex(/^stmt-[a-f0-9]{8}$/),
  walletId: z.string().startsWith('wlt-'),
  status: z.enum(['QUEUED', 'READY']),
  transactionCount: z.number().int().min(0),
  downloadChecksum: z.string().length(16),
  createdAt: z.string().datetime(),
});
