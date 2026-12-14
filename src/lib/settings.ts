/**
 * Gemini settings kept in the player's browser.
 *
 * The GitHub Pages build has no server, so the game calls Gemini directly from
 * the browser. The key never goes into the repo or the build: each player pastes
 * their own key on this device. The key is readable by anyone who can use this
 * browser profile, so use a key you can delete or restrict in Google AI Studio.
 */
export const SETTINGS_KEY = "medround:gemini:v1";

export interface GeminiSettings {
  apiKey: string;
  model: string;
}

export const DEFAULT_MODEL = "gemini-2.5-flash";

export const GEMINI_MODELS: readonly { id: string; label: string }[] = [
  { id: "gemini-2.5-flash", label: "2.5 Flash — fast, good balance" },
  { id: "gemini-2.5-flash-lite", label: "2.5 Flash Lite — cheapest" },
  { id: "gemini-2.5-pro", label: "2.5 Pro — best, slower" },
] as const;

export function defaultSettings(): GeminiSettings {
  return { apiKey: "", model: DEFAULT_MODEL };
}

export function loadSettings(): GeminiSettings {
  if (typeof window === "undefined") return defaultSettings();
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaultSettings();
    const parsed = JSON.parse(raw) as Partial<GeminiSettings>;
    const model = typeof parsed.model === "string" && parsed.model.trim() ? parsed.model : DEFAULT_MODEL;
    return { apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : "", model };
  } catch {
    return defaultSettings();
  }
}

export function saveSettings(settings: GeminiSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ apiKey: settings.apiKey.trim(), model: settings.model || DEFAULT_MODEL }),
    );
  } catch {
    // Storage full/blocked — the game still works with the built-in bank.
  }
}

export function clearSettings(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(SETTINGS_KEY);
  } catch {
    // ignore
  }
}
