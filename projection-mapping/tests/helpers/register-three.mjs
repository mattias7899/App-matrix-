/**
 * Node.js has no import maps. This registers a tiny resolve hook so that test files can import
 * the browser modules unchanged: `three` and `three/addons/...` resolve to the vendored copies.
 * Usage: node --import ./tests/helpers/register-three.mjs --test tests/
 */
import { register } from 'node:module';

register('./three-resolve-hook.mjs', import.meta.url);
