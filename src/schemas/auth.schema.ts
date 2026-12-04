import { z } from 'zod';

export const AccountSummarySchema = z.object({
  id: z.string().min(1),
  email: z.string().email(),
  walletId: z.string().startsWith('wlt-'),
  role: z.enum(['customer', 'merchant']),
});

export const LoginResponseSchema = z.object({
  accessToken: z.string().min(20),
  tokenType: z.literal('Bearer'),
  expiresIn: z.number().int().positive(),
  account: AccountSummarySchema,
});
