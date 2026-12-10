import { eq } from 'drizzle-orm';
import {
  DEFAULT_CLAUDE_MODEL,
  DEFAULT_COORDINATOR_MAX_BUDGET_USD,
  DEFAULT_COORDINATOR_MAX_TURNS,
  DEFAULT_EFFORT,
  DEFAULT_RESPONSE_STYLE,
  DEFAULT_WORKER_MAX_BUDGET_USD,
  type EffortLevel,
  type PermissionProfile,
  type ResponseStyle,
  type SettingsStatusDto,
  type UpdateSettingsInput,
} from '@forgedesk/shared';
import type { AppDatabase } from '../db/index.js';
import { appSettings } from '../db/schema.js';
import type { LocalKeyStore } from './keystore.js';

const DEFAULT_MONTHLY_BUDGET_USD = 200;
const DEFAULT_PERMISSION_PROFILE: PermissionProfile = 'confirm_destructive';

export function buildResponseStylePrompt(style: ResponseStyle): string {
  switch (style) {
    case 'compact':
      return `=== Antwortstil: KOMPAKT (Standard) ===
- Komm direkt auf den Punkt ohne lange Einleitungen oder vollständige Ist-Zustand-Aufsätze.
- Wiederhole nicht ausführlich, was im Projekt bereits existiert – nenne nur die wirklich relevanten Lücken, Empfehlungen oder Änderungen als klare, knappe Stichpunkte.
- Lies gezielt nur die Dateien, die zur Beantwortung der Frage unbedingt nötig sind (keine erschöpfenden Komplett-Scans, wenn ein Überblick reicht).`;
    case 'detailed':
      return `=== Antwortstil: AUSFÜHRLICH ===
- Gib strukturierte, umfassende Antworten mit Kontext, Begründungen, Trade-offs und konkreten Dateiverweisen.`;
    case 'normal':
    default:
      return `=== Antwortstil: NORMAL ===
- Antworte klar, strukturiert und ausgewogen – so knapp wie möglich, so ausführlich wie für Verständnis und nächste Schritte nötig.`;
  }
}

export class SettingsService {
  constructor(
    private readonly db: AppDatabase,
    private readonly keyStore: LocalKeyStore,
    private readonly dataDir: string,
  ) {}

  private getSetting(key: string): string | null {
    const row = this.db.select().from(appSettings).where(eq(appSettings.key, key)).get();
    return row?.value ?? null;
  }

  private setSetting(key: string, value: string): void {
    const now = new Date().toISOString();
    this.db
      .insert(appSettings)
      .values({ key, value, updatedAt: now })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { value, updatedAt: now },
      })
      .run();
  }

  getMonthlyBudgetUsd(): number {
    const raw = this.getSetting('monthlyBudgetUsd');
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_MONTHLY_BUDGET_USD;
  }

  getDefaultModel(): string {
    return this.getSetting('defaultModel') || DEFAULT_CLAUDE_MODEL;
  }

  getDefaultEffort(): EffortLevel {
    const val = this.getSetting('defaultEffort');
    if (val === 'low' || val === 'medium' || val === 'high') {
      return val;
    }
    return DEFAULT_EFFORT;
  }

  getDefaultPermissionProfile(): PermissionProfile {
    const val = this.getSetting('defaultPermissionProfile');
    if (
      val === 'read_only' ||
      val === 'safe_auto' ||
      val === 'confirm_destructive' ||
      val === 'full_auto'
    ) {
      return val;
    }
    return DEFAULT_PERMISSION_PROFILE;
  }

  getResponseStyle(): ResponseStyle {
    const val = this.getSetting('responseStyle');
    if (val === 'compact' || val === 'normal' || val === 'detailed') {
      return val;
    }
    return DEFAULT_RESPONSE_STYLE;
  }

  getCoordinatorMaxBudgetUsd(): number {
    const raw = this.getSetting('coordinatorMaxBudgetUsd');
    const parsed = raw !== null ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_COORDINATOR_MAX_BUDGET_USD;
  }

  getWorkerMaxBudgetUsd(): number {
    const raw = this.getSetting('workerMaxBudgetUsd');
    const parsed = raw !== null ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_WORKER_MAX_BUDGET_USD;
  }

  getCoordinatorMaxTurns(): number {
    const raw = this.getSetting('coordinatorMaxTurns');
    const parsed = raw !== null ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed >= 0
      ? Math.round(parsed)
      : DEFAULT_COORDINATOR_MAX_TURNS;
  }

  getStatus(): SettingsStatusDto {
    const keyInfo = this.keyStore.resolveAnthropicApiKey();
    return {
      anthropicKeyConfigured: Boolean(keyInfo.value),
      anthropicKeySource: keyInfo.source,
      anthropicKeyMasked: keyInfo.masked,
      monthlyBudgetUsd: this.getMonthlyBudgetUsd(),
      defaultModel: this.getDefaultModel(),
      defaultEffort: this.getDefaultEffort(),
      defaultPermissionProfile: this.getDefaultPermissionProfile(),
      responseStyle: this.getResponseStyle(),
      coordinatorMaxBudgetUsd: this.getCoordinatorMaxBudgetUsd(),
      workerMaxBudgetUsd: this.getWorkerMaxBudgetUsd(),
      coordinatorMaxTurns: this.getCoordinatorMaxTurns(),
      dataDir: this.dataDir,
      platform: process.platform,
    };
  }

  update(input: UpdateSettingsInput): SettingsStatusDto {
    if (input.clearAnthropicApiKey) {
      this.keyStore.clearAnthropicApiKey();
    } else if (input.anthropicApiKey && input.anthropicApiKey.trim().length > 0) {
      this.keyStore.setAnthropicApiKey(input.anthropicApiKey.trim());
    }

    if (typeof input.monthlyBudgetUsd === 'number') {
      this.setSetting('monthlyBudgetUsd', String(input.monthlyBudgetUsd));
    }
    if (input.defaultModel) {
      this.setSetting('defaultModel', input.defaultModel);
    }
    if (input.defaultEffort) {
      this.setSetting('defaultEffort', input.defaultEffort);
    }
    if (input.defaultPermissionProfile) {
      this.setSetting('defaultPermissionProfile', input.defaultPermissionProfile);
    }
    if (input.responseStyle) {
      this.setSetting('responseStyle', input.responseStyle);
    }
    if (typeof input.coordinatorMaxBudgetUsd === 'number') {
      this.setSetting('coordinatorMaxBudgetUsd', String(input.coordinatorMaxBudgetUsd));
    }
    if (typeof input.workerMaxBudgetUsd === 'number') {
      this.setSetting('workerMaxBudgetUsd', String(input.workerMaxBudgetUsd));
    }
    if (typeof input.coordinatorMaxTurns === 'number') {
      this.setSetting('coordinatorMaxTurns', String(Math.round(input.coordinatorMaxTurns)));
    }

    return this.getStatus();
  }
}
