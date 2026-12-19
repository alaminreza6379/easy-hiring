import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { getInitials } from '../../lib/csv';
import type { ToastItem } from '../../context/AuthContext';

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}) {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4169E1] disabled:opacity-50 disabled:cursor-not-allowed';

  const variants = {
    primary: 'bg-[#4169E1] text-white hover:bg-[#3358CC]',
    secondary: 'bg-white text-[#172033] border border-[#E6EAF0] hover:bg-[#F5F7FB]',
    ghost: 'text-[#667085] hover:text-[#172033] hover:bg-[#EEF2F7]',
    danger: 'bg-[#D94B55] text-white hover:bg-[#BF3B44]',
  };

  const sizes = {
    sm: 'px-3 py-1.5 text-xs min-h-[34px]',
    md: 'px-4 py-2 text-sm min-h-[40px]',
    lg: 'px-5 py-2.5 text-sm min-h-[44px]',
  };

  return (
    <button type={type} className={`${base} ${variants[variant]} ${sizes[size]} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`bg-white border border-[#E6EAF0] rounded-xl ${className}`}>
      {children}
    </div>
  );
}

export function StatCard({
  label,
  value,
  subtext,
}: {
  label: string;
  value: string | number;
  subtext?: string;
}) {
  return (
    <div className="bg-white border border-[#E6EAF0] rounded-xl p-5">
      <div className="text-xs font-medium text-[#667085]">{label}</div>
      <div className="mt-2 font-mono text-2xl font-semibold text-[#101828] tabular-nums tracking-tight">
        {value}
      </div>
      {subtext && <div className="mt-1 text-xs text-[#667085]">{subtext}</div>}
    </div>
  );
}

export function Avatar({ name, src, size = 'md' }: { name?: string | null; src?: string | null; size?: 'sm' | 'md' | 'lg' }) {
  const sizes = {
    sm: 'w-7 h-7 text-[11px]',
    md: 'w-9 h-9 text-xs',
    lg: 'w-12 h-12 text-sm',
  };
  if (src) {
    return (
      <img
        src={src}
        alt={name || 'User avatar'}
        referrerPolicy="no-referrer"
        className={`${sizes[size]} rounded-full object-cover border border-[#E6EAF0] shrink-0`}
      />
    );
  }
  return (
    <div
      className={`${sizes[size]} rounded-full bg-[#16233A] text-white font-semibold flex items-center justify-center shrink-0`}
      aria-hidden="true"
    >
      {getInitials(name)}
    </div>
  );
}

export function ProgressBar({ value, tone = 'blue' }: { value: number; tone?: 'blue' | 'teal' | 'warning' | 'danger' }) {
  const clamped = Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
  const colors = {
    blue: 'bg-[#4169E1]',
    teal: 'bg-[#15966A]',
    warning: 'bg-[#D99529]',
    danger: 'bg-[#D94B55]',
  };
  return (
    <div className="w-full h-1.5 bg-[#E6EAF0] rounded-full overflow-hidden">
      <div
        className={`h-full rounded-full transition-all duration-300 ${colors[tone]}`}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

export function StatusText({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info';
}) {
  const colors = {
    neutral: 'text-[#667085]',
    success: 'text-[#15966A]',
    warning: 'text-[#B87718]',
    danger: 'text-[#D94B55]',
    info: 'text-[#4169E1]',
  };
  return <span className={`text-xs font-semibold whitespace-nowrap ${colors[tone]}`}>{label}</span>;
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="border border-dashed border-[#CBD5E1] rounded-xl bg-white p-10 text-center">
      <h3 className="font-display text-base font-semibold text-[#101828]">{title}</h3>
      <p className="mt-1.5 text-sm text-[#667085] max-w-md mx-auto">{description}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading content">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-12 bg-[#EEF2F7] rounded-lg animate-pulse" />
      ))}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  danger = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101828]/45 p-4" role="dialog" aria-modal="true">
      <div className="bg-white border border-[#E6EAF0] rounded-xl max-w-md w-full p-6 shadow-xl">
        <h3 className="font-display text-lg font-semibold text-[#101828]">{title}</h3>
        <p className="mt-2 text-sm text-[#667085]">{description}</p>
        <div className="mt-6 flex items-center justify-end gap-3">
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function ToastViewport({ toasts, onDismiss }: { toasts: ToastItem[]; onDismiss: (id: string) => void }) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none">
      {toasts.map((t) => {
        const icon =
          t.kind === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[#15966A] shrink-0" />
          ) : t.kind === 'error' ? (
            <AlertCircle className="w-4 h-4 text-[#D94B55] shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-[#4169E1] shrink-0" />
          );
        return (
          <div
            key={t.id}
            className="pointer-events-auto flex items-start gap-2.5 bg-white border border-[#E6EAF0] rounded-lg px-4 py-3 shadow-lg text-sm text-[#172033]"
            role="status"
          >
            {icon}
            <span className="flex-1 leading-snug">{t.message}</span>
            <button
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="text-[#667085] hover:text-[#172033]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function HumanReviewNotice({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={`text-xs text-[#667085] ${
        compact ? '' : 'bg-[#F8FAFC] border border-[#E6EAF0] rounded-lg px-4 py-3'
      }`}
    >
      <strong className="font-semibold text-[#172033]">Decision-support notice:</strong> AI evaluations measure{' '}
      <span className="font-medium text-[#172033]">Resume Evidence Match</span> only. Missing details in a resume do not prove a candidate lacks a skill, and all hiring decisions require human review.
    </div>
  );
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function recommendationTone(rec: string | null | undefined): 'success' | 'info' | 'warning' | 'danger' | 'neutral' {
  switch (rec) {
    case 'strong_potential_match':
      return 'success';
    case 'potential_match_review':
      return 'info';
    case 'insufficient_evidence':
      return 'warning';
    case 'low_evidence_alignment':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function evidenceTone(status: string): 'success' | 'warning' | 'danger' | 'neutral' {
  switch (status) {
    case 'strong_evidence':
      return 'success';
    case 'partial_evidence':
      return 'warning';
    case 'not_evidenced':
      return 'danger';
    default:
      return 'neutral';
  }
}
