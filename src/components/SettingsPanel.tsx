"use client";

import { useState } from "react";
import { GEMINI_MODELS, type GeminiSettings } from "@/lib/settings";

interface Props {
  settings: GeminiSettings;
  onSave: (next: GeminiSettings) => void;
  onClear: () => void;
  onRegenerate: () => void;
  canRegenerate: boolean;
  generating: boolean;
  source: "gemini" | "bank";
  error: string | null;
}

/**
 * Paste-your-own-key panel. The key is stored in this browser only and never
 * goes into the site or the repo. Calls go straight from this page to Google.
 */
export function SettingsPanel({
  settings,
  onSave,
  onClear,
  onRegenerate,
  canRegenerate,
  generating,
  source,
  error,
}: Props) {
  const [key, setKey] = useState(settings.apiKey);
  const [model, setModel] = useState(settings.model);
  const [show, setShow] = useState(false);
  const [saved, setSaved] = useState(false);

  const hasKey = Boolean(settings.apiKey.trim());

  function save(e: React.FormEvent) {
    e.preventDefault();
    onSave({ apiKey: key.trim(), model });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <details className="rounded-3xl border border-ink/10 bg-paper p-5 text-sm shadow-sm">
      <summary className="cursor-pointer font-extrabold">
        🔑 Gemini settings{" "}
        <span className="ml-1 text-xs font-semibold text-ink-soft">
          {hasKey ? "· connected" : "· not connected (built-in questions)"}
        </span>
      </summary>

      <form onSubmit={save} className="mt-4 space-y-3">
        <label className="block">
          <span className="text-xs font-bold uppercase tracking-wide text-ink-soft">API key</span>
          <div className="mt-1 flex gap-2">
            <input
              type={show ? "text" : "password"}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="Paste your Gemini API key"
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 rounded-xl border-2 border-ink/15 bg-cream px-3 py-2.5 font-mono text-xs outline-none transition focus:border-carrot"
            />
            <button
              type="button"
              onClick={() => setShow((s) => !s)}
              className="rounded-xl border border-ink/15 px-3 text-xs font-bold text-ink-soft"
            >
              {show ? "Hide" : "Show"}
            </button>
          </div>
        </label>

        <label className="block">
          <span className="text-xs font-bold uppercase tracking-wide text-ink-soft">Model</span>
          <select
            value={model}
            onChange={(e) => setModel(e.target.value)}
            className="mt-1 w-full rounded-xl border-2 border-ink/15 bg-cream px-3 py-2.5 font-semibold outline-none focus:border-carrot"
          >
            {GEMINI_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            className="rounded-xl bg-ink px-4 py-2.5 text-xs font-extrabold text-white transition hover:bg-ink/85"
          >
            {saved ? "Saved ✓" : "Save key"}
          </button>
          {hasKey && (
            <button
              type="button"
              onClick={onRegenerate}
              disabled={generating || !canRegenerate}
              className="rounded-xl bg-carrot px-4 py-2.5 text-xs font-extrabold text-white transition hover:bg-carrot-deep disabled:opacity-40"
              title={canRegenerate ? "Make 7 new questions for today" : "Answer at least one prompt first"}
            >
              {generating ? "Making 7 questions…" : "Make 7 new questions"}
            </button>
          )}
          {hasKey && (
            <button
              type="button"
              onClick={() => {
                setKey("");
                onClear();
              }}
              className="rounded-xl px-3 py-2.5 text-xs font-bold text-ink-soft underline underline-offset-2"
            >
              Remove key
            </button>
          )}
        </div>
      </form>

      {error && (
        <p className="mt-3 rounded-xl bg-berry-soft px-3 py-2 text-xs font-semibold text-berry" role="status">
          {error}
        </p>
      )}

      <p className="mt-3 text-xs leading-relaxed text-ink-soft">
        {hasKey && source === "gemini"
          ? "Questions come from Gemini. One call makes all 7 and they are saved for today."
          : "Without a key the game uses the built-in question bank."}{" "}
        The key stays in this browser only — it is not in the repo or the site. Anyone who uses this
        browser can read it, so use a key you can delete. To keep the key hidden, host the app on a
        server instead (see README).
      </p>
    </details>
  );
}
