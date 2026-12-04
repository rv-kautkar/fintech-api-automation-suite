import fs from 'fs';
import path from 'path';
import initSqlJs, { Database, SqlJsStatic } from 'sql.js';

export interface WalletRow {
  id: string;
  owner_id: string;
  account_number: string;
  currency: string;
  balance_minor: number;
  status: 'ACTIVE' | 'FROZEN';
  updated_at: string;
}

export interface WalletDto {
  id: string;
  ownerId: string;
  accountNumber: string;
  currency: string;
  balance: number;
  status: 'ACTIVE' | 'FROZEN';
  updatedAt: string;
}

export interface TransactionRow {
  id: string;
  from_wallet_id: string;
  to_wallet_id: string;
  initiated_by: string;
  amount_minor: number;
  currency: string;
  category: string;
  reference_note: string;
  status: 'COMPLETED' | 'REVERSED';
  created_at: string;
  reversed_at: string | null;
}

export interface TransactionDto {
  id: string;
  fromWalletId: string;
  toWalletId: string;
  initiatedBy: string;
  amount: number;
  currency: string;
  category: string;
  referenceNote: string;
  status: 'COMPLETED' | 'REVERSED';
  createdAt: string;
  reversedAt: string | null;
}

export interface StatementJob {
  id: string;
  ownerId: string;
  walletId: string;
  status: 'QUEUED' | 'READY';
  transactionCount: number;
  downloadChecksum: string;
  createdAt: string;
  readyAt: number;
}

const DEFAULT_DB_PATH = path.resolve(
  process.cwd(),
  process.env.DB_PATH || 'mock-api/data/ledger.sqlite'
);

let SQL: SqlJsStatic | null = null;
let dbInstance: Database | null = null;

// Store balances and amounts as integer minor units (paise/cents) to avoid floating-point drift
export function toMinor(amount: number): number {
  return Math.round(amount * 100);
}

export function toMajor(minor: number): number {
  return Number((minor / 100).toFixed(2));
}

function getDb(): Database {
  if (!dbInstance) {
    throw new Error('Ledger database not initialized. Call initDatabase() first.');
  }
  return dbInstance;
}

function persist(): void {
  if (!dbInstance) return;
  const dir = path.dirname(DEFAULT_DB_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const data = dbInstance.export();
  fs.writeFileSync(DEFAULT_DB_PATH, Buffer.from(data));
}

export async function initDatabase(): Promise<void> {
  if (!SQL) {
    SQL = await initSqlJs();
  }

  // Fresh ledger per server boot keeps automated suites deterministic
  dbInstance = new SQL.Database();

  dbInstance.run(`
    CREATE TABLE IF NOT EXISTS wallets (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      account_number TEXT NOT NULL UNIQUE,
      currency TEXT NOT NULL,
      balance_minor INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      from_wallet_id TEXT NOT NULL,
      to_wallet_id TEXT NOT NULL,
      initiated_by TEXT NOT NULL,
      amount_minor INTEGER NOT NULL,
      currency TEXT NOT NULL,
      category TEXT NOT NULL,
      reference_note TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      reversed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS idempotency_keys (
      key TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      tx_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS statement_jobs (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      wallet_id TEXT NOT NULL,
      status TEXT NOT NULL,
      transaction_count INTEGER NOT NULL,
      download_checksum TEXT NOT NULL,
      created_at TEXT NOT NULL,
      ready_at INTEGER NOT NULL
    );
  `);

  seedWallets();
  persist();
}

function seedWallets(): void {
  const now = new Date().toISOString();
  const initialWallets = [
    ['wlt-aarav-01', 'user-aarav', '401100229901', 'INR', toMinor(10000), 'ACTIVE', now],
    ['wlt-priya-01', 'user-priya', '401100229902', 'INR', toMinor(5000), 'ACTIVE', now],
    ['wlt-merch-01', 'user-merchant', '401100229999', 'INR', toMinor(25000), 'ACTIVE', now],
  ];

  const stmt = getDb().prepare(`
    INSERT OR REPLACE INTO wallets (
      id, owner_id, account_number, currency, balance_minor, status, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  for (const row of initialWallets) {
    stmt.run(row);
  }
  stmt.free();
}

export function mapWalletRow(row: WalletRow): WalletDto {
  return {
    id: row.id,
    ownerId: row.owner_id,
    accountNumber: row.account_number,
    currency: row.currency,
    balance: toMajor(Number(row.balance_minor)),
    status: row.status,
    updatedAt: row.updated_at,
  };
}

export function mapTransactionRow(row: TransactionRow): TransactionDto {
  return {
    id: row.id,
    fromWalletId: row.from_wallet_id,
    toWalletId: row.to_wallet_id,
    initiatedBy: row.initiated_by,
    amount: toMajor(Number(row.amount_minor)),
    currency: row.currency,
    category: row.category,
    referenceNote: row.reference_note,
    status: row.status,
    createdAt: row.created_at,
    reversedAt: row.reversed_at || null,
  };
}

export function findWalletById(walletId: string): WalletRow | null {
  const stmt = getDb().prepare('SELECT * FROM wallets WHERE id = ? LIMIT 1');
  stmt.bind([walletId]);
  const row = stmt.step() ? (stmt.getAsObject() as unknown as WalletRow) : null;
  stmt.free();
  return row;
}

export function findWalletByOwner(ownerId: string): WalletRow | null {
  const stmt = getDb().prepare('SELECT * FROM wallets WHERE owner_id = ? LIMIT 1');
  stmt.bind([ownerId]);
  const row = stmt.step() ? (stmt.getAsObject() as unknown as WalletRow) : null;
  stmt.free();
  return row;
}

export function setWalletBalance(walletId: string, balanceMajor: number): WalletRow | null {
  const existing = findWalletById(walletId);
  if (!existing) return null;

  const now = new Date().toISOString();
  const stmt = getDb().prepare(
    'UPDATE wallets SET balance_minor = ?, updated_at = ? WHERE id = ?'
  );
  stmt.run([toMinor(balanceMajor), now, walletId]);
  stmt.free();
  persist();
  return findWalletById(walletId);
}

export function executeTransfer(params: {
  txId: string;
  fromWalletId: string;
  toWalletId: string;
  initiatedBy: string;
  amountMinor: number;
  currency: string;
  category: string;
  referenceNote: string;
  createdAt: string;
  idempotencyKey?: string;
}): { ok: true; tx: TransactionRow } | { ok: false; code: 'INSUFFICIENT_FUNDS' } {
  const sender = findWalletById(params.fromWalletId);
  if (!sender || Number(sender.balance_minor) < params.amountMinor) {
    return { ok: false, code: 'INSUFFICIENT_FUNDS' };
  }

  const db = getDb();
  db.run('BEGIN TRANSACTION');
  try {
    const debitStmt = db.prepare(
      'UPDATE wallets SET balance_minor = balance_minor - ?, updated_at = ? WHERE id = ?'
    );
    debitStmt.run([params.amountMinor, params.createdAt, params.fromWalletId]);
    debitStmt.free();

    const creditStmt = db.prepare(
      'UPDATE wallets SET balance_minor = balance_minor + ?, updated_at = ? WHERE id = ?'
    );
    creditStmt.run([params.amountMinor, params.createdAt, params.toWalletId]);
    creditStmt.free();

    const txStmt = db.prepare(`
      INSERT INTO transactions (
        id, from_wallet_id, to_wallet_id, initiated_by, amount_minor,
        currency, category, reference_note, status, created_at, reversed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?, NULL)
    `);
    txStmt.run([
      params.txId,
      params.fromWalletId,
      params.toWalletId,
      params.initiatedBy,
      params.amountMinor,
      params.currency,
      params.category,
      params.referenceNote,
      params.createdAt,
    ]);
    txStmt.free();

    if (params.idempotencyKey) {
      const idemStmt = db.prepare(
        'INSERT INTO idempotency_keys (key, owner_id, tx_id, created_at) VALUES (?, ?, ?, ?)'
      );
      idemStmt.run([params.idempotencyKey, params.initiatedBy, params.txId, params.createdAt]);
      idemStmt.free();
    }

    db.run('COMMIT');
    persist();
    return { ok: true, tx: findTransactionById(params.txId)! };
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }
}

export function findTransactionById(txId: string): TransactionRow | null {
  const stmt = getDb().prepare('SELECT * FROM transactions WHERE id = ? LIMIT 1');
  stmt.bind([txId]);
  const row = stmt.step() ? (stmt.getAsObject() as unknown as TransactionRow) : null;
  stmt.free();
  return row;
}

export function reverseTransaction(txId: string, reversedAt: string): TransactionRow {
  const tx = findTransactionById(txId);
  if (!tx) {
    throw new Error(`Transaction ${txId} not found`);
  }

  const db = getDb();
  db.run('BEGIN TRANSACTION');
  try {
    const refundSender = db.prepare(
      'UPDATE wallets SET balance_minor = balance_minor + ?, updated_at = ? WHERE id = ?'
    );
    refundSender.run([Number(tx.amount_minor), reversedAt, tx.from_wallet_id]);
    refundSender.free();

    const debitReceiver = db.prepare(
      'UPDATE wallets SET balance_minor = balance_minor - ?, updated_at = ? WHERE id = ?'
    );
    debitReceiver.run([Number(tx.amount_minor), reversedAt, tx.to_wallet_id]);
    debitReceiver.free();

    const updateTx = db.prepare(
      "UPDATE transactions SET status = 'REVERSED', reversed_at = ? WHERE id = ?"
    );
    updateTx.run([reversedAt, txId]);
    updateTx.free();

    db.run('COMMIT');
    persist();
    return findTransactionById(txId)!;
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }
}

export function findTransactionsForWallet(params: {
  walletId: string;
  direction?: 'DEBIT' | 'CREDIT';
  status?: 'COMPLETED' | 'REVERSED';
  sortBy: 'created_at' | 'amount_minor';
  sortDir: 'ASC' | 'DESC';
  limit: number;
  offset: number;
}): { rows: TransactionRow[]; total: number } {
  const whereClauses: string[] = [];
  const bindValues: (string | number)[] = [];

  if (params.direction === 'DEBIT') {
    whereClauses.push('from_wallet_id = ?');
    bindValues.push(params.walletId);
  } else if (params.direction === 'CREDIT') {
    whereClauses.push('to_wallet_id = ?');
    bindValues.push(params.walletId);
  } else {
    whereClauses.push('(from_wallet_id = ? OR to_wallet_id = ?)');
    bindValues.push(params.walletId, params.walletId);
  }

  if (params.status) {
    whereClauses.push('status = ?');
    bindValues.push(params.status);
  }

  const whereSql = whereClauses.join(' AND ');

  const countStmt = getDb().prepare(`SELECT COUNT(*) as total FROM transactions WHERE ${whereSql}`);
  countStmt.bind(bindValues);
  countStmt.step();
  const countRow = countStmt.getAsObject() as { total: number };
  countStmt.free();

  const query = `
    SELECT * FROM transactions
    WHERE ${whereSql}
    ORDER BY ${params.sortBy} ${params.sortDir}
    LIMIT ? OFFSET ?
  `;
  const listStmt = getDb().prepare(query);
  listStmt.bind([...bindValues, params.limit, params.offset]);

  const rows: TransactionRow[] = [];
  while (listStmt.step()) {
    rows.push(listStmt.getAsObject() as unknown as TransactionRow);
  }
  listStmt.free();

  return { rows, total: Number(countRow.total || 0) };
}

export function findIdempotentTxId(key: string, ownerId: string): string | null {
  const stmt = getDb().prepare(
    'SELECT tx_id FROM idempotency_keys WHERE key = ? AND owner_id = ? LIMIT 1'
  );
  stmt.bind([key, ownerId]);
  const row = stmt.step() ? (stmt.getAsObject() as { tx_id: string }) : null;
  stmt.free();
  return row ? row.tx_id : null;
}

export function insertStatementJob(job: StatementJob): void {
  const stmt = getDb().prepare(`
    INSERT INTO statement_jobs (
      id, owner_id, wallet_id, status, transaction_count,
      download_checksum, created_at, ready_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run([
    job.id,
    job.ownerId,
    job.walletId,
    job.status,
    job.transactionCount,
    job.downloadChecksum,
    job.createdAt,
    job.readyAt,
  ]);
  stmt.free();
  persist();
}

export function findStatementJob(jobId: string): StatementJob | null {
  const stmt = getDb().prepare('SELECT * FROM statement_jobs WHERE id = ? LIMIT 1');
  stmt.bind([jobId]);
  if (!stmt.step()) {
    stmt.free();
    return null;
  }
  const raw = stmt.getAsObject() as {
    id: string;
    owner_id: string;
    wallet_id: string;
    status: 'QUEUED' | 'READY';
    transaction_count: number;
    download_checksum: string;
    created_at: string;
    ready_at: number;
  };
  stmt.free();

  let status = raw.status;
  if (status === 'QUEUED' && Date.now() >= Number(raw.ready_at)) {
    status = 'READY';
    const upd = getDb().prepare("UPDATE statement_jobs SET status = 'READY' WHERE id = ?");
    upd.run([raw.id]);
    upd.free();
    persist();
  }

  return {
    id: raw.id,
    ownerId: raw.owner_id,
    walletId: raw.wallet_id,
    status,
    transactionCount: Number(raw.transaction_count),
    downloadChecksum: raw.download_checksum,
    createdAt: raw.created_at,
    readyAt: Number(raw.ready_at),
  };
}
