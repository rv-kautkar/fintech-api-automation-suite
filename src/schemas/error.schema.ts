import { z } from 'zod';

export const ErrorResponseSchema = z.object({
  error: z.string().min(1),
  message: z.string().min(1),
});
