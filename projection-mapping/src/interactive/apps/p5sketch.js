/**
 * p5.js — runs one of the user's own sketches (made in the code editor) on the surface.
 *
 * The sketch runs in a sandboxed frame (SketchHost, browser only); this app passes the inputs to
 * it every frame and draws the picture it sends back. Without a host (tests) it shows a notice.
 */
import { bigText } from '../util.js';

export default {
  id: 'p5',
  name: 'Eigen schets (p5.js)',
  kind: 'code',
  icon: '✎',
  description: 'Je eigen p5.js-code op het vlak. Kies een schets of maak er een met “Code bewerken”; de voorbeelden helpen je op weg.',
  params: [],
  create(ctx) {
    const { w, h } = ctx;
    const host = typeof ctx.sketchHost === 'function' ? ctx.sketchHost(w, h) : null;
    let code = null;
    const inst = {
      host,
      update(dt, input) {
        const want = typeof ctx.code === 'string' ? ctx.code : '';
        if (want !== code) {
          code = want;
          if (host) host.load(code);
        }
        if (host && code) host.frame(input);
      },
      draw(g) {
        const unit = Math.min(w, h);
        if (host && host.bitmap && code) {
          g.fillStyle = '#000';
          g.fillRect(0, 0, w, h);
          g.drawImage(host.bitmap, 0, 0, w, h);
        } else {
          g.fillStyle = '#1b1530';
          g.fillRect(0, 0, w, h);
          bigText(g, '✎ p5.js', w / 2, h / 2 - unit * 0.07, unit * 0.1, '#ed225d');
          bigText(g, code ? 'Schets start…' : 'Nog geen schets: klik op “Code bewerken”', w / 2, h / 2 + unit * 0.06, unit * 0.045);
        }
        const err = host && host.error;
        if (err) {
          g.fillStyle = 'rgba(160,0,20,0.85)';
          g.fillRect(0, h - unit * 0.12, w, unit * 0.12);
          const line = err.line ? `regel ${err.line}: ` : '';
          bigText(g, `⚠ ${line}${err.message}`.slice(0, 90), unit * 0.03, h - unit * 0.06, unit * 0.035, '#ffffff', 'left');
        }
      },
      reset() {
        if (host) host.load(code || '');
      },
      dispose() {
        if (host) host.dispose();
      },
    };
    return inst;
  },
};
