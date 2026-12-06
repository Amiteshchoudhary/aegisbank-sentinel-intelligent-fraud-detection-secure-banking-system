import type { TransactionType } from '../types';

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const inrCompactFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const indianNumFormatter = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 2,
});

export function formatINR(amount: number, showDecimals = true): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return showDecimals ? inrFormatter.format(safe) : inrCompactFormatter.format(safe);
}

export function formatIndianNumber(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return indianNumFormatter.format(safe);
}

/**
 * Formats an SQLite UTC datetime string ('YYYY-MM-DD HH:MM:SS') or ISO timestamp in Indian Standard Time (IST).
 */
export function formatIST(rawTimestamp: string | Date, includeSeconds = false): string {
  if (!rawTimestamp) return '—';
  let date: Date;
  if (rawTimestamp instanceof Date) {
    date = rawTimestamp;
  } else {
    const normalized = rawTimestamp.includes('T')
      ? rawTimestamp
      : `${rawTimestamp.replace(' ', 'T')}Z`;
    date = new Date(normalized);
  }
  if (Number.isNaN(date.getTime())) return String(rawTimestamp);

  const formatted = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...(includeSeconds ? { second: '2-digit' } : {}),
    hour12: true,
  }).format(date);

  return `${formatted} IST`;
}

export function formatISTDateBanner(date = new Date()): string {
  const datePart = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
  const timePart = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
  return `${datePart} · ${timePart} IST`;
}

export function getCurrentISTHour(): number {
  const parts = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const hr = Number(parts.find((p) => p.type === 'hour')?.value ?? '12');
  return Number.isFinite(hr) ? hr % 24 : 12;
}

export const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const UPI_ID_REGEX = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,32}$/;

export function isValidIFSC(code: string): boolean {
  return IFSC_REGEX.test(code.trim().toUpperCase());
}

export function isValidUpiId(upi: string): boolean {
  return UPI_ID_REGEX.test(upi.trim());
}

export const INDIAN_HOME_CITIES = [
  'Mumbai',
  'Delhi',
  'Bengaluru',
  'Hyderabad',
  'Patna',
  'Pune',
  'Chennai',
  'Kolkata',
] as const;

export const ALL_MONITORED_CITIES = [
  'Mumbai',
  'Delhi',
  'Bengaluru',
  'Hyderabad',
  'Patna',
  'Pune',
  'Chennai',
  'Kolkata',
  'Dubai',
  'Singapore',
  'London',
  'Lagos',
  'Moscow',
] as const;

export const TX_TYPE_LABELS: Record<TransactionType, string> = {
  UPI: 'UPI Transfer',
  IMPS: 'IMPS Transfer',
  NEFT: 'NEFT Transfer',
  RTGS: 'RTGS Transfer',
  ATM_WITHDRAWAL: 'ATM Withdrawal',
  CARD_PAYMENT: 'Debit/Credit Card',
  BANK_DEPOSIT: 'Bank Deposit',
};

export const TX_TYPE_SHORT: Record<TransactionType, string> = {
  UPI: 'UPI',
  IMPS: 'IMPS',
  NEFT: 'NEFT',
  RTGS: 'RTGS',
  ATM_WITHDRAWAL: 'ATM',
  CARD_PAYMENT: 'Card',
  BANK_DEPOSIT: 'Deposit',
};

export function isCreditTransaction(txType: TransactionType): boolean {
  return txType === 'BANK_DEPOSIT';
}
