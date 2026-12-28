import type { LogStatus } from './domain/types';

export const colors = {
  bg: '#0b1120',
  card: '#172033',
  border: '#2a364d',
  text: '#f1f5f9',
  muted: '#94a3b8',
  accent: '#38bdf8',
  green: '#22c55e',
  red: '#ef4444',
  amber: '#f59e0b',
};

export const statusColor: Record<LogStatus, string> = {
  pending: colors.muted,
  done: colors.green,
  skipped: colors.muted,
  snoozed: colors.amber,
  missed: colors.red,
};
