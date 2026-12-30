import { useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

interface AddProps {
  id: string;
  label: string;
  button: string;
  hint?: string;
  /** Returns why the name cannot be used, or null once it is added. */
  add: (name: string) => string | null;
}

export function AddForm({ id, label, button, hint, add }: AddProps) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const errorId = useId();

  return (
    <form
      className="add-name"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const problem = add(name);
        flushSync(() => setError(problem));
        if (problem) input.current?.focus();
        else setName('');
      }}
    >
      <label htmlFor={id}>{label}</label>
      <div>
        <input
          ref={input}
          id={id}
          value={name}
          placeholder={hint}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
        />
        <button className="primary">{button}</button>
      </div>
      {error && (
        <p className="error" id={errorId} role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

interface RenameProps {
  current: string;
  /** Returns why the name cannot be used, or null once it is saved. */
  save: (name: string) => string | null;
  onClose: (saved: boolean) => void;
}

export function RenameForm({ current, save, onClose }: RenameProps) {
  const [name, setName] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  return (
    <form
      noValidate
      className="rename"
      aria-label={`Rename ${current}`}
      onKeyDown={(e) => {
        // Escape while composing text belongs to the input method.
        if (e.key !== 'Escape' || e.nativeEvent.isComposing) return;
        e.preventDefault();
        onClose(false);
      }}
      onSubmit={(e) => {
        e.preventDefault();
        const problem = save(name);
        if (!problem) return onClose(true);
        flushSync(() => setError(problem));
        input.current?.focus();
      }}
    >
      <label htmlFor={id}>New name</label>
      <input
        ref={input}
        id={id}
        value={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => {
          setName(e.target.value);
          setError(null);
        }}
      />
      {error && (
        <span className="field-error" id={`${id}-error`} role="alert">
          {error}
        </span>
      )}
      <span className="row">
        <button className="primary">Save</button>
        <button type="button" onClick={() => onClose(false)}>
          Cancel
        </button>
      </span>
    </form>
  );
}
