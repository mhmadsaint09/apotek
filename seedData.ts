import bcrypt from 'bcryptjs';

function offsetDate(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

function offsetDateTime(daysOffset: number, hoursOffset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  d.setHours(d.getHours() + hoursOffset);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

export interface DbExecutor {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  execute(sql: string, params?: unknown[]): Promise<{ insertId: number; affectedRows: number }>;
}

export async function seedDatabaseIfEmpty(db: DbExecutor): Promise<void> {
  const existing = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM users');
  if (existing && Number(existing.cnt) > 0) {
    return;
  }

  const adminPass = process.env.SEED_ADMIN_PASSWORD || 'adminapotek123';
  const staffPass = process.env.SEED_STAFF_PASSWORD || 'petugasapotek123';
  const adminHash = await bcrypt.hash(adminPass, 10);
  const staffHash = await bcrypt.hash(staffPass, 10);

  await db.execute(
    `INSERT INTO users (username, password_hash, full_name, role, email, is_active) VALUES (?, ?, ?, ?, ?, ?)`,
    ['admin', adminHash, 'dr. Nadia Kusuma, S.Farm., Apt.', 'admin', 'nadia.kusuma@apotekcloud.id', 1]
  );
  await db.execute(
    `INSERT INTO users (username, password_hash, full_name, role, email, is_active) VALUES (?, ?, ?, ?, ?, ?)`,
    ['petugas', staffHash, 'Rizky Pratama, A.Md.Farm', 'petugas', 'rizky.pratama@apotekcloud.id', 1]
  );

  const categories = [
    ['Obat Tablet', 'Sediaan padat oral berbentuk tablet, kaplet, dan tablet salut selaput.'],
    ['Obat Kapsul', 'Sediaan padat dalam cangkang kapsul keras maupun lunak.'],
    ['Obat Sirup', 'Sediaan cair oral berupa larutan, suspensi, dan eliksir.'],
    ['Obat Luar', 'Sediaan topikal seperti salep, krim, gel, dan cairan antiseptik.'],
    ['Vitamin & Suplemen', 'Produk suplemen harian, multivitamin, mineral, dan imunitas.'],
    ['Alat Kesehatan', 'Perangkat medis diagnostik, termometer, tensimeter, dan perbekalan kesehatan.'],
  ];

  for (const [name, description] of categories) {
    await db.execute(`INSERT INTO categories (name, description) VALUES (?, ?)`, [name, description]);
  }

  const suppliers = [
    ['Hendra Wijaya', 'PT Kimia Farma Trading & Distribution', '021-42801122', 'Jl. Budi Utomo No. 1, Jakarta Pusat 10710', 'order@kftd-dist.co.id'],
    ['Siti Rahmawati', 'PT Bina San Prima', '022-5201944', 'Jl. Soekarno Hatta No. 418, Bandung 40254', 'layanan@binasanprima.co.id'],
    ['Budi Santoso', 'PT Enseval Putera Megatrading Tbk', '021-46822422', 'Jl. Pulo Lentut No. 10, Pulogadung, Jakarta Timur', 'sales@enseval-dist.co.id'],
    ['Dewi Lestari', 'PT Anugerah Argon Medica', '021-7454222', 'Titan Center Lt. 4, Bintaro Jaya, Tangerang Selatan', 'cs@anugerahargon.co.id'],
    ['Agus Permana', 'PT Tempo Scan Pacific Distribusi', '021-29218888', 'Tempo Scan Tower Lt. 16, Jl. HR Rasuna Said, Jakarta Selatan', 'distribusi@temposcan.co.id'],
  ];

  for (const s of suppliers) {
    await db.execute(
      `INSERT INTO suppliers (name, company_name, phone, address, email) VALUES (?, ?, ?, ?, ?)`,
      s
    );
  }

  const products: Array<[string, string, number, string, string, string, number, number, number, string, string | null]> = [
    ['OBT-001', 'Paracetamol 500 mg', 1, 'Kimia Farma', 'Tablet', 'Strip', 2800, 4500, 40, 'Sediaan tablet analgesik dan antipiretik standar kemasan strip isi 10 tablet.', '/src/assets/images/prod_tablet_analgesic_1796741232155.jpg'],
    ['OBT-002', 'Amoxicillin Trihydrate 500 mg', 1, 'Dexa Medica', 'Kaplet', 'Strip', 5200, 8000, 25, 'Kaplet antibiotik golongan penisilin kemasan strip isi 10 kaplet (obat keras).', '/src/assets/images/prod_tablet_analgesic_1796741232155.jpg'],
    ['OBT-003', 'Antasida DOEN Kunyah', 1, 'Phapros', 'Tablet Kunyah', 'Strip', 2500, 4000, 30, 'Tablet kunyah kombinasi aluminium hidroksida dan magnesium hidroksida.', '/src/assets/images/prod_tablet_analgesic_1796741232155.jpg'],
    ['OBT-004', 'Cetirizine HCl 10 mg', 1, 'Hexpharm Jaya', 'Tablet Salut', 'Strip', 3400, 6000, 25, 'Tablet salut selaput antihistamin generasi kedua kemasan strip 10 tablet.', '/src/assets/images/prod_tablet_analgesic_1796741232155.jpg'],
    ['OBK-005', 'Omeprazole 20 mg', 2, 'Novell Pharma', 'Kapsul Lepas Tunda', 'Strip', 6500, 10500, 20, 'Kapsul lepas tunda kemasan strip isi 10 kapsul.', '/src/assets/images/prod_capsule_pack_1796743258132.jpg'],
    ['OBK-006', 'Loperamide HCl 2 mg', 2, 'Ifars', 'Kapsul', 'Strip', 3100, 5500, 20, 'Kapsul kemasan strip isi 10 kapsul untuk persediaan apotek.', '/src/assets/images/prod_capsule_pack_1796743258132.jpg'],
    ['OBK-007', 'Cefadroxil Monohydrate 500 mg', 2, 'Bernofarm', 'Kapsul', 'Strip', 9500, 14500, 15, 'Kapsul antibiotik sefalosporin generasi pertama kemasan strip 10 kapsul.', '/src/assets/images/prod_capsule_pack_1796743258132.jpg'],
    ['OBS-008', 'Sirup Pereda Batuk Herbal 100 ml', 3, 'Sanbe Farma', 'Sirup', 'Botol', 18500, 26000, 18, 'Sediaan sirup botol kaca 100 ml lengkap dengan gelas takar.', '/src/assets/images/prod_syrup_bottle_1796741231357.jpg'],
    ['OBS-009', 'Paracetamol Sirup Anak 60 ml', 3, 'Tempo Scan', 'Sirup', 'Botol', 12000, 17500, 25, 'Sirup rasa stroberi bebas alkohol dalam botol 60 ml.', '/src/assets/images/prod_pediatric_syrup_1796743257120.jpg'],
    ['OBS-010', 'Ambroxol HCl Sirup 60 ml', 3, 'Erlangga Edi', 'Sirup', 'Botol', 9800, 15000, 20, 'Sediaan sirup mukolitik dalam botol 60 ml.', '/src/assets/images/prod_syrup_bottle_1796741231357.jpg'],
    ['OBS-011', 'Zinc Sulfate Monohydrate Sirup 60 ml', 3, 'Indofarma', 'Sirup', 'Botol', 11200, 16500, 15, 'Sirup mineral zink kemasan botol 60 ml.', '/src/assets/images/prod_pediatric_syrup_1796743257120.jpg'],
    ['OBL-012', 'Povidone Iodine 10% Larutan 60 ml', 4, 'Mahakam Beta Farma', 'Larutan Antiseptik', 'Botol', 14500, 21000, 20, 'Cairan antiseptik topikal untuk perawatan luka luar.', '/src/assets/images/prod_antiseptic_bottle_1796743256194.jpg'],
    ['OBL-013', 'Hidrokortison 2.5% Krim 5 g', 4, 'Kalbe Farma', 'Krim Topikal', 'Tube', 8500, 13000, 20, 'Krim topikal kemasan tube aluminium 5 gram.', '/src/assets/images/prod_cream_tube_1796743257559.jpg'],
    ['OBL-014', 'Ketoconazole 2% Krim 10 g', 4, 'Kimia Farma', 'Krim Topikal', 'Tube', 9200, 14000, 18, 'Krim topikal antijamur kemasan tube 10 gram.', '/src/assets/images/prod_cream_tube_1796743257559.jpg'],
    ['VIT-015', 'Vitamin C 500 mg + Zinc Botol 60', 5, 'Blackmores / Kalbe', 'Kaplet', 'Botol', 48000, 68000, 15, 'Suplemen harian botol kaca amber isi 60 kaplet.', '/src/assets/images/prod_vitamin_bottle_1796741232673.jpg'],
    ['VIT-016', 'Vitamin D3 1000 IU Softgel', 5, 'Sidomuncul', 'Kapsul Lunak', 'Botol', 39000, 56000, 15, 'Suplemen vitamin D3 dalam kapsul lunak isi 30.', '/src/assets/images/prod_vitamin_bottle_1796741232673.jpg'],
    ['VIT-017', 'Multivitamin B-Complex Strip', 5, 'Soho Industri', 'Tablet', 'Strip', 14000, 21000, 30, 'Suplemen vitamin B kompleks kemasan strip 10 tablet.', '/src/assets/images/prod_tablet_analgesic_1796741232155.jpg'],
    ['ALK-018', 'Termometer Digital Klinis', 6, 'Omron / VitalCare', 'Perangkat Digital', 'Unit', 45000, 69000, 12, 'Termometer digital klinis akurasi tinggi dengan layar LCD.', '/src/assets/images/prod_medical_device_1796741231013.jpg'],
    ['ALK-019', 'Kasa Steril Hidrofil 16x16 cm', 6, 'OneMed', 'Alat Habis Pakai', 'Kotak', 9500, 14500, 25, 'Kasa steril lipat kemasan kotak isi 10 lembar.', '/src/assets/images/prod_medical_supplies_1796743259030.jpg'],
    ['ALK-020', 'Masker Medis 3-Ply Earloop Box 50', 6, 'Sensi', 'Alat Pelindung', 'Kotak', 24000, 36000, 30, 'Masker bedah 3 lapis kemasan kotak isi 50 lembar.', '/src/assets/images/prod_medical_supplies_1796743259030.jpg'],
  ];

  for (const p of products) {
    await db.execute(
      `INSERT INTO products (code, name, category_id, brand, dosage_form, unit, purchase_price, selling_price, min_stock, description, image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      p
    );
  }

  // 32 Batches across 20 products (varied Aman, Mendekati Kedaluwarsa, and Kedaluwarsa)
  const batches: Array<[number, number, string, string, string, number]> = [
    [1, 1, 'PCM-2025-A1', offsetDate(-180), offsetDate(320), 85],
    [1, 1, 'PCM-2025-B2', offsetDate(-90), offsetDate(22), 24],
    [2, 2, 'AMX-2025-01', offsetDate(-120), offsetDate(210), 48],
    [2, 2, 'AMX-2024-09', offsetDate(-400), offsetDate(-14), 8],
    [3, 1, 'ANT-2025-11', offsetDate(-60), offsetDate(410), 55],
    [4, 3, 'CTZ-2025-04', offsetDate(-100), offsetDate(18), 16],
    [4, 3, 'CTZ-2025-08', offsetDate(-30), offsetDate(365), 42],
    [5, 4, 'OMP-2025-02', offsetDate(-150), offsetDate(190), 34],
    [6, 2, 'LPR-2024-12', offsetDate(-330), offsetDate(-6), 5],
    [6, 2, 'LPR-2025-06', offsetDate(-45), offsetDate(290), 30],
    [7, 3, 'CFD-2025-03', offsetDate(-70), offsetDate(145), 10], // low stock
    [8, 2, 'SBH-2025-05', offsetDate(-50), offsetDate(260), 28],
    [8, 2, 'SBH-2025-01', offsetDate(-210), offsetDate(12), 9],
    [9, 5, 'PCA-2025-07', offsetDate(-40), offsetDate(310), 40],
    [10, 3, 'AMB-2025-02', offsetDate(-160), offsetDate(25), 14],
    [10, 3, 'AMB-2025-09', offsetDate(-20), offsetDate(380), 32],
    [11, 1, 'ZNC-2025-04', offsetDate(-85), offsetDate(220), 8],
    [12, 4, 'PVI-2025-03', offsetDate(-95), offsetDate(490), 36],
    [13, 3, 'HDK-2024-10', offsetDate(-390), offsetDate(-28), 6],
    [13, 3, 'HDK-2025-06', offsetDate(-35), offsetDate(300), 12], // total HDK = 18 < min 20
    [14, 1, 'KTC-2025-05', offsetDate(-55), offsetDate(240), 24],
    [15, 3, 'VTC-2025-07', offsetDate(-40), offsetDate(350), 27],
    [15, 3, 'VTC-2025-01', offsetDate(-220), offsetDate(9), 7],
    [16, 5, 'VD3-2025-08', offsetDate(-25), offsetDate(420), 11], // low stock < 15
    [17, 4, 'MBC-2025-03', offsetDate(-110), offsetDate(175), 18],
    [17, 4, 'MBC-2025-09', offsetDate(-15), offsetDate(390), 40],
    [18, 4, 'TDG-2025-02', offsetDate(-100), offsetDate(900), 16],
    [19, 4, 'KSH-2025-06', offsetDate(-45), offsetDate(540), 52],
    [20, 4, 'MSK-2025-08', offsetDate(-20), offsetDate(620), 65],
    [3, 1, 'ANT-2024-08', offsetDate(-420), offsetDate(-3), 4],
    [11, 1, 'ZNC-2025-01', offsetDate(-240), offsetDate(15), 5], // total ZNC = 13 < min 15
    [14, 1, 'KTC-2025-02', offsetDate(-190), offsetDate(28), 8],
  ];

  for (const b of batches) {
    await db.execute(
      `INSERT INTO product_batches (product_id, supplier_id, batch_number, received_date, expiry_date, quantity)
       VALUES (?, ?, ?, ?, ?, ?)`,
      b
    );
  }

  // 42 Stock Transactions across past 14 days
  const transactions: Array<[number, number, number | null, number, 'IN' | 'OUT', number, string, string]> = [
    [1, 1, 1, 1, 'IN', 50, offsetDateTime(-13, -3), 'Pengadaan rutin bulanan Paracetamol 500 mg'],
    [1, 1, null, 2, 'OUT', 12, offsetDateTime(-13, -1), 'Penjualan resep dan OTC harian'],
    [2, 3, 2, 1, 'IN', 30, offsetDateTime(-12, -4), 'Restok Amoxicillin dari PT Bina San Prima'],
    [8, 12, 2, 2, 'IN', 20, offsetDateTime(-12, -1), 'Penerimaan sirup pereda batuk'],
    [4, 7, null, 2, 'OUT', 8, offsetDateTime(-11, -2), 'Distribusi penjualan konter depan'],
    [15, 22, 3, 1, 'IN', 18, offsetDateTime(-11, 0), 'Pengadaan Vitamin C + Zinc'],
    [1, 2, null, 2, 'OUT', 10, offsetDateTime(-10, -3), 'Prioritas FEFO batch mendekati kedaluwarsa'],
    [3, 5, 1, 1, 'IN', 40, offsetDateTime(-10, -1), 'Restok Antasida DOEN'],
    [9, 14, null, 2, 'OUT', 6, offsetDateTime(-9, -4), 'Penjualan sirup anak'],
    [12, 18, 4, 1, 'IN', 24, offsetDateTime(-9, -2), 'Pengadaan larutan antiseptik'],
    [5, 8, null, 2, 'OUT', 7, offsetDateTime(-8, -3), 'Penjualan berdasarkan resep dokter'],
    [18, 27, 4, 1, 'IN', 10, offsetDateTime(-8, -1), 'Pengadaan alat kesehatan termometer digital'],
    [20, 29, 4, 1, 'IN', 45, offsetDateTime(-7, -4), 'Restok masker medis 3-ply'],
    [20, 29, null, 2, 'OUT', 15, offsetDateTime(-7, -1), 'Penjualan paket klinik mitra'],
    [10, 16, 3, 2, 'IN', 25, offsetDateTime(-6, -3), 'Penerimaan Ambroxol sirup batch baru'],
    [10, 15, null, 2, 'OUT', 5, offsetDateTime(-6, -1), 'Penjualan FEFO batch AMB-2025-02'],
    [16, 24, 5, 1, 'IN', 15, offsetDateTime(-5, -4), 'Pengadaan Vitamin D3 1000 IU'],
    [17, 26, 4, 1, 'IN', 30, offsetDateTime(-5, -2), 'Restok Multivitamin B-Complex'],
    [17, 25, null, 2, 'OUT', 9, offsetDateTime(-5, 0), 'Penjualan konter suplemen'],
    [19, 28, 4, 2, 'IN', 30, offsetDateTime(-4, -3), 'Pengadaan kasa steril hidrofil'],
    [19, 28, null, 2, 'OUT', 8, offsetDateTime(-4, -2), 'Permintaan unit P3K perusahaan'],
    [14, 21, null, 2, 'OUT', 4, offsetDateTime(-4, 0), 'Penjualan obat luar topikal'],
    [6, 10, 2, 1, 'IN', 20, offsetDateTime(-3, -4), 'Pengadaan Loperamide batch baru'],
    [7, 11, null, 2, 'OUT', 6, offsetDateTime(-3, -2), 'Penjualan resep rawat jalan'],
    [11, 17, null, 2, 'OUT', 5, offsetDateTime(-3, -1), 'Penjualan sirup anak'],
    [13, 20, 3, 1, 'IN', 15, offsetDateTime(-2, -5), 'Penerimaan Hidrokortison krim'],
    [15, 23, null, 2, 'OUT', 4, offsetDateTime(-2, -3), 'Penjualan FEFO Vitamin C batch VTC-2025-01'],
    [1, 1, null, 2, 'OUT', 14, offsetDateTime(-2, -1), 'Penjualan harian reguler'],
    [3, 5, null, 2, 'OUT', 11, offsetDateTime(-1, -4), 'Penjualan OTC lambung'],
    [4, 7, 3, 1, 'IN', 20, offsetDateTime(-1, -3), 'Penambahan stok Cetirizine 10 mg'],
    [8, 12, null, 2, 'OUT', 7, offsetDateTime(-1, -2), 'Penjualan sirup batuk dewasa'],
    [12, 18, null, 2, 'OUT', 6, offsetDateTime(-1, -1), 'Penjualan antiseptik'],
    [2, 3, null, 2, 'OUT', 9, offsetDateTime(0, -6), 'Penjualan resep dokter pagi'],
    [9, 14, 5, 1, 'IN', 18, offsetDateTime(0, -5), 'Pengadaan Paracetamol Sirup Anak'],
    [18, 27, null, 2, 'OUT', 3, offsetDateTime(0, -4), 'Penjualan alat kesehatan'],
    [20, 29, null, 2, 'OUT', 10, offsetDateTime(0, -4), 'Penjualan konter alat pelindung'],
    [5, 8, 4, 1, 'IN', 16, offsetDateTime(0, -3), 'Penambahan stok Omeprazole 20 mg'],
    [14, 21, 1, 1, 'IN', 12, offsetDateTime(0, -3), 'Penambahan stok Ketoconazole 2%'],
    [16, 24, null, 2, 'OUT', 4, offsetDateTime(0, -2), 'Penjualan suplemen Vitamin D3'],
    [6, 10, null, 2, 'OUT', 5, offsetDateTime(0, -2), 'Penjualan harian konter'],
    [13, 20, null, 2, 'OUT', 3, offsetDateTime(0, -1), 'Penjualan krim topikal'],
    [11, 17, 1, 1, 'IN', 10, offsetDateTime(0, 0), 'Penambahan stok Zinc Sulfate Sirup'],
  ];

  for (const tx of transactions) {
    await db.execute(
      `INSERT INTO stock_transactions (product_id, batch_id, supplier_id, user_id, type, quantity, transaction_date, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      tx
    );
  }

  await db.execute(
    `INSERT INTO activity_logs (user_id, username, action, entity_type, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [1, 'admin', 'SEED_DATABASE', 'system', null, 'Inisialisasi awal data inventaris Smile Apotek (20 produk, 32 batch, 42 transaksi).', offsetDateTime(0, -6)]
  );
}

const DEFAULT_IMAGES_BY_CODE: Record<string, string> = {
  'OBT-001': '/src/assets/images/prod_tablet_analgesic_1796741232155.jpg',
  'OBT-002': '/src/assets/images/prod_tablet_analgesic_1796741232155.jpg',
  'OBT-003': '/src/assets/images/prod_tablet_analgesic_1796741232155.jpg',
  'OBT-004': '/src/assets/images/prod_tablet_analgesic_1796741232155.jpg',
  'OBK-005': '/src/assets/images/prod_capsule_pack_1796743258132.jpg',
  'OBK-006': '/src/assets/images/prod_capsule_pack_1796743258132.jpg',
  'OBK-007': '/src/assets/images/prod_capsule_pack_1796743258132.jpg',
  'OBS-008': '/src/assets/images/prod_syrup_bottle_1796741231357.jpg',
  'OBS-009': '/src/assets/images/prod_pediatric_syrup_1796743257120.jpg',
  'OBS-010': '/src/assets/images/prod_syrup_bottle_1796741231357.jpg',
  'OBS-011': '/src/assets/images/prod_pediatric_syrup_1796743257120.jpg',
  'OBL-012': '/src/assets/images/prod_antiseptic_bottle_1796743256194.jpg',
  'OBL-013': '/src/assets/images/prod_cream_tube_1796743257559.jpg',
  'OBL-014': '/src/assets/images/prod_cream_tube_1796743257559.jpg',
  'VIT-015': '/src/assets/images/prod_vitamin_bottle_1796741232673.jpg',
  'VIT-016': '/src/assets/images/prod_vitamin_bottle_1796741232673.jpg',
  'VIT-017': '/src/assets/images/prod_tablet_analgesic_1796741232155.jpg',
  'ALK-018': '/src/assets/images/prod_medical_device_1796741231013.jpg',
  'ALK-019': '/src/assets/images/prod_medical_supplies_1796743259030.jpg',
  'ALK-020': '/src/assets/images/prod_medical_supplies_1796743259030.jpg',
};

export async function backfillMissingProductImages(db: DbExecutor): Promise<void> {
  const missing = await db.query<{ id: number; code: string }>(
    `SELECT id, code FROM products WHERE image_url IS NULL OR image_url = ''`
  );
  for (const row of missing) {
    const img = DEFAULT_IMAGES_BY_CODE[row.code];
    if (img) {
      await db.execute(`UPDATE products SET image_url = ? WHERE id = ?`, [img, row.id]);
    }
  }
}
