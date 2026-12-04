/**
 * skipWelcome.mjs — the end-to-end tests of the tools play an experienced user: no welcome window
 * and no tutorial (those have their own test, tutorial.e2e.mjs). Set before the page loads, on
 * every page of the browser context, unless the test stored its own help state.
 */
export async function skipWelcome(context) {
  await context.addInitScript(() => {
    try {
      if (!localStorage.getItem('pmc.help.v1')) {
        localStorage.setItem('pmc.help.v1', JSON.stringify({ v: 1, welcomeSeen: true, hints: true, tutorial: { on: false } }));
      }
    } catch {
      /* no storage: the welcome window then simply shows */
    }
  });
}
