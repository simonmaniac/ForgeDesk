import type { PermissionProfile } from '@forgedesk/shared';

export interface PermissionDecision {
  allowed: boolean;
  reason?: string;
}

const READ_ONLY_TOOLS = new Set([
  'Read',
  'Glob',
  'Grep',
  'LS',
  'WebFetch',
  'WebSearch',
  'TodoRead',
  'NotebookRead',
]);

const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

const SHELL_TOOLS = new Set(['Bash', 'PowerShell', 'Shell']);

const READ_ONLY_COMMAND_PATTERNS = [
  /^\s*(git\s+(status|diff|log|branch|show|rev-parse|remote\s+-v))/i,
  /^\s*(ls|dir|pwd|cat|type|head|tail|find|rg|grep|which|where|whoami|hostname|echo)\b/i,
  /^\s*(get-vm|get-vmswitch|get-childitem|get-content|get-location|get-process|get-service)\b/i,
  /^\s*(node\s+-v|npm\s+-v|pnpm\s+-v|gh\s+(pr|issue)\s+(list|view|status|checks))/i,
];

const DESTRUCTIVE_COMMAND_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r|--recursive\s+--force)\b/i, label: 'rekursives Löschen (rm -rf)' },
  { pattern: /\bremove-item\b[^\n]*-recurse[^\n]*-force|\bremove-item\b[^\n]*-force[^\n]*-recurse/i, label: 'PowerShell Remove-Item -Recurse -Force' },
  { pattern: /\b(remove-vm|stop-vm\s+[^\n]*-force|remove-vhd|format-volume|clear-disk)\b/i, label: 'destruktive Hyper-V-/Disk-Aktion' },
  { pattern: /\bgit\s+push\b[^\n]*(--force|-f|--force-with-lease)\b/i, label: 'git push --force' },
  { pattern: /\bgit\s+reset\s+--hard\b/i, label: 'git reset --hard' },
  { pattern: /\bgh\s+pr\s+merge\b/i, label: 'GitHub PR Merge (gh pr merge)' },
  { pattern: /\b(drop\s+table|drop\s+database|truncate\s+table)\b/i, label: 'SQL DROP/TRUNCATE' },
];

const SAFE_AUTO_BLOCKED_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  ...DESTRUCTIVE_COMMAND_PATTERNS,
  { pattern: /\bgit\s+push\b/i, label: 'git push' },
  { pattern: /\b(new-vm|set-vm|start-vm|stop-vm|restart-computer|stop-computer)\b/i, label: 'System-/Hyper-V-Änderung' },
];

function extractCommandString(input: Record<string, unknown>): string {
  for (const key of ['command', 'cmd', 'script']) {
    const val = input[key];
    if (typeof val === 'string') {
      return val;
    }
  }
  return '';
}

export function evaluateToolPermission(
  profile: PermissionProfile,
  toolName: string,
  input: Record<string, unknown>,
): PermissionDecision {
  if (profile === 'full_auto') {
    return { allowed: true };
  }

  if (READ_ONLY_TOOLS.has(toolName)) {
    return { allowed: true };
  }

  if (profile === 'read_only') {
    if (SHELL_TOOLS.has(toolName)) {
      const cmd = extractCommandString(input);
      const isReadOnlyCmd = READ_ONLY_COMMAND_PATTERNS.some((re) => re.test(cmd));
      if (isReadOnlyCmd) {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason: `Profil "read_only" blockiert schreibende oder nicht-whitelisted Shell-Befehle (${cmd.slice(0, 80)}).`,
      };
    }

    return {
      allowed: false,
      reason: `Profil "read_only" erlaubt das Tool "${toolName}" nicht.`,
    };
  }

  if (WRITE_TOOLS.has(toolName)) {
    return { allowed: true };
  }

  if (SHELL_TOOLS.has(toolName)) {
    const cmd = extractCommandString(input);
    const rules =
      profile === 'safe_auto' ? SAFE_AUTO_BLOCKED_PATTERNS : DESTRUCTIVE_COMMAND_PATTERNS;

    for (const rule of rules) {
      if (rule.pattern.test(cmd)) {
        return {
          allowed: false,
          reason: `Profil "${profile}" blockiert "${rule.label}". Bitte explizit bestätigen oder Profil anpassen (Decision-Cards folgen in Phase 2).`,
        };
      }
    }
    return { allowed: true };
  }

  return { allowed: true };
}
