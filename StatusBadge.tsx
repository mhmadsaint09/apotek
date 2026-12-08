import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  FlaskConical,
  Pill,
  Stethoscope,
  XCircle,
} from 'lucide-react';
import type { ExpiryStatus } from '../shared/types';

export function ExpiryStatusBadge({
  status,
  daysRemaining,
}: {
  status: ExpiryStatus;
  daysRemaining?: number;
}) {
  if (status === 'kedaluwarsa') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 whitespace-nowrap">
        <XCircle className="h-3.5 w-3.5 shrink-0" />
        <span>
          Kedaluwarsa
          {typeof daysRemaining === 'number' ? ` (${Math.abs(daysRemaining)}h lalu)` : ''}
        </span>
      </span>
    );
  }
  if (status === 'mendekati') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span>
          Mendekati{typeof daysRemaining === 'number' ? ` (${daysRemaining}h lagi)` : ''}
        </span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 whitespace-nowrap">
      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
      <span>Aman{typeof daysRemaining === 'number' ? ` (${daysRemaining}h)` : ''}</span>
    </span>
  );
}

export function TxTypeBadge({ type }: { type: 'IN' | 'OUT' }) {
  if (type === 'IN') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-800 whitespace-nowrap">
        <ArrowDownLeft className="h-3.5 w-3.5 shrink-0" />
        <span>Stok Masuk</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 whitespace-nowrap">
      <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
      <span>Stok Keluar</span>
    </span>
  );
}

export function ProductThumb({
  imageUrl,
  name,
  categoryName,
  size = 'sm',
}: {
  imageUrl?: string | null;
  name: string;
  categoryName?: string;
  size?: 'sm' | 'lg';
}) {
  const [failed, setFailed] = useState(false);
  const dimClass = size === 'lg' ? 'h-24 w-24 rounded-xl' : 'h-10 w-10 rounded-lg';
  const iconClass = size === 'lg' ? 'h-8 w-8' : 'h-4 w-4';

  const IconComp =
    categoryName?.toLowerCase().includes('sirup')
      ? FlaskConical
      : categoryName?.toLowerCase().includes('alat')
        ? Stethoscope
        : Pill;

  if (imageUrl && !failed) {
    return (
      <img
        src={imageUrl}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${dimClass} shrink-0 border border-slate-200 bg-white object-cover`}
      />
    );
  }

  return (
    <div
      className={`${dimClass} flex shrink-0 items-center justify-center border border-teal-100 bg-gradient-to-br from-teal-50 to-emerald-50 text-teal-700`}
      aria-label={name}
    >
      <IconComp className={iconClass} />
    </div>
  );
}
