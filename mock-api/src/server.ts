import crypto from 'crypto';
import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import {
  executeTransfer,
  findIdempotentTxId,
  findStatementJob,
  findTransactionById,
  findTransactionsForWallet,
  findWalletById,
  findWalletByOwner,
  initDatabase,
  insertStatementJob,
  mapTransactionRow,
  mapWalletRow,
  reverseTransaction,
  setWalletBalance,
  toMinor,
} from './database';

const app = express();
const PORT = Number(process.env.PORT) || 4100;
const JWT_SECRET = process.env.JWT_SECRET || 'finpay-local-dev-secret-change-in-ci';

interface AuthAccount {
  id: string;
  email: string;
  walletId: string;
  role: 'customer' | 'merchant';
}

interface AuthRequest extends Request {
  account?: AuthAccount;
}

const ACCOUNTS = [
  {
    id: 'user-aarav',
    email: 'aarav@finpay.test',
    password: 'FinPay@2026!',
    walletId: 'wlt-aarav-01',
    role: 'customer' as const,
  },
  {
    id: 'user-priya',
    email: 'priya@finpay.test',
    password: 'FinPay@2026!',
    walletId: 'wlt-priya-01',
    role: 'customer' as const,
  },
  {
    id: 'user-merchant',
    email: 'merchant@finpay.test',
    password: 'FinPay@2026!',
    walletId: 'wlt-merch-01',
    role: 'merchant' as const,
  },
];

const SUPPORTED_CURRENCIES = ['INR', 'USD', 'EUR'];
const SUPPORTED_CATEGORIES = ['P2P', 'MERCHANT', 'BILL_PAY', 'REFUND'];
const SORT_FIELD_MAP: Record<string, 'created_at' | 'amount_minor'> = {
  createdAt: 'created_at',
  amount: 'amount_minor',
};

app.use(helmet());

app.use((req: Request, res: Response, next: NextFunction) => {
  const correlationId = (req.headers['x-correlation-id'] as string) || crypto.randomUUID();
  res.setHeader('X-Correlation-ID', correlationId);
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// Enforce JSON Content-Type on write routes so non-JSON requests return 415 cleanly
app.use('/api/v1', (req: Request, res: Response, next: NextFunction) => {
  if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
    const contentType = req.headers['content-type'] || '';
    if (!contentType.includes('application/json')) {
      res.status(415).json({
        error: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Content-Type header must be application/json',
      });
      return;
    }
  }
  next();
});

app.use(express.json({ limit: '50kb' }));

app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({
      error: 'INVALID_JSON',
      message: 'Malformed JSON request body',
    });
    return;
  }
  next(err);
});

// Short 10s window keeps rate-limit tests fast in CI
const fxLimiter = rateLimit({
  windowMs: 10_000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many FX rate requests, retry after a short pause',
  },
});

function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Missing or invalid Authorization header',
    });
    return;
  }

  const token = header.slice(7);
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as AuthAccount;
    req.account = {
      id: decoded.id,
      email: decoded.email,
      walletId: decoded.walletId,
      role: decoded.role,
    };
    next();
  } catch {
    res.status(401).json({
      error: 'INVALID_TOKEN',
      message: 'Token is expired or invalid',
    });
  }
}

function hasMoreThanTwoDecimals(value: number): boolean {
  return Math.abs(value * 100 - Math.round(value * 100)) > 1e-6;
}

function validateTransferBody(body: Record<string, unknown>): string | null {
  const { fromWalletId, toWalletId, amount, currency, category, referenceNote } = body;

  if (typeof fromWalletId !== 'string' || !fromWalletId.startsWith('wlt-')) {
    return 'fromWalletId must be a valid wallet identifier';
  }
  if (typeof toWalletId !== 'string' || !toWalletId.startsWith('wlt-')) {
    return 'toWalletId must be a valid wallet identifier';
  }
  if (fromWalletId === toWalletId) {
    return 'fromWalletId and toWalletId cannot be identical';
  }
  if (
    typeof amount !== 'number' ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > 100000
  ) {
    return 'amount must be a positive number up to 100000';
  }
  if (hasMoreThanTwoDecimals(amount)) {
    return 'amount cannot have more than 2 decimal places';
  }
  if (typeof currency !== 'string' || !SUPPORTED_CURRENCIES.includes(currency)) {
    return `currency must be one of ${SUPPORTED_CURRENCIES.join(', ')}`;
  }
  if (typeof category !== 'string' || !SUPPORTED_CATEGORIES.includes(category)) {
    return `category must be one of ${SUPPORTED_CATEGORIES.join(', ')}`;
  }
  if (
    typeof referenceNote !== 'string' ||
    referenceNote.trim().length < 2 ||
    referenceNote.length > 120
  ) {
    return 'referenceNote must be a string between 2 and 120 characters';
  }
  if (/<script|SELECT\s+.*FROM|DROP\s+TABLE|--|;\s*DELETE/i.test(referenceNote)) {
    return 'referenceNote contains disallowed characters or patterns';
  }

  return null;
}

app.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({ status: 'ok', service: 'finpay-ledger-api', timestamp: new Date().toISOString() });
});

app.get('/api/v1/public/fx-rates', fxLimiter, (_req: Request, res: Response) => {
  res.status(200).json({
    base: 'INR',
    rates: { USD: 0.0119, EUR: 0.011, GBP: 0.0094 },
    asOf: new Date().toISOString(),
  });
});

app.post('/api/v1/auth/login', (req: Request, res: Response) => {
  const { email, password } = req.body ?? {};
  const match = ACCOUNTS.find((a) => a.email === email && a.password === password);

  if (!match) {
    res.status(401).json({
      error: 'INVALID_CREDENTIALS',
      message: 'Invalid email or password',
    });
    return;
  }

  const payload: AuthAccount = {
    id: match.id,
    email: match.email,
    walletId: match.walletId,
    role: match.role,
  };
  const accessToken = jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' });

  res.status(200).json({
    accessToken,
    tokenType: 'Bearer',
    expiresIn: 3600,
    account: payload,
  });
});

app.get('/api/v1/wallets/:walletId', requireAuth, (req: AuthRequest, res: Response) => {
  const wallet = findWalletById(String(req.params.walletId));
  if (!wallet) {
    res.status(404).json({ error: 'WALLET_NOT_FOUND', message: 'Wallet not found' });
    return;
  }
  if (wallet.owner_id !== req.account!.id) {
    res.status(403).json({ error: 'FORBIDDEN', message: 'Access denied to this wallet' });
    return;
  }
  res.status(200).json(mapWalletRow(wallet));
});

// Helper route for resetting test account balances before concurrency and load runs
app.post('/api/v1/wallets/:walletId/reset-balance', requireAuth, (req: AuthRequest, res: Response) => {
  const wallet = findWalletById(String(req.params.walletId));
  if (!wallet) {
    res.status(404).json({ error: 'WALLET_NOT_FOUND', message: 'Wallet not found' });
    return;
  }
  if (wallet.owner_id !== req.account!.id) {
    res.status(403).json({ error: 'FORBIDDEN', message: 'Access denied to this wallet' });
    return;
  }

  const { balance } = req.body ?? {};
  if (typeof balance !== 'number' || !Number.isFinite(balance) || balance < 0 || balance > 10_000_000) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: 'balance must be between 0 and 10000000' });
    return;
  }

  const updated = setWalletBalance(wallet.id, balance);
  res.status(200).json(mapWalletRow(updated!));
});

app.post('/api/v1/transfers', requireAuth, (req: AuthRequest, res: Response) => {
  const ownerId = req.account!.id;
  const idempotencyKey = req.headers['idempotency-key'] as string | undefined;

  if (idempotencyKey) {
    const existingTxId = findIdempotentTxId(idempotencyKey, ownerId);
    if (existingTxId) {
      const existingTx = findTransactionById(existingTxId);
      if (existingTx) {
        res.setHeader('X-Idempotent-Replay', 'true');
        res.status(200).json(mapTransactionRow(existingTx));
        return;
      }
    }
  }

  const validationError = validateTransferBody(req.body ?? {});
  if (validationError) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: validationError });
    return;
  }

  const { fromWalletId, toWalletId, amount, currency, category, referenceNote } = req.body as {
    fromWalletId: string;
    toWalletId: string;
    amount: number;
    currency: string;
    category: string;
    referenceNote: string;
  };

  const fromWallet = findWalletById(fromWalletId);
  if (!fromWallet) {
    res.status(404).json({ error: 'WALLET_NOT_FOUND', message: 'Source wallet not found' });
    return;
  }
  if (fromWallet.owner_id !== ownerId) {
    res.status(403).json({
      error: 'FORBIDDEN',
      message: 'Cannot initiate transfer from another user wallet',
    });
    return;
  }

  const toWallet = findWalletById(toWalletId);
  if (!toWallet) {
    res.status(404).json({ error: 'WALLET_NOT_FOUND', message: 'Destination wallet not found' });
    return;
  }

  const txId = `tx-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const result = executeTransfer({
    txId,
    fromWalletId,
    toWalletId,
    initiatedBy: ownerId,
    amountMinor: toMinor(amount),
    currency,
    category,
    referenceNote: referenceNote.trim(),
    createdAt: now,
    idempotencyKey,
  });

  if (!result.ok) {
    res.status(409).json({
      error: 'INSUFFICIENT_FUNDS',
      message: 'Insufficient wallet balance for this transfer',
    });
    return;
  }

  res.status(201).json(mapTransactionRow(result.tx));
});

app.get('/api/v1/transactions', requireAuth, (req: AuthRequest, res: Response) => {
  const wallet = findWalletByOwner(req.account!.id);
  if (!wallet) {
    res.status(404).json({ error: 'WALLET_NOT_FOUND', message: 'Wallet not found' });
    return;
  }

  const page = req.query.page !== undefined ? Number(req.query.page) : 1;
  const limit = req.query.limit !== undefined ? Number(req.query.limit) : 20;
  const direction = req.query.direction as string | undefined;
  const status = req.query.status as string | undefined;
  const sortByParam = (req.query.sortBy as string) || 'createdAt';
  const sortDirParam = ((req.query.sortDir as string) || 'desc').toUpperCase();

  if (!Number.isInteger(page) || page < 1) {
    res.status(400).json({ error: 'INVALID_QUERY', message: 'page must be an integer >= 1' });
    return;
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    res.status(400).json({ error: 'INVALID_QUERY', message: 'limit must be an integer between 1 and 100' });
    return;
  }
  if (direction && !['DEBIT', 'CREDIT'].includes(direction)) {
    res.status(400).json({ error: 'INVALID_QUERY', message: 'direction must be DEBIT or CREDIT' });
    return;
  }
  if (status && !['COMPLETED', 'REVERSED'].includes(status)) {
    res.status(400).json({ error: 'INVALID_QUERY', message: 'status must be COMPLETED or REVERSED' });
    return;
  }
  if (!SORT_FIELD_MAP[sortByParam]) {
    res.status(400).json({ error: 'INVALID_QUERY', message: 'sortBy must be createdAt or amount' });
    return;
  }
  if (!['ASC', 'DESC'].includes(sortDirParam)) {
    res.status(400).json({ error: 'INVALID_QUERY', message: 'sortDir must be asc or desc' });
    return;
  }

  const { rows, total } = findTransactionsForWallet({
    walletId: wallet.id,
    direction: direction as 'DEBIT' | 'CREDIT' | undefined,
    status: status as 'COMPLETED' | 'REVERSED' | undefined,
    sortBy: SORT_FIELD_MAP[sortByParam],
    sortDir: sortDirParam as 'ASC' | 'DESC',
    limit,
    offset: (page - 1) * limit,
  });

  res.status(200).json({
    data: rows.map(mapTransactionRow),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  });
});

app.get('/api/v1/transactions/:txId', requireAuth, (req: AuthRequest, res: Response) => {
  const tx = findTransactionById(String(req.params.txId));
  if (!tx) {
    res.status(404).json({ error: 'TRANSACTION_NOT_FOUND', message: 'Transaction not found' });
    return;
  }

  const userWalletId = req.account!.walletId;
  if (tx.from_wallet_id !== userWalletId && tx.to_wallet_id !== userWalletId) {
    res.status(403).json({ error: 'FORBIDDEN', message: 'Access denied to this transaction' });
    return;
  }

  res.status(200).json(mapTransactionRow(tx));
});

app.post('/api/v1/transactions/:txId/reverse', requireAuth, (req: AuthRequest, res: Response) => {
  const tx = findTransactionById(String(req.params.txId));
  if (!tx) {
    res.status(404).json({ error: 'TRANSACTION_NOT_FOUND', message: 'Transaction not found' });
    return;
  }
  if (tx.initiated_by !== req.account!.id) {
    res.status(403).json({
      error: 'FORBIDDEN',
      message: 'Only the initiating account can reverse this transfer',
    });
    return;
  }
  if (tx.status === 'REVERSED') {
    res.status(409).json({
      error: 'ALREADY_REVERSED',
      message: 'Transaction has already been reversed',
    });
    return;
  }

  const updated = reverseTransaction(tx.id, new Date().toISOString());
  res.status(200).json(mapTransactionRow(updated));
});

app.post('/api/v1/statements/export', requireAuth, (req: AuthRequest, res: Response) => {
  const walletId = req.account!.walletId;
  const { total } = findTransactionsForWallet({
    walletId,
    sortBy: 'created_at',
    sortDir: 'DESC',
    limit: 1,
    offset: 0,
  });

  const jobId = `stmt-${crypto.randomUUID().slice(0, 8)}`;
  const createdAt = new Date().toISOString();
  const checksum = crypto.createHash('sha256').update(`${jobId}:${walletId}:${total}`).digest('hex').slice(0, 16);

  insertStatementJob({
    id: jobId,
    ownerId: req.account!.id,
    walletId,
    status: 'QUEUED',
    transactionCount: total,
    downloadChecksum: checksum,
    createdAt,
    readyAt: Date.now() + 350,
  });

  res.status(202).json({
    jobId,
    status: 'QUEUED',
    pollUrl: `/api/v1/statements/export/${jobId}`,
  });
});

app.get('/api/v1/statements/export/:jobId', requireAuth, (req: AuthRequest, res: Response) => {
  const job = findStatementJob(String(req.params.jobId));
  if (!job) {
    res.status(404).json({ error: 'JOB_NOT_FOUND', message: 'Statement export job not found' });
    return;
  }
  if (job.ownerId !== req.account!.id) {
    res.status(403).json({ error: 'FORBIDDEN', message: 'Access denied to this statement export' });
    return;
  }

  res.status(200).json({
    jobId: job.id,
    walletId: job.walletId,
    status: job.status,
    transactionCount: job.transactionCount,
    downloadChecksum: job.downloadChecksum,
    createdAt: job.createdAt,
  });
});

async function start() {
  await initDatabase();
  // Explicit 127.0.0.1 bind avoids IPv6 ::1 mismatches on Windows
  const host = process.env.HOST || '127.0.0.1';
  app.listen(PORT, host, () => {
    console.log(`FinPay ledger API listening on http://${host}:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to boot ledger API:', err);
  process.exit(1);
});
