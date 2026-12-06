/**
 * Waterrimpels — a pool of water. Whoever moves over it or touches it makes waves.
 * A small height field (wave equation) is simulated and shaded with highlights on the slopes.
 */
import { clamp, hexToRgb } from '../util.js';

export default {
  id: 'water',
  name: 'Waterrimpels',
  kind: 'effect',
  icon: '💧',
  description: 'Een waterplas: wie erover loopt, zwaait of aanraakt maakt golven.',
  params: [
    { id: 'color', label: 'Waterkleur', type: 'color', value: '#0b4f8c' },
    { id: 'strength', label: 'Golfkracht', type: 'range', min: 0.1, max: 1, step: 0.05, value: 0.6, unit: '%' },
    { id: 'calm', label: 'Golven doven uit', type: 'select', options: [['fast', 'snel'], ['normal', 'normaal'], ['slow', 'langzaam']], value: 'normal' },
  ],
  create(ctx) {
    const gw = clamp(Math.round(ctx.w / 6), 32, 200);
    const gh = clamp(Math.round((gw * ctx.h) / ctx.w), 16, 200);
    let cur = new Float32Array(gw * gh);
    let prev = new Float32Array(gw * gh);
    const small = ctx.createCanvas(gw, gh);
    const sg = small.getContext('2d');
    const img = sg.createImageData(gw, gh);
    let acc = 0;

    const drop = (cx, cy, radius, amount) => {
      const x0 = Math.floor(cx - radius);
      const y0 = Math.floor(cy - radius);
      for (let y = Math.max(1, y0); y <= Math.min(gh - 2, y0 + 2 * radius); y++) {
        for (let x = Math.max(1, x0); x <= Math.min(gw - 2, x0 + 2 * radius); x++) {
          const d = Math.hypot(x - cx, y - cy) / radius;
          if (d < 1) cur[y * gw + x] += amount * (0.5 + 0.5 * Math.cos(Math.PI * d));
        }
      }
    };

    return {
      update(dt, input) {
        const p = ctx.params;
        const damp = p.calm === 'fast' ? 0.965 : p.calm === 'slow' ? 0.993 : 0.982;
        const sx = gw / ctx.w;
        const sy = gh / ctx.h;
        for (const t of input.taps) drop(t.x * sx, t.y * sy, Math.max(2, gw / 30), 1.4 * p.strength);
        const act = input.activity;
        if (act.any) {
          for (let y = 1; y < gh - 1; y++) {
            for (let x = 1; x < gw - 1; x++) {
              const a = act.at((x + 0.5) / sx, (y + 0.5) / sy);
              if (a > 0.15) cur[y * gw + x] -= a * 0.08 * p.strength;
            }
          }
        }
        acc = Math.min(acc + dt * 60, 3);
        while (acc >= 1) {
          acc -= 1;
          for (let y = 1; y < gh - 1; y++) {
            for (let x = 1; x < gw - 1; x++) {
              const i = y * gw + x;
              prev[i] = ((cur[i - 1] + cur[i + 1] + cur[i - gw] + cur[i + gw]) * 0.5 - prev[i]) * damp;
            }
          }
          const t = cur;
          cur = prev;
          prev = t;
        }
      },
      draw(g) {
        const [r0, g0, b0] = hexToRgb(ctx.params.color);
        const d = img.data;
        for (let y = 0; y < gh; y++) {
          for (let x = 0; x < gw; x++) {
            const i = y * gw + x;
            const sxl = cur[i - (x > 0 ? 1 : 0)] - cur[i + (x < gw - 1 ? 1 : 0)];
            const syl = cur[i - (y > 0 ? gw : 0)] - cur[i + (y < gh - 1 ? gw : 0)];
            const light = clamp((sxl + syl) * 3, -1, 1);
            const shine = Math.max(0, light) ** 2 * 255;
            const k = 1 + light * 0.35 + cur[i] * 0.2;
            const o = i * 4;
            d[o] = clamp(r0 * k + shine, 0, 255);
            d[o + 1] = clamp(g0 * k + shine, 0, 255);
            d[o + 2] = clamp(b0 * k + shine, 0, 255);
            d[o + 3] = 255;
          }
        }
        sg.putImageData(img, 0, 0);
        g.imageSmoothingEnabled = true;
        g.drawImage(small, 0, 0, ctx.w, ctx.h);
      },
      energy() {
        let e = 0;
        for (let i = 0; i < cur.length; i++) e += Math.abs(cur[i]);
        return e;
      },
    };
  },
};
