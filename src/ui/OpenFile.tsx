import { useState } from 'react';
import { openFile } from './files';

export function OpenFile({ className, onDone }: { className: string; onDone?: () => void }) {
  const [reading, setReading] = useState(false);
  return (
    <label className={`file ${className}`}>
      <span>{reading ? 'Reading file…' : 'Open a file'}</span>
      <input
        id="import"
        type="file"
        accept="application/json,.json"
        aria-label="Open a file"
        onChange={async (e) => {
          setReading(true);
          await openFile(e.currentTarget);
          setReading(false);
          onDone?.();
        }}
      />
    </label>
  );
}
