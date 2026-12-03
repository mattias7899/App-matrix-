import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';

const vendor = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../vendor/three');

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'three') {
    return { url: pathToFileURL(path.join(vendor, 'build/three.module.js')).href, shortCircuit: true };
  }
  if (specifier.startsWith('three/addons/')) {
    const rest = specifier.slice('three/addons/'.length);
    return { url: pathToFileURL(path.join(vendor, 'examples/jsm', rest)).href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
