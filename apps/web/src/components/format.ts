import type { PermissionProfile, ThreadStatus } from '@forgedesk/shared';

export function formatUsd(amount: number): string {
  if (amount === 0) return '$0.00';
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(2)}`;
}

export function formatTokens(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`;
  return String(count);
}

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const sec = Math.max(0, Math.floor(diffMs / 1000));
  if (sec < 45) return 'gerade eben';
  const min = Math.floor(sec / 60);
  if (min < 60) return `vor ${min} Min.`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `vor ${hr} Std.`;
  const days = Math.floor(hr / 24);
  if (days < 7) return `vor ${days} T.`;
  return new Date(iso).toLocaleDateString('de-DE', {
    day: '2-digit',
    month: '2-digit',
  });
}

export const PERMISSION_PROFILE_META: Record<
  PermissionProfile,
  { label: string; shortLabel: string; description: string; tone: string }
> = {
  read_only: {
    label: 'Nur Lesen (read_only)',
    shortLabel: 'read_only',
    description: 'Erlaubt Lesen, Suche, git status/diff und Get-VM. Blockiert alle Schreib- und Shell-Änderungen.',
    tone: 'text-[#8db3d9] bg-[#8db3d9]/12 border-[#8db3d9]/25',
  },
  safe_auto: {
    label: 'Sicher Auto (safe_auto)',
    shortLabel: 'safe_auto',
    description: 'Erlaubt Datei-Edits und lokale Tests. Blockiert git push, PR-Merges und Hyper-V-Änderungen.',
    tone: 'text-[#6bb88b] bg-[#6bb88b]/12 border-[#6bb88b]/25',
  },
  confirm_destructive: {
    label: 'Standard (confirm_destructive)',
    shortLabel: 'confirm_destructive',
    description: 'Erlaubt Dev-, Build- und git-commit-Befehle. Blockiert destruktive Aktionen (Remove-VM, rm -rf, force-push).',
    tone: 'text-[#e0a853] bg-[#e0a853]/12 border-[#e0a853]/25',
  },
  full_auto: {
    label: 'Vollautomatisch (full_auto)',
    shortLabel: 'full_auto',
    description: 'Führt alle Aktionen ohne Rückfrage aus. Nur für isolierte Testlabs empfohlen.',
    tone: 'text-[#e07268] bg-[#e07268]/12 border-[#e07268]/25',
  },
};

export const THREAD_STATUS_META: Record<
  ThreadStatus,
  { label: string; dotClass: string; badgeClass: string }
> = {
  queued: {
    label: 'Wartend',
    dotClass: 'bg-[#d8a24a]',
    badgeClass: 'text-[#e0a853] bg-[#e0a853]/12',
  },
  running: {
    label: 'Läuft',
    dotClass: 'bg-[#d97757] animate-pulse',
    badgeClass: 'text-[#e68a6b] bg-[#d97757]/15',
  },
  waiting_for_user: {
    label: 'Wartet auf dich',
    dotClass: 'bg-[#e0a853]',
    badgeClass: 'text-[#e0a853] bg-[#e0a853]/15',
  },
  idle: {
    label: 'Bereit',
    dotClass: 'bg-[#5ea87d]',
    badgeClass: 'text-[#74bc91] bg-[#5ea87d]/12',
  },
  completed: {
    label: 'Fertig',
    dotClass: 'bg-[#5ea87d]',
    badgeClass: 'text-[#74bc91] bg-[#5ea87d]/12',
  },
  archived: {
    label: 'Archiviert',
    dotClass: 'bg-[#76726a]',
    badgeClass: 'text-[#a8a49b] bg-white/5',
  },
  failed: {
    label: 'Fehler',
    dotClass: 'bg-[#d9655b]',
    badgeClass: 'text-[#e37d74] bg-[#d9655b]/15',
  },
};
