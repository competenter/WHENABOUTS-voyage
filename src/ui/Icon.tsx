const PATHS = {
  add: 'M8 3v10M3 8h10',
  back: 'M10 3L5 8l5 5',
  bin: 'M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5M6.8 7v3.8M9.2 7v3.8',
  clash: 'M2 5h5v3M14 11H9V8M7 11.5v.1M9 4.5v.1',
  close: 'M4 4l8 8M12 4l-8 8',
  down: 'M4 6l4 4 4-4',
  edit: 'M3 13l.7-2.8L10.6 3.3a1.2 1.2 0 011.7 0l.4.4a1.2 1.2 0 010 1.7L5.8 12.3 3 13zM9.5 4.5l2 2',
  evidence: 'M3 4h10M3 8h10M3 12h6',
  fits: 'M3 8.5l3.2 3L13 5',
  help: 'M8 1.8a6.2 6.2 0 100 12.4A6.2 6.2 0 008 1.8zM6.3 6.4a1.8 1.8 0 113 1.3c-.8.5-1.3.8-1.3 1.7M8 11.4v.1',
  redo: 'M10 4l3 3-3 3M13 7H7a4 4 0 000 8h2',
  time: 'M2 3v10M14 3v10M5 5.5h6M5 10.5h4',
  undo: 'M6 4L3 7l3 3M3 7h6a4 4 0 010 8H7',
};

export type IconName = keyof typeof PATHS;

export const Icon = ({ name, size = 16 }: { name: IconName; size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={PATHS[name]} />
  </svg>
);

/** A possible time: any minute between the light post and the dark one. */
export const Mark = ({ width = 26 }: { width?: number }) => (
  <svg width={width} height="16" viewBox={`0 0 ${width} 16`} aria-hidden="true">
    <rect x="3" y="4" width={width - 6} height="8" fill="var(--possible-fill)" />
    <rect x="1" y="1" width="3" height="14" fill="var(--early)" />
    <rect x={width - 4} y="1" width="3" height="14" fill="var(--late)" />
  </svg>
);
