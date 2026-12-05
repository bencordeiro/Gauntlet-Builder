import { useEffect, useState } from 'react';

import { entryTitle, relativeTime } from '../lib/entries';
import type { PromptEntry, Theme } from '../lib/types';
import { AutoIcon, GearIcon, LoopIcon, MoonIcon, PlusIcon, SunIcon, TrashIcon } from './Icons';

interface SidebarProps {
  entries: PromptEntry[];
  currentId: string;
  runningId: string | null;
  theme: Theme;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onOpenSettings: () => void;
  onThemeChange: (theme: Theme) => void;
}

const THEMES: { value: Theme; label: string; icon: typeof SunIcon }[] = [
  { value: 'light', label: 'Light theme', icon: SunIcon },
  { value: 'dark', label: 'Dark theme', icon: MoonIcon },
  { value: 'auto', label: 'Match system theme', icon: AutoIcon },
];

export function Sidebar({
  entries,
  currentId,
  runningId,
  theme,
  onSelect,
  onNew,
  onDelete,
  onOpenSettings,
  onThemeChange,
}: SidebarProps) {
  // Delete takes two clicks: the first arms it, the second confirms.
  const [armedId, setArmedId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!armedId) return;
    const timer = window.setTimeout(() => setArmedId(null), 3000);
    return () => window.clearTimeout(timer);
  }, [armedId]);

  return (
    <aside className="sidebar" aria-label="Saved prompts">
      <div className="brand">
        <span className="brand-mark">
          <LoopIcon size={18} />
        </span>
        <span className="brand-text">
          <span className="brand-name">Gauntlet</span>
          <span className="brand-sub">Prompt in, loop out</span>
        </span>
      </div>

      <button type="button" className="btn btn-primary btn-block" onClick={onNew}>
        <PlusIcon />
        New prompt
      </button>

      <div className="sidebar-label">Saved prompts</div>
      <nav className="entry-list scrollable">
        {entries.length === 0 ? (
          <p className="entry-empty">Nothing saved yet. Prompts save automatically as you type.</p>
        ) : (
          <ul>
            {entries.map((entry) => {
              const active = entry.id === currentId;
              const running = entry.id === runningId;
              const armed = entry.id === armedId;
              const title = entryTitle(entry);
              return (
                <li key={entry.id} className={`entry${active ? ' is-active' : ''}`}>
                  <button
                    type="button"
                    className="entry-main"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => onSelect(entry.id)}
                  >
                    <span className="entry-title">{title}</span>
                    <span className="entry-meta">
                      {running ? (
                        <span className="entry-status is-running">Making…</span>
                      ) : entry.output ? (
                        <span className="entry-status is-ready">Gauntlet ready</span>
                      ) : (
                        <span className="entry-status">Draft</span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{relativeTime(entry.updatedAt, now)}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`entry-delete${armed ? ' is-armed' : ''}`}
                    aria-label={armed ? `Confirm delete ${title}` : `Delete ${title}`}
                    title={armed ? 'Click again to delete' : 'Delete'}
                    onClick={() => {
                      if (armed) {
                        setArmedId(null);
                        onDelete(entry.id);
                      } else {
                        setArmedId(entry.id);
                      }
                    }}
                  >
                    {armed ? 'Delete?' : <TrashIcon size={14} />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      <div className="sidebar-footer">
        <button type="button" className="btn btn-ghost" onClick={onOpenSettings}>
          <GearIcon />
          Settings
        </button>
        <div className="theme-switch" role="radiogroup" aria-label="Theme">
          {THEMES.map(({ value, label, icon: ThemeIcon }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={theme === value}
              aria-label={label}
              title={label}
              className={theme === value ? 'is-on' : undefined}
              onClick={() => onThemeChange(value)}
            >
              <ThemeIcon size={14} />
            </button>
          ))}
        </div>
      </div>
    </aside>
  );
}
