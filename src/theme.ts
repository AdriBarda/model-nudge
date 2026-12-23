// Light, dark or whatever the system uses.
import { desk } from './desk';

export type Theme = 'auto' | 'light' | 'dark';
const system = matchMedia('(prefers-color-scheme: dark)'), heard: (() => void)[] = [];
const kept = localStorage.getItem('theme');

export const theme = {
  chosen: (kept === 'light' || kept === 'dark' ? kept : 'auto') as Theme,
  get shown(): 'light' | 'dark' { return this.chosen === 'auto' ? (system.matches ? 'dark' : 'light') : this.chosen; },
  set(to: Theme) { this.chosen = to; localStorage.setItem('theme', to); apply(); },
  onChange(then: () => void) { heard.push(then); },
};

function apply() {
  document.documentElement.dataset.theme = theme.shown;
  void desk.theme(theme.chosen, theme.shown === 'dark').catch(() => {});   // the frame of the window; the page works without it
  for (const then of heard) then();
}
system.addEventListener('change', () => { if (theme.chosen === 'auto') apply(); });
apply();
