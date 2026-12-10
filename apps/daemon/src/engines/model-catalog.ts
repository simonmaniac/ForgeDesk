import Anthropic from '@anthropic-ai/sdk';
import {
  CLAUDE_MODELS,
  inferPricingForModelId,
  type ModelDefinition,
  type TestKeyResultDto,
} from '@forgedesk/shared';
import type { LocalKeyStore } from '../security/keystore.js';

const CACHE_TTL_MS = 5 * 60 * 1000;

export class ModelCatalogService {
  private cachedModels: ModelDefinition[] | null = null;
  private cachedAt = 0;
  private cachedForKeyFingerprint: string | null = null;

  constructor(private readonly keyStore: LocalKeyStore) {}

  invalidateCache(): void {
    this.cachedModels = null;
    this.cachedAt = 0;
    this.cachedForKeyFingerprint = null;
  }

  private async fetchLiveAnthropicModels(apiKey: string): Promise<ModelDefinition[]> {
    const client = new Anthropic({
      apiKey,
      maxRetries: 1,
      timeout: 12_000,
    });

    const page = await client.models.list({ limit: 100 });
    const liveModels: ModelDefinition[] = [];

    for (const info of page.data ?? []) {
      if (info.lifecycle === 'retired') {
        continue;
      }
      const pricing = inferPricingForModelId(info.id);
      const suffix = info.lifecycle === 'deprecated' ? ' (veraltet)' : '';
      liveModels.push({
        id: info.id,
        label: `${info.display_name || info.id}${suffix}`,
        provider: 'anthropic',
        engine: 'claude',
        description: `Live von Anthropic (${info.id})`,
        source: 'live',
        lifecycle: info.lifecycle,
        createdAt: info.created_at,
        ...pricing,
      });
    }

    // Keep live Anthropic models first (newest first as returned by API), followed by SDK auto-aliases
    const aliases = CLAUDE_MODELS.filter((m) => ['sonnet', 'opus', 'haiku'].includes(m.id));
    return [...liveModels, ...aliases];
  }

  async getModels(forceRefresh = false): Promise<{
    models: ModelDefinition[];
    source: 'live' | 'fallback';
  }> {
    const keyInfo = this.keyStore.resolveAnthropicApiKey();
    if (!keyInfo.value) {
      return { models: CLAUDE_MODELS, source: 'fallback' };
    }

    const fingerprint = keyInfo.masked ?? 'set';
    const isCacheFresh =
      !forceRefresh &&
      this.cachedModels &&
      this.cachedForKeyFingerprint === fingerprint &&
      Date.now() - this.cachedAt < CACHE_TTL_MS;

    if (isCacheFresh && this.cachedModels) {
      return { models: this.cachedModels, source: 'live' };
    }

    try {
      const live = await this.fetchLiveAnthropicModels(keyInfo.value);
      if (live.length > 0) {
        this.cachedModels = live;
        this.cachedAt = Date.now();
        this.cachedForKeyFingerprint = fingerprint;
        return { models: live, source: 'live' };
      }
    } catch {
      // Fall back gracefully if offline or key invalid
    }

    return { models: CLAUDE_MODELS, source: 'fallback' };
  }

  async testAnthropicKey(overrideApiKey?: string): Promise<TestKeyResultDto> {
    const apiKey = overrideApiKey?.trim() || this.keyStore.resolveAnthropicApiKey().value;
    if (!apiKey) {
      return {
        ok: false,
        message: 'Kein API-Key angegeben oder gespeichert.',
        modelCount: 0,
        models: CLAUDE_MODELS,
      };
    }

    try {
      const liveModels = await this.fetchLiveAnthropicModels(apiKey);
      const liveCount = liveModels.filter((m) => m.source === 'live').length;

      // Update cache if testing the currently stored key (or no override)
      if (!overrideApiKey?.trim()) {
        this.cachedModels = liveModels;
        this.cachedAt = Date.now();
        this.cachedForKeyFingerprint = this.keyStore.resolveAnthropicApiKey().masked ?? 'set';
      }

      return {
        ok: true,
        message: `Verbindung erfolgreich! ${liveCount} aktive Claude-Modelle live von Anthropic geladen.`,
        modelCount: liveCount,
        models: liveModels,
      };
    } catch (err) {
      let detail = err instanceof Error ? err.message : String(err);
      if (detail.includes('401') || detail.toLowerCase().includes('authentication')) {
        detail = 'API-Key wurde von Anthropic abgelehnt (401 Unauthorized). Bitte prüfe den Schlüssel.';
      } else if (detail.includes('403')) {
        detail = 'Zugriff verweigert (403 Forbidden). Prüfe Workspace-Berechtigungen oder Guthaben.';
      }
      return {
        ok: false,
        message: detail,
        modelCount: 0,
        models: CLAUDE_MODELS,
      };
    }
  }
}
