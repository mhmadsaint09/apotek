import express, { type Request, type Response } from 'express';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { ensureDbReady, checkDatabaseHealth } from './db.ts';
import {
  AuthRequest,
  clearSessionCookie,
  logActivity,
  requireAuth,
  requireRole,
  setSessionCookie,
  signSessionToken,
  verifyCsrfProtection,
} from './auth.ts';
import {
  checkStorageHealth,
  ImageValidationError,
  MAX_IMAGE_BYTES,
  processAndStoreImage,
  resolveLocalMediaPath,
  streamGcsMedia,
} from './storage.ts';
import {
  checkGeminiHealth,
  GeminiApiError,
  GeminiConfigError,
  GeminiEmptyError,
  generateCatalogContent,
  scanProductPackaging,
} from './gemini.ts';
import { classifyExpiry } from '../shared/types.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES },
});

const aiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: 'Terlalu banyak permintaan ke AI Assistant. Silakan tunggu beberapa menit sebelum mencoba lagi.',
  },
});

const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: 'Terlalu banyak percobaan login. Silakan tunggu beberapa menit.',
  },
});

function formatDateInput(val: unknown): string {
  return String(val ?? '').trim().slice(0, 10);
}

function handleMulterUpload(fieldName: string) {
  return (req: Request, res: Response, next: express.NextFunction) => {
    upload.single(fieldName)(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          res.status(400).json({ error: 'Ukuran gambar melebihi batas maksimal 5 MB.' });
          return;
        }
        res.status(400).json({ error: 'Gagal memproses unggahan file gambar.' });
        return;
      }
      if (err) {
        res.status(400).json({ error: 'File gambar tidak valid.' });
        return;
      }
      next();
    });
  };
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  // CSRF check on mutating API routes
  router.use(verifyCsrfProtection);

  // =========================================================
  // 1. HEALTH CHECK (PUBLIC, SAFE)
  // =========================================================
  router.get('/health', async (_req: Request, res: Response) => {
    const [dbHealth, storageHealth] = await Promise.all([checkDatabaseHealth(), checkStorageHealth()]);
    const geminiHealth = checkGeminiHealth();

    res.json({
      status: dbHealth.mysqlConnected || dbHealth.engine === 'sqlite_preview' ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      runtime: {
        platform: process.env.K_SERVICE ? 'Google Cloud Run' : 'Node.js / Express Runtime',
        port: Number(process.env.PORT || 3000),
        nodeEnv: process.env.NODE_ENV || 'development',
      },
      services: {
        backend: {
          connected: true,
          statusLabel: 'Terhubung',
          detailMessage: 'Backend API Express berjalan normal dan siap melayani permintaan.',
        },
        database: {
          engine: dbHealth.engine,
          configured: dbHealth.mysqlConfigured,
          connected: dbHealth.mysqlConnected,
          statusLabel: dbHealth.statusLabel,
          detailMessage: dbHealth.detailMessage,
        },
        storage: storageHealth,
        gemini: geminiHealth,
      },
    });
  });

  // =========================================================
  // 2. AUTHENTICATION
  // =========================================================
  router.post('/auth/login', loginRateLimiter, async (req: Request, res: Response) => {
    const username = String(req.body?.username ?? '').trim();
    const password = String(req.body?.password ?? '');

    if (!username || !password) {
      res.status(400).json({ error: 'Username dan password wajib diisi.' });
      return;
    }

    try {
      const db = await ensureDbReady();
      const user = await db.queryOne<{
        id: number;
        username: string;
        password_hash: string;
        full_name: string;
        role: 'admin' | 'petugas';
        email: string | null;
        is_active: number;
      }>('SELECT id, username, password_hash, full_name, role, email, is_active FROM users WHERE username = ?', [
        username,
      ]);

      if (!user || !user.is_active) {
        res.status(401).json({ error: 'Username atau password tidak sesuai.' });
        return;
      }

      const valid = await bcrypt.compare(password, user.password_hash);
      if (!valid) {
        res.status(401).json({ error: 'Username atau password tidak sesuai.' });
        return;
      }

      const sessionUser = {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        role: user.role,
        email: user.email,
      };
      const token = signSessionToken(sessionUser);
      setSessionCookie(req, res, token);

      await logActivity(sessionUser, 'LOGIN', 'auth', user.id, `Pengguna ${user.username} (${user.role}) masuk ke sistem.`);

      res.json({ user: sessionUser });
    } catch (err) {
      console.error('Login error:', err);
      res.status(503).json({ error: 'Gagal terhubung ke database saat proses masuk. Periksa koneksi database.' });
    }
  });

  router.post('/auth/logout', requireAuth, async (req: AuthRequest, res: Response) => {
    await logActivity(req.user, 'LOGOUT', 'auth', req.user?.id ?? null, `Pengguna ${req.user?.username} keluar dari sistem.`);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  router.get('/auth/me', requireAuth, (req: AuthRequest, res: Response) => {
    res.json({ user: req.user });
  });

  // =========================================================
  // 3. MEDIA STREAMING (LOCAL / GCS)
  // =========================================================
  router.get('/media/local/:filename', (req: Request, res: Response) => {
    const filePath = resolveLocalMediaPath(String(req.params.filename || ''));
    if (!filePath) {
      res.status(404).json({ error: 'Gambar tidak ditemukan.' });
      return;
    }
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Cache-Control', 'public, max-age=31536000');
    res.sendFile(filePath);
  });

  router.get('/media/gcs/:filename', async (req: Request, res: Response) => {
    try {
      const data = await streamGcsMedia(String(req.params.filename || ''));
      if (!data) {
        res.status(404).json({ error: 'Gambar tidak ditemukan di Cloud Storage.' });
        return;
      }
      res.setHeader('Content-Type', 'image/webp');
      res.setHeader('Cache-Control', 'public, max-age=31536000');
      res.send(data);
    } catch (err) {
      console.error('GCS stream error:', err);
      res.status(503).json({ error: 'Gagal mengambil gambar dari Google Cloud Storage.' });
    }
  });

  router.post('/upload/image', requireAuth, handleMulterUpload('image'), async (req: AuthRequest, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Pilih file gambar JPG, PNG, atau WEBP terlebih dahulu.' });
      return;
    }

    try {
      const result = await processAndStoreImage(req.file.buffer, req.file.mimetype, 800);
      res.json({
        imageUrl: result.imageUrl,
        originalSizeBytes: result.originalSizeBytes,
        optimizedSizeBytes: result.optimizedSizeBytes,
        width: result.width,
        height: result.height,
        format: result.format,
        storageProvider: result.storageProvider,
      });
    } catch (err) {
      if (err instanceof ImageValidationError) {
        res.status(400).json({ error: err.message });
        return;
      }
      console.error('Upload error:', err);
      res.status(500).json({ error: 'Gagal memproses dan menyimpan gambar produk.' });
    }
  });

  router.post(
    '/products/scan-packaging',
    requireAuth,
    aiRateLimiter,
    handleMulterUpload('image'),
    async (req: AuthRequest, res: Response) => {
      if (!req.file) {
        res.status(400).json({ error: 'Ambil atau pilih foto kemasan produk terlebih dahulu.' });
        return;
      }

      let storedImage: Awaited<ReturnType<typeof processAndStoreImage>> | null = null;
      try {
        storedImage = await processAndStoreImage(req.file.buffer, req.file.mimetype, 1024);

        const db = await ensureDbReady();
        const categories = await db.query<{ name: string }>('SELECT name FROM categories ORDER BY name ASC');
        const categoryNames = categories.map((c) => c.name);

        const extracted = await scanProductPackaging({
          imageBase64: storedImage.webpBuffer.toString('base64'),
          imageMimeType: 'image/webp',
          availableCategories: categoryNames,
        });

        await logActivity(
          req.user,
          'SCAN_PRODUCT_PACKAGING',
          'product',
          null,
          `Memindai kemasan produk "${extracted.name || 'Tidak terbaca'}" via AI.`
        );

        res.json({
          imageUrl: storedImage.imageUrl,
          originalSizeBytes: storedImage.originalSizeBytes,
          optimizedSizeBytes: storedImage.optimizedSizeBytes,
          storageProvider: storedImage.storageProvider,
          extracted,
        });
      } catch (err) {
        if (err instanceof ImageValidationError) {
          res.status(400).json({ error: err.message });
          return;
        }
        const imagePayload = storedImage
          ? {
              imageUrl: storedImage.imageUrl,
              originalSizeBytes: storedImage.originalSizeBytes,
              optimizedSizeBytes: storedImage.optimizedSizeBytes,
              storageProvider: storedImage.storageProvider,
            }
          : {};
        if (err instanceof GeminiConfigError) {
          res.status(err.status).json({ error: err.message, ...imagePayload });
          return;
        }
        if (err instanceof GeminiApiError) {
          res.status(err.status).json({ error: err.message, ...imagePayload });
          return;
        }
        if (err instanceof GeminiEmptyError) {
          res.status(502).json({ error: err.message, ...imagePayload });
          return;
        }
        console.error('Scan packaging error:', err);
        res.status(503).json({
          error:
            'Gagal membaca kemasan produk dengan AI. Foto produk tetap tersimpan jika valid; silakan lengkapi data secara manual.',
          ...imagePayload,
        });
      }
    }
  );

  // =========================================================
  // 4. DASHBOARD & NOTIFICATIONS
  // =========================================================
  router.get('/dashboard', requireAuth, async (_req: AuthRequest, res: Response) => {
    try {
      const db = await ensureDbReady();

      const products = await db.query<{
        id: number;
        code: string;
        name: string;
        unit: string;
        min_stock: number;
        image_url: string | null;
        category_name: string;
        total_stock: number;
      }>(`
        SELECT p.id, p.code, p.name, p.unit, p.min_stock, p.image_url, c.name as category_name,
               COALESCE(SUM(b.quantity), 0) as total_stock
        FROM products p
        LEFT JOIN categories c ON c.id = p.category_id
        LEFT JOIN product_batches b ON b.product_id = p.id
        GROUP BY p.id, p.code, p.name, p.unit, p.min_stock, p.image_url, c.name
        ORDER BY p.name ASC
      `);

      const batches = await db.query<{
        id: number;
        product_id: number;
        product_code: string;
        product_name: string;
        product_unit: string;
        product_image_url: string | null;
        batch_number: string;
        expiry_date: string;
        quantity: number;
        supplier_company: string | null;
      }>(`
        SELECT b.id, b.product_id, p.code as product_code, p.name as product_name, p.unit as product_unit,
               p.image_url as product_image_url, b.batch_number, b.expiry_date, b.quantity, s.company_name as supplier_company
        FROM product_batches b
        INNER JOIN products p ON p.id = b.product_id
        LEFT JOIN suppliers s ON s.id = b.supplier_id
        WHERE b.quantity > 0
        ORDER BY b.expiry_date ASC
      `);

      let totalStock = 0;
      const lowStockProducts = products.filter((p) => {
        const stock = Number(p.total_stock || 0);
        totalStock += stock;
        return stock <= Number(p.min_stock);
      });

      const enrichedBatches = batches.map((b) => {
        const { daysRemaining, status } = classifyExpiry(b.expiry_date);
        return { ...b, days_remaining: daysRemaining, expiry_status: status };
      });

      const expiringSoon = enrichedBatches.filter((b) => b.expiry_status === 'mendekati');
      const expired = enrichedBatches.filter((b) => b.expiry_status === 'kedaluwarsa');

      const txTotals = await db.queryOne<{ total_in: number; total_out: number }>(`
        SELECT
          COALESCE(SUM(CASE WHEN type = 'IN' THEN 1 ELSE 0 END), 0) as total_in,
          COALESCE(SUM(CASE WHEN type = 'OUT' THEN 1 ELSE 0 END), 0) as total_out
        FROM stock_transactions
      `);

      // Build 14-day transaction chart data from DB
      const allRecentTx = await db.query<{
        type: 'IN' | 'OUT';
        quantity: number;
        transaction_date: string;
      }>(`
        SELECT type, quantity, transaction_date
        FROM stock_transactions
        ORDER BY transaction_date DESC
      `);

      const dayBuckets = new Map<string, { date: string; label: string; masuk: number; keluar: number }>();
      for (let i = 13; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const key = d.toISOString().slice(0, 10);
        const label = d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
        dayBuckets.set(key, { date: key, label, masuk: 0, keluar: 0 });
      }

      for (const tx of allRecentTx) {
        const dateKey = String(tx.transaction_date).slice(0, 10);
        const bucket = dayBuckets.get(dateKey);
        if (bucket) {
          if (tx.type === 'IN') bucket.masuk += Number(tx.quantity);
          else bucket.keluar += Number(tx.quantity);
        }
      }

      const recentTransactions = await db.query(`
        SELECT t.id, t.type, t.quantity, t.transaction_date, t.notes,
               p.code as product_code, p.name as product_name, p.unit as product_unit, p.image_url as product_image_url,
               b.batch_number, u.username, u.full_name as user_full_name
        FROM stock_transactions t
        INNER JOIN products p ON p.id = t.product_id
        INNER JOIN product_batches b ON b.id = t.batch_id
        INNER JOIN users u ON u.id = t.user_id
        ORDER BY t.transaction_date DESC, t.id DESC
        LIMIT 8
      `);

      res.json({
        stats: {
          totalProducts: products.length,
          totalStock,
          expiringSoonCount: expiringSoon.length,
          expiredCount: expired.length,
          lowStockCount: lowStockProducts.length,
          totalTransactionsIn: Number(txTotals?.total_in || 0),
          totalTransactionsOut: Number(txTotals?.total_out || 0),
        },
        chart: Array.from(dayBuckets.values()),
        expiringSoonList: expiringSoon.slice(0, 8),
        expiredList: expired.slice(0, 8),
        lowStockList: lowStockProducts.slice(0, 8),
        recentTransactions,
      });
    } catch (err) {
      console.error('Dashboard error:', err);
      res.status(500).json({ error: 'Gagal memuat data dashboard dari database.' });
    }
  });

  router.get('/notifications', requireAuth, async (_req: AuthRequest, res: Response) => {
    try {
      const db = await ensureDbReady();
      const batches = await db.query<{
        id: number;
        batch_number: string;
        expiry_date: string;
        quantity: number;
        product_name: string;
      }>(`
        SELECT b.id, b.batch_number, b.expiry_date, b.quantity, p.name as product_name
        FROM product_batches b
        INNER JOIN products p ON p.id = b.product_id
        WHERE b.quantity > 0
        ORDER BY b.expiry_date ASC
      `);

      const alerts: Array<{ id: string; level: 'danger' | 'warning'; title: string; subtitle: string; targetPage: string }> = [];

      for (const b of batches) {
        const { daysRemaining, status } = classifyExpiry(b.expiry_date);
        if (status === 'kedaluwarsa') {
          alerts.push({
            id: `exp-${b.id}`,
            level: 'danger',
            title: `${b.product_name} (${b.batch_number}) kedaluwarsa`,
            subtitle: `Terlewati ${Math.abs(daysRemaining)} hari · Sisa ${b.quantity}`,
            targetPage: 'batches',
          });
        } else if (status === 'mendekati') {
          alerts.push({
            id: `near-${b.id}`,
            level: 'warning',
            title: `${b.product_name} (${b.batch_number}) hampir kedaluwarsa`,
            subtitle: `${daysRemaining} hari lagi · Sisa ${b.quantity}`,
            targetPage: 'batches',
          });
        }
      }

      const lowStock = await db.query<{ id: number; name: string; min_stock: number; total_stock: number }>(`
        SELECT p.id, p.name, p.min_stock, COALESCE(SUM(b.quantity), 0) as total_stock
        FROM products p
        LEFT JOIN product_batches b ON b.product_id = p.id
        GROUP BY p.id, p.name, p.min_stock
        HAVING COALESCE(SUM(b.quantity), 0) <= p.min_stock
      `);

      for (const p of lowStock) {
        alerts.push({
          id: `low-${p.id}`,
          level: 'warning',
          title: `Stok minimum: ${p.name}`,
          subtitle: `Stok ${p.total_stock} / min ${p.min_stock}`,
          targetPage: 'stock-in',
        });
      }

      res.json({ alerts: alerts.slice(0, 15), totalCount: alerts.length });
    } catch (err) {
      console.error('Notifications error:', err);
      res.status(500).json({ error: 'Gagal memuat notifikasi.' });
    }
  });

  // =========================================================
  // 5. CATEGORIES CRUD
  // =========================================================
  router.get('/categories', requireAuth, async (_req: AuthRequest, res: Response) => {
    try {
      const db = await ensureDbReady();
      const rows = await db.query(`
        SELECT c.id, c.name, c.description, c.created_at, COUNT(p.id) as product_count
        FROM categories c
        LEFT JOIN products p ON p.category_id = c.id
        GROUP BY c.id, c.name, c.description, c.created_at
        ORDER BY c.name ASC
      `);
      res.json({ categories: rows });
    } catch (err) {
      console.error('Get categories error:', err);
      res.status(500).json({ error: 'Gagal memuat daftar kategori.' });
    }
  });

  router.post('/categories', requireAuth, requireRole(['admin']), async (req: AuthRequest, res: Response) => {
    const name = String(req.body?.name ?? '').trim();
    const description = String(req.body?.description ?? '').trim();
    if (!name) {
      res.status(400).json({ error: 'Nama kategori wajib diisi.' });
      return;
    }

    try {
      const db = await ensureDbReady();
      const dup = await db.queryOne('SELECT id FROM categories WHERE LOWER(name) = LOWER(?)', [name]);
      if (dup) {
        res.status(409).json({ error: 'Nama kategori sudah terdaftar.' });
        return;
      }

      const result = await db.execute('INSERT INTO categories (name, description) VALUES (?, ?)', [
        name,
        description || null,
      ]);
      await logActivity(req.user, 'CREATE_CATEGORY', 'category', result.insertId, `Menambahkan kategori "${name}".`);
      res.status(201).json({ id: result.insertId, name, description });
    } catch (err) {
      console.error('Create category error:', err);
      res.status(500).json({ error: 'Gagal menyimpan kategori baru.' });
    }
  });

  router.put('/categories/:id', requireAuth, requireRole(['admin']), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    const name = String(req.body?.name ?? '').trim();
    const description = String(req.body?.description ?? '').trim();
    if (!id || !name) {
      res.status(400).json({ error: 'ID dan nama kategori wajib diisi.' });
      return;
    }

    try {
      const db = await ensureDbReady();
      const existing = await db.queryOne('SELECT id FROM categories WHERE id = ?', [id]);
      if (!existing) {
        res.status(404).json({ error: 'Kategori tidak ditemukan.' });
        return;
      }

      await db.execute('UPDATE categories SET name = ?, description = ? WHERE id = ?', [
        name,
        description || null,
        id,
      ]);
      await logActivity(req.user, 'UPDATE_CATEGORY', 'category', id, `Memperbarui kategori "${name}".`);
      res.json({ ok: true });
    } catch (err) {
      console.error('Update category error:', err);
      res.status(500).json({ error: 'Gagal memperbarui kategori.' });
    }
  });

  router.delete('/categories/:id', requireAuth, requireRole(['admin']), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID kategori tidak valid.' });
      return;
    }

    try {
      const db = await ensureDbReady();
      const used = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM products WHERE category_id = ?', [id]);
      if (used && Number(used.cnt) > 0) {
        res.status(400).json({ error: 'Kategori tidak dapat dihapus karena masih digunakan oleh produk.' });
        return;
      }

      const cat = await db.queryOne<{ name: string }>('SELECT name FROM categories WHERE id = ?', [id]);
      if (!cat) {
        res.status(404).json({ error: 'Kategori tidak ditemukan.' });
        return;
      }

      await db.execute('DELETE FROM categories WHERE id = ?', [id]);
      await logActivity(req.user, 'DELETE_CATEGORY', 'category', id, `Menghapus kategori "${cat.name}".`);
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete category error:', err);
      res.status(500).json({ error: 'Gagal menghapus kategori.' });
    }
  });

  // =========================================================
  // 6. SUPPLIERS CRUD
  // =========================================================
  router.get('/suppliers', requireAuth, async (req: AuthRequest, res: Response) => {
    const search = String(req.query.search ?? '').trim();
    try {
      const db = await ensureDbReady();
      let sql = `
        SELECT s.id, s.name, s.company_name, s.phone, s.address, s.email, s.created_at,
               COUNT(b.id) as batch_count
        FROM suppliers s
        LEFT JOIN product_batches b ON b.supplier_id = s.id
      `;
      const params: unknown[] = [];
      if (search) {
        sql += ` WHERE LOWER(s.name) LIKE LOWER(?) OR LOWER(s.company_name) LIKE LOWER(?) OR LOWER(s.email) LIKE LOWER(?) `;
        const like = `%${search}%`;
        params.push(like, like, like);
      }
      sql += ` GROUP BY s.id, s.name, s.company_name, s.phone, s.address, s.email, s.created_at ORDER BY s.company_name ASC`;
      const rows = await db.query(sql, params);
      res.json({ suppliers: rows });
    } catch (err) {
      console.error('Get suppliers error:', err);
      res.status(500).json({ error: 'Gagal memuat daftar supplier.' });
    }
  });

  router.get('/suppliers/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID supplier tidak valid.' });
      return;
    }

    try {
      const db = await ensureDbReady();
      const supplier = await db.queryOne('SELECT * FROM suppliers WHERE id = ?', [id]);
      if (!supplier) {
        res.status(404).json({ error: 'Data supplier tidak ditemukan.' });
        return;
      }

      const batches = await db.query(
        `SELECT b.id, b.batch_number, b.received_date, b.expiry_date, b.quantity,
                p.code as product_code, p.name as product_name, p.image_url as product_image_url
         FROM product_batches b
         INNER JOIN products p ON p.id = b.product_id
         WHERE b.supplier_id = ?
         ORDER BY b.received_date DESC`,
        [id]
      );

      res.json({ supplier, batches });
    } catch (err) {
      console.error('Get supplier detail error:', err);
      res.status(500).json({ error: 'Gagal memuat detail supplier.' });
    }
  });

  router.post('/suppliers', requireAuth, requireRole(['admin']), async (req: AuthRequest, res: Response) => {
    const name = String(req.body?.name ?? '').trim();
    const company_name = String(req.body?.company_name ?? '').trim();
    const phone = String(req.body?.phone ?? '').trim();
    const address = String(req.body?.address ?? '').trim();
    const email = String(req.body?.email ?? '').trim();

    if (!name || !company_name || !phone || !address) {
      res.status(400).json({ error: 'Nama kontak, nama perusahaan, nomor telepon, dan alamat wajib diisi.' });
      return;
    }

    try {
      const db = await ensureDbReady();
      const result = await db.execute(
        'INSERT INTO suppliers (name, company_name, phone, address, email) VALUES (?, ?, ?, ?, ?)',
        [name, company_name, phone, address, email || null]
      );
      await logActivity(req.user, 'CREATE_SUPPLIER', 'supplier', result.insertId, `Menambahkan supplier "${company_name}".`);
      res.status(201).json({ id: result.insertId });
    } catch (err) {
      console.error('Create supplier error:', err);
      res.status(500).json({ error: 'Gagal menyimpan data supplier.' });
    }
  });

  router.put('/suppliers/:id', requireAuth, requireRole(['admin']), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    const name = String(req.body?.name ?? '').trim();
    const company_name = String(req.body?.company_name ?? '').trim();
    const phone = String(req.body?.phone ?? '').trim();
    const address = String(req.body?.address ?? '').trim();
    const email = String(req.body?.email ?? '').trim();

    if (!id || !name || !company_name || !phone || !address) {
      res.status(400).json({ error: 'Data supplier wajib dilengkapi.' });
      return;
    }

    try {
      const db = await ensureDbReady();
      const existing = await db.queryOne('SELECT id FROM suppliers WHERE id = ?', [id]);
      if (!existing) {
        res.status(404).json({ error: 'Supplier tidak ditemukan.' });
        return;
      }

      await db.execute(
        'UPDATE suppliers SET name = ?, company_name = ?, phone = ?, address = ?, email = ? WHERE id = ?',
        [name, company_name, phone, address, email || null, id]
      );
      await logActivity(req.user, 'UPDATE_SUPPLIER', 'supplier', id, `Memperbarui data supplier "${company_name}".`);
      res.json({ ok: true });
    } catch (err) {
      console.error('Update supplier error:', err);
      res.status(500).json({ error: 'Gagal memperbarui supplier.' });
    }
  });

  router.delete('/suppliers/:id', requireAuth, requireRole(['admin']), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID supplier tidak valid.' });
      return;
    }

    try {
      const db = await ensureDbReady();
      const sup = await db.queryOne<{ company_name: string }>('SELECT company_name FROM suppliers WHERE id = ?', [id]);
      if (!sup) {
        res.status(404).json({ error: 'Supplier tidak ditemukan.' });
        return;
      }

      await db.execute('DELETE FROM suppliers WHERE id = ?', [id]);
      await logActivity(req.user, 'DELETE_SUPPLIER', 'supplier', id, `Menghapus supplier "${sup.company_name}".`);
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete supplier error:', err);
      res.status(500).json({ error: 'Gagal menghapus supplier.' });
    }
  });

  // =========================================================
  // 7. PRODUCTS CRUD
  // =========================================================
  router.get('/products', requireAuth, async (req: AuthRequest, res: Response) => {
    const search = String(req.query.search ?? '').trim();
    const categoryId = Number(req.query.categoryId || 0);

    try {
      const db = await ensureDbReady();
      let sql = `
        SELECT p.*, c.name as category_name,
               COALESCE(SUM(b.quantity), 0) as total_stock,
               COUNT(b.id) as batch_count
        FROM products p
        LEFT JOIN categories c ON c.id = p.category_id
        LEFT JOIN product_batches b ON b.product_id = p.id
      `;
      const conditions: string[] = [];
      const params: unknown[] = [];

      if (search) {
        conditions.push('(LOWER(p.name) LIKE LOWER(?) OR LOWER(p.code) LIKE LOWER(?) OR LOWER(p.brand) LIKE LOWER(?))');
        const like = `%${search}%`;
        params.push(like, like, like);
      }
      if (categoryId > 0) {
        conditions.push('p.category_id = ?');
        params.push(categoryId);
      }

      if (conditions.length > 0) {
        sql += ` WHERE ${conditions.join(' AND ')}`;
      }
      sql += ` GROUP BY p.id, p.code, p.name, p.category_id, p.brand, p.dosage_form, p.unit, p.purchase_price, p.selling_price, p.min_stock, p.description, p.image_url, p.created_at, p.updated_at, c.name ORDER BY p.name ASC`;

      const products = await db.query(sql, params);
      res.json({ products });
    } catch (err) {
      console.error('Get products error:', err);
      res.status(500).json({ error: 'Gagal memuat daftar produk.' });
    }
  });

  router.get('/products/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID produk tidak valid.' });
      return;
    }

    try {
      const db = await ensureDbReady();
      const product = await db.queryOne(
        `SELECT p.*, c.name as category_name, COALESCE(SUM(b.quantity), 0) as total_stock
         FROM products p
         LEFT JOIN categories c ON c.id = p.category_id
         LEFT JOIN product_batches b ON b.product_id = p.id
         WHERE p.id = ?
         GROUP BY p.id, c.name`,
        [id]
      );

      if (!product) {
        res.status(404).json({ error: 'Data produk tidak ditemukan.' });
        return;
      }

      const batchesRaw = await db.query<{
        id: number;
        batch_number: string;
        received_date: string;
        expiry_date: string;
        quantity: number;
        supplier_id: number | null;
        supplier_company: string | null;
      }>(
        `SELECT b.*, s.company_name as supplier_company
         FROM product_batches b
         LEFT JOIN suppliers s ON s.id = b.supplier_id
         WHERE b.product_id = ?
         ORDER BY b.expiry_date ASC`,
        [id]
      );

      const batches = batchesRaw.map((b) => {
        const { daysRemaining, status } = classifyExpiry(b.expiry_date);
        return { ...b, days_remaining: daysRemaining, expiry_status: status };
      });

      res.json({ product, batches });
    } catch (err) {
      console.error('Get product detail error:', err);
      res.status(500).json({ error: 'Gagal memuat detail produk.' });
    }
  });

  router.post('/products', requireAuth, async (req: AuthRequest, res: Response) => {
    const code = String(req.body?.code ?? '').trim().toUpperCase();
    const name = String(req.body?.name ?? '').trim();
    const category_id = Number(req.body?.category_id);
    const brand = String(req.body?.brand ?? '').trim();
    const dosage_form = String(req.body?.dosage_form ?? '').trim();
    const unit = String(req.body?.unit ?? '').trim();
    const purchase_price = Number(req.body?.purchase_price ?? 0);
    const selling_price = Number(req.body?.selling_price ?? 0);
    const min_stock = Number(req.body?.min_stock ?? 10);
    const description = String(req.body?.description ?? '').trim();
    const image_url = String(req.body?.image_url ?? '').trim() || null;

    if (!code || !name || !category_id || !brand || !dosage_form || !unit) {
      res.status(400).json({ error: 'Kode, nama, kategori, merek, bentuk sediaan, dan satuan produk wajib diisi.' });
      return;
    }
    if (purchase_price < 0 || selling_price < 0 || min_stock < 0) {
      res.status(400).json({ error: 'Harga dan batas stok minimum tidak boleh bernilai negatif.' });
      return;
    }

    try {
      const db = await ensureDbReady();
      const dup = await db.queryOne('SELECT id FROM products WHERE LOWER(code) = LOWER(?)', [code]);
      if (dup) {
        res.status(409).json({ error: `Kode produk "${code}" sudah terdaftar.` });
        return;
      }

      const cat = await db.queryOne('SELECT id FROM categories WHERE id = ?', [category_id]);
      if (!cat) {
        res.status(400).json({ error: 'Kategori yang dipilih tidak valid.' });
        return;
      }

      const result = await db.execute(
        `INSERT INTO products (code, name, category_id, brand, dosage_form, unit, purchase_price, selling_price, min_stock, description, image_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [code, name, category_id, brand, dosage_form, unit, purchase_price, selling_price, min_stock, description || null, image_url]
      );

      await logActivity(req.user, 'CREATE_PRODUCT', 'product', result.insertId, `Menambahkan produk "${code} - ${name}".`);
      res.status(201).json({ id: result.insertId });
    } catch (err) {
      console.error('Create product error:', err);
      res.status(500).json({ error: 'Gagal menyimpan produk baru.' });
    }
  });

  router.put('/products/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    const code = String(req.body?.code ?? '').trim().toUpperCase();
    const name = String(req.body?.name ?? '').trim();
    const category_id = Number(req.body?.category_id);
    const brand = String(req.body?.brand ?? '').trim();
    const dosage_form = String(req.body?.dosage_form ?? '').trim();
    const unit = String(req.body?.unit ?? '').trim();
    const purchase_price = Number(req.body?.purchase_price ?? 0);
    const selling_price = Number(req.body?.selling_price ?? 0);
    const min_stock = Number(req.body?.min_stock ?? 10);
    const description = String(req.body?.description ?? '').trim();
    const image_url = String(req.body?.image_url ?? '').trim() || null;

    if (!id || !code || !name || !category_id || !brand || !dosage_form || !unit) {
      res.status(400).json({ error: 'Seluruh field wajib produk harus dilengkapi.' });
      return;
    }

    try {
      const db = await ensureDbReady();
      const existing = await db.queryOne('SELECT id FROM products WHERE id = ?', [id]);
      if (!existing) {
        res.status(404).json({ error: 'Data produk tidak ditemukan.' });
        return;
      }

      const dup = await db.queryOne('SELECT id FROM products WHERE LOWER(code) = LOWER(?) AND id != ?', [code, id]);
      if (dup) {
        res.status(409).json({ error: `Kode produk "${code}" sudah digunakan produk lain.` });
        return;
      }

      await db.execute(
        `UPDATE products SET code = ?, name = ?, category_id = ?, brand = ?, dosage_form = ?, unit = ?,
         purchase_price = ?, selling_price = ?, min_stock = ?, description = ?, image_url = ? WHERE id = ?`,
        [code, name, category_id, brand, dosage_form, unit, purchase_price, selling_price, min_stock, description || null, image_url, id]
      );

      await logActivity(req.user, 'UPDATE_PRODUCT', 'product', id, `Memperbarui produk "${code} - ${name}".`);
      res.json({ ok: true });
    } catch (err) {
      console.error('Update product error:', err);
      res.status(500).json({ error: 'Gagal memperbarui produk.' });
    }
  });

  router.delete('/products/:id', requireAuth, requireRole(['admin']), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID produk tidak valid.' });
      return;
    }

    try {
      const db = await ensureDbReady();
      const prod = await db.queryOne<{ code: string; name: string }>('SELECT code, name FROM products WHERE id = ?', [id]);
      if (!prod) {
        res.status(404).json({ error: 'Data produk tidak ditemukan.' });
        return;
      }

      await db.execute('DELETE FROM products WHERE id = ?', [id]);
      await logActivity(req.user, 'DELETE_PRODUCT', 'product', id, `Menghapus produk "${prod.code} - ${prod.name}".`);
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete product error:', err);
      res.status(500).json({ error: 'Gagal menghapus produk.' });
    }
  });

  // =========================================================
  // 8. BATCH & KEDALUWARSA
  // =========================================================
  router.get('/batches', requireAuth, async (req: AuthRequest, res: Response) => {
    const search = String(req.query.search ?? '').trim().toLowerCase();
    const statusFilter = String(req.query.status ?? '').trim().toLowerCase();
    const productId = Number(req.query.productId || 0);

    try {
      const db = await ensureDbReady();
      let sql = `
        SELECT b.*, p.code as product_code, p.name as product_name, p.unit as product_unit, p.image_url as product_image_url,
               s.name as supplier_name, s.company_name as supplier_company
        FROM product_batches b
        INNER JOIN products p ON p.id = b.product_id
        LEFT JOIN suppliers s ON s.id = b.supplier_id
      `;
      const params: unknown[] = [];
      if (productId > 0) {
        sql += ' WHERE b.product_id = ?';
        params.push(productId);
      }
      sql += ' ORDER BY b.expiry_date ASC, b.id DESC';

      const rows = await db.query<{
        id: number;
        product_id: number;
        product_code: string;
        product_name: string;
        product_unit: string;
        product_image_url: string | null;
        supplier_id: number | null;
        supplier_name: string | null;
        supplier_company: string | null;
        batch_number: string;
        received_date: string;
        expiry_date: string;
        quantity: number;
        created_at: string;
      }>(sql, params);

      const enriched = rows
        .map((r) => {
          const { daysRemaining, status } = classifyExpiry(r.expiry_date);
          return {
            ...r,
            days_remaining: daysRemaining,
            expiry_status: status,
          };
        })
        .filter((r) => {
          if (search) {
            const matchText =
              r.product_name.toLowerCase().includes(search) ||
              r.product_code.toLowerCase().includes(search) ||
              r.batch_number.toLowerCase().includes(search);
            if (!matchText) return false;
          }
          if (statusFilter && statusFilter !== 'all') {
            if (r.expiry_status !== statusFilter) return false;
          }
          return true;
        });

      res.json({ batches: enriched });
    } catch (err) {
      console.error('Get batches error:', err);
      res.status(500).json({ error: 'Gagal memuat data batch dan kedaluwarsa.' });
    }
  });

  router.post('/batches', requireAuth, async (req: AuthRequest, res: Response) => {
    const product_id = Number(req.body?.product_id);
    const supplier_id = req.body?.supplier_id ? Number(req.body.supplier_id) : null;
    const batch_number = String(req.body?.batch_number ?? '').trim().toUpperCase();
    const received_date = formatDateInput(req.body?.received_date);
    const expiry_date = formatDateInput(req.body?.expiry_date);
    const quantity = Number(req.body?.quantity ?? 0);

    if (!product_id || !batch_number || !received_date || !expiry_date) {
      res.status(400).json({ error: 'Produk, nomor batch, tanggal masuk, dan tanggal kedaluwarsa wajib diisi.' });
      return;
    }
    if (!Number.isInteger(quantity) || quantity < 0) {
      res.status(400).json({ error: 'Jumlah stok batch harus bilangan bulat dan tidak boleh negatif.' });
      return;
    }

    try {
      const db = await ensureDbReady();
      const prod = await db.queryOne<{ name: string }>('SELECT name FROM products WHERE id = ?', [product_id]);
      if (!prod) {
        res.status(404).json({ error: 'Produk tidak ditemukan.' });
        return;
      }

      const dup = await db.queryOne(
        'SELECT id FROM product_batches WHERE product_id = ? AND LOWER(batch_number) = LOWER(?)',
        [product_id, batch_number]
      );
      if (dup) {
        res.status(409).json({ error: `Nomor batch "${batch_number}" sudah ada untuk produk ini.` });
        return;
      }

      const insertedId = await db.transaction(async (tx) => {
        const resBatch = await tx.execute(
          `INSERT INTO product_batches (product_id, supplier_id, batch_number, received_date, expiry_date, quantity)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [product_id, supplier_id, batch_number, received_date, expiry_date, quantity]
        );
        if (quantity > 0) {
          await tx.execute(
            `INSERT INTO stock_transactions (product_id, batch_id, supplier_id, user_id, type, quantity, transaction_date, notes)
             VALUES (?, ?, ?, ?, 'IN', ?, ?, ?)`,
            [
              product_id,
              resBatch.insertId,
              supplier_id,
              req.user!.id,
              quantity,
              `${received_date} 09:00:00`,
              `Stok awal batch baru ${batch_number}`,
            ]
          );
        }
        return resBatch.insertId;
      });

      await logActivity(
        req.user,
        'CREATE_BATCH',
        'batch',
        insertedId,
        `Menambahkan batch "${batch_number}" untuk produk "${prod.name}" (stok: ${quantity}).`
      );
      res.status(201).json({ id: insertedId });
    } catch (err) {
      console.error('Create batch error:', err);
      res.status(500).json({ error: 'Gagal menyimpan batch baru.' });
    }
  });

  router.put('/batches/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    const supplier_id = req.body?.supplier_id ? Number(req.body.supplier_id) : null;
    const batch_number = String(req.body?.batch_number ?? '').trim().toUpperCase();
    const received_date = formatDateInput(req.body?.received_date);
    const expiry_date = formatDateInput(req.body?.expiry_date);

    if (!id || !batch_number || !received_date || !expiry_date) {
      res.status(400).json({ error: 'Nomor batch, tanggal masuk, dan tanggal kedaluwarsa wajib diisi.' });
      return;
    }

    try {
      const db = await ensureDbReady();
      const existing = await db.queryOne<{ product_id: number }>('SELECT product_id FROM product_batches WHERE id = ?', [id]);
      if (!existing) {
        res.status(404).json({ error: 'Data batch tidak ditemukan.' });
        return;
      }

      await db.execute(
        'UPDATE product_batches SET supplier_id = ?, batch_number = ?, received_date = ?, expiry_date = ? WHERE id = ?',
        [supplier_id, batch_number, received_date, expiry_date, id]
      );
      await logActivity(req.user, 'UPDATE_BATCH', 'batch', id, `Memperbarui informasi batch "${batch_number}".`);
      res.json({ ok: true });
    } catch (err) {
      console.error('Update batch error:', err);
      res.status(500).json({ error: 'Gagal memperbarui data batch.' });
    }
  });

  router.delete('/batches/:id', requireAuth, requireRole(['admin']), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID batch tidak valid.' });
      return;
    }

    try {
      const db = await ensureDbReady();
      const batch = await db.queryOne<{ batch_number: string }>('SELECT batch_number FROM product_batches WHERE id = ?', [id]);
      if (!batch) {
        res.status(404).json({ error: 'Batch tidak ditemukan.' });
        return;
      }
      await db.execute('DELETE FROM product_batches WHERE id = ?', [id]);
      await logActivity(req.user, 'DELETE_BATCH', 'batch', id, `Menghapus batch "${batch.batch_number}".`);
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete batch error:', err);
      res.status(500).json({ error: 'Gagal menghapus batch.' });
    }
  });

  // =========================================================
  // 9. TRANSAKSI STOK MASUK & KELUAR (DB TRANSACTIONS)
  // =========================================================
  router.get('/transactions', requireAuth, async (req: AuthRequest, res: Response) => {
    const type = String(req.query.type ?? '').toUpperCase();
    const limit = Math.min(200, Math.max(10, Number(req.query.limit || 100)));

    try {
      const db = await ensureDbReady();
      let sql = `
        SELECT t.*, p.code as product_code, p.name as product_name, p.unit as product_unit, p.image_url as product_image_url,
               b.batch_number, b.expiry_date, s.company_name as supplier_company,
               u.username, u.full_name as user_full_name
        FROM stock_transactions t
        INNER JOIN products p ON p.id = t.product_id
        INNER JOIN product_batches b ON b.id = t.batch_id
        LEFT JOIN suppliers s ON s.id = t.supplier_id
        INNER JOIN users u ON u.id = t.user_id
      `;
      const params: unknown[] = [];
      if (type === 'IN' || type === 'OUT') {
        sql += ' WHERE t.type = ?';
        params.push(type);
      }
      sql += ` ORDER BY t.transaction_date DESC, t.id DESC LIMIT ${limit}`;

      const transactions = await db.query(sql, params);
      res.json({ transactions });
    } catch (err) {
      console.error('Get transactions error:', err);
      res.status(500).json({ error: 'Gagal memuat riwayat transaksi stok.' });
    }
  });

  router.post('/transactions/in', requireAuth, async (req: AuthRequest, res: Response) => {
    const product_id = Number(req.body?.product_id);
    const batch_id = Number(req.body?.batch_id);
    const supplier_id = req.body?.supplier_id ? Number(req.body.supplier_id) : null;
    const quantity = Number(req.body?.quantity);
    const transaction_date = String(req.body?.transaction_date || new Date().toISOString().slice(0, 19).replace('T', ' '));
    const notes = String(req.body?.notes ?? '').trim();

    if (!product_id || !batch_id || !Number.isInteger(quantity) || quantity <= 0) {
      res.status(400).json({ error: 'Produk, batch, dan jumlah barang (minimal 1) wajib diisi.' });
      return;
    }

    try {
      const db = await ensureDbReady();
      const result = await db.transaction(async (tx) => {
        const batch = await tx.queryOne<{ id: number; product_id: number; batch_number: string; quantity: number }>(
          'SELECT id, product_id, batch_number, quantity FROM product_batches WHERE id = ? AND product_id = ?',
          [batch_id, product_id]
        );
        if (!batch) {
          throw new Error('BATCH_NOT_FOUND');
        }

        const newQty = Number(batch.quantity) + quantity;
        await tx.execute('UPDATE product_batches SET quantity = ? WHERE id = ?', [newQty, batch_id]);

        const txInsert = await tx.execute(
          `INSERT INTO stock_transactions (product_id, batch_id, supplier_id, user_id, type, quantity, transaction_date, notes)
           VALUES (?, ?, ?, ?, 'IN', ?, ?, ?)`,
          [product_id, batch_id, supplier_id, req.user!.id, quantity, transaction_date.slice(0, 19).replace('T', ' '), notes || null]
        );

        return { id: txInsert.insertId, batchNumber: batch.batch_number, newQty };
      });

      await logActivity(
        req.user,
        'STOCK_IN',
        'transaction',
        result.id,
        `Stok masuk +${quantity} pada batch ${result.batchNumber} (total batch menjadi ${result.newQty}).`
      );
      res.status(201).json(result);
    } catch (err: unknown) {
      if (err instanceof Error && err.message === 'BATCH_NOT_FOUND') {
        res.status(404).json({ error: 'Produk atau batch yang dipilih tidak ditemukan.' });
        return;
      }
      console.error('Stock IN error:', err);
      res.status(500).json({ error: 'Gagal mencatat transaksi stok masuk.' });
    }
  });

  router.post('/transactions/out', requireAuth, async (req: AuthRequest, res: Response) => {
    const product_id = Number(req.body?.product_id);
    const batch_id = Number(req.body?.batch_id);
    const quantity = Number(req.body?.quantity);
    const transaction_date = String(req.body?.transaction_date || new Date().toISOString().slice(0, 19).replace('T', ' '));
    const notes = String(req.body?.notes ?? '').trim();

    if (!product_id || !batch_id || !Number.isInteger(quantity) || quantity <= 0) {
      res.status(400).json({ error: 'Produk, batch, dan jumlah barang keluar (minimal 1) wajib diisi.' });
      return;
    }

    try {
      const db = await ensureDbReady();
      const result = await db.transaction(async (tx) => {
        const batch = await tx.queryOne<{ id: number; product_id: number; batch_number: string; quantity: number }>(
          'SELECT id, product_id, batch_number, quantity FROM product_batches WHERE id = ? AND product_id = ?',
          [batch_id, product_id]
        );
        if (!batch) {
          throw new Error('BATCH_NOT_FOUND');
        }
        const currentQty = Number(batch.quantity);
        if (quantity > currentQty) {
          throw new Error(`INSUFFICIENT_STOCK:${currentQty}`);
        }

        const newQty = currentQty - quantity;
        await tx.execute('UPDATE product_batches SET quantity = ? WHERE id = ?', [newQty, batch_id]);

        const txInsert = await tx.execute(
          `INSERT INTO stock_transactions (product_id, batch_id, supplier_id, user_id, type, quantity, transaction_date, notes)
           VALUES (?, ?, NULL, ?, 'OUT', ?, ?, ?)`,
          [product_id, batch_id, req.user!.id, quantity, transaction_date.slice(0, 19).replace('T', ' '), notes || null]
        );

        return { id: txInsert.insertId, batchNumber: batch.batch_number, newQty };
      });

      await logActivity(
        req.user,
        'STOCK_OUT',
        'transaction',
        result.id,
        `Stok keluar -${quantity} pada batch ${result.batchNumber} (sisa batch: ${result.newQty}).`
      );
      res.status(201).json(result);
    } catch (err: unknown) {
      if (err instanceof Error) {
        if (err.message === 'BATCH_NOT_FOUND') {
          res.status(404).json({ error: 'Produk atau batch yang dipilih tidak ditemukan.' });
          return;
        }
        if (err.message.startsWith('INSUFFICIENT_STOCK:')) {
          const avail = err.message.split(':')[1];
          res.status(400).json({
            error: `Stok batch tidak mencukupi. Stok tersedia pada batch ini hanya ${avail} unit.`,
          });
          return;
        }
      }
      console.error('Stock OUT error:', err);
      res.status(500).json({ error: 'Gagal mencatat transaksi stok keluar.' });
    }
  });

  // =========================================================
  // 10. AI ASSISTANT (SHARP + GEMINI API + MYSQL HISTORY)
  // =========================================================
  router.post(
    '/ai/generate',
    requireAuth,
    aiRateLimiter,
    handleMulterUpload('image'),
    async (req: AuthRequest, res: Response) => {
      const productName = String(req.body?.productName ?? '').trim();
      const categoryName = String(req.body?.categoryName ?? '').trim();
      const brand = String(req.body?.brand ?? '').trim();
      const officialInfo = String(req.body?.officialInfo ?? '').trim();

      if (!productName || !categoryName || !brand || !officialInfo) {
        res.status(400).json({
          error: 'Nama produk, kategori, merek/produsen, dan informasi resmi produk wajib diisi.',
        });
        return;
      }

      let imageUrl: string | null = null;
      let originalSizeBytes: number | null = null;
      let optimizedSizeBytes: number | null = null;
      let imageBase64: string | undefined;
      let imageMimeType: string | undefined;

      try {
        if (req.file) {
          const processed = await processAndStoreImage(req.file.buffer, req.file.mimetype, 1024);
          imageUrl = processed.imageUrl;
          originalSizeBytes = processed.originalSizeBytes;
          optimizedSizeBytes = processed.optimizedSizeBytes;
          imageBase64 = processed.webpBuffer.toString('base64');
          imageMimeType = 'image/webp';
        }

        const aiResult = await generateCatalogContent({
          productName,
          categoryName,
          brand,
          officialInfo,
          imageBase64,
          imageMimeType,
        });

        const db = await ensureDbReady();
        const insertRes = await db.execute(
          `INSERT INTO ai_generations (user_id, product_name, category_name, brand, official_info, image_url, original_size_bytes, optimized_size_bytes, result_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            req.user!.id,
            productName,
            categoryName,
            brand,
            officialInfo,
            imageUrl,
            originalSizeBytes,
            optimizedSizeBytes,
            JSON.stringify(aiResult),
          ]
        );

        await logActivity(
          req.user,
          'AI_GENERATE_CATALOG',
          'ai_generation',
          insertRes.insertId,
          `Membuat deskripsi katalog AI untuk "${productName}".`
        );

        res.status(201).json({
          id: insertRes.insertId,
          imageUrl,
          originalSizeBytes,
          optimizedSizeBytes,
          result: aiResult,
        });
      } catch (err) {
        if (err instanceof ImageValidationError) {
          res.status(400).json({ error: err.message });
          return;
        }
        if (err instanceof GeminiConfigError) {
          res.status(err.status).json({ error: err.message });
          return;
        }
        if (err instanceof GeminiApiError) {
          res.status(err.status).json({ error: err.message });
          return;
        }
        if (err instanceof GeminiEmptyError) {
          res.status(502).json({ error: err.message });
          return;
        }
        console.error('AI generate error:', err);
        res.status(503).json({
          error: 'Layanan Gemini AI sedang tidak tersedia atau terjadi gangguan jaringan. Silakan coba lagi.',
        });
      }
    }
  );

  router.get('/ai/history', requireAuth, async (_req: AuthRequest, res: Response) => {
    try {
      const db = await ensureDbReady();
      const rows = await db.query<{
        id: number;
        user_id: number;
        username: string;
        product_name: string;
        category_name: string;
        brand: string;
        official_info: string;
        image_url: string | null;
        original_size_bytes: number | null;
        optimized_size_bytes: number | null;
        result_json: string;
        created_at: string;
      }>(`
        SELECT a.*, u.username
        FROM ai_generations a
        INNER JOIN users u ON u.id = a.user_id
        ORDER BY a.created_at DESC, a.id DESC
        LIMIT 50
      `);

      const history = rows.map((r) => {
        let parsed = null;
        try {
          parsed = JSON.parse(r.result_json);
        } catch {
          parsed = null;
        }
        return {
          id: r.id,
          user_id: r.user_id,
          username: r.username,
          product_name: r.product_name,
          category_name: r.category_name,
          brand: r.brand,
          official_info: r.official_info,
          image_url: r.image_url,
          original_size_bytes: r.original_size_bytes,
          optimized_size_bytes: r.optimized_size_bytes,
          result: parsed,
          created_at: r.created_at,
        };
      });

      res.json({ history });
    } catch (err) {
      console.error('AI history error:', err);
      res.status(500).json({ error: 'Gagal memuat riwayat AI Assistant.' });
    }
  });

  // =========================================================
  // 11. REPORTS & ACTIVITY LOGS
  // =========================================================
  router.get('/reports', requireAuth, async (req: AuthRequest, res: Response) => {
    const tab = String(req.query.tab ?? 'in');
    const search = String(req.query.search ?? '').trim().toLowerCase();
    const startDate = formatDateInput(req.query.startDate);
    const endDate = formatDateInput(req.query.endDate);

    try {
      const db = await ensureDbReady();

      if (tab === 'in' || tab === 'out') {
        const txType = tab === 'in' ? 'IN' : 'OUT';
        const rows = await db.query<{
          id: number;
          type: string;
          quantity: number;
          transaction_date: string;
          notes: string | null;
          product_code: string;
          product_name: string;
          product_unit: string;
          product_image_url: string | null;
          batch_number: string;
          supplier_company: string | null;
          username: string;
        }>(
          `SELECT t.id, t.type, t.quantity, t.transaction_date, t.notes,
                  p.code as product_code, p.name as product_name, p.unit as product_unit, p.image_url as product_image_url,
                  b.batch_number, s.company_name as supplier_company, u.username
           FROM stock_transactions t
           INNER JOIN products p ON p.id = t.product_id
           INNER JOIN product_batches b ON b.id = t.batch_id
           LEFT JOIN suppliers s ON s.id = t.supplier_id
           INNER JOIN users u ON u.id = t.user_id
           WHERE t.type = ?
           ORDER BY t.transaction_date DESC, t.id DESC`,
          [txType]
        );

        const filtered = rows.filter((r) => {
          const d = String(r.transaction_date).slice(0, 10);
          if (startDate && d < startDate) return false;
          if (endDate && d > endDate) return false;
          if (search) {
            return (
              r.product_name.toLowerCase().includes(search) ||
              r.product_code.toLowerCase().includes(search) ||
              r.batch_number.toLowerCase().includes(search) ||
              (r.notes || '').toLowerCase().includes(search)
            );
          }
          return true;
        });

        res.json({ rows: filtered });
        return;
      }

      if (tab === 'expired' || tab === 'expiring') {
        const targetStatus = tab === 'expired' ? 'kedaluwarsa' : 'mendekati';
        const rows = await db.query<{
          id: number;
          batch_number: string;
          received_date: string;
          expiry_date: string;
          quantity: number;
          product_code: string;
          product_name: string;
          product_unit: string;
          product_image_url: string | null;
          supplier_company: string | null;
        }>(
          `SELECT b.id, b.batch_number, b.received_date, b.expiry_date, b.quantity,
                  p.code as product_code, p.name as product_name, p.unit as product_unit, p.image_url as product_image_url,
                  s.company_name as supplier_company
           FROM product_batches b
           INNER JOIN products p ON p.id = b.product_id
           LEFT JOIN suppliers s ON s.id = b.supplier_id
           ORDER BY b.expiry_date ASC`
        );

        const filtered = rows
          .map((r) => {
            const { daysRemaining, status } = classifyExpiry(r.expiry_date);
            return { ...r, days_remaining: daysRemaining, expiry_status: status };
          })
          .filter((r) => {
            if (r.expiry_status !== targetStatus) return false;
            const d = String(r.expiry_date).slice(0, 10);
            if (startDate && d < startDate) return false;
            if (endDate && d > endDate) return false;
            if (search) {
              return (
                r.product_name.toLowerCase().includes(search) ||
                r.product_code.toLowerCase().includes(search) ||
                r.batch_number.toLowerCase().includes(search)
              );
            }
            return true;
          });

        res.json({ rows: filtered });
        return;
      }

      if (tab === 'activities') {
        const rows = await db.query<{
          id: number;
          username: string;
          action: string;
          entity_type: string;
          details: string;
          created_at: string;
        }>('SELECT id, username, action, entity_type, details, created_at FROM activity_logs ORDER BY created_at DESC, id DESC LIMIT 200');

        const filtered = rows.filter((r) => {
          const d = String(r.created_at).slice(0, 10);
          if (startDate && d < startDate) return false;
          if (endDate && d > endDate) return false;
          if (search) {
            return (
              r.username.toLowerCase().includes(search) ||
              r.action.toLowerCase().includes(search) ||
              r.details.toLowerCase().includes(search)
            );
          }
          return true;
        });

        res.json({ rows: filtered });
        return;
      }

      if (tab === 'ai') {
        const rows = await db.query<{
          id: number;
          product_name: string;
          category_name: string;
          brand: string;
          image_url: string | null;
          original_size_bytes: number | null;
          optimized_size_bytes: number | null;
          result_json: string;
          created_at: string;
          username: string;
        }>(
          `SELECT a.id, a.product_name, a.category_name, a.brand, a.image_url, a.original_size_bytes, a.optimized_size_bytes,
                  a.result_json, a.created_at, u.username
           FROM ai_generations a
           INNER JOIN users u ON u.id = a.user_id
           ORDER BY a.created_at DESC, a.id DESC`
        );

        const filtered = rows
          .filter((r) => {
            const d = String(r.created_at).slice(0, 10);
            if (startDate && d < startDate) return false;
            if (endDate && d > endDate) return false;
            if (search) {
              return (
                r.product_name.toLowerCase().includes(search) ||
                r.brand.toLowerCase().includes(search) ||
                r.category_name.toLowerCase().includes(search)
              );
            }
            return true;
          })
          .map((r) => {
            let catalogTitle = r.product_name;
            try {
              const parsed = JSON.parse(r.result_json);
              if (parsed?.catalogTitle) catalogTitle = parsed.catalogTitle;
            } catch {
              // ignore
            }
            return { ...r, catalog_title: catalogTitle };
          });

        res.json({ rows: filtered });
        return;
      }

      res.status(400).json({ error: 'Jenis laporan tidak dikenali.' });
    } catch (err) {
      console.error('Reports error:', err);
      res.status(500).json({ error: 'Gagal memuat data laporan.' });
    }
  });

  // =========================================================
  // 12. USERS MANAGEMENT (ADMIN ONLY)
  // =========================================================
  router.get('/users', requireAuth, requireRole(['admin']), async (_req: AuthRequest, res: Response) => {
    try {
      const db = await ensureDbReady();
      const users = await db.query(
        'SELECT id, username, full_name, role, email, is_active, created_at FROM users ORDER BY id ASC'
      );
      res.json({ users });
    } catch (err) {
      console.error('Get users error:', err);
      res.status(500).json({ error: 'Gagal memuat daftar pengguna.' });
    }
  });

  router.post('/users', requireAuth, requireRole(['admin']), async (req: AuthRequest, res: Response) => {
    const username = String(req.body?.username ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const full_name = String(req.body?.full_name ?? '').trim();
    const role = req.body?.role === 'admin' ? 'admin' : 'petugas';
    const email = String(req.body?.email ?? '').trim() || null;

    if (!username || !password || !full_name) {
      res.status(400).json({ error: 'Username, password, dan nama lengkap wajib diisi.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password minimal 6 karakter.' });
      return;
    }

    try {
      const db = await ensureDbReady();
      const dup = await db.queryOne('SELECT id FROM users WHERE LOWER(username) = LOWER(?)', [username]);
      if (dup) {
        res.status(409).json({ error: `Username "${username}" sudah digunakan.` });
        return;
      }

      const hash = await bcrypt.hash(password, 10);
      const result = await db.execute(
        'INSERT INTO users (username, password_hash, full_name, role, email, is_active) VALUES (?, ?, ?, ?, ?, 1)',
        [username, hash, full_name, role, email]
      );
      await logActivity(req.user, 'CREATE_USER', 'user', result.insertId, `Membuat akun pengguna "${username}" (${role}).`);
      res.status(201).json({ id: result.insertId });
    } catch (err) {
      console.error('Create user error:', err);
      res.status(500).json({ error: 'Gagal membuat akun pengguna baru.' });
    }
  });

  router.patch('/users/:id/toggle', requireAuth, requireRole(['admin']), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'ID pengguna tidak valid.' });
      return;
    }
    if (id === req.user!.id) {
      res.status(400).json({ error: 'Anda tidak dapat menonaktifkan akun Anda sendiri.' });
      return;
    }

    try {
      const db = await ensureDbReady();
      const target = await db.queryOne<{ username: string; is_active: number }>(
        'SELECT username, is_active FROM users WHERE id = ?',
        [id]
      );
      if (!target) {
        res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
        return;
      }

      const nextStatus = target.is_active ? 0 : 1;
      await db.execute('UPDATE users SET is_active = ? WHERE id = ?', [nextStatus, id]);
      await logActivity(
        req.user,
        nextStatus ? 'ACTIVATE_USER' : 'DEACTIVATE_USER',
        'user',
        id,
        `${nextStatus ? 'Mengaktifkan' : 'Menonaktifkan'} akun "${target.username}".`
      );
      res.json({ is_active: nextStatus });
    } catch (err) {
      console.error('Toggle user error:', err);
      res.status(500).json({ error: 'Gagal mengubah status pengguna.' });
    }
  });

  return router;
}
