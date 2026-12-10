import { eq } from 'drizzle-orm';
import {
  DEFAULT_CLAUDE_MODEL,
  DEFAULT_EFFORT,
  type EffortLevel,
  type PermissionProfile,
  type SettingsStatusDto,
  type UpdateSettingsInput,
} from '@forgedesk/shared';
import type { AppDatabase } from '../db/index.js';
import { appSettings } from '../db/schema.js';
import type { LocalKeyStore } from './keystore.js';

const DEFAULT_MONTHLY_BUDGET_USD = 200;
const DEFAULT_PERMISSION_PROFILE: PermissionProfile = 'confirm_destructive';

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

    return this.getStatus();
  }
}
