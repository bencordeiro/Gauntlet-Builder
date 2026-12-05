/** The optional sections a prompt can be split into, in display order. */
export const SECTIONS = [
  {
    key: 'goal',
    label: 'Goal',
    hint: 'The outcome you are after, and why it matters.',
    placeholder: 'e.g. Users can export their invoices without contacting support.',
  },
  {
    key: 'context',
    label: 'Context',
    hint: 'Background the AI needs: codebase, stack, files, links, what already exists.',
    placeholder: 'e.g. React + Vite app, invoices live in src/billing/. There is an old CSV export that is broken.',
  },
  {
    key: 'constraints',
    label: 'Constraints',
    hint: 'Must and must-not rules: tech, style, limits, things not to touch.',
    placeholder: 'e.g. No new dependencies. Do not change the database schema.',
  },
  {
    key: 'doneWhen',
    label: 'Done when',
    hint: 'How you will know it worked: tests, checks, proof.',
    placeholder: 'e.g. Export works for 10k invoices in under 5s, existing tests pass, a new test covers the export.',
  },
] as const;

export type SectionKey = (typeof SECTIONS)[number]['key'];

export interface PromptEntry {
  id: string;
  name: string;
  prompt: string;
  sections: Record<SectionKey, string>;
  /** The generated Gauntlet Loop prompt ('' until one has been made). */
  output: string;
  /** Snapshot of the inputs the output was made from, to flag stale output. */
  outputSource: string;
  createdAt: number;
  updatedAt: number;
}

export interface Settings {
  /** OpenAI-compatible base URL, e.g. http://10.0.0.10:8000/v1 */
  baseUrl: string;
  model: string;
  apiKey: string;
  temperature: number;
  /** 0 leaves the limit to the server. */
  maxTokens: number;
  /** Route requests through the Vite dev server, for servers without CORS. */
  useProxy: boolean;
  /** null means "use the built-in system prompt". */
  systemPrompt: string | null;
}

export type Theme = 'auto' | 'light' | 'dark';
