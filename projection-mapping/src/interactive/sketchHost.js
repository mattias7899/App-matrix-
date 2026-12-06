/**
 * sketchHost.js — runs a user's p5.js sketch safely, in a sandboxed frame (browser only).
 *
 * The frame gets `sandbox="allow-scripts"` (no access to the app, its storage or the projects),
 * p5.js and the sketch itself. The host drives it frame by frame: before every draw() it passes the
 * inputs (taps, activity, sound, mouse), the frame draws and sends its picture back as an
 * ImageBitmap, which the p5 app draws onto the surface. Errors come back with their line number.
 */

const SOURCE_URL = 'vendor/p5/p5.min.js';
let p5Source = null;

/** The p5.js library text: embedded in the standalone file, else fetched once. */
export function loadP5Source() {
  if (!p5Source) {
    const inline = typeof document !== 'undefined' && document.getElementById('p5-source');
    p5Source = inline
      ? Promise.resolve(inline.textContent)
      : fetch(SOURCE_URL).then((r) => {
          if (!r.ok) throw new Error(`p5.js niet gevonden (${r.status})`);
          return r.text();
        });
    p5Source.catch(() => {
      p5Source = null;
    });
  }
  return p5Source;
}

const scriptSafe = (code) => code.replace(/<\/(script)/gi, '<\\/$1');
const jsonSafe = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/** Before the sketch: error reporting and the input globals. */
function preScript(w, h, token) {
  return `
(function () {
  var TOKEN = ${jsonSafe(token)};
  window.__pm = {
    W: ${w}, H: ${h}, start: 0, lines: 0, act: null,
    send: function (m, transfer) { m.pm = 'p5'; m.token = TOKEN; parent.postMessage(m, '*', transfer || []); },
    // line in the sketch from a document line (the sketch is its own script in this document)
    line: function (docLine) { var l = docLine - __pm.start + 1; return l >= 1 && l <= __pm.lines ? l : 0; },
    lineOf: function (e) {
      var re = /about:srcdoc:(\\d+)/g, st = (e && e.stack) || '', m;
      while ((m = re.exec(st))) { var l = __pm.line(Number(m[1])); if (l) return l; }
      return 0;
    },
    fail: function (message, line) { __pm.send({ type: 'error', message: String(message || 'Fout'), line: line || 0 }); }
  };
  // the frame has no motion sensors: keep p5 from asking for them (a console warning per event)
  var add = window.addEventListener;
  window.addEventListener = function (type) {
    if (type === 'devicemotion' || type === 'deviceorientation') return;
    return add.apply(this, arguments);
  };
  window.onerror = function (msg, src, line, col, e) {
    __pm.fail((e && e.message) || msg, __pm.line(line) || __pm.lineOf(e));
    return true;
  };
  window.taps = []; window.pointers = []; window.soundLevel = 0; window.soundBass = 0; window.beat = false;
  window.bands = new Array(16).fill(0); window.wave = new Array(128).fill(0);
  window.activityAt = function (x, y) {
    var act = __pm.act;
    if (!act) return 0;
    var c = Math.floor((x / __pm.W) * act.cols), r = Math.floor((y / __pm.H) * act.rows);
    if (c < 0 || r < 0 || c >= act.cols || r >= act.rows) return 0;
    return act.data[r * act.cols + c];
  };
})();`;
}

/** After the sketch: wraps setup / draw and takes the inputs per frame. */
function postScript() {
  return `
(function () {
  var pm = window.__pm, W = pm.W, H = pm.H;
  var userSetup = typeof window.setup === 'function' ? window.setup : null;
  var ready = false, pressed = false;
  window.setup = function () {
    pixelDensity(1); // the picture is drawn at the surface's size anyway
    createCanvas(W, H);
    noLoop();
    try {
      if (userSetup) userSetup();
    } catch (e) {
      pm.fail(e && e.message, pm.lineOf(e));
    }
    noLoop();
    ready = true;
    pm.send({ type: 'ready' });
  };
  // errors in draw() are reported here, so they never reach the console as uncaught
  var userDraw = typeof window.draw === 'function' ? window.draw : function () {};
  var lastFail = '';
  window.draw = function () {
    try {
      userDraw();
    } catch (e) {
      var msg = (e && e.message) || String(e);
      if (msg !== lastFail) pm.fail(msg, pm.lineOf(e));
      lastFail = msg;
    }
  };
  function setProp(k, v) {
    var p = window.p5 && p5.instance;
    if (p && p._setProperty) p._setProperty(k, v); else window[k] = v;
  }
  window.addEventListener('message', function (ev) {
    var m = ev.data;
    if (!m || m.pm !== 'p5' || m.type !== 'frame') return;
    if (!ready) { pm.send({ type: 'skip' }); return; }
    var p = p5.instance;
    var sx = (p.width || W) / W, sy = (p.height || H) / H; // the sketch may have made its own canvas size
    var i = m.input;
    pm.act = i.activity;
    window.taps = i.taps.map(function (t) { return { x: t.x * sx, y: t.y * sy }; });
    window.pointers = i.pointers.map(function (t) { return { x: t.x * sx, y: t.y * sy }; });
    window.soundLevel = i.sound.level || 0; window.soundBass = i.sound.bass || 0; window.beat = !!i.sound.beat;
    if (i.sound.bands) window.bands = i.sound.bands;
    if (i.sound.wave) window.wave = i.sound.wave;
    try {
      setProp('deltaTime', i.dt * 1000);
      var pt = window.pointers[0];
      setProp('pmouseX', window.mouseX || 0); setProp('pmouseY', window.mouseY || 0);
      if (pt) { setProp('mouseX', pt.x); setProp('mouseY', pt.y); }
      setProp('mouseIsPressed', !!pt);
      if (pt && !pressed && typeof window.mousePressed === 'function') window.mousePressed();
      if (!pt && pressed && typeof window.mouseReleased === 'function') window.mouseReleased();
      pressed = !!pt;
      if (typeof window.tapped === 'function') for (var k = 0; k < window.taps.length; k++) window.tapped(window.taps[k].x, window.taps[k].y);
      redraw();
    } catch (e) {
      pm.fail(e && e.message, pm.lineOf(e));
    }
    createImageBitmap(p._renderer.elt).then(function (bmp) { pm.send({ type: 'frame', bitmap: bmp }, [bmp]); }, function () { pm.send({ type: 'skip' }); });
  });
})();`;
}

/** The whole document of the sandboxed frame; the sketch is a script of its own (for line numbers). */
export function sketchDocument(p5src, w, h, token, code) {
  const user = scriptSafe(code);
  const lines = user.split('\n').length;
  const head = (start) => `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;overflow:hidden;background:#000}</style>
<script>${scriptSafe(preScript(w, h, token))}</script>
<script>${scriptSafe(p5src)}</script>
<script>window.__pm.start = ${start}; window.__pm.lines = ${lines};</script>
<script>
`;
  const start = head(0).split('\n').length; // line of the sketch's first line (digits add no lines)
  return `${head(start)}${user}
</script>
<script>${scriptSafe(postScript())}</script></head><body></body></html>`;
}

let tokens = 0;

export class SketchHost {
  /**
   * @param {number} w  content width (the sketch's windowWidth)
   * @param {number} h  content height
   * @param {object} [o]
   * @param {HTMLElement} [o.parent]  where the hidden frame lives (default: document.body)
   */
  constructor(w, h, { parent = document.body } = {}) {
    this.w = w;
    this.h = h;
    this.parent = parent;
    this.frame_ = null;
    this.bitmap = null;
    this.error = null;
    this.busy = false;
    this.sentAt = 0;
    this.code = null;
    this.pendingTaps = []; // taps that came while the frame was still busy: sent with the next frame
    this.onMessage = (ev) => this.message(ev);
    window.addEventListener('message', this.onMessage);
  }

  /** Starts the sketch again with (new) code. */
  load(code) {
    this.code = code;
    this.error = null;
    this.busy = false;
    this.pendingTaps = [];
    this.token = `t${++tokens}`;
    const token = this.token;
    if (this.frame_) this.frame_.remove();
    this.frame_ = null;
    if (!code) return;
    loadP5Source().then(
      (src) => {
        if (token !== this.token) return;
        const f = document.createElement('iframe');
        f.setAttribute('sandbox', 'allow-scripts');
        f.setAttribute('aria-hidden', 'true');
        f.tabIndex = -1;
        f.className = 'sketch-frame';
        f.style.cssText = `position:fixed;left:-${this.w + 100}px;top:0;width:${this.w}px;height:${this.h}px;border:0;pointer-events:none;opacity:0`;
        f.srcdoc = sketchDocument(src, this.w, this.h, token, code);
        this.parent.appendChild(f);
        this.frame_ = f;
      },
      (e) => {
        this.error = { message: e.message, line: 0 };
      },
    );
  }

  /** Asks the sketch for the next picture (skipped while the previous one is still coming). */
  frame(input) {
    const f = this.frame_;
    if (!f || !f.contentWindow) return;
    for (const t of input.taps) if (this.pendingTaps.length < 32) this.pendingTaps.push({ x: t.x, y: t.y });
    const now = performance.now();
    if (this.busy) {
      if (now - this.sentAt < 3000) return;
      if (!this.error) this.error = { message: 'De schets reageert niet (een oneindige lus?)', line: 0 };
    }
    this.busy = true;
    this.sentAt = now;
    const a = input.activity;
    const msg = {
      pm: 'p5',
      type: 'frame',
      input: {
        dt: input.dt,
        taps: this.pendingTaps.splice(0),
        pointers: (input.pointers || []).map((t) => ({ x: t.x, y: t.y })),
        sound: { level: input.sound.level, bass: input.sound.bass, beat: input.sound.beat, bands: input.sound.bands ? Array.from(input.sound.bands) : null, wave: input.sound.wave ? Array.from(input.sound.wave) : null },
        activity: { cols: a.cols, rows: a.rows, data: Float32Array.from(a.data) },
      },
    };
    f.contentWindow.postMessage(msg, '*');
  }

  message(ev) {
    const m = ev.data;
    if (!m || m.pm !== 'p5' || m.token !== this.token || !this.frame_ || ev.source !== this.frame_.contentWindow) return;
    if (m.type === 'frame') {
      if (this.bitmap && this.bitmap.close) this.bitmap.close();
      this.bitmap = m.bitmap;
      this.busy = false;
      if (this.error && /reageert niet/.test(this.error.message)) this.error = null;
      if (this.onFrame) this.onFrame(this.bitmap);
    } else if (m.type === 'skip' || m.type === 'ready') {
      this.busy = false;
    } else if (m.type === 'error') {
      this.error = { message: m.message, line: m.line };
      this.busy = false;
      if (this.onError) this.onError(this.error);
    }
  }

  dispose() {
    this.token = null;
    window.removeEventListener('message', this.onMessage);
    if (this.frame_) this.frame_.remove();
    this.frame_ = null;
    if (this.bitmap && this.bitmap.close) this.bitmap.close();
    this.bitmap = null;
  }
}
