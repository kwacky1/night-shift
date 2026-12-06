// The tray speaker and its volume popover (master volume, Mute, Engine). Settings go through
// ctx.setAudio, which applies them to the audio engine and saves them.
const speakerSvg = (muted) => `<svg class="speaker" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" shape-rendering="crispEdges">
  <path d="M2 6h3l4-3v10l-4-3H2z" fill="#000"/>
  ${muted
    ? '<path d="M11 6l4 4M15 6l-4 4" stroke="#a00" stroke-width="1.5"/>'
    : '<path d="M11 6q1.5 2 0 4M13 4q3 4 0 8" stroke="#000" fill="none"/>'}
</svg>`;

export const initVolume = (tray, pop, ctx) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'volume';
  tray.insertBefore(btn, tray.querySelector('.clock'));
  pop.className = 'raised';
  pop.hidden = true;
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Volume');
  pop.innerHTML = `
    <div class="vol-title">Volume</div>
    <input type="range" class="vol-slider" min="0" max="100" step="5" aria-label="Master volume" />
    <span class="vol-pct"></span>
    <label><input type="checkbox" class="vol-mute" /> Mute</label>
    <label title="Generator 2's engine note in GEARGRIND.EXE"><input type="checkbox" class="vol-engine" /> Engine</label>`;
  const slider = pop.querySelector('.vol-slider');
  const pct = pop.querySelector('.vol-pct');
  const mute = pop.querySelector('.vol-mute');
  const engine = pop.querySelector('.vol-engine');

  const render = () => {
    const s = ctx.audio.settings;
    const muted = s.muted || s.volume === 0;
    btn.innerHTML = speakerSvg(muted);
    btn.dataset.muted = String(s.muted);
    btn.setAttribute('aria-pressed', String(!pop.hidden));
    btn.setAttribute('aria-label', `Volume ${Math.round(s.volume * 100)}%${s.muted ? ', muted' : ''}`);
    btn.title = `Sound ${s.muted ? 'muted' : `on (${Math.round(s.volume * 100)}%)`}. Click for volume.`;
    slider.value = String(Math.round(s.volume * 100));
    pct.textContent = `${Math.round(s.volume * 100)}%`;
    mute.checked = s.muted;
    engine.checked = s.engine;
  };
  const setOpen = (open) => {
    pop.hidden = !open;
    render();
    if (open) slider.focus({ preventScroll: true });
  };

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    setOpen(pop.hidden);
  });
  slider.addEventListener('input', () => ctx.setAudio({ volume: Number(slider.value) / 100, ...(Number(slider.value) > 0 && { muted: false }) }));
  mute.addEventListener('change', () => ctx.setAudio({ muted: mute.checked }));
  engine.addEventListener('change', () => ctx.setAudio({ engine: engine.checked }));
  pop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      setOpen(false);
      btn.focus({ preventScroll: true });
    }
  });
  window.addEventListener('pointerdown', (e) => {
    if (!pop.hidden && !e.target.closest?.('#volume, #taskbar .volume')) setOpen(false);
  });
  render();
  return { render };
};
