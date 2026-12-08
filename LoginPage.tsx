import React, { useState } from 'react';
import { Cross, Eye, EyeOff, Lock, LogIn, ShieldCheck, User } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import type { UserProfile } from '../shared/types';

interface LoginPageProps {
  onLoginSuccess: (user: UserProfile) => void;
}

export function LoginPage({ onLoginSuccess }: LoginPageProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!username.trim() || !password) {
      setError('Mohon masukkan username dan password Anda.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: username.trim(), password }),
      });
      onLoginSuccess(res.user);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Terjadi kendala saat masuk ke sistem.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 items-stretch overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {/* Left Visual Panel */}
        <div className="lg:col-span-6 flex flex-col justify-between gap-6 bg-gradient-to-br from-teal-900 via-teal-800 to-emerald-900 p-6 sm:p-8 text-white">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-500 text-white shadow-sm">
                <Cross className="h-5 w-5" />
              </div>
              <span className="font-display text-lg font-bold tracking-tight">Smile Apotek</span>
            </div>
            <span className="text-xs text-teal-100/90">Jl. Kesehatan Raya No. 28</span>
          </div>

          <div className="aspect-video w-full overflow-hidden rounded-xl border border-white/15 bg-teal-950/30 shadow-sm">
            <img
              src="/src/assets/images/pharmacy_login_panel_1796741231745.jpg"
              alt="Interior layanan farmasi Smile Apotek"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover object-center"
            />
          </div>

          <div className="space-y-2.5">
            <h1 className="font-display text-xl sm:text-2xl font-bold leading-snug text-balance">
              Website Manajemen Inventaris & Stok Barang Apotek
            </h1>
            <p className="text-sm leading-relaxed text-teal-50/90">
              Selamat datang di sistem inventaris Smile Apotek, Admin dan Petugas Apotek. Silakan masuk untuk memantau ketersediaan obat, mengawasi masa simpan batch, dan mencatat transaksi stok harian.
            </p>
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="lg:col-span-6 flex flex-col justify-center p-6 sm:p-8">
          <div className="mb-5 space-y-1.5">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900">Masuk ke Sistem</h2>
            <p className="text-sm text-slate-600">
              Gunakan akun Admin atau Petugas Apotek untuk mengakses dashboard inventaris.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="username" className="block text-sm font-medium text-slate-700">
                Username
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Masukkan username (mis. admin / petugas)"
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="password" className="block text-sm font-medium text-slate-700">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan password akun Anda"
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-11 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <LogIn className="h-4 w-4" />
              <span>{loading ? 'Memverifikasi...' : 'Masuk ke Smile Apotek'}</span>
            </button>
          </form>

          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600">
            <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-slate-800">
              <ShieldCheck className="h-4 w-4 text-teal-700" />
              <span>Ketentuan Login & Hak Akses</span>
            </div>
            <ul className="space-y-1 list-disc pl-4">
              <li>
                <span className="font-semibold text-slate-800">Admin</span> (<span className="font-mono-tabular font-medium text-slate-800">admin</span>): akses penuh untuk produk, kategori, supplier, batch, transaksi, laporan, AI Assistant, dan pengguna.
              </li>
              <li>
                <span className="font-semibold text-slate-800">Petugas</span> (<span className="font-mono-tabular font-medium text-slate-800">petugas</span>): mengelola produk, pemantauan batch & kedaluwarsa, transaksi stok, serta AI Assistant.
              </li>
              <li>
                Gunakan password akun dari administrator. Hubungi Admin bila akun belum aktif.
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
