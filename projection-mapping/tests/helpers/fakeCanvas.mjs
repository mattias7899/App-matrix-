/**
 * A canvas stand-in for Node: every 2D-context call is accepted and ignored, the few calls that
 * return something (gradients, image data) return usable objects. Lets the interactive apps run
 * their update / draw code in the unit tests.
 */
export function fakeCanvas(width, height) {
  const calls = { count: 0 };
  const gradient = { addColorStop() {} };
  const ctx = new Proxy(
    {
      canvas: null,
      createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      createLinearGradient: () => gradient,
      createRadialGradient: () => gradient,
      measureText: (t) => ({ width: String(t).length * 8 }),
    },
    {
      get(target, key) {
        if (key in target) return target[key];
        return () => {
          calls.count++;
        };
      },
      set(target, key, value) {
        target[key] = value;
        return true;
      },
    },
  );
  const canvas = { width, height, calls, getContext: () => ctx };
  ctx.canvas = canvas;
  return canvas;
}
