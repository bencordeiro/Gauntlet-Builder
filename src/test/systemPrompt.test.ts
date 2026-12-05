import { describe, expect, it } from 'vitest';

import { createEntry } from '../lib/entries';
import { buildUserMessage, DEFAULT_SYSTEM_PROMPT } from '../lib/systemPrompt';

describe('buildUserMessage', () => {
  it('tags every field and marks empty ones', () => {
    const entry = createEntry();
    entry.prompt = '  Fix the login bug.  ';
    entry.sections.doneWhen = 'A test reproduces it and now passes.';

    const message = buildUserMessage(entry);

    expect(message).toContain('<project_name>\n(not provided)\n</project_name>');
    expect(message).toContain('<request>\nFix the login bug.\n</request>');
    expect(message).toContain('<goal>\n(not provided)\n</goal>');
    expect(message).toContain('<done_when>\nA test reproduces it and now passes.\n</done_when>');
    expect(message.indexOf('<request>')).toBeLessThan(message.indexOf('<goal>'));
  });

  it('keeps multi-line input intact', () => {
    const entry = createEntry();
    entry.prompt = 'Line one\n\n- bullet\n- `code`';
    expect(buildUserMessage(entry)).toContain('<request>\nLine one\n\n- bullet\n- `code`\n</request>');
  });
});

describe('DEFAULT_SYSTEM_PROMPT', () => {
  it('names every tag the user message uses', () => {
    for (const tag of ['project_name', 'request', 'goal', 'context', 'constraints', 'done_when']) {
      expect(DEFAULT_SYSTEM_PROMPT).toContain(`<${tag}>`);
    }
  });

  it('carries the core gauntlet rules and the full template', () => {
    for (const heading of [
      '# Gauntlet Loop:',
      '## The request',
      '## Objective',
      '## Context',
      '## Constraints',
      '## The bar',
      '## Roles',
      '## The loop',
      '## Rules',
      '## Round report',
      '## Final report',
      '## Begin',
    ]) {
      expect(DEFAULT_SYSTEM_PROMPT).toContain(heading);
    }
    expect(DEFAULT_SYSTEM_PROMPT).toContain('Reaching the round limit is not success.');
    expect(DEFAULT_SYSTEM_PROMPT).toContain('A false APPROVED is the only real failure.');
    expect(DEFAULT_SYSTEM_PROMPT).toContain('Never use the vague word itself as a criterion or a constraint.');
  });
});
