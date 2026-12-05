import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import App from '../App';
import { loadEntries, loadSettings } from '../lib/storage';
import { DEFAULT_SYSTEM_PROMPT } from '../lib/systemPrompt';

function sse(parts: string[]): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(c) {
        for (const p of parts) c.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`));
        c.enqueue(encoder.encode('data: [DONE]\n\n'));
        c.close();
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );
}

const sidebar = () => within(screen.getByRole('complementary', { name: 'Saved prompts' }));

describe('App', () => {
  it('refuses to make a Gauntlet without a prompt', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    render(<App />);

    await user.click(screen.getByRole('button', { name: /make gauntlet/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/write your prompt first/i);
    expect(screen.getByLabelText(/your prompt/i)).toHaveFocus();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the system prompt and fields, then shows the Gauntlet', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(sse(['# Gauntlet Loop: Billing', '\n\nBody']));
    render(<App />);

    await user.type(screen.getByLabelText(/project name/i), 'Billing');
    await user.type(screen.getByLabelText(/your prompt/i), 'Add CSV export');
    await user.click(screen.getByRole('button', { name: 'Done when' }));
    await user.type(screen.getByLabelText('Done when'), 'Tests pass');
    await user.click(screen.getByRole('button', { name: /make gauntlet/i }));

    await screen.findByText(/# Gauntlet Loop: Billing/);
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.messages[0]).toEqual({ role: 'system', content: DEFAULT_SYSTEM_PROMPT });
    expect(body.messages[1].content).toContain('<request>\nAdd CSV export\n</request>');
    expect(body.messages[1].content).toContain('<done_when>\nTests pass\n</done_when>');
    expect(body.model).toBe('QwenFlash');

    expect(screen.getByRole('button', { name: /remake gauntlet/i })).toBeInTheDocument();
    expect(sidebar().getByText('Billing')).toBeInTheDocument();
    expect(sidebar().getByText('Gauntlet ready')).toBeInTheDocument();

    // Editing an input afterwards flags the output as stale.
    await user.type(screen.getByLabelText(/your prompt/i), '!');
    expect(screen.getByText(/you changed the inputs/i)).toBeInTheDocument();
  });

  it('shows a clear error and keeps the inputs when the AI is unreachable', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    render(<App />);

    await user.type(screen.getByLabelText(/your prompt/i), 'Do the thing');
    await user.click(screen.getByRole('button', { name: /make gauntlet/i }));

    expect(await screen.findByText(/could not reach the ai/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /open settings/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/your prompt/i)).toHaveValue('Do the thing');
  });

  it('saves prompts to the sidebar and switches between them', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.type(screen.getByLabelText(/your prompt/i), 'First prompt');
    await user.click(screen.getByRole('button', { name: /new prompt/i }));
    expect(screen.getByLabelText(/your prompt/i)).toHaveValue('');
    await user.type(screen.getByLabelText(/your prompt/i), 'Second prompt');

    await user.click(sidebar().getByText('First prompt'));
    expect(screen.getByLabelText(/your prompt/i)).toHaveValue('First prompt');

    await waitFor(() => expect(loadEntries().map((e) => e.prompt).sort()).toEqual(['First prompt', 'Second prompt']));
  });

  it('restores saved prompts after a reload', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);
    await user.type(screen.getByLabelText(/your prompt/i), 'Keep me');
    await waitFor(() => expect(loadEntries()).toHaveLength(1));
    unmount();

    render(<App />);
    expect(screen.getByLabelText(/your prompt/i)).toHaveValue('Keep me');
  });

  it('deletes a prompt only on the second click', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.type(screen.getByLabelText(/your prompt/i), 'Doomed');

    await user.click(sidebar().getByRole('button', { name: 'Delete Doomed' }));
    expect(sidebar().getByText('Doomed')).toBeInTheDocument();
    await user.click(sidebar().getByRole('button', { name: 'Confirm delete Doomed' }));

    expect(sidebar().queryByText('Doomed')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/your prompt/i)).toHaveValue('');
  });

  it('edits and saves settings, including a custom system prompt', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(sidebar().getByRole('button', { name: /settings/i }));
    const dialog = screen.getByRole('dialog', { name: 'Settings' });
    const url = within(dialog).getByLabelText('Server URL');
    await user.clear(url);
    await user.type(url, 'http://localhost:8080/v1');
    const system = within(dialog).getByLabelText('System prompt');
    await user.clear(system);
    await user.type(system, 'Be brief.');
    expect(within(dialog).getByText('Customised')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(loadSettings()).toMatchObject({ baseUrl: 'http://localhost:8080/v1', systemPrompt: 'Be brief.' });
    expect(screen.getByRole('button', { name: /QwenFlash · localhost:8080/ })).toBeInTheDocument();

    // Reset brings the built-in prompt back and stores null.
    await user.click(sidebar().getByRole('button', { name: /settings/i }));
    await user.click(screen.getByRole('button', { name: 'Reset to default' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(loadSettings().systemPrompt).toBeNull();
  });

  it('can stop a generation that is in progress', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    render(<App />);
    await user.type(screen.getByLabelText(/your prompt/i), 'Long job');
    await user.click(screen.getByRole('button', { name: /make gauntlet/i }));

    expect(await screen.findByText(/waiting for the model/i)).toBeInTheDocument();
    await act(async () => {
      await user.click(screen.getByRole('button', { name: 'Stop' }));
    });

    expect(await screen.findByRole('button', { name: /make gauntlet/i })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
