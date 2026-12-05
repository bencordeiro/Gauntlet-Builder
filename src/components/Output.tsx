import { useEffect, useRef, useState } from 'react';

import { CheckIcon, CopyIcon, GearIcon, SparkIcon } from './Icons';

export type RunPhase = 'connecting' | 'thinking' | 'writing';

export interface Notice {
  kind: 'error' | 'stopped';
  message: string;
}

interface OutputProps {
  output: string;
  phase: RunPhase | null;
  reasoning: string;
  notice: Notice | null;
  stale: boolean;
  modelName: string;
  onRemake: () => void;
  onOpenSettings: () => void;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard API needs a secure context; fall back to a hidden textarea.
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

export function Output({ output, phase, reasoning, notice, stale, modelName, onRemake, onOpenSettings }: OutputProps) {
  const [copied, setCopied] = useState(false);
  const reasoningRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  // Keep the newest reasoning in view while it streams.
  useEffect(() => {
    const el = reasoningRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [reasoning]);

  const running = phase !== null;
  const lineCount = output ? output.split('\n').length : 0;

  if (!running && !output && !notice) {
    return (
      <section className="output output-empty" aria-label="Gauntlet prompt">
        <SparkIcon size={18} />
        <p>
          Your Gauntlet Loop prompt shows up here. It wraps your prompt in a build, prove, review and revise loop
          that only stops when every check passes, or when it honestly can't get there.
        </p>
      </section>
    );
  }

  return (
    <section className="output" aria-label="Gauntlet prompt" aria-busy={running}>
      <header className="output-head">
        <div className="output-title">
          <h2>Gauntlet prompt</h2>
          <span className="output-meta" aria-live="polite">
            {phase === 'connecting' && `Sending to ${modelName}…`}
            {phase === 'thinking' && `${modelName} is thinking…`}
            {phase === 'writing' && `${modelName} is writing…`}
            {!running && output && `${lineCount} lines · ${output.length.toLocaleString()} characters`}
          </span>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={!output || running}
          onClick={async () => setCopied(await copyText(output))}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </header>

      {notice && (
        <div className={`callout ${notice.kind === 'error' ? 'callout-error' : 'callout-warn'}`} role="alert">
          <p>{notice.message}</p>
          {notice.kind === 'error' && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenSettings}>
              <GearIcon size={14} />
              Open settings
            </button>
          )}
        </div>
      )}

      {stale && !running && (
        <div className="callout callout-info">
          <p>You changed the inputs after this was made.</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRemake}>
            <SparkIcon size={14} />
            Remake
          </button>
        </div>
      )}

      {running && (phase === 'connecting' || reasoning) && (
        <details className="thinking" open={phase !== 'writing' ? true : undefined}>
          <summary>
            <span className="pulse" aria-hidden="true" />
            {phase === 'connecting' ? 'Waiting for the model' : phase === 'thinking' ? 'Thinking' : 'Reasoning'}
          </summary>
          {reasoning && (
            <pre ref={reasoningRef} className="thinking-text scrollable">
              {reasoning}
            </pre>
          )}
        </details>
      )}

      {output && (
        <pre className={`output-text${phase === 'writing' ? ' is-streaming' : ''}`} tabIndex={0}>
          {output}
        </pre>
      )}
    </section>
  );
}
