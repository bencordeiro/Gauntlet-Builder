import { SECTIONS, type PromptEntry, type SectionKey } from './types';

let counter = 0;

export function newId(): string {
  counter += 1;
  return `${Date.now().toString(36)}-${counter.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function emptySections(): Record<SectionKey, string> {
  return Object.fromEntries(SECTIONS.map((s) => [s.key, ''])) as Record<SectionKey, string>;
}

export function createEntry(now = Date.now()): PromptEntry {
  return {
    id: newId(),
    name: '',
    prompt: '',
    sections: emptySections(),
    output: '',
    outputSource: '',
    createdAt: now,
    updatedAt: now,
  };
}

/** True when the entry holds anything worth keeping in the sidebar. */
export function hasContent(entry: PromptEntry): boolean {
  return (
    entry.name.trim() !== '' ||
    entry.prompt.trim() !== '' ||
    entry.output.trim() !== '' ||
    Object.values(entry.sections).some((v) => v.trim() !== '')
  );
}

/** A stable fingerprint of the inputs, used to tell whether the output is stale. */
export function inputSource(entry: PromptEntry): string {
  return JSON.stringify([entry.name.trim(), entry.prompt.trim(), SECTIONS.map((s) => entry.sections[s.key].trim())]);
}

export function entryTitle(entry: PromptEntry): string {
  if (entry.name.trim()) return entry.name.trim();
  const firstLine = entry.prompt.trim().split('\n')[0]?.trim() ?? '';
  return firstLine || 'Untitled';
}

export function relativeTime(then: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(then).toLocaleDateString();
}
