import { useState, type KeyboardEvent, type RefObject } from 'react';

import { SECTIONS, type PromptEntry, type SectionKey } from '../lib/types';
import { PlusIcon, SparkIcon, StopIcon, XIcon } from './Icons';

interface EditorProps {
  entry: PromptEntry;
  promptRef: RefObject<HTMLTextAreaElement | null>;
  running: boolean;
  /** Another entry is generating, so this one has to wait. */
  busyElsewhere: boolean;
  promptMissing: boolean;
  modelLabel: string;
  onChange: (patch: Partial<Pick<PromptEntry, 'name' | 'prompt'>>) => void;
  onSectionChange: (key: SectionKey, value: string) => void;
  onMake: () => void;
  onStop: () => void;
  onOpenSettings: () => void;
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

export function Editor({
  entry,
  promptRef,
  running,
  busyElsewhere,
  promptMissing,
  modelLabel,
  onChange,
  onSectionChange,
  onMake,
  onStop,
  onOpenSettings,
}: EditorProps) {
  // Sections the user opened this visit. Sections with text are always shown.
  const [opened, setOpened] = useState<SectionKey[]>([]);
  const shown = SECTIONS.filter((s) => opened.includes(s.key) || entry.sections[s.key].trim() !== '');
  const hidden = SECTIONS.filter((s) => !shown.includes(s));

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      if (!running) onMake();
    }
  };

  const openSection = (key: SectionKey) => {
    setOpened((list) => [...list, key]);
    // Focus after React renders the new field.
    window.requestAnimationFrame(() => document.getElementById(`section-${key}`)?.focus());
  };

  const closeSection = (key: SectionKey) => {
    setOpened((list) => list.filter((k) => k !== key));
    onSectionChange(key, '');
  };

  return (
    <section className="editor" aria-label="Prompt" onKeyDown={onKeyDown}>
      <label className="visually-hidden" htmlFor="project-name">
        Project name (optional)
      </label>
      <input
        id="project-name"
        className="name-input"
        type="text"
        placeholder="Project name (optional)"
        autoComplete="off"
        value={entry.name}
        onChange={(e) => onChange({ name: e.target.value })}
      />

      <div className="field">
        <div className="field-head">
          <label htmlFor="main-prompt" className="field-label">
            Your prompt <span className="required">required</span>
          </label>
          <span className="field-hint">What you want the AI session to do. Write it however you normally would.</span>
        </div>
        <textarea
          id="main-prompt"
          ref={promptRef}
          className={`textarea textarea-main${promptMissing ? ' is-invalid' : ''}`}
          placeholder="e.g. Add CSV export to the invoices page. It should respect the current filters and handle large accounts."
          value={entry.prompt}
          aria-invalid={promptMissing || undefined}
          aria-describedby={promptMissing ? 'prompt-error' : undefined}
          onChange={(e) => onChange({ prompt: e.target.value })}
        />
        {promptMissing && (
          <p id="prompt-error" className="field-error" role="alert">
            Write your prompt first. It is the one thing the Gauntlet can't be made without.
          </p>
        )}
      </div>

      {shown.map((section) => (
        <div className="field field-optional" key={section.key}>
          <div className="field-head">
            <label htmlFor={`section-${section.key}`} className="field-label">
              {section.label}
            </label>
            <span className="field-hint">{section.hint}</span>
            <button
              type="button"
              className="icon-btn field-remove"
              aria-label={`Remove ${section.label}`}
              title={`Remove ${section.label}`}
              onClick={() => closeSection(section.key)}
            >
              <XIcon size={14} />
            </button>
          </div>
          <textarea
            id={`section-${section.key}`}
            className="textarea"
            placeholder={section.placeholder}
            value={entry.sections[section.key]}
            onChange={(e) => onSectionChange(section.key, e.target.value)}
          />
        </div>
      ))}

      {hidden.length > 0 && (
        <div className="add-sections">
          <span className="add-sections-label">Optional</span>
          {hidden.map((section) => (
            <button
              key={section.key}
              type="button"
              className="chip"
              title={section.hint}
              onClick={() => openSection(section.key)}
            >
              <PlusIcon size={13} />
              {section.label}
            </button>
          ))}
        </div>
      )}

      <div className="make-row">
        {running ? (
          <button type="button" className="btn btn-danger btn-lg" onClick={onStop}>
            <StopIcon />
            Stop
          </button>
        ) : (
          <button type="button" className="btn btn-primary btn-lg" onClick={onMake} disabled={busyElsewhere}>
            <SparkIcon />
            {entry.output ? 'Remake Gauntlet' : 'Make Gauntlet'}
          </button>
        )}
        <span className="make-hint">
          {busyElsewhere ? (
            'Another prompt is being made. Stop it or wait for it to finish.'
          ) : (
            <>
              <kbd>{isMac ? '⌘' : 'Ctrl'}</kbd> + <kbd>Enter</kbd>
            </>
          )}
        </span>
        <span className="spacer" />
        <button type="button" className="model-chip" onClick={onOpenSettings} title="Change the AI in Settings">
          <span className="model-dot" aria-hidden="true" />
          {modelLabel}
        </button>
      </div>
    </section>
  );
}
