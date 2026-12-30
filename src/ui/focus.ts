let acts = 0;
for (const type of ['pointerdown', 'keydown', 'input']) addEventListener(type, () => acts++, true);

/** Once React has redrawn, focus the first of these that is there and can take focus. */
export function focusSoon(...selectors: string[]) {
  let tries = 0;
  const then = acts;
  const attempt = () => {
    // On a slow device the person may already be somewhere else.
    if (acts !== then && document.activeElement !== document.body) return;
    for (const selector of selectors) {
      const element = document.querySelector<HTMLElement>(selector);
      if (!element || element.matches(':disabled') || element.getClientRects().length === 0) continue;
      // Something longer than the screen is read from its top, which focus alone may scroll past.
      const long = element.getBoundingClientRect().height > innerHeight / 2;
      element.focus({ preventScroll: long });
      if (long) element.scrollIntoView({ block: 'start' });
      return;
    }
    // A view that was closed a moment ago may need another frame.
    if (++tries < 4) requestAnimationFrame(attempt);
  };
  requestAnimationFrame(attempt);
}
