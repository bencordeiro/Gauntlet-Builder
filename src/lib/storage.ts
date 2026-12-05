/**
 * Everything lives in localStorage: no account, no backend.
 * Reads are defensive so a hand-edited or older value never crashes the app.
 */

import { emptySections } from './entries';
import { SECTIONS, type PromptEntry, type Settings, type Theme } from './types';

const KEYS = {
  entries: 'gauntlet-simple:entries',
  settings: 'gauntlet-simple:settings',
  theme: 'gauntlet-simple:theme',
  current: 'gauntlet-simple:current',
} as const;

export const DEFAULT_SETTINGS: Settings = {
  baseUrl: 'http://10.0.0.10:8000/v1',
  model: 'QwenFlash',
  apiKey: '',
  temperature: 0.3,
  maxTokens: 0,
  useProxy: true,
  systemPrompt: null,
};

function read(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? undefined : JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or unavailable: the app keeps working for this session.
  }
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

function toEntry(raw: unknown): PromptEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string') return null;
  const rawSections = (r.sections && typeof r.sections === 'object' ? r.sections : {}) as Record<string, unknown>;
  const sections = emptySections();
  for (const s of SECTIONS) sections[s.key] = str(rawSections[s.key]);
  const now = Date.now();
  return {
    id: r.id,
    name: str(r.name),
    prompt: str(r.prompt),
    sections,
    output: str(r.output),
    outputSource: str(r.outputSource),
    createdAt: num(r.createdAt, now),
    updatedAt: num(r.updatedAt, now),
  };
}

export function loadEntries(): PromptEntry[] {
  const raw = read(KEYS.entries);
  if (!Array.isArray(raw)) return [];
  return raw.map(toEntry).filter((e): e is PromptEntry => e !== null);
}

export function saveEntries(entries: PromptEntry[]): void {
  write(KEYS.entries, entries);
}

export function loadSettings(): Settings {
  const raw = read(KEYS.settings);
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };
  const r = raw as Record<string, unknown>;
  return {
    baseUrl: str(r.baseUrl) || DEFAULT_SETTINGS.baseUrl,
    model: typeof r.model === 'string' ? r.model : DEFAULT_SETTINGS.model,
    apiKey: str(r.apiKey),
    temperature: num(r.temperature, DEFAULT_SETTINGS.temperature),
    maxTokens: Math.max(0, Math.round(num(r.maxTokens, DEFAULT_SETTINGS.maxTokens))),
    useProxy: typeof r.useProxy === 'boolean' ? r.useProxy : DEFAULT_SETTINGS.useProxy,
    systemPrompt: typeof r.systemPrompt === 'string' ? r.systemPrompt : null,
  };
}

export function saveSettings(settings: Settings): void {
  write(KEYS.settings, settings);
}

export function loadTheme(): Theme {
  const raw = read(KEYS.theme);
  return raw === 'light' || raw === 'dark' ? raw : 'auto';
}

export function saveTheme(theme: Theme): void {
  write(KEYS.theme, theme);
}

export function loadCurrentId(): string | null {
  const raw = read(KEYS.current);
  return typeof raw === 'string' ? raw : null;
}

export function saveCurrentId(id: string): void {
  write(KEYS.current, id);
}
