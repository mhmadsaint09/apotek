import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { ensureDbReady } from './db.ts';

export type UserRole = 'admin' | 'petugas';

export interface SessionUser {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
  email: string | null;
}

export interface AuthRequest extends Request {
  user?: SessionUser;
}

const COOKIE_NAME = 'apotek_session';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

let runtimeSecret: string | null = null;
function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  if (!runtimeSecret) {
    runtimeSecret = crypto.randomBytes(32).toString('hex');
  }
  return runtimeSecret;
}

interface TokenPayload {
  uid: number;
  role: UserRole;
  exp: number;
}

export function signSessionToken(user: SessionUser): string {
  const payload: TokenPayload = {
    uid: user.id,
    role: user.role,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.uid || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function isHttpsRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') {
    return true;
  }
  return Boolean(req.secure);
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const secure = isHttpsRequest(req);
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  const parts = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function verifyCsrfProtection(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }

  const customHeader = req.headers['x-requested-with'];
  if (customHeader === 'ApotekCloud') {
    next();
    return;
  }

  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        next();
        return;
      }
    } catch {
      // fall through
    }
  }

  res.status(403).json({ error: 'Permintaan ditolak oleh proteksi keamanan CSRF.' });
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token || typeof token !== 'string') {
    res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan masuk terlebih dahulu.' });
    return;
  }

  const payload = verifySessionToken(token);
  if (!payload) {
    clearSessionCookie(req, res);
    res.status(401).json({ error: 'Sesi Anda telah berakhir. Silakan masuk kembali.' });
    return;
  }

  try {
    const db = await ensureDbReady();
    const user = await db.queryOne<SessionUser & { is_active: number }>(
      'SELECT id, username, full_name, role, email, is_active FROM users WHERE id = ?',
      [payload.uid]
    );
    if (!user || !user.is_active) {
      clearSessionCookie(req, res);
      res.status(401).json({ error: 'Akun tidak aktif atau tidak ditemukan.' });
      return;
    }

    req.user = {
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      role: user.role,
      email: user.email,
    };
    next();
  } catch (err) {
    console.error('Auth verification error:', err);
    res.status(503).json({ error: 'Layanan database tidak tersedia saat memverifikasi sesi.' });
  }
}

export function requireRole(allowedRoles: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Silakan masuk terlebih dahulu.' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({ error: 'Akses ditolak: Anda tidak memiliki izin untuk tindakan ini.' });
      return;
    }
    next();
  };
}

export async function logActivity(
  user: SessionUser | undefined,
  action: string,
  entityType: string,
  entityId: number | null,
  details: string
): Promise<void> {
  try {
    const db = await ensureDbReady();
    await db.execute(
      `INSERT INTO activity_logs (user_id, username, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?)`,
      [user?.id ?? null, user?.username ?? 'system', action, entityType, entityId, details]
    );
  } catch (err) {
    console.error('Failed to write activity log:', err);
  }
}
