/**
 * catalog.js — all interactive content the app offers, in the order of the menu.
 *
 * An app is a plain module:
 *   { id, name, kind: 'effect'|'game'|'learn'|'music'|'code', icon, description, params: [schema],
 *     defaultInputs?: { sound: true, … }      switched on when the app is chosen
 *     create(ctx) → { update(dt, input), draw(g), reset?(), dispose?() } }
 *
 *   ctx    { w, h, params (live, may change), random(), time() (s), createCanvas(w, h),
 *            code / sketchHost (only the p5.js app) }
 *   input  { w, h, dt, taps: [{x, y}], pointers: [{x, y}],
 *            sound: {level, bass, beat, bands?, wave?, live},
 *            activity: { cols, rows, data, any, at(x, y), max(x, y, r) } }   all positions in px
 *
 * All content is original to this app.
 */
import water from './apps/water.js';
import leaves from './apps/leaves.js';
import fish from './apps/fish.js';
import stardust from './apps/stardust.js';
import balloons from './apps/balloons.js';
import fireflies from './apps/fireflies.js';
import quiz from './apps/quiz.js';
import findit from './apps/findit.js';
import spectrum from './apps/spectrum.js';
import pulse from './apps/pulse.js';
import wave from './apps/wave.js';
import p5sketch from './apps/p5sketch.js';
import { normalizeParams, defaultParams } from './params.js';

export const APPS = Object.freeze([water, leaves, fish, stardust, balloons, fireflies, quiz, findit, spectrum, pulse, wave, p5sketch]);
export const APP_IDS = APPS.map((a) => a.id);
export const DEFAULT_APP = 'water';

export const findApp = (id) => APPS.find((a) => a.id === id) || null;

export const KINDS = Object.freeze({ effect: 'Effecten', game: 'Spelletjes', learn: 'Leren & quiz', music: 'Muziek', code: 'Eigen code' });

/** What a surface's content reacts to. */
export const INPUTS = Object.freeze([
  { id: 'pointer', icon: '🖱', name: 'Muis / aanraakscherm', short: 'Muis' },
  { id: 'camera', icon: '📷', name: 'Webcam', short: 'Webcam' },
  { id: 'depth', icon: '📡', name: 'Dieptecamera', short: 'Diepte' },
  { id: 'sound', icon: '🎤', name: 'Geluid (microfoon)', short: 'Geluid' },
]);
export const DEFAULT_INPUTS = Object.freeze({ pointer: true, camera: false, depth: false, sound: false });

export function normalizeInputs(raw) {
  const r = raw && typeof raw === 'object' ? raw : DEFAULT_INPUTS;
  const out = {};
  for (const i of INPUTS) out[i.id] = i.id in r ? !!r[i.id] : DEFAULT_INPUTS[i.id];
  return out;
}

/** Checked parameters for an app (defaults when raw is missing). */
export function appParams(appId, raw) {
  const app = findApp(appId) || findApp(DEFAULT_APP);
  return raw ? normalizeParams(app.params, raw) : defaultParams(app.params);
}
