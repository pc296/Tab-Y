import type { Doc } from '../library/types';

const LIMIT = 200;

export interface History {
  past: Doc[];
  present: Doc;
  future: Doc[];
  /** Repeated changes with the same tag, like dragging a slider, undo as one. */
  tag: string | null;
}

export type HistoryAction =
  { type: 'commit'; doc: Doc; tag?: string } | { type: 'undo' } | { type: 'redo' };

export const startHistory = (doc: Doc): History => ({
  past: [],
  present: doc,
  future: [],
  tag: null,
});

export function historyReducer(h: History, a: HistoryAction): History {
  switch (a.type) {
    case 'commit': {
      const merge = a.tag !== undefined && a.tag === h.tag;
      return {
        past: merge ? h.past : [...h.past, h.present].slice(-LIMIT),
        present: a.doc,
        future: [],
        tag: a.tag ?? null,
      };
    }
    case 'undo': {
      const prev = h.past[h.past.length - 1];
      return prev
        ? { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future], tag: null }
        : h;
    }
    case 'redo': {
      const [next, ...rest] = h.future;
      return next ? { past: [...h.past, h.present], present: next, future: rest, tag: null } : h;
    }
  }
}
