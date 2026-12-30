import { useEffect, useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { EventId, Solution } from '../engine';
import { commitDrag, previewDrag, startDrag, type DragSession, type Preview } from '../interaction/drag';
import { boundsFor, handleValue, widen, type Figure } from '../interaction/timelineModel';
import { namesIn } from '../interaction/wording';
import { useApp } from './appStore';
import { focusSoon } from './focus';
import type { Frame } from './axis';

interface Drag {
  /** A drag is void once the network or the references have changed, undo included. */
  revision: number;
  references: Record<EventId, EventId>;
  session: DragSession;
  value: number;
  /** True while a pointer is held down. */
  holding: boolean;
  moved: boolean;
  /** Held still while a pointer is down, since a moving axis would run away from it. */
  axis: [number, number];
}

export interface Dragging {
  session: DragSession;
  value: number;
  preview: Preview;
  /** The axis of the figure it is in, stretched if a time tried from the keyboard lies beyond it. */
  domain: [number, number];
}

export function useDrag(solution: Solution, references: Record<EventId, EventId>, frame: Frame) {
  const network = useApp((s) => s.network);
  const revision = useApp((s) => s.revision);
  const replace = useApp((s) => s.replaceNetwork);
  const [state, setDrag] = useState<Drag | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // Derived during render: clearing it in an effect would let one render use it.
  const drag = state && state.revision === revision && state.references === references ? state : null;
  useEffect(() => setMessage(null), [revision, references]);

  const { session, value } = drag ?? {};
  const preview = useMemo(() => (session ? previewDrag(network, session, value!) : null), [network, session, value]);
  const domain: [number, number] | null = !drag
    ? null
    : drag.holding
      ? drag.axis
      : [Math.min(drag.axis[0], drag.value), Math.max(drag.axis[1], drag.value)];

  const toHandle = (eventId: EventId) => focusSoon(`#handle-${eventId}`, '#timeline');

  const commit = () => {
    if (!drag) return;
    const next = commitDrag(network, drag.session, drag.value);
    const { eventId } = drag.session;
    if (next && replace(next, `move “${namesIn(network)(eventId)}”`)) toHandle(eventId);
  };

  const cancel = () => {
    if (drag) toHandle(drag.session.eventId);
    setDrag(null);
  };

  /** The drag to continue with: the current one for this event, or a new one. */
  const dragFor = (now: Drag | null, figure: Figure, eventId: EventId): Drag | null => {
    if (now && now.revision === revision && now.references === references && now.session.eventId === eventId) return now;
    const started = startDrag(network, eventId, figure.mode);
    if (!started.ok) {
      setMessage(started.reason);
      return null;
    }
    setMessage(null);
    const at = handleValue(boundsFor(solution, figure.mode, eventId)!, figure.domain);
    return { revision, references, session: started.session, value: at, holding: false, moved: false, axis: figure.domain };
  };

  const handlers = (figure: Figure, eventId: EventId) => ({
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'Escape' && drag) {
        e.stopPropagation();
        return setDrag(null);
      }
      if (e.key === 'Enter') return commit();
      const direction = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!direction) return;
      e.preventDefault();
      const by = direction * (e.shiftKey ? 10 : 1);
      // From the latest state, so that two quick presses both count.
      setDrag((now) => {
        const at = dragFor(now, figure, eventId);
        return at && { ...at, moved: true, value: at.value + by };
      });
    },
    onPointerDown: (e: PointerEvent<SVGElement>) => {
      const at = dragFor(drag, figure, eventId);
      if (!at) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      // The axis as it is now, so that nothing shifts under the pointer.
      setDrag({ ...at, holding: true, axis: domain ?? figure.domain });
    },
    onPointerMove: (e: PointerEvent<SVGElement>) => {
      if (!drag?.holding || drag.session.eventId !== eventId) return;
      const box = e.currentTarget.closest('svg')!.getBoundingClientRect();
      const px = ((e.clientX - box.left) * frame.width) / box.width;
      const [low, high] = drag.axis;
      const at = low + ((px - frame.left) / (frame.width - frame.left - frame.right)) * (high - low);
      const next = Math.min(high, Math.max(low, Math.round(at)));
      if (next !== drag.value) setDrag({ ...drag, value: next, moved: true });
    },
    onPointerUp: () => {
      if (!drag || drag.session.eventId !== eventId) return;
      setDrag(drag.moved ? { ...drag, holding: false, axis: widen(drag.axis, drag.value, drag.session.allowed) } : null);
    },
    onPointerCancel: () => setDrag(null),
  });

  const dragging: Dragging | null = drag && preview && domain ? { session: drag.session, value: drag.value, preview, domain } : null;
  return { dragging, message, commit, cancel, handlers };
}
