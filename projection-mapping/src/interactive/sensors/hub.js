/**
 * hub.js — starts and stops the sensors as the content needs them, and updates them every frame.
 *
 * A sensor runs while a visible interactive surface uses it, or while its settings window is
 * open (`hold`), so the live preview works before any surface uses it.
 */
import { CameraSensor } from './camera.js';
import { DepthSensor } from './depth.js';
import { MicrophoneSensor } from './microphone.js';
import { defaultSensors } from '../sensorsModel.js';

export class SensorHub {
  constructor() {
    this.camera = new CameraSensor();
    this.depth = new DepthSensor();
    this.sound = new MicrophoneSensor();
    this.held = { camera: false, depth: false, sound: false };
    this.settings = defaultSensors();
    this.listeners = new Set();
    for (const s of [this.camera, this.depth, this.sound]) s.onchange = () => this.emit();
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    for (const fn of this.listeners) fn();
  }

  hold(kind, on) {
    this.held[kind] = on;
  }

  /** Starts / stops the sensors. @param wants {camera, depth, sound} from the engine */
  apply(settings, wants) {
    this.settings = settings || defaultSensors();
    const need = (k) => wants[k] || this.held[k];
    const s = this.settings;
    if (need('camera')) {
      if (this.camera.status === 'off' || (this.camera.on && this.camera.deviceId !== s.camera.deviceId)) this.camera.start(s.camera.deviceId);
    } else if (this.camera.status !== 'off') this.camera.stop();
    if (need('depth')) {
      if (this.depth.status === 'off' || (this.depth.url && this.depth.url !== s.depth.url)) this.depth.start(s.depth.url);
    } else if (this.depth.status !== 'off') this.depth.stop();
    if (need('sound')) {
      if (this.sound.status === 'off') this.sound.start(s.sound.deviceId);
    } else if (this.sound.status !== 'off') this.sound.stop();
  }

  /** Is anything running that needs a new frame every time? */
  get busy() {
    return this.camera.on || this.depth.on || this.sound.on;
  }

  /** Once per animation frame (several callers in one frame share the result). */
  update(now) {
    if (now === this.lastUpdate) return;
    this.lastUpdate = now;
    const s = this.settings;
    this.camera.update(s.camera);
    this.depth.update(s.depth);
    this.sound.update(s.sound, now);
  }
}
