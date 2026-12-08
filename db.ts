import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { backfillMissingProductImages, DbExecutor, seedDatabaseIfEmpty } from './seedData.ts';

export type DbEngine = 'mysql' | 'sqlite_preview';

export interface DbStatus {
  engine: DbEngine;
  mysqlConfigured: boolean;
  mysqlConnected: boolean;
  statusLabel: 'Terhubung' | 'Gagal terhubung' | 'Belum dikonfigurasi';
  detailMessage: string;
}

class MysqlAdapter implements DbExecutor {
  private pool: mysql.Pool;

  constructor(pool: mysql.Pool) {
    this.pool = pool;
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const [rows] = await this.pool.execute(sql, params as never[]);
    return rows as T[];
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    const rows = await this.query<T>(sql, params);
    return rows.length > 0 ? rows[0] : null;
  }

  async execute(sql: string, params: unknown[] = []): Promise<{ insertId: number; affectedRows: number }> {
    const [result] = await this.pool.execute(sql, params as never[]);
    const r = result as mysql.ResultSetHeader;
    return { insertId: r.insertId ?? 0, affectedRows: r.affectedRows ?? 0 };
  }

  async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    const conn = await this.pool.getConnection();
    await conn.beginTransaction();
    const txExecutor: DbExecutor = {
      async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<R[]> {
        const [rows] = await conn.execute(sql, params as never[]);
        return rows as R[];
      },
      async queryOne<R = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<R | null> {
        const [rows] = await conn.execute(sql, params as never[]);
        const arr = rows as R[];
        return arr.length > 0 ? arr[0] : null;
      },
      async execute(sql: string, params: unknown[] = []) {
        const [res] = await conn.execute(sql, params as never[]);
        const r = res as mysql.ResultSetHeader;
        return { insertId: r.insertId ?? 0, affectedRows: r.affectedRows ?? 0 };
      },
    };
    try {
      const output = await fn(txExecutor);
      await conn.commit();
      return output;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async ping(): Promise<void> {
    await this.pool.query('SELECT 1');
  }
}

class SqlitePreviewAdapter implements DbExecutor {
  private db: DatabaseSync;

  constructor(dbPath: string) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA journal_mode = WAL;');
  }

  private normalizeParams(params: unknown[]): SQLInputValue[] {
    return params.map((p) => {
      if (p === undefined) return null;
      if (typeof p === 'boolean') return p ? 1 : 0;
      if (p instanceof Date) return p.toISOString().slice(0, 19).replace('T', ' ');
      return p as SQLInputValue;
    });
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const stmt = this.db.prepare(sql);
    const rows = stmt.all(...this.normalizeParams(params));
    return rows as T[];
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    const stmt = this.db.prepare(sql);
    const row = stmt.get(...this.normalizeParams(params));
    return (row as T | undefined) ?? null;
  }

  async execute(sql: string, params: unknown[] = []): Promise<{ insertId: number; affectedRows: number }> {
    const stmt = this.db.prepare(sql);
    const info = stmt.run(...this.normalizeParams(params));
    return {
      insertId: Number(info.lastInsertRowid ?? 0),
      affectedRows: Number(info.changes ?? 0),
    };
  }

  async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const output = await fn(this);
      this.db.exec('COMMIT;');
      return output;
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  execRaw(sql: string): void {
    this.db.exec(sql);
  }
}

const MYSQL_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(60) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(120) NOT NULL,
    role ENUM('admin', 'petugas') NOT NULL DEFAULT 'petugas',
    email VARCHAR(150) NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_users_role (role)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS categories (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS suppliers (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    company_name VARCHAR(150) NOT NULL,
    phone VARCHAR(40) NOT NULL,
    address TEXT NOT NULL,
    email VARCHAR(150) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_suppliers_name (name)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS products (
    id INT AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(40) NOT NULL UNIQUE,
    name VARCHAR(180) NOT NULL,
    category_id INT NOT NULL,
    brand VARCHAR(120) NOT NULL,
    dosage_form VARCHAR(80) NOT NULL,
    unit VARCHAR(40) NOT NULL,
    purchase_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    selling_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    min_stock INT NOT NULL DEFAULT 10,
    description TEXT NULL,
    image_url VARCHAR(500) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_products_category FOREIGN KEY (category_id) REFERENCES categories(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    INDEX idx_products_name (name),
    INDEX idx_products_category (category_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS product_batches (
    id INT AUTO_INCREMENT PRIMARY KEY,
    product_id INT NOT NULL,
    supplier_id INT NULL,
    batch_number VARCHAR(80) NOT NULL,
    received_date DATE NOT NULL,
    expiry_date DATE NOT NULL,
    quantity INT NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_batches_product FOREIGN KEY (product_id) REFERENCES products(id) ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_batches_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON UPDATE CASCADE ON DELETE SET NULL,
    UNIQUE KEY uq_product_batch (product_id, batch_number),
    INDEX idx_batches_expiry (expiry_date),
    INDEX idx_batches_product (product_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS stock_transactions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    product_id INT NOT NULL,
    batch_id INT NOT NULL,
    supplier_id INT NULL,
    user_id INT NOT NULL,
    type ENUM('IN', 'OUT') NOT NULL,
    quantity INT NOT NULL,
    transaction_date DATETIME NOT NULL,
    notes TEXT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_tx_product FOREIGN KEY (product_id) REFERENCES products(id) ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_tx_batch FOREIGN KEY (batch_id) REFERENCES product_batches(id) ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_tx_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON UPDATE CASCADE ON DELETE SET NULL,
    CONSTRAINT fk_tx_user FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    INDEX idx_tx_type_date (type, transaction_date)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS ai_generations (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    product_name VARCHAR(180) NOT NULL,
    category_name VARCHAR(100) NOT NULL,
    brand VARCHAR(120) NOT NULL,
    official_info TEXT NOT NULL,
    image_url VARCHAR(500) NULL,
    original_size_bytes INT NULL,
    optimized_size_bytes INT NULL,
    result_json LONGTEXT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_ai_user FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS activity_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NULL,
    username VARCHAR(60) NOT NULL,
    action VARCHAR(80) NOT NULL,
    entity_type VARCHAR(60) NOT NULL,
    entity_id INT NULL,
    details TEXT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_logs_user FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

const SQLITE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'petugas' CHECK (role IN ('admin', 'petugas')),
  email TEXT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  description TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  company_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT NOT NULL,
  email TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  brand TEXT NOT NULL,
  dosage_form TEXT NOT NULL,
  unit TEXT NOT NULL,
  purchase_price REAL NOT NULL DEFAULT 0,
  selling_price REAL NOT NULL DEFAULT 0,
  min_stock INTEGER NOT NULL DEFAULT 10,
  description TEXT NULL,
  image_url TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS product_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON UPDATE CASCADE ON DELETE CASCADE,
  supplier_id INTEGER NULL REFERENCES suppliers(id) ON UPDATE CASCADE ON DELETE SET NULL,
  batch_number TEXT NOT NULL,
  received_date TEXT NOT NULL,
  expiry_date TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (product_id, batch_number)
);
CREATE TABLE IF NOT EXISTS stock_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON UPDATE CASCADE ON DELETE CASCADE,
  batch_id INTEGER NOT NULL REFERENCES product_batches(id) ON UPDATE CASCADE ON DELETE CASCADE,
  supplier_id INTEGER NULL REFERENCES suppliers(id) ON UPDATE CASCADE ON DELETE SET NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  type TEXT NOT NULL CHECK (type IN ('IN', 'OUT')),
  quantity INTEGER NOT NULL,
  transaction_date TEXT NOT NULL,
  notes TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS ai_generations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE,
  product_name TEXT NOT NULL,
  category_name TEXT NOT NULL,
  brand TEXT NOT NULL,
  official_info TEXT NOT NULL,
  image_url TEXT NULL,
  original_size_bytes INTEGER NULL,
  optimized_size_bytes INTEGER NULL,
  result_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS activity_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NULL REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  username TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id INTEGER NULL,
  details TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

export function isMysqlConfigured(): boolean {
  return Boolean(process.env.DB_HOST?.trim() && process.env.DB_USER?.trim() && process.env.DB_NAME?.trim());
}

let mysqlAdapter: MysqlAdapter | null = null;
let sqliteAdapter: SqlitePreviewAdapter | null = null;
let initPromise: Promise<void> | null = null;

function createMysqlPool(): mysql.Pool {
  const host = process.env.DB_HOST!.trim();
  const isSocket = host.startsWith('/');
  const config: mysql.PoolOptions = {
    user: process.env.DB_USER!.trim(),
    password: process.env.DB_PASSWORD ?? '',
    database: process.env.DB_NAME!.trim(),
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    connectTimeout: 10000,
    timezone: 'Z',
    dateStrings: true,
  };

  if (isSocket) {
    config.socketPath = host;
  } else {
    config.host = host;
    config.port = Number(process.env.DB_PORT || 3306);
  }

  if (process.env.DB_SSL === 'true') {
    config.ssl = { rejectUnauthorized: true };
  }

  return mysql.createPool(config);
}

function getSqliteAdapter(): SqlitePreviewAdapter {
  if (!sqliteAdapter) {
    const dbPath = process.env.LOCAL_SQLITE_PATH || path.resolve(process.cwd(), '.data', 'apotekcloud.db');
    sqliteAdapter = new SqlitePreviewAdapter(dbPath);
  }
  return sqliteAdapter;
}

export async function ensureDbReady(): Promise<MysqlAdapter | SqlitePreviewAdapter> {
  if (isMysqlConfigured()) {
    if (!mysqlAdapter) {
      mysqlAdapter = new MysqlAdapter(createMysqlPool());
    }
    if (!initPromise) {
      initPromise = (async () => {
        for (const stmt of MYSQL_SCHEMA_STATEMENTS) {
          await mysqlAdapter!.execute(stmt);
        }
        await seedDatabaseIfEmpty(mysqlAdapter!);
        await backfillMissingProductImages(mysqlAdapter!);
      })().catch((err) => {
        initPromise = null;
        throw err;
      });
    }
    await initPromise;
    return mysqlAdapter;
  }

  const sqlite = getSqliteAdapter();
  if (!initPromise) {
    initPromise = (async () => {
      sqlite.execRaw(SQLITE_SCHEMA_SQL);
      await seedDatabaseIfEmpty(sqlite);
      await backfillMissingProductImages(sqlite);
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
  return sqlite;
}

export async function checkDatabaseHealth(): Promise<DbStatus> {
  if (!isMysqlConfigured()) {
    return {
      engine: 'sqlite_preview',
      mysqlConfigured: false,
      mysqlConnected: false,
      statusLabel: 'Belum dikonfigurasi',
      detailMessage:
        'Variabel lingkungan DB_HOST, DB_USER, dan DB_NAME belum dikonfigurasi. Preview saat ini berjalan dengan penyimpanan SQL lokal persisten (.data/apotekcloud.db) agar fitur dapat diuji, sedangkan untuk produksi Cloud Run wajib menghubungkan MySQL Cloud SQL.',
    };
  }

  try {
    const adapter = await ensureDbReady();
    if (adapter instanceof MysqlAdapter) {
      await adapter.ping();
      return {
        engine: 'mysql',
        mysqlConfigured: true,
        mysqlConnected: true,
        statusLabel: 'Terhubung',
        detailMessage: 'Koneksi pool MySQL (mysql2) aktif dan terverifikasi.',
      };
    }
    return {
      engine: 'sqlite_preview',
      mysqlConfigured: false,
      mysqlConnected: false,
      statusLabel: 'Belum dikonfigurasi',
      detailMessage: 'Konfigurasi MySQL belum lengkap.',
    };
  } catch (err) {
    console.error('MySQL health check failed:', err);
    return {
      engine: 'mysql',
      mysqlConfigured: true,
      mysqlConnected: false,
      statusLabel: 'Gagal terhubung',
      detailMessage: 'Gagal terhubung ke server MySQL. Periksa host, port, kredensial, dan aturan jaringan Cloud SQL.',
    };
  }
}
