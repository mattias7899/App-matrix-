/**
 * aids.js — alignment aids of the 2D video mapper that change what is PROJECTED without changing
 * the mapping itself (they are not saved and not undoable):
 *
 *   testAll  (T)  every surface shows the alignment grid instead of its video / picture, upright
 *                 and uncropped, so corners and edges are easy to line up (masks stay black)
 *   solo     (S)  only the selected surface is projected, everything else is black — which
 *                 light belongs to which surface?
 *
 * The blackout (B) and the focus chart are app-wide and handled by ui/aidsUi.js.
 */

/**
 * The document as it should be drawn with the aids switched on. Returns `doc` itself when no aid
 * is active; otherwise a shallow copy (the surfaces' point arrays are shared, so the geometry
 * caches keep working).
 * @param {object} doc  2D mapper document
 * @param {{testAll?:boolean, solo?:boolean, selectedId?:string|null}} aids
 */
export function viewDoc(doc, { testAll = false, solo = false, selectedId = null } = {}) {
  const soloId = solo && selectedId && doc.surfaces.some((s) => s.id === selectedId) ? selectedId : null;
  if (!testAll && !soloId) return doc;
  return {
    ...doc,
    surfaces: doc.surfaces.map((s) => {
      let v = s;
      if (soloId && s.id !== soloId) v = { ...v, visible: false };
      if (testAll && !s.mask) {
        v = { ...v, source: 'pattern', pattern: 'grid', opacity: 1, feather: 0, crop: [0, 0, 1, 1], flipX: false, flipY: false, rotation: 0 };
      }
      return v;
    }),
  };
}

/** Short description of the active 2D aids for the status line, or ''. */
export function aidsSummary(doc, { testAll = false, solo = false, selectedId = null } = {}) {
  const parts = [];
  if (testAll) parts.push('T testbeeld op alle vlakken');
  if (solo) {
    const s = doc.surfaces.find((x) => x.id === selectedId);
    parts.push(s ? `S solo: alleen “${s.name}”` : 'S solo (selecteer een vlak)');
  }
  return parts.join(' · ');
}
