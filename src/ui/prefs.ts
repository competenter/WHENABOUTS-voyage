import { create } from 'zustand';

const KEY = 'whenabouts.prefs';

export type Theme = 'system' | 'light' | 'dark';

interface Prefs {
  theme: Theme;
  /** Whether the ? key opens Help. */
  helpKey: boolean;
}

function read(): Prefs {
  const usual: Prefs = { theme: 'system', helpKey: true };
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>;
    return {
      theme: saved.theme === 'light' || saved.theme === 'dark' ? saved.theme : usual.theme,
      helpKey: saved.helpKey !== false,
    };
  } catch {
    return usual;
  }
}

export const usePrefs = create<Prefs>(read);

function show({ theme }: Prefs) {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

show(usePrefs.getState());

export function setPrefs(change: Partial<Prefs>) {
  usePrefs.setState(change);
  show(usePrefs.getState());
  try {
    window.localStorage.setItem(KEY, JSON.stringify(usePrefs.getState()));
  } catch {
    // Kept for this visit only.
  }
}
