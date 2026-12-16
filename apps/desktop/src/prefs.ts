import type { Preferences, PreferencesChange } from "@bunsho/contracts";
import { setColorScheme, signal } from "nsh";
import { call } from "./client.ts";

const loaded = signal<Preferences | undefined>(undefined);

/** The writer's preferences, shared by every window (they run in one runtime); undefined until the server answers. */
export const prefs: () => Preferences | undefined = loaded;

const apply = (next: Preferences) => {
  loaded.set(next);
  setColorScheme(next.appearance);
};

/** Reads the preferences once the server is up. */
export const loadPrefs = () => call((c) => c.Preferences()).then(apply);

/** Changes take effect here at once; the server's answer then confirms them. */
export function setPrefs(change: PreferencesChange) {
  const now = loaded();
  if (now !== undefined) apply({ ...now, ...change });
  void call((c) => c.SetPreferences(change))
    .then(apply)
    .catch((e: unknown) => console.error("没能保存设置", e));
}

/** The system's folder dialog for where new books go. */
export const chooseBooksDir = () =>
  call((c) => c.ChooseBooksDir())
    .then(apply)
    .catch((e: unknown) => console.error("没能更改存书位置", e));
