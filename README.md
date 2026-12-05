# Gauntlet (simple)

Type the prompt you were going to give your AI session. Get it back as a
**Gauntlet Loop**: a prompt that makes the agent build the work, prove it with
evidence, have it reviewed independently, revise, and repeat until every check
passes, or stop honestly and say why it couldn't.

This is the one-page version. The full multi-screen builder (wizard, presets,
diagrams, rubrics) lives on the `main` branch.

![The Gauntlet page: a saved prompt in the sidebar, the prompt form, and the generated Gauntlet Loop prompt](docs/screenshot.png)

## How it works

1. Write your prompt. That is the only required field.
2. Optionally add **Goal**, **Context**, **Constraints** or **Done when** if you
   want to separate those out.
3. Press **Make Gauntlet** (or <kbd>Ctrl</kbd>+<kbd>Enter</kbd>).

Your fields go to your local AI with a large built-in system prompt. That system
prompt tells the model exactly how to write the Gauntlet: it keeps your request
word for word, writes checkable acceptance criteria with how each is verified,
picks reviewers that suit the task (code, research, writing, UI), sets a round
limit, and defines the loop, the rules, and an honest final report. The result
streams in, including the model's thinking, and you copy it into Claude Code,
Codex, or whatever you are using.

Everything you type is saved in the sidebar automatically.

## Running it

```bash
npm install
npm run dev      # http://localhost:5173
npm test
npm run build
```

Then open **Settings** (bottom left) and point it at your AI:

| Setting | What it does |
| --- | --- |
| Server URL | Any OpenAI-compatible endpoint, e.g. `http://localhost:8080/v1` for llama.cpp. Defaults to `http://10.0.0.10:8000/v1`. |
| Model | The model name the server expects. **Test connection** lists what is available. |
| API key | Only if your server needs one. |
| Temperature / Max tokens | Generation settings. Max tokens `0` leaves the limit to the server. |
| Route through the dev server | On by default. See below. |
| System prompt | The full instructions sent to the model. Edit freely; **Reset to default** brings back the built-in one. |

### Why requests go through the dev server

llama.cpp and most local servers don't send CORS headers, so a web page can't
call them directly. With **Route through the dev server** on, the page calls
`/__llm/...` on the Vite server, which forwards the request to your AI and
streams the answer back (`server/llmProxy.ts`). This works under `npm run dev`
and `npm run preview`. If your server does allow browser requests, you can turn
it off.

## Layout

```
server/llmProxy.ts       Vite plugin: forwards /__llm/* to the AI server, streaming
src/
  App.tsx                State, saving, and the generate/stop flow
  components/            Sidebar, Editor, Output, SettingsDialog, Icons
  lib/systemPrompt.ts    The built-in system prompt and the user-message builder
  lib/llm.ts             Streaming chat client (SSE, reasoning, <think> tags)
  lib/storage.ts         localStorage for prompts, settings, and theme
  styles/                Design tokens and page styles
  test/                  Client, prompt, and UI tests
```

No account and no backend. Prompts and settings stay in your browser's local
storage.
