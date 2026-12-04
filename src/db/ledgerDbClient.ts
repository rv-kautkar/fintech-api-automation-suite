import fs from 'fs';
import initSqlJs, { SqlJsStatic } from 'sql.js';
import { env } from '../config/env';

export interface DbWalletRecord {
  id: string;
  owner_id: string;
  account_number: string;
  currency: string;
  balance_minor: number;
  status: string;
  updated_at: string;
}

export interface DbTransactionRecord {
  id: string;
  from_wallet_id: string;
  to_wallet_id: string;
  initiated_by: string;
  amount_minor: number;
  currency: string;
  category: string;
  reference_note: string;
  status: string;
  created_at: string;
  reversed_at: string | null;
}

let sqlModule: SqlJsStatic | null = null;

async function openReadOnlyLedger() {
  if (!sqlModule) {
    sqlModule = await initSqlJs();
  }
  const buffer = fs.readFileSync(env.RESOLVED_DB_PATH);
  return new sqlModule.Database(buffer);
}

export const ledgerDbClient = {
  async getWalletBalanceMinor(walletId: string): Promise<number | null> {
    const db = await openReadOnlyLedger();
    try {
      const stmt = db.prepare('SELECT balance_minor FROM wallets WHERE id = ? LIMIT 1');
      stmt.bind([walletId]);
      const row = stmt.step() ? (stmt.getAsObject() as { balance_minor: number }) : null;
      stmt.free();
      return row ? Number(row.balance_minor) : null;
    } finally {
      db.close();
    }
  },

  async getTransactionById(txId: string): Promise<DbTransactionRecord | null> {
    const db = await openReadOnlyLedger();
    try {
      const stmt = db.prepare('SELECT * FROM transactions WHERE id = ? LIMIT 1');
      stmt.bind([txId]);
      const row = stmt.step() ? (stmt.getAsObject() as unknown as DbTransactionRecord) : null;
      stmt.free();
      return row;
    } finally {
      db.close();
    }
  },

  async countTransactionsById(txId: string): Promise<number> {
    const db = await openReadOnlyLedger();
    try {
      const stmt = db.prepare('SELECT COUNT(*) as cnt FROM transactions WHERE id = ?');
      stmt.bind([txId]);
      stmt.step();
      const row = stmt.getAsObject() as { cnt: number };
      stmt.free();
      return Number(row.cnt || 0);
    } finally {
      db.close();
    }
  },
};
