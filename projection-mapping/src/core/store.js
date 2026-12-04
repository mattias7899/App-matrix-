/**
 * store.js — a tiny state container with undo/redo.
 *
 * State is split in two parts:
 *   doc : the calibration document. Persisted (localStorage / JSON file) and undoable.
 *   ui  : ephemeral interface state (selection, beamer mode, OpenCV status …).
 *
 * Updates are made with mutator functions on a deep copy, so subscribers always receive fresh
 * objects and old snapshots in the history stay untouched.
 */

const MAX_HISTORY = 200;
const COALESCE_MS = 1000;

export function createStore({ doc, ui }) {
  let state = { doc, ui };
  const listeners = new Set();
  const undoStack = [];
  const redoStack = [];
  let lastCoalesce = { key: null, time: 0 };

  const clone = (v) => (typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));

  function emit(changes) {
    for (const fn of listeners) fn(state, changes);
  }

  function pushHistory() {
    undoStack.push(clone(state.doc));
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack.length = 0;
  }

  return {
    get doc() {
      return state.doc;
    },
    get ui() {
      return state.ui;
    },

    /**
     * Updates the document.
     * @param {(draft:object)=>void} mutator  mutates a deep copy of the doc
     * @param {object} [opts]
     * @param {'push'|'none'|string} [opts.history='push']  'none' = not undoable (derived data),
     *        any other string = coalescing key: rapid updates with the same key form ONE undo step
     * @param {string} [opts.reason]  passed to subscribers
     */
    updateDoc(mutator, { history = 'push', reason = '' } = {}) {
      const draft = clone(state.doc);
      mutator(draft);
      if (history === 'push') {
        pushHistory();
        lastCoalesce = { key: null, time: 0 };
      } else if (history !== 'none') {
        const t = Date.now();
        if (lastCoalesce.key !== history || t - lastCoalesce.time > COALESCE_MS) pushHistory();
        lastCoalesce = { key: history, time: t };
      }
      state = { ...state, doc: draft };
      emit({ doc: true, ui: false, reason });
    },

    /**
     * Replaces the whole document (load / import). Undoable, unless history is false (opening
     * another project: its undo history must not lead back into the previous project).
     */
    replaceDoc(doc, { reason = 'replace', history = true } = {}) {
      if (history) pushHistory();
      state = { ...state, doc: clone(doc) };
      emit({ doc: true, ui: false, reason });
    },

    /** Forgets the undo / redo history (after opening another project). */
    resetHistory() {
      undoStack.length = 0;
      redoStack.length = 0;
      lastCoalesce = { key: null, time: 0 };
    },

    /** Saves the current doc as an undo step (e.g. at the start of a drag). */
    checkpoint() {
      pushHistory();
      lastCoalesce = { key: null, time: 0 };
    },

    updateUi(patch) {
      const next = typeof patch === 'function' ? patch(state.ui) : patch;
      state = { ...state, ui: { ...state.ui, ...next } };
      emit({ doc: false, ui: true, reason: 'ui' });
    },

    undo() {
      if (!undoStack.length) return false;
      redoStack.push(clone(state.doc));
      state = { ...state, doc: undoStack.pop() };
      lastCoalesce = { key: null, time: 0 };
      emit({ doc: true, ui: false, reason: 'undo' });
      return true;
    },

    redo() {
      if (!redoStack.length) return false;
      undoStack.push(clone(state.doc));
      state = { ...state, doc: redoStack.pop() };
      lastCoalesce = { key: null, time: 0 };
      emit({ doc: true, ui: false, reason: 'redo' });
      return true;
    },

    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,

    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
