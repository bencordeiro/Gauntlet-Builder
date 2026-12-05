import { useCallback, useEffect, useRef, useState } from 'react';

import { Editor } from './components/Editor';
import { Output, type Notice, type RunPhase } from './components/Output';
import { SettingsDialog } from './components/SettingsDialog';
import { Sidebar } from './components/Sidebar';
import { createEntry, hasContent, inputSource } from './lib/entries';
import { streamChat } from './lib/llm';
import {
  loadCurrentId,
  loadEntries,
  loadSettings,
  loadTheme,
  saveCurrentId,
  saveEntries,
  saveSettings,
  saveTheme,
} from './lib/storage';
import { buildUserMessage, DEFAULT_SYSTEM_PROMPT } from './lib/systemPrompt';
import type { PromptEntry, SectionKey, Settings, Theme } from './lib/types';

interface Run {
  entryId: string;
  phase: RunPhase;
  reasoning: string;
  controller: AbortController;
}

function initialState(): { entries: PromptEntry[]; currentId: string } {
  const entries = loadEntries();
  const lastId = loadCurrentId();
  if (lastId && entries.some((e) => e.id === lastId)) return { entries, currentId: lastId };
  const blank = createEntry();
  return { entries: [blank, ...entries], currentId: blank.id };
}

function hostLabel(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return baseUrl || 'no server set';
  }
}

export default function App() {
  const [init] = useState(initialState);
  const [entries, setEntries] = useState<PromptEntry[]>(init.entries);
  const [currentId, setCurrentId] = useState(init.currentId);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const [notices, setNotices] = useState<Record<string, Notice | undefined>>({});
  const [promptMissing, setPromptMissing] = useState(false);

  const promptRef = useRef<HTMLTextAreaElement>(null);
  const outputRef = useRef<HTMLDivElement>(null);
  const entriesRef = useRef(entries);

  const current = entries.find((e) => e.id === currentId) ?? entries[0];

  /* ---------------------------------------------------------------- *
   * Persistence
   * ---------------------------------------------------------------- */

  useEffect(() => {
    entriesRef.current = entries;
    const timer = window.setTimeout(() => saveEntries(entries.filter(hasContent)), 250);
    return () => window.clearTimeout(timer);
  }, [entries]);

  useEffect(() => {
    const flush = () => saveEntries(entriesRef.current.filter(hasContent));
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  useEffect(() => saveCurrentId(currentId), [currentId]);

  useEffect(() => {
    saveTheme(theme);
    const root = document.documentElement;
    if (theme === 'auto') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', theme);
  }, [theme]);

  /* ---------------------------------------------------------------- *
   * Entry editing
   * ---------------------------------------------------------------- */

  const patchEntry = useCallback((id: string, patch: Partial<PromptEntry>) => {
    setEntries((list) => list.map((e) => (e.id === id ? { ...e, ...patch, updatedAt: Date.now() } : e)));
  }, []);

  const setNotice = (id: string, notice: Notice | undefined) => setNotices((n) => ({ ...n, [id]: notice }));

  const onChange = (patch: Partial<Pick<PromptEntry, 'name' | 'prompt'>>) => {
    if (patch.prompt?.trim()) setPromptMissing(false);
    patchEntry(current.id, patch);
  };

  const onSectionChange = (key: SectionKey, value: string) => {
    patchEntry(current.id, { sections: { ...current.sections, [key]: value } });
  };

  /** Switch entries, dropping any blank entry left behind. */
  const select = (id: string, extra?: PromptEntry) => {
    setPromptMissing(false);
    setCurrentId(id);
    setEntries((list) => {
      const next = extra ? [extra, ...list] : list;
      return next.filter((e) => e.id === id || hasContent(e) || e.id === run?.entryId);
    });
  };

  const onNew = () => {
    if (!hasContent(current)) {
      promptRef.current?.focus();
      return;
    }
    const blank = createEntry();
    select(blank.id, blank);
    window.requestAnimationFrame(() => promptRef.current?.focus());
  };

  const onDelete = (id: string) => {
    if (run?.entryId === id) run.controller.abort();
    const remaining = entries.filter((e) => e.id !== id && hasContent(e));
    setNotice(id, undefined);
    if (id !== currentId) {
      setEntries((list) => list.filter((e) => e.id !== id));
      return;
    }
    const next = [...remaining].sort((a, b) => b.createdAt - a.createdAt)[0];
    if (next) {
      setEntries(remaining);
      setCurrentId(next.id);
    } else {
      const blank = createEntry();
      setEntries([blank]);
      setCurrentId(blank.id);
    }
  };

  /* ---------------------------------------------------------------- *
   * Generation
   * ---------------------------------------------------------------- */

  const make = async () => {
    const entry = current;
    if (!entry.prompt.trim()) {
      setPromptMissing(true);
      promptRef.current?.focus();
      return;
    }
    if (run) return;

    const id = entry.id;
    const controller = new AbortController();
    const previous = { output: entry.output, outputSource: entry.outputSource };
    const source = inputSource(entry);
    let streamed = '';

    setNotice(id, undefined);
    setRun({ entryId: id, phase: 'connecting', reasoning: '', controller });
    patchEntry(id, { output: '' });
    window.requestAnimationFrame(() => outputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));

    try {
      const answer = await streamChat(
        settings,
        [
          { role: 'system', content: settings.systemPrompt ?? DEFAULT_SYSTEM_PROMPT },
          { role: 'user', content: buildUserMessage(entry) },
        ],
        {
          onReasoning: (reasoning) =>
            setRun((r) => (r && r.entryId === id ? { ...r, reasoning, phase: r.phase === 'writing' ? 'writing' : 'thinking' } : r)),
          onContent: (text) => {
            if (!text || text === streamed) return;
            streamed = text;
            setRun((r) => (r && r.entryId === id && r.phase !== 'writing' ? { ...r, phase: 'writing' } : r));
            setEntries((list) => list.map((e) => (e.id === id ? { ...e, output: text } : e)));
          },
        },
        controller.signal,
      );
      patchEntry(id, { output: answer, outputSource: source });
    } catch (error) {
      const stopped = controller.signal.aborted;
      if (streamed.trim()) {
        // Keep what arrived, but flag it as incomplete.
        patchEntry(id, { output: streamed, outputSource: '' });
        setNotice(id, {
          kind: stopped ? 'stopped' : 'error',
          message: stopped
            ? 'Stopped. What is shown is only part of the Gauntlet prompt.'
            : `${error instanceof Error ? error.message : String(error)} What is shown is only part of the Gauntlet prompt.`,
        });
      } else {
        patchEntry(id, previous);
        if (!stopped) setNotice(id, { kind: 'error', message: error instanceof Error ? error.message : String(error) });
      }
    } finally {
      setRun(null);
    }
  };

  const stop = () => run?.controller.abort();

  /* ---------------------------------------------------------------- *
   * Render
   * ---------------------------------------------------------------- */

  const listed = entries
    .filter((e) => hasContent(e) || e.id === currentId)
    .sort((a, b) => b.createdAt - a.createdAt);

  const running = run?.entryId === current.id;
  const notice = notices[current.id] ?? null;
  const stale = Boolean(current.output) && !running && !notice && current.outputSource !== inputSource(current);
  const modelName = settings.model.trim() || 'the model';
  const modelLabel = `${settings.model.trim() || 'default model'} · ${hostLabel(settings.baseUrl)}`;

  return (
    <div className="app">
      <Sidebar
        entries={listed}
        currentId={current.id}
        runningId={run?.entryId ?? null}
        theme={theme}
        onSelect={(id) => id !== currentId && select(id)}
        onNew={onNew}
        onDelete={onDelete}
        onOpenSettings={() => setSettingsOpen(true)}
        onThemeChange={setTheme}
      />

      <main className="main scrollable">
        <div className="page">
          <Editor
            key={current.id}
            entry={current}
            promptRef={promptRef}
            running={running}
            busyElsewhere={run !== null && !running}
            promptMissing={promptMissing}
            modelLabel={modelLabel}
            onChange={onChange}
            onSectionChange={onSectionChange}
            onMake={make}
            onStop={stop}
            onOpenSettings={() => setSettingsOpen(true)}
          />
          <div ref={outputRef} className="output-anchor">
            <Output
              output={current.output}
              phase={running ? run.phase : null}
              reasoning={running ? run.reasoning : ''}
              notice={notice}
              stale={stale}
              modelName={modelName}
              onRemake={make}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          </div>
        </div>
      </main>

      <SettingsDialog
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={(next) => {
          setSettings(next);
          saveSettings(next);
          setSettingsOpen(false);
        }}
      />
    </div>
  );
}
