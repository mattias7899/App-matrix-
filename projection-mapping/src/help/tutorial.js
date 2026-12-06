/**
 * tutorial.js — the step-by-step tutorial: what every step says, how the app recognises that a
 * step has been done, and the (pure) bookkeeping of where the user is. The card, the highlights
 * and the ring on the projection are drawn by ui/helpUi.js; nothing in here touches the DOM.
 *
 * A step
 *   id, title, body              text (body may be a function of the context)
 *   target / beamerTarget        CSS selectors to highlight in the side panel / floating panel
 *   check(ctx)                   true once the step has been done; a done step STAYS done
 *   progress(ctx)                optional { n, of, text }
 *   detail(ctx)                  optional status line
 *   ring(ctx)                    optional point on the projection (projector pixels) to point at
 *   actions                      optional buttons [{ id, label }] (or a function of the context);
 *                                the UI maps the ids onto app actions ("do it for me")
 *   confirm                      optional label of a button that marks the step done by hand
 *   optional                     can be skipped without missing anything essential
 *   manual                       no check: read it and click "Volgende"
 *   final                        the closing step
 *
 * The context (built by helpUi.js from the stores and from what the user did this session)
 *   mode '2d' | '3d', ui (app UI: beamer, uiHidden, focusChart, cv …), doc2d + mui (2D document
 *   and selection), doc3d (3D document), events: Set of things that happened ('projector',
 *   'nudge2d', 'export3d' …), moved: Map surfaceId → Set of point indices the user moved,
 *   project: { named }, predict(anchorId) → [u, v, depth] | null (predicted anchor position).
 *
 * Steps that were done in the background (e.g. the resolution was set before the tutorial got
 * there) are skipped when moving on; "Vorige" still shows them.
 */

import { cornerIndices, flattenSurface } from '../mapper/warp.js';
import { activeAnchors } from '../core/anchors.js';

export const TUTORIAL_MODES = Object.freeze(['2d', '3d']);
export const AUTO_ADVANCE_MS = 900;

/* ================================================================== helpers for the checks */

const surfacesOf = (ctx) => (ctx.doc2d && Array.isArray(ctx.doc2d.surfaces) ? ctx.doc2d.surfaces : []);
/** Surfaces that show a picture (masks only cover things up). */
const contentSurfaces = (ctx) => surfacesOf(ctx).filter((s) => !s.mask);
const has = (ctx, event) => !!(ctx.events && ctx.events.has(event));

/** The surface the corner step is about: the selected one, else the front-most visible one. */
export function cornerSurface(ctx) {
  const list = contentSurfaces(ctx);
  const sel = ctx.mui ? list.find((s) => s.id === ctx.mui.selectedId) : null;
  if (sel) return sel;
  for (let i = list.length - 1; i >= 0; i--) if (list[i].visible) return list[i];
  return null;
}

/** Corner indices of a surface (top-left, top-right, bottom-right, bottom-left) the user moved. */
export function movedCorners(ctx, s) {
  const moved = ctx.moved && ctx.moved.get(s.id);
  return moved ? cornerIndices(s).filter((i) => moved.has(i)) : [];
}

/** A grid whose inner points no longer follow the plain perspective of its corners. */
export function isBent(s, tolerancePx = 1.5) {
  if (!s || s.points.length <= 4) return false;
  const flat = flattenSurface(s).points;
  return s.points.some(([x, y], i) => Math.hypot(x - flat[i][0], y - flat[i][1]) > tolerancePx);
}

const placedCount = (ctx) => (ctx.doc3d ? activeAnchors(ctx.doc3d.anchors).length : 0);

/**
 * The anchor to place next: the selected one while it still has to be placed (Tab, 1…9 or the
 * list choose another one), else the first visible anchor that is not placed yet. Only anchors
 * whose predicted position is in the picture count.
 */
export function nextAnchor(ctx) {
  const doc = ctx.doc3d;
  if (!doc || typeof ctx.predict !== 'function') return null;
  const { width: W, height: H } = doc.projector;
  const usable = (a) => {
    if (!a || a.hidden || a.placed) return null;
    const p = ctx.predict(a.id);
    return p && p[2] > 0 && p[0] >= 0 && p[1] >= 0 && p[0] <= W && p[1] <= H ? { anchor: a, at: [p[0], p[1]] } : null;
  };
  const selectedId = ctx.ui && ctx.ui.selectedId;
  const selected = selectedId ? usable(doc.anchors.find((a) => a.id === selectedId)) : null;
  if (selected) return selected;
  for (const a of doc.anchors) {
    const next = usable(a);
    if (next) return next;
  }
  return null;
}

const fmt = (v, d = 2) => v.toFixed(d).replace('.', ',');

/* ================================================================== the steps */

const PROJECTOR = {
  id: 'projector',
  title: 'Sluit de beamer aan en kies de resolutie',
  body:
    '<p>Sluit de beamer aan als <b>tweede scherm</b> en laat de computer de schermen <b>uitbreiden</b>, niet dupliceren ' +
    '(Windows: <kbd>Win</kbd>+<kbd>P</kbd> ▸ Uitbreiden · macOS: Systeeminstellingen ▸ Beeldschermen).</p>' +
    '<p>Kies bij <b>1 Beamer</b> de eigen (native) resolutie van de beamer — meestal 1920 × 1080. Staat dit venster al op de beamer? Klik dan op <b>Detecteer</b>.</p>',
  target: ['#proj-preset', '#proj-detect'],
  check: (ctx) => has(ctx, 'projector'),
  actions: [{ id: 'detect', label: 'Detecteer dit scherm' }],
  confirm: 'Resolutie klopt ✓',
};

const FOCUS = {
  id: 'focus',
  title: 'Scherpstellen en recht zetten',
  body:
    '<p>Toon het <b>scherpstelbeeld</b> en draai aan de focusring van de beamer tot de fijne lijnen en de stralen in de cirkels haarscherp zijn.</p>' +
    '<p>Zet de <b>keystone- of trapeziumcorrectie</b> van de beamer uit (dat regel je straks per vlak in de app) en zoom tot het beeld je hele object bedekt. ' +
    'Sluit het scherpstelbeeld daarna met dezelfde knop of <kbd>Esc</kbd>.</p>',
  target: ['#aid-focus'],
  beamerTarget: ['[data-aid="focus"]'],
  optional: true,
  check: (ctx) => has(ctx, 'focusChart') && !(ctx.ui && ctx.ui.focusChart),
  actions: (ctx) => [{ id: 'focusChart', label: ctx.ui && ctx.ui.focusChart ? '◎ Scherpstelbeeld sluiten' : '◎ Toon scherpstelbeeld' }],
};

const BEAMER = {
  id: 'beamer',
  title: 'Beamer Mode: projecteer op volle grootte',
  body:
    '<p>Sleep dit browservenster naar het beamerscherm (of kies het bij <b>Doelscherm</b>) en klik op <b>⛶ Toggle Fullscreen</b> of druk <kbd>F</kbd>.</p>' +
    '<p>Het beeld vult dan pixel voor pixel de beamer; het zijpaneel maakt plaats voor een klein zwevend paneel dat je kunt verslepen. <kbd>F</kbd> of <kbd>Esc</kbd> brengt je terug.</p>',
  target: ['#btn-beamer'],
  check: (ctx) => !!(ctx.ui && ctx.ui.beamer),
  actions: (ctx) => (ctx.ui && ctx.ui.beamer ? [] : [{ id: 'beamer', label: '⛶ Start Beamer Mode' }]),
};

const SAVE = {
  id: 'save',
  title: 'Geef je project een naam',
  body:
    '<p>Alles wordt <b>automatisch bewaard</b>, ook als je de pagina herlaadt. Met een <b>projectnaam</b> houd je verschillende opstellingen uit elkaar, bijvoorbeeld per locatie of per object.</p>' +
    '<p>Klik bovenaan op <b>📁</b> en typ een naam. Daar maak je ook nieuwe projecten, open je eerdere en download je een back-up (.json).</p>',
  target: ['#btn-projects'],
  check: (ctx) => !!(ctx.project && ctx.project.named),
  actions: [{ id: 'projects', label: '📁 Projecten openen' }],
};

const hideStep = (what) => ({
  id: 'hide',
  title: 'Bekijk het resultaat: druk H',
  body:
    `<p>Druk op <kbd>H</kbd>: alle hendels, randlijnen en panelen verdwijnen en ${what}.</p>` +
    '<p>Druk nog eens op <kbd>H</kbd> om alles terug te halen — deze kaart komt dan ook weer tevoorschijn.</p>',
  check: (ctx) => has(ctx, 'hidden') && !(ctx.ui && ctx.ui.uiHidden),
  actions: [{ id: 'hide', label: 'Verberg alles (H)' }],
});

export const TUTORIAL_2D = Object.freeze([
  {
    id: 'intro',
    title: 'Welkom bij de 2D Video Mapper',
    body:
      '<p>Met projection mapping projecteer je beelden <b>precies op een object</b>: een muur, een doos, een decorstuk. ' +
      'Je legt op het beamerbeeld een <b>vlak</b> over elk deel van het object en sleept de hoeken tot ze kloppen; je video of afbeelding wordt daarna in perspectief op dat vlak gespannen.</p>' +
      '<p>Deze kaart volgt wat je doet: een stap is klaar zodra je hem uitgevoerd hebt. Met <b>Overslaan</b> ga je verder zonder, met <b>🎓</b> zet je de tutorial uit en weer aan.</p>',
    manual: true,
  },
  PROJECTOR,
  FOCUS,
  BEAMER,
  {
    id: 'corners',
    title: 'Sleep de 4 hoeken op je object',
    body: (ctx) =>
      (contentSurfaces(ctx).length
        ? ''
        : '<p class="tut-warn">Er is nog geen vlak — voeg er eerst een toe met <b>＋ Add Quad</b>.</p>') +
      '<p>Kijk naar je object terwijl je sleept. Pak de <b>hendels</b> op de hoeken van het geselecteerde vlak en sleep elke hoek naar de bijbehorende hoek van het echte vlak, bijvoorbeeld de voorkant van een doos. ' +
      'De pulserende ring wijst de volgende hoek aan.</p>' +
      '<p>Binnen het vlak slepen verschuift het hele vlak; met <kbd>Shift</kbd> ingedrukt sleep je 5× fijner.</p>',
    target: ['#m-surface-list'],
    beamerTarget: ['#fp-point'],
    check: (ctx) => contentSurfaces(ctx).some((s) => movedCorners(ctx, s).length === 4),
    progress: (ctx) => {
      const s = cornerSurface(ctx);
      const n = s ? movedCorners(ctx, s).length : 0;
      return { n, of: 4, text: s ? `${n} van 4 hoeken van “${s.name}” versleept` : 'Nog geen vlak' };
    },
    ring: (ctx) => {
      const s = cornerSurface(ctx);
      if (!s) return null;
      const moved = new Set(movedCorners(ctx, s));
      const i = cornerIndices(s).find((c) => !moved.has(c));
      return i === undefined ? null : s.points[i].slice();
    },
    actions: (ctx) => (contentSurfaces(ctx).length ? [] : [{ id: 'addQuad', label: '＋ Add Quad' }]),
  },
  {
    id: 'nudge',
    title: 'Pixel-precies met de pijltjestoetsen',
    body:
      '<p>Klik op een hendel — of druk <kbd>Tab</kbd> om van punt naar punt te gaan — en gebruik de <b>pijltjestoetsen</b>: elke druk verschuift het punt precies <b>1 beamerpixel</b>, met <kbd>Shift</kbd> 10 pixels.</p>' +
      '<p>Is er geen punt gekozen (<kbd>Esc</kbd>), dan verschuift het hele vlak. In Beamer Mode staan dezelfde pijlknoppen in het zwevende paneel.</p>',
    beamerTarget: ['.fp-body[data-mode="2d"] .fp-pad'],
    check: (ctx) => has(ctx, 'nudge2d'),
    ring: (ctx) => {
      const s = surfacesOf(ctx).find((x) => ctx.mui && x.id === ctx.mui.selectedId);
      const p = ctx.mui ? ctx.mui.selectedPoint : null;
      return s && p !== null && p !== undefined && s.points[p] ? s.points[p].slice() : null;
    },
  },
  {
    id: 'picture',
    title: 'Zet je video of afbeelding op het vlak',
    body:
      '<p>Selecteer het vlak en klik bij <b>3 Geselecteerd vlak</b> op <b>⇪ Upload video / afbeelding</b> (.mp4, .webm, .png, .jpg). ' +
      'Het beeld wordt in perspectief over het vlak gespannen; video’s herhalen automatisch.</p>' +
      '<p>Nog geen eigen beeld? Kies bij <b>Beeld</b> een ingebouwd testbeeld, zoals het dambord.</p>',
    target: ['#m-media-btn', '#m-source'],
    beamerTarget: ['.fp-body[data-mode="2d"] [data-m-source]', '.fp-body[data-mode="2d"] .file-btn'],
    check: (ctx) => contentSurfaces(ctx).some((s) => s.source === 'media' || s.source === 'color' || s.source === 'interactive' || s.pattern !== 'grid'),
    actions: [
      { id: 'upload', label: '⇪ Kies video / afbeelding…' },
      { id: 'checker', label: 'Dambord als testbeeld' },
    ],
  },
  {
    id: 'more',
    title: 'Meer vlakken en lagen',
    body:
      '<p>Heeft je object meerdere zijden of losse delen? Geef elk deel een eigen vlak met <b>＋ Add Quad</b> (<kbd>N</kbd>).</p>' +
      '<p>Bovenaan de lijst staat de voorste laag; schuif lagen met ▲ en ▼. Met 👁 verberg je een vlak, met 🔒 zet je het vast zodat je het niet per ongeluk versleept. ' +
      '<b>⧉ Dupliceer</b> (<kbd>Ctrl</kbd>+<kbd>D</kbd>) kopieert een vlak met al zijn instellingen.</p>',
    target: ['#m-add-quad', '#m-surface-list'],
    beamerTarget: ['#fp-add-quad'],
    optional: true,
    check: (ctx) => contentSurfaces(ctx).length >= 2,
    actions: [{ id: 'addQuad', label: '＋ Add Quad (N)' }],
  },
  {
    id: 'bend',
    title: 'Gebogen vlakken: het raster',
    body:
      '<p>Voor een zuil, een gebogen wand of een bol vlak gebruik je <b>＋ Add 3x3 Grid</b> (<kbd>G</kbd>). Zet eerst de vier hoeken goed en sleep dan de <b>middelste punten</b> tot het beeld de kromming volgt.</p>' +
      '<p>Meer punten nodig? Verhoog <b>Punten / rij</b> en <b>Punten / kolom</b>. <b>Recht trekken</b> maakt het buigen ongedaan.</p>',
    target: ['#m-add-grid'],
    beamerTarget: ['#fp-add-grid'],
    optional: true,
    check: (ctx) => contentSurfaces(ctx).some((s) => isBent(s)),
    actions: [{ id: 'addGrid', label: '＋ Add 3x3 Grid (G)' }],
  },
  {
    id: 'mask',
    title: 'Maskers: delen zwart houden',
    body:
      '<p>Valt er licht naast je object, of op iets dat donker moet blijven (een deur, een plant, het publiek)? Leg er een <b>masker</b> over.</p>' +
      '<p><b>＋ Masker</b> (<kbd>M</kbd>) maakt een zwart vlak boven alle andere. Sleep de hoeken over het deel dat donker moet blijven; met <b>Zachte rand</b> loopt het geleidelijk uit.</p>',
    target: ['#m-add-mask'],
    beamerTarget: ['#fp-add-mask'],
    optional: true,
    check: (ctx) => surfacesOf(ctx).some((s) => s.mask),
    actions: [{ id: 'addMask', label: '＋ Masker (M)' }],
  },
  {
    id: 'interactive',
    title: 'Interactief: beeld dat reageert',
    body:
      '<p>Een vlak kan ook <b>interactieve inhoud</b> tonen: kies bij <b>Beeld</b> een effect (Waterrimpels, Bladeren, Vissenvijver, Sterrenstof) of een spelletje (Ballonnen knallen, Vuurvliegjes vangen). De instellingen verschijnen eronder.</p>' +
      '<p>Kies per vlak waarop het reageert: <b>muis / aanraakscherm</b>, <b>webcam</b>, <b>dieptecamera</b> of <b>geluid</b>. Bij een camera stel je met <b>Instellen…</b> de hoeken in — <b>✨ Hoeken automatisch zoeken</b> doet dat voor je.</p>' +
      '<p>Zelf proberen met de muis: zet de <b>🎮 Speelmodus</b> aan (<kbd>I</kbd>) en klik op het beeld.</p>',
    target: ['#m-source', '#m-interactive'],
    beamerTarget: ['.fp-body[data-mode="2d"] [data-m-source]'],
    optional: true,
    check: (ctx) => contentSurfaces(ctx).some((s) => s.source === 'interactive'),
    actions: [{ id: 'interactive', label: '💧 Probeer Waterrimpels' }],
  },
  hideStep('worden alleen je beelden geprojecteerd'),
  SAVE,
  {
    id: 'export',
    title: 'Een animatie op maat maken',
    body:
      '<p>Bij <b>7 Export</b> download je het <b>sjabloon</b>: een PNG op beamerresolutie met de omtrek, de naam en de maat van elk vlak — zo zie je waar elke animatie komt. ' +
      'Het pakket voor <b>After Effects</b> of <b>Blender</b> bouwt de mapping daar na, met per vlak een plek voor je animatie.</p>' +
      '<p>Render je animatie en zet hem met <b>⇪ Upload</b> terug op de vlakken.</p>',
    target: ['#m-export-template', '#m-export-ae', '#m-export-blender'],
    optional: true,
    check: (ctx) => has(ctx, 'export2d'),
    actions: [{ id: 'template', label: '⬇ Sjabloon (.png)' }],
  },
  {
    id: 'done',
    title: 'Klaar — veel plezier met mappen!',
    body:
      '<p>Je kent nu de hele werkwijze. Handig om te onthouden:</p>' +
      '<ul><li><kbd>Ctrl</kbd>+<kbd>Z</kbd> maakt alles ongedaan</li>' +
      '<li><kbd>T</kbd> zet een testbeeld op alle vlakken, <kbd>S</kbd> toont alleen het geselecteerde vlak</li>' +
      '<li><kbd>B</kbd> maakt het hele beeld zwart (blackout)</li>' +
      '<li><kbd>?</kbd> opent de hulp met alle sneltoetsen en oplossingen voor veelvoorkomende problemen; daar start je de tutorial ook opnieuw.</li></ul>',
    manual: true,
    final: true,
    actions: [{ id: 'restart', label: '↺ Opnieuw beginnen' }],
  },
]);

export const TUTORIAL_3D = Object.freeze([
  {
    id: 'intro',
    title: 'Welkom bij de 3D Blender Calibrator',
    body:
      '<p>Hier kalibreer je de beamer op een <b>3D-object</b>: een doos of je eigen model. Je sleept genummerde <b>ankers</b> naar de echte hoeken van het object; ' +
      'de app berekent daaruit waar de beamer staat en welke lens hij heeft (OpenCV solvePnP).</p>' +
      '<p>Die camera exporteer je naar <b>Blender</b>, zodat elke animatie die je daar maakt precies op het object valt. Met <b>🎓</b> zet je de tutorial uit en weer aan.</p>',
    manual: true,
  },
  PROJECTOR,
  {
    id: 'object',
    title: 'Beschrijf je object',
    body:
      '<p>Meet je object op en vul bij <b>2 Object</b> de <b>breedte, hoogte en diepte</b> in centimeters in.</p>' +
      '<p>Is het geen doos? Kies <b>Eigen model</b> en upload een .obj of .glb (bijvoorbeeld uit Blender) met de juiste eenheid. Hoe nauwkeuriger de maten, hoe beter de kalibratie.</p>',
    target: ['#box-fields', '#kind-custom'],
    check: (ctx) => has(ctx, 'object3d'),
    confirm: 'Maten kloppen ✓',
  },
  { ...FOCUS },
  BEAMER,
  {
    id: 'anchors',
    title: 'Sleep 4 ankers naar de echte hoeken',
    body:
      '<p>Op het beeld staan genummerde kruisjes: de <b>ankers</b>. Elk anker hoort bij een hoek van je object (de lijst bij <b>3 Ankers</b> zegt welke). ' +
      'Sleep een anker naar de plek waar die hoek in het echt zit — de ring wijst het volgende aan.</p>' +
      '<p>Kies goed zichtbare hoeken die ver uit elkaar liggen. Vanaf 4 ankers berekent de app waar de beamer staat.</p>',
    target: ['#anchor-list'],
    beamerTarget: ['#fp-anchor'],
    check: (ctx) => placedCount(ctx) >= 4,
    progress: (ctx) => {
      const n = placedCount(ctx);
      const next = nextAnchor(ctx);
      return { n: Math.min(n, 4), of: 4, text: `${n} van 4 ankers geplaatst${next && n < 4 ? ` — volgende: anker ${next.anchor.label}` : ''}` };
    },
    ring: (ctx) => {
      const next = nextAnchor(ctx);
      return next ? next.at : null;
    },
  },
  {
    id: 'more-anchors',
    title: 'Minstens 6 ankers op meerdere zijden',
    body:
      '<p>Met <b>6 of meer ankers</b>, verdeeld over <b>minstens twee zijden</b> (bijvoorbeeld de voorkant én de bovenkant), berekent de app ook de lens: het brandpunt (FOV) en de lens shift.</p>' +
      '<p>Liggen alle ankers in één vlak, dan kan dat niet — de app waarschuwt je dan. Een anker dat de beamer niet kan raken, verberg je in de lijst.</p>',
    target: ['#anchor-list'],
    beamerTarget: ['#fp-anchor'],
    check: (ctx) => {
      const sol = ctx.doc3d && ctx.doc3d.solution;
      return placedCount(ctx) >= 6 && !!sol && sol.count >= 6;
    },
    progress: (ctx) => {
      const n = placedCount(ctx);
      return { n: Math.min(n, 6), of: 6, text: `${n} van 6 ankers geplaatst` };
    },
    ring: (ctx) => {
      const next = nextAnchor(ctx);
      return next ? next.at : null;
    },
  },
  {
    id: 'check-rms',
    title: 'Controleer de nauwkeurigheid',
    body:
      '<p>Bij <b>4 Kalibratie</b> zie je de <b>RMS-afwijking</b>: hoeveel pixels de berekende hoeken gemiddeld naast jouw ankers liggen. Onder 1,5 px is goed, onder 1 px uitstekend.</p>' +
      '<p>Rode lijntjes en de ankerlijst tonen welk anker het meest afwijkt: sleep het opnieuw, of laat het los met de rechtermuisknop.</p>',
    target: ['#results', '#solve-status'],
    beamerTarget: ['#fp-rms'],
    check: (ctx) => {
      const sol = ctx.doc3d && ctx.doc3d.solution;
      return !!sol && sol.rms < 1.5;
    },
    detail: (ctx) => {
      const sol = ctx.doc3d && ctx.doc3d.solution;
      if (ctx.ui && ctx.ui.cv && ctx.ui.cv.status !== 'ready') return 'OpenCV.js wordt nog geladen…';
      if (!sol) return 'Nog geen kalibratie berekend.';
      return `Nu: RMS ${fmt(sol.rms)} px · grootste afwijking ${fmt(sol.maxError)} px`;
    },
    actions: [{ id: 'solve', label: 'Bereken nu (R)' }],
  },
  {
    id: 'fine',
    title: 'Fijn afstellen met de pijltjes',
    body:
      '<p>Selecteer een anker (klik erop of druk <kbd>Tab</kbd>) en verschuif het met de <b>pijltjestoetsen</b>: 1 pixel per druk, met <kbd>Shift</kbd> 10.</p>' +
      '<p>Zo zet je elk kruisje precies op zijn hoek. <kbd>Enter</kbd> neemt de voorspelde plek over voor een anker dat je nog niet geplaatst had.</p>',
    beamerTarget: ['.fp-body[data-mode="3d"] .fp-pad'],
    optional: true,
    check: (ctx) => has(ctx, 'nudge3d'),
    ring: (ctx) => {
      const doc = ctx.doc3d;
      const a = doc && ctx.ui ? doc.anchors.find((x) => x.id === ctx.ui.selectedId) : null;
      if (!a) return null;
      if (a.placed && a.uv) return a.uv.slice();
      const p = typeof ctx.predict === 'function' ? ctx.predict(a.id) : null;
      return p && p[2] > 0 ? [p[0], p[1]] : null;
    },
  },
  hideStep('licht alleen het lijnenmodel op je object op'),
  {
    id: 'export',
    title: 'Exporteer naar Blender',
    body:
      '<p>Klik bij <b>6 Opslaan &amp; export</b> op <b>⬇ Exporteer naar Blender (.py)</b> en open het script in Blender via <i>Scripting ▸ Open ▸ Run Script</i>. ' +
      'Je krijgt het object en een camera die precies kijkt zoals de beamer.</p>' +
      '<p>Animeer in Blender, render op de beamerresolutie en speel het resultaat beeldvullend af — bijvoorbeeld met de 2D Video Mapper.</p>',
    target: ['#btn-export'],
    beamerTarget: ['#fp-export'],
    check: (ctx) => has(ctx, 'export3d'),
    actions: [{ id: 'export3d', label: '⬇ Exporteer naar Blender (.py)' }],
  },
  SAVE,
  {
    id: 'done',
    title: 'Klaar — de beamer is gekalibreerd!',
    body:
      '<p>Je kent nu de hele werkwijze. Handig om te onthouden:</p>' +
      '<ul><li><kbd>Ctrl</kbd>+<kbd>Z</kbd> maakt alles ongedaan</li>' +
      '<li><kbd>V</kbd> beweegt de camera vrij voor een grove uitlijning, <kbd>R</kbd> rekent opnieuw</li>' +
      '<li><kbd>B</kbd> maakt het hele beeld zwart (blackout)</li>' +
      '<li><kbd>?</kbd> opent de hulp met alle sneltoetsen en oplossingen voor veelvoorkomende problemen; daar start je de tutorial ook opnieuw.</li></ul>',
    manual: true,
    final: true,
    actions: [{ id: 'restart', label: '↺ Opnieuw beginnen' }],
  },
]);

export const TUTORIALS = Object.freeze({ '2d': TUTORIAL_2D, '3d': TUTORIAL_3D });

export const stepsOf = (mode) => TUTORIALS[mode] || TUTORIAL_2D;

/* ================================================================== the remembered state */

/**
 * What the app remembers about help and guidance (localStorage, see persistence.js):
 *   { v: 1, welcomeSeen, hints, tutorial: { on, minimized, step: {2d, 3d}, done: {2d: [], 3d: []} } }
 */
export function defaultHelp() {
  return {
    v: 1,
    welcomeSeen: false,
    hints: true,
    tutorial: {
      on: true,
      minimized: false,
      step: { '2d': TUTORIAL_2D[0].id, '3d': TUTORIAL_3D[0].id },
      done: { '2d': [], '3d': [] },
    },
  };
}

/** Validates a stored help state; unknown step ids are dropped, missing fields get defaults. */
export function normalizeHelp(raw) {
  const h = defaultHelp();
  if (!raw || typeof raw !== 'object') return h;
  h.welcomeSeen = raw.welcomeSeen === true;
  h.hints = raw.hints !== false;
  const t = raw.tutorial && typeof raw.tutorial === 'object' ? raw.tutorial : {};
  h.tutorial.on = t.on !== false;
  h.tutorial.minimized = t.minimized === true;
  for (const mode of TUTORIAL_MODES) {
    const ids = stepsOf(mode).map((s) => s.id);
    const step = t.step && typeof t.step === 'object' ? t.step[mode] : null;
    if (ids.includes(step)) h.tutorial.step[mode] = step;
    const done = t.done && typeof t.done === 'object' && Array.isArray(t.done[mode]) ? t.done[mode] : [];
    h.tutorial.done[mode] = ids.filter((id) => done.includes(id));
  }
  return h;
}

const copy = (h) => JSON.parse(JSON.stringify(h));

export function stepIndex(help, mode) {
  const i = stepsOf(mode).findIndex((s) => s.id === help.tutorial.step[mode]);
  return i < 0 ? 0 : i;
}

export const isStepDone = (help, mode, id) => help.tutorial.done[mode].includes(id);

/** The tutorial of this mode was finished (its closing step reached and closed). */
export function isFinished(help, mode) {
  const steps = stepsOf(mode);
  return isStepDone(help, mode, steps[steps.length - 1].id);
}

/**
 * Marks every step whose check passes now as done (also steps further on: they are skipped
 * later). @returns {{help:object, newlyDone:string[]}}  the same help object when nothing changed
 */
export function latchDone(help, mode, ctx) {
  const done = new Set(help.tutorial.done[mode]);
  const newlyDone = [];
  for (const s of stepsOf(mode)) {
    if (done.has(s.id) || s.manual || typeof s.check !== 'function') continue;
    let ok = false;
    try {
      ok = !!s.check(ctx);
    } catch {
      ok = false;
    }
    if (ok) {
      done.add(s.id);
      newlyDone.push(s.id);
    }
  }
  if (!newlyDone.length) return { help, newlyDone };
  const h = copy(help);
  h.tutorial.done[mode] = stepsOf(mode)
    .map((s) => s.id)
    .filter((id) => done.has(id));
  return { help: h, newlyDone };
}

/** Index of the next step after `from` that still has to be done (the closing step when none). */
export function nextOpenIndex(help, mode, from = stepIndex(help, mode)) {
  const steps = stepsOf(mode);
  for (let i = from + 1; i < steps.length; i++) if (steps[i].final || !isStepDone(help, mode, steps[i].id)) return i;
  return steps.length - 1;
}

/** Shows step `to` (an index or a step id). */
export function goTo(help, mode, to) {
  const steps = stepsOf(mode);
  const i = typeof to === 'number' ? to : steps.findIndex((s) => s.id === to);
  if (i < 0 || i >= steps.length) return help;
  const h = copy(help);
  h.tutorial.step[mode] = steps[i].id;
  return h;
}

/** "Volgende": a manual step (text only) counts as done once it has been read. */
export function goNext(help, mode) {
  const cur = stepsOf(mode)[stepIndex(help, mode)];
  const h = cur && cur.manual && !cur.final ? markDone(help, mode, cur.id) : help;
  return goTo(h, mode, nextOpenIndex(h, mode));
}
export const goPrev = (help, mode) => goTo(help, mode, Math.max(0, stepIndex(help, mode) - 1));

export function markDone(help, mode, id) {
  if (isStepDone(help, mode, id) || !stepsOf(mode).some((s) => s.id === id)) return help;
  const h = copy(help);
  const done = new Set([...h.tutorial.done[mode], id]);
  h.tutorial.done[mode] = stepsOf(mode)
    .map((s) => s.id)
    .filter((x) => done.has(x));
  return h;
}

/** Back to the first step, nothing done (the tutorial is switched on). */
export function restartTutorial(help, mode) {
  const h = copy(help);
  h.tutorial.on = true;
  h.tutorial.minimized = false;
  h.tutorial.done[mode] = [];
  h.tutorial.step[mode] = stepsOf(mode)[0].id;
  return h;
}

/** The closing step was confirmed: the tutorial of this mode is finished and switched off. */
export function finishTutorial(help, mode) {
  const steps = stepsOf(mode);
  const h = markDone(help, mode, steps[steps.length - 1].id);
  const out = h === help ? copy(help) : h;
  out.tutorial.on = false;
  out.tutorial.step[mode] = steps[steps.length - 1].id;
  return out;
}

/** Switches the tutorial on or off; switching a finished tutorial on starts it again. */
export function setTutorialOn(help, on, mode) {
  if (on && isFinished(help, mode)) return restartTutorial(help, mode);
  const h = copy(help);
  h.tutorial.on = !!on;
  if (on) h.tutorial.minimized = false;
  return h;
}

/**
 * Everything the card needs to show the current step of a mode.
 * The step's functions may throw on odd states; they then count as "nothing to show".
 */
export function tutorialView(help, mode, ctx) {
  const steps = stepsOf(mode);
  const index = stepIndex(help, mode);
  const step = steps[index];
  const call = (fn, fallback) => {
    if (typeof fn !== 'function') return fn === undefined ? fallback : fn;
    try {
      return fn(ctx);
    } catch {
      return fallback;
    }
  };
  return {
    steps,
    index,
    step,
    total: steps.length,
    doneCount: steps.filter((s) => isStepDone(help, mode, s.id)).length,
    done: isStepDone(help, mode, step.id),
    body: call(step.body, ''),
    progress: call(step.progress, null),
    detail: call(step.detail, ''),
    ring: call(step.ring, null),
    actions: call(step.actions, []) || [],
  };
}
