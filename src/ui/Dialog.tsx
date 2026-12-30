import { useEffect, useRef } from 'react';
import { create } from 'zustand';

interface Question {
  title: string;
  text?: string;
  /** What the button that goes ahead says. With none, there is only a way to close. */
  yes?: string;
  onYes?: () => void;
}

const useQuestion = create<{ asked: Question | null }>(() => ({ asked: null }));

/** The button of the menu a question was asked from, which has closed by the time it is answered. */
let menu: HTMLElement | null = null;

export function ask(asked: Question) {
  menu = document.activeElement?.closest('.menu')?.querySelector<HTMLElement>('[aria-expanded]') ?? null;
  useQuestion.setState({ asked });
}

export function Dialog() {
  const asked = useQuestion((s) => s.asked);
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => useQuestion.setState({ asked: null });

  useEffect(() => {
    if (asked) dialog.current?.showModal();
  }, [asked]);

  if (!asked) return null;
  return (
    <dialog
      ref={dialog}
      aria-labelledby="question"
      onClose={() => {
        close();
        menu?.focus();
      }}
    >
      <h2 id="question">{asked.title}</h2>
      {asked.text && <p>{asked.text}</p>}
      <p className="row">
        {asked.yes && (
          <button
            type="button"
            className="primary"
            onClick={() => {
              // Answered before it is acted on, since that may put another page in place of this one.
              dialog.current?.close();
              close();
              asked.onYes?.();
            }}
          >
            {asked.yes}
          </button>
        )}
        <button type="button" onClick={() => dialog.current?.close()}>
          {asked.yes ? 'Cancel' : 'Close'}
        </button>
      </p>
    </dialog>
  );
}
