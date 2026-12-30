import { useEffect, useRef, type ReactNode } from 'react';

interface Props {
  id: string;
  /** The button's own content, and its name if that is more than what it shows. */
  label: ReactNode;
  name?: string;
  className?: string;
  right?: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  children: ReactNode;
}

/** A button that opens a short list. Choosing from it closes it, unless the control says otherwise. */
export function Menu({ id, label, name, className, right, open, onOpen, children }: Props) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => !root.current!.contains(e.target as Node) && onOpen(false);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open, onOpen]);

  const close = () => {
    onOpen(false);
    document.getElementById(id)?.focus();
  };

  return (
    <div
      ref={root}
      className={right ? 'menu right' : 'menu'}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          close();
        }
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        if (!open || (e.target as HTMLElement).matches('[type="radio"]')) return;
        e.preventDefault();
        const items = [...root.current!.querySelectorAll<HTMLElement>('button:not(:disabled), input')].filter((x) => x.id !== id);
        const at = items.indexOf(document.activeElement as HTMLElement);
        items.at((at + (e.key === 'ArrowDown' ? 1 : at < 0 ? 0 : -1)) % items.length)?.focus();
      }}
    >
      <button type="button" id={id} className={className} aria-label={name} aria-expanded={open} aria-controls={`${id}-menu`} onClick={() => onOpen(!open)}>
        {label}
      </button>
      {open && (
        <div
          id={`${id}-menu`}
          onClick={(e) => {
            const chosen = (e.target as HTMLElement).closest('button');
            if (chosen && !chosen.hasAttribute('data-stay')) onOpen(false);
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}
