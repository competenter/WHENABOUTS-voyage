import { useStore } from 'zustand';
import { create } from 'zustand';
import { KEY, type KeyValue } from '../persistence/storage';
import { replacesCase } from '../samples/scenarios';
import { createAppStore, type AppState } from '../state/store';
import { closeViews } from './viewStore';

type AppStore = ReturnType<typeof createAppStore>;

// Reading window.localStorage itself can throw (blocked storage), so wrap it.
const browserStorage: KeyValue = {
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
};

const mine = createAppStore(browserStorage);
// Another case uses the same numbers for other statements, so nothing open about
// the old one may carry over to it, whether it arrived by a button, undo or redo.
mine.subscribe((now, then) => {
  if (now.lastChange !== then.lastChange && now.lastChange && replacesCase(now.lastChange.label)) closeViews();
});
window.addEventListener('storage', (event) => {
  if (event.key === KEY || event.key === null) mine.getState().checkStorage();
});

/** The case on screen: the user's own, or the tutorial's while that runs. */
const useCurrent = create<{ store: AppStore }>(() => ({ store: mine }));

export const showCase = (store: AppStore | null) => useCurrent.setState({ store: store ?? mine });
export const getApp = () => useCurrent.getState().store.getState();
export const useApp = <T,>(select: (state: AppState) => T): T => useStore(useCurrent((s) => s.store), select);
/** The user's own case, whatever is on screen. */
export const ownCase = () => mine.getState().network;
