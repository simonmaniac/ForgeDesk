import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  PERMISSION_PROFILES,
  type EffortLevel,
  type ModelDefinition,
  type PermissionProfile,
  type ResponseStyle,
  type SettingsStatusDto,
} from '@forgedesk/shared';
import { api } from '../api/client';
import { EffortSelector } from './EffortSelector';
import { PERMISSION_PROFILE_META } from './format';

interface SettingsModalProps {
  settings: SettingsStatusDto;
  models: ModelDefinition[];
  modelsSource: 'live' | 'fallback';
  onClose: () => void;
  onUpdated: (next: SettingsStatusDto) => void;
  onModelsLoaded: (models: ModelDefinition[], source: 'live' | 'fallback') => void;
}

export function SettingsModal({
  settings,
  models,
  modelsSource,
  onClose,
  onUpdated,
  onModelsLoaded,
}: SettingsModalProps) {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [monthlyBudget, setMonthlyBudget] = useState(String(settings.monthlyBudgetUsd));
  const [defaultModel, setDefaultModel] = useState(settings.defaultModel);
  const [defaultEffort, setDefaultEffort] = useState<EffortLevel>(settings.defaultEffort || 'medium');
  const [defaultPermissionProfile, setDefaultPermissionProfile] = useState<PermissionProfile>(
    settings.defaultPermissionProfile,
  );
  const [responseStyle, setResponseStyle] = useState<ResponseStyle>(
    settings.responseStyle || 'compact',
  );
  const [coordMaxBudget, setCoordMaxBudget] = useState(
    String(settings.coordinatorMaxBudgetUsd ?? 1.5),
  );
  const [coordMaxTurns, setCoordMaxTurns] = useState(String(settings.coordinatorMaxTurns ?? 8));
  const [workerMaxBudget, setWorkerMaxBudget] = useState(String(settings.workerMaxBudgetUsd ?? 5));
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleTestKey = async (overrideKey?: string) => {
    setTesting(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.testApiKey(overrideKey ?? (apiKeyInput.trim() || undefined));
      if (res.ok) {
        onModelsLoaded(res.models, 'live');
        setFeedback(res.message);
      } else {
        setError(res.message);
      }
      return res.ok;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verbindungstest fehlgeschlagen.');
      return false;
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const budgetNum = Number(monthlyBudget);
    const coordBudgetNum = Number(coordMaxBudget);
    const coordTurnsNum = Number(coordMaxTurns);
    const workerBudgetNum = Number(workerMaxBudget);

    if (!Number.isFinite(budgetNum) || budgetNum <= 0) {
      setError('Bitte gib ein gültiges Monatsbudget in USD an.');
      return;
    }
    if (
      !Number.isFinite(coordBudgetNum) ||
      coordBudgetNum < 0 ||
      !Number.isFinite(workerBudgetNum) ||
      workerBudgetNum < 0 ||
      !Number.isFinite(coordTurnsNum) ||
      coordTurnsNum < 0
    ) {
      setError('Schutzlimits müssen 0 (= deaktiviert) oder größer sein.');
      return;
    }

    setSaving(true);
    setError(null);
    setFeedback(null);

    try {
      const enteredKey = apiKeyInput.trim();
      const updated = await api.updateSettings({
        anthropicApiKey: enteredKey || undefined,
        monthlyBudgetUsd: budgetNum,
        defaultModel,
        defaultEffort,
        defaultPermissionProfile,
        responseStyle,
        coordinatorMaxBudgetUsd: coordBudgetNum,
        coordinatorMaxTurns: Math.round(coordTurnsNum),
        workerMaxBudgetUsd: workerBudgetNum,
      });
      setApiKeyInput('');
      onUpdated(updated);

      // Automatically verify connection & refresh live models whenever a key is configured
      if (enteredKey || updated.anthropicKeyConfigured) {
        const testRes = await api.testApiKey();
        if (testRes.ok) {
          onModelsLoaded(testRes.models, 'live');
          setFeedback(`Gespeichert · ${testRes.message}`);
        } else {
          setError(`Einstellungen gespeichert, aber API-Key-Test fehlgeschlagen: ${testRes.message}`);
        }
      } else {
        setFeedback('Einstellungen wurden lokal gespeichert.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async () => {
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const updated = await api.updateSettings({ clearAnthropicApiKey: true });
      onUpdated(updated);
      const refreshed = await api.getModels(true);
      onModelsLoaded(refreshed.models, refreshed.source);
      setFeedback('Gespeicherter API-Key wurde entfernt.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Entfernen fehlgeschlagen.');
    } finally {
      setSaving(false);
    }
  };

  const hasModelOption = models.some((m) => m.id === defaultModel);

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-lg max-h-[90vh] rounded-xl bg-[#1b1a18] border border-white/[0.12] shadow-2xl overflow-hidden flex flex-col">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-[15px] font-semibold text-[#f2f0ea]">Einstellungen & API-Keys</h2>
            <p className="text-[12px] text-[#8a867e] mt-0.5">
              Keys werden AES-256-GCM-verschlüsselt außerhalb des Git-Repos gespeichert.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#8a867e] hover:text-[#eceae4] hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-4 overflow-y-auto">
          {error && (
            <div className="p-3 rounded-lg bg-[#d9655b]/12 border border-[#d9655b]/30 text-[12.5px] text-[#e88c84] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {feedback && (
            <div className="p-3 rounded-lg bg-[#5ea87d]/12 border border-[#5ea87d]/30 text-[12.5px] text-[#7cc89c] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{feedback}</span>
            </div>
          )}

          {/* Anthropic Key Section */}
          <div className="p-3.5 rounded-lg bg-[#141413] border border-white/[0.08] space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[12.5px] font-medium text-[#eceae4]">
                <KeyRound className="w-4 h-4 text-[#d97757]" />
                Anthropic API-Key (Claude Agent SDK)
              </div>
              {settings.anthropicKeyConfigured ? (
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#5ea87d]/14 text-[#74bc91]">
                  {settings.anthropicKeySource === 'store' ? 'Lokal gespeichert' : 'Aus ENV'}
                </span>
              ) : (
                <span className="text-[11px] px-2 py-0.5 rounded bg-[#d8a24a]/14 text-[#e0a853]">
                  Nicht gesetzt
                </span>
              )}
            </div>

            {settings.anthropicKeyMasked && (
              <div className="flex items-center justify-between text-[11.5px] text-[#9b978e]">
                <span className="font-mono">Aktiv: {settings.anthropicKeyMasked}</span>
                {settings.anthropicKeySource === 'store' && (
                  <button
                    type="button"
                    onClick={() => void handleClearKey()}
                    disabled={saving || testing}
                    className="inline-flex items-center gap-1 text-[#d9655b] hover:text-[#eb7f76] cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    Löschen
                  </button>
                )}
              </div>
            )}

            <div className="flex gap-2">
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={
                  settings.anthropicKeyConfigured
                    ? 'Neuen sk-ant-... Key eingeben zum Überschreiben'
                    : 'sk-ant-api03-...'
                }
                autoComplete="off"
                className="flex-1 bg-[#1b1a18] border border-white/[0.1] focus:border-[#d97757]/60 focus:outline-none rounded-lg px-3 py-2 text-[12.5px] font-mono text-[#eceae4] placeholder:text-[#66625b]"
              />
              <button
                type="button"
                onClick={() => void handleTestKey()}
                disabled={testing || saving || (!apiKeyInput.trim() && !settings.anthropicKeyConfigured)}
                title="Prüft den Key kostenlos über /v1/models und lädt alle aktuellen Modelle live"
                className="inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2 rounded-lg bg-[#262522] hover:bg-[#31302c] disabled:opacity-40 text-[12px] font-medium text-[#eceae4] transition-colors cursor-pointer"
              >
                {testing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                Key testen
              </button>
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-[#7c7870]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#5ea87d] shrink-0" />
              <span className="truncate" title={settings.dataDir}>
                Speicherort: <span className="font-mono">{settings.dataDir}</span>
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-medium text-[#d8d5ce] mb-1.5">
                Monatsbudget (USD)
              </label>
              <input
                type="number"
                step="1"
                min="1"
                value={monthlyBudget}
                onChange={(e) => setMonthlyBudget(e.target.value)}
                className="w-full bg-[#141413] border border-white/[0.1] focus:border-[#d97757]/60 focus:outline-none rounded-lg px-3 py-2 text-[13px] font-mono text-[#eceae4]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[12px] font-medium text-[#d8d5ce]">Standard-Modell</label>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded ${
                    modelsSource === 'live'
                      ? 'bg-[#5ea87d]/14 text-[#74bc91]'
                      : 'bg-white/[0.06] text-[#8a867e]'
                  }`}
                >
                  {modelsSource === 'live' ? 'Live-API' : 'Standardliste'}
                </span>
              </div>
              <select
                value={defaultModel}
                onChange={(e) => setDefaultModel(e.target.value)}
                className="w-full bg-[#141413] border border-white/[0.1] focus:border-[#d97757]/60 focus:outline-none rounded-lg px-2.5 py-2 text-[12.5px] text-[#eceae4]"
              >
                {!hasModelOption && <option value={defaultModel}>{defaultModel}</option>}
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[12px] font-medium text-[#d8d5ce]">Standard-Effort</div>
              <div className="text-[11px] text-[#7c7870]">
                Niedrig / Mittel / Hoch für neue Projekte & Threads
              </div>
            </div>
            <EffortSelector value={defaultEffort} onChange={setDefaultEffort} size="md" />
          </div>

          {/* Antwortstil (Global) */}
          <div className="p-3.5 rounded-lg bg-[#141413] border border-white/[0.08] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[12px] font-medium text-[#d8d5ce]">Antwortstil (Global)</div>
                <div className="text-[11px] text-[#7c7870]">
                  Verhindert lange Ist-Zustand-Textwände – direkt auf den Punkt
                </div>
              </div>
              <div className="inline-flex rounded-lg bg-[#1d1c1a] border border-white/[0.08] p-0.5 shrink-0">
                {(
                  [
                    { key: 'compact', label: 'Kompakt' },
                    { key: 'normal', label: 'Normal' },
                    { key: 'detailed', label: 'Ausführlich' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setResponseStyle(opt.key)}
                    className={`px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors cursor-pointer ${
                      responseStyle === opt.key
                        ? 'bg-[#d97757] text-[#141413]'
                        : 'text-[#a8a49b] hover:text-[#eceae4]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Kosten- & Runden-Schutzbremse */}
          <div className="p-3.5 rounded-lg bg-[#141413] border border-white/[0.08] space-y-2.5">
            <div>
              <div className="text-[12px] font-medium text-[#d8d5ce]">
                Kosten- & Runden-Schutzbremse
              </div>
              <div className="text-[11px] text-[#7c7870]">
                Stoppt ausufernde Tool-Schleifen automatisch (0 = kein Limit). Interne Subagents im
                Koordinator sind immer gesperrt – tiefere Analysen laufen in eigenen Threads.
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#a8a49b] mb-1">
                  Koordinator Max. ($)
                </label>
                <input
                  type="number"
                  step="0.25"
                  min="0"
                  max="100"
                  value={coordMaxBudget}
                  onChange={(e) => setCoordMaxBudget(e.target.value)}
                  className="w-full bg-[#1b1a18] border border-white/[0.1] focus:border-[#d97757]/60 focus:outline-none rounded-lg px-2.5 py-1.5 text-[12.5px] font-mono text-[#eceae4]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#a8a49b] mb-1">
                  Koordinator Max. Runden
                </label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  max="100"
                  value={coordMaxTurns}
                  onChange={(e) => setCoordMaxTurns(e.target.value)}
                  className="w-full bg-[#1b1a18] border border-white/[0.1] focus:border-[#d97757]/60 focus:outline-none rounded-lg px-2.5 py-1.5 text-[12.5px] font-mono text-[#eceae4]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#a8a49b] mb-1">
                  Worker-Thread Max. ($)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="100"
                  value={workerMaxBudget}
                  onChange={(e) => setWorkerMaxBudget(e.target.value)}
                  className="w-full bg-[#1b1a18] border border-white/[0.1] focus:border-[#d97757]/60 focus:outline-none rounded-lg px-2.5 py-1.5 text-[12.5px] font-mono text-[#eceae4]"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[#d8d5ce] mb-1.5">
              Standard-Berechtigungsprofil für neue Projekte
            </label>
            <select
              value={defaultPermissionProfile}
              onChange={(e) => setDefaultPermissionProfile(e.target.value as PermissionProfile)}
              className="w-full bg-[#141413] border border-white/[0.1] focus:border-[#d97757]/60 focus:outline-none rounded-lg px-2.5 py-2 text-[12.5px] text-[#eceae4]"
            >
              {PERMISSION_PROFILES.map((prof) => (
                <option key={prof} value={prof}>
                  {PERMISSION_PROFILE_META[prof].label}
                </option>
              ))}
            </select>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg text-[12.5px] text-[#a8a49b] hover:text-[#eceae4] hover:bg-white/[0.05] cursor-pointer"
            >
              Schließen
            </button>
            <button
              type="submit"
              disabled={saving || testing}
              className="px-4 py-2 rounded-lg bg-[#d97757] hover:bg-[#e48667] disabled:opacity-50 text-[#141413] text-[12.5px] font-semibold transition-colors cursor-pointer"
            >
              {saving ? 'Speichere & prüfe…' : 'Speichern & prüfen'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
