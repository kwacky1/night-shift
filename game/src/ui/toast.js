// The one-off POWER FIRST tray toast (core/tips.js 'power-low'). A balloon above the right end of
// the taskbar. Clicking it opens (or focuses) GEARGRIND.EXE. It goes away when closed, when Gear
// Grind is focused, or when the mainframe is back over the flicker threshold. Visibility is UI-only.
import { actions } from '../core/actions.js';
import { powerConfig, powerLevel } from '../core/power.js';
import { POWER_TOAST } from '../core/tips.js';

export const initToast = (parent, ctx) => {
  const el = document.createElement('div');
  el.className = 'tip-toast raised';
  el.setAttribute('role', 'status');
  el.hidden = true;
  el.innerHTML = `<button type="button" class="open" title="Open GEARGRIND.EXE"><b></b><span></span></button><button type="button" class="close" aria-label="Close">&times;</button>`;
  el.querySelector('.open b').textContent = POWER_TOAST.title;
  el.querySelector('.open span').textContent = POWER_TOAST.text;
  parent.append(el);
  const hide = () => (el.hidden = true);
  el.querySelector('.open').addEventListener('click', () => {
    hide();
    if (ctx.getState().files.geargrind) ctx.dispatch(actions.openFile('geargrind'));
  });
  el.querySelector('.close').addEventListener('click', hide);
  return {
    show: () => (el.hidden = false),
    render: (state) => {
      if (el.hidden) return;
      const gg = state.windows.find((w) => w.kind === 'geargrind' && !w.minimised);
      const recovered = powerLevel(state) >= powerConfig(state).thresholds.flicker;
      if (state.phase !== 'desktop' || recovered || (gg && state.focusedWindowId === gg.id)) hide();
    },
  };
};
