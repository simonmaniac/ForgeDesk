import { useState, type FormEvent } from 'react';
import { CheckCircle2, KeyRound, ShieldCheck, Trash2, X } from 'lucide-react';
import {
  PERMISSION_PROFILES,
  type ModelDefinition,
  type PermissionProfile,
  type SettingsStatusDto,
} from '@forgedesk/shared';
import { api } from '../api/client';
import { PERMISSION_PROFILE_META } from './format';

interface SettingsModalProps {
  settings: SettingsStatusDto;
  models: ModelDefinition[];
  onClose: () => void;
  onUpdated: (next: SettingsStatusDto) => void;
}

export function SettingsModal({ settings, models, onClose, onUpdated }: SettingsModalProps) {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [monthlyBudget, setMonthlyBudget] = useState(String(settings.monthlyBudgetUsd));
  const [defaultModel, setDefaultModel] = useState(settings.defaultModel);
  const [defaultPermissionProfile, setDefaultPermissionProfile] = useState<PermissionProfile>(
    settings.defaultPermissionProfile,
  );
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const budgetNum = Number(monthlyBudget);
    if (!Number.isFinite(budgetNum) || budgetNum <= 0) {
      setError('Bitte gib ein gültiges Monatsbudget in USD an.');
      return;
    }

    setSaving(true);
    setError(null);
    setFeedback(null);

    try {
      const updated = await api.updateSettings({
        anthropicApiKey: apiKeyInput.trim() || undefined,
        monthlyBudgetUsd: budgetNum,
        defaultModel,
        defaultPermissionProfile,
      });
      setApiKeyInput('');
      onUpdated(updated);
      setFeedback('Einstellungen wurden lokal gespeichert.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async () => {
    setSaving(true);
    setError(null);
    try {
      const updated = await api.updateSettings({ clearAnthropicApiKey: true });
      onUpdated(updated);
      setFeedback('Gespeicherter API-Key wurde entfernt.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Entfernen fehlgeschlagen.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-xl bg-[#1b1a18] border border-white/[0.12] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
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

        <form onSubmit={handleSave} className="p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-[#d9655b]/12 border border-[#d9655b]/30 text-[12.5px] text-[#e88c84]">
              {error}
            </div>
          )}
          {feedback && (
            <div className="p-3 rounded-lg bg-[#5ea87d]/12 border border-[#5ea87d]/30 text-[12.5px] text-[#7cc89c] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {feedback}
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
                    disabled={saving}
                    className="inline-flex items-center gap-1 text-[#d9655b] hover:text-[#eb7f76] cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    Löschen
                  </button>
                )}
              </div>
            )}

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
              className="w-full bg-[#1b1a18] border border-white/[0.1] focus:border-[#d97757]/60 focus:outline-none rounded-lg px-3 py-2 text-[12.5px] font-mono text-[#eceae4] placeholder:text-[#66625b]"
            />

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
              <label className="block text-[12px] font-medium text-[#d8d5ce] mb-1.5">
                Standard-Modell
              </label>
              <select
                value={defaultModel}
                onChange={(e) => setDefaultModel(e.target.value)}
                className="w-full bg-[#141413] border border-white/[0.1] focus:border-[#d97757]/60 focus:outline-none rounded-lg px-2.5 py-2 text-[12.5px] text-[#eceae4]"
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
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
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-[#d97757] hover:bg-[#e48667] disabled:opacity-50 text-[#141413] text-[12.5px] font-semibold transition-colors cursor-pointer"
            >
              {saving ? 'Speichere…' : 'Einstellungen speichern'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
