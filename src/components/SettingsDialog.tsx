import { useEffect, useRef, useState } from 'react';

import { listModels } from '../lib/llm';
import { DEFAULT_SETTINGS } from '../lib/storage';
import { DEFAULT_SYSTEM_PROMPT } from '../lib/systemPrompt';
import type { Settings } from '../lib/types';
import { XIcon } from './Icons';

interface SettingsDialogProps {
  open: boolean;
  settings: Settings;
  onSave: (settings: Settings) => void;
  onClose: () => void;
}

type TestState = { kind: 'idle' } | { kind: 'testing' } | { kind: 'ok'; models: string[] } | { kind: 'error'; message: string };

export function SettingsDialog({ open, settings, onSave, onClose }: SettingsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="settings"
      aria-labelledby="settings-title"
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      {/* Mounted only while open, so every opening starts from the saved settings. */}
      {open && <SettingsForm settings={settings} onSave={onSave} onClose={onClose} />}
    </dialog>
  );
}

function SettingsForm({ settings, onSave, onClose }: Omit<SettingsDialogProps, 'open'>) {
  const [draft, setDraft] = useState<Settings>(settings);
  const [test, setTest] = useState<TestState>({ kind: 'idle' });

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const systemPrompt = draft.systemPrompt ?? DEFAULT_SYSTEM_PROMPT;
  const customised = draft.systemPrompt !== null && draft.systemPrompt !== DEFAULT_SYSTEM_PROMPT;

  const runTest = async () => {
    setTest({ kind: 'testing' });
    try {
      const models = await listModels(draft);
      setTest({ kind: 'ok', models });
    } catch (error) {
      setTest({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  };

  const save = () => {
    onSave({
      ...draft,
      baseUrl: draft.baseUrl.trim() || DEFAULT_SETTINGS.baseUrl,
      model: draft.model.trim(),
      // Store null when it matches the default, so future default updates apply.
      systemPrompt: customised && draft.systemPrompt?.trim() ? draft.systemPrompt : null,
    });
  };

  return (
    <form
      method="dialog"
      className="settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <header className="settings-head">
        <h2 id="settings-title">Settings</h2>
        <button type="button" className="icon-btn" aria-label="Close settings" onClick={onClose}>
          <XIcon />
        </button>
      </header>

      <div className="settings-body scrollable">
        <fieldset className="settings-group">
          <legend>Local AI</legend>
          <p className="settings-note">Any server with an OpenAI-compatible API: llama.cpp, vLLM, LM Studio, Ollama.</p>

          <div className="form-row">
            <label htmlFor="set-url">Server URL</label>
            <input
              id="set-url"
              className="input mono"
              type="url"
              spellCheck={false}
              placeholder="http://localhost:8080/v1"
              value={draft.baseUrl}
              onChange={(e) => set('baseUrl', e.target.value)}
            />
          </div>

          <div className="form-row">
            <label htmlFor="set-model">Model</label>
            <div className="input-with-btn">
              <input
                id="set-model"
                className="input mono"
                type="text"
                spellCheck={false}
                list="model-options"
                placeholder="Leave empty to use the server default"
                value={draft.model}
                onChange={(e) => set('model', e.target.value)}
              />
              <button type="button" className="btn btn-secondary" onClick={runTest} disabled={test.kind === 'testing'}>
                {test.kind === 'testing' ? 'Checking…' : 'Test connection'}
              </button>
            </div>
            <datalist id="model-options">
              {test.kind === 'ok' && test.models.map((m) => <option key={m} value={m} />)}
            </datalist>
            {test.kind === 'ok' && (
              <div className="test-result is-ok" role="status">
                Connected.{' '}
                {test.models.length > 0 ? (
                  <>
                    Models:{' '}
                    {test.models.map((m, i) => (
                      <span key={m}>
                        {i > 0 && ', '}
                        <button type="button" className="link-btn mono" onClick={() => set('model', m)}>
                          {m}
                        </button>
                      </span>
                    ))}
                  </>
                ) : (
                  'The server listed no models.'
                )}
              </div>
            )}
            {test.kind === 'error' && (
              <div className="test-result is-error" role="alert">
                {test.message}
              </div>
            )}
          </div>

          <div className="form-row">
            <label htmlFor="set-key">
              API key <span className="optional">optional</span>
            </label>
            <input
              id="set-key"
              className="input mono"
              type="password"
              autoComplete="off"
              placeholder="Only if your server requires one"
              value={draft.apiKey}
              onChange={(e) => set('apiKey', e.target.value)}
            />
          </div>

          <div className="form-grid">
            <div className="form-row">
              <label htmlFor="set-temp">Temperature</label>
              <input
                id="set-temp"
                className="input"
                type="number"
                min={0}
                max={2}
                step={0.1}
                value={draft.temperature}
                onChange={(e) => set('temperature', e.target.value === '' ? 0 : Number(e.target.value))}
              />
            </div>
            <div className="form-row">
              <label htmlFor="set-max">
                Max tokens <span className="optional">0 = server default</span>
              </label>
              <input
                id="set-max"
                className="input"
                type="number"
                min={0}
                step={256}
                value={draft.maxTokens}
                onChange={(e) => set('maxTokens', Math.max(0, Math.round(Number(e.target.value) || 0)))}
              />
            </div>
          </div>

          <label className="check-row">
            <input type="checkbox" checked={draft.useProxy} onChange={(e) => set('useProxy', e.target.checked)} />
            <span>
              <strong>Route through the dev server</strong>
              <span className="settings-note">
                Needed when the AI server does not send CORS headers (llama.cpp usually doesn't). Works with{' '}
                <code>npm run dev</code> and <code>npm run preview</code>.
              </span>
            </span>
          </label>
        </fieldset>

        <fieldset className="settings-group">
          <legend>
            System prompt {customised && <span className="badge">Customised</span>}
          </legend>
          <p className="settings-note">
            The instructions sent with every request. They tell the AI exactly how to turn your prompt into a Gauntlet
            Loop. Your prompt and sections are sent separately as the user message.
          </p>
          <textarea
            id="set-system"
            aria-label="System prompt"
            className="textarea mono system-prompt"
            spellCheck={false}
            value={systemPrompt}
            onChange={(e) => set('systemPrompt', e.target.value)}
          />
          <div className="row">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!customised}
              onClick={() => set('systemPrompt', null)}
            >
              Reset to default
            </button>
            <span className="settings-note">{systemPrompt.length.toLocaleString()} characters</span>
          </div>
        </fieldset>
      </div>

      <footer className="settings-foot">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary">
          Save
        </button>
      </footer>
    </form>
  );
}
