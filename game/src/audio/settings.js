// Audio settings: master mute, master volume and the Gear Grind engine note. Kept in their own
// localStorage key, apart from the save, so a new shift (or a wiped save) keeps them.
export const AUDIO_KEY = 'night-shift:audio';
export const DEFAULT_AUDIO = Object.freeze({ muted: false, volume: 0.6, engine: true });

export const sanitiseAudio = (raw) => {
  const s = raw && typeof raw === 'object' ? raw : {};
  const volume = Number.isFinite(s.volume) ? Math.max(0, Math.min(1, s.volume)) : DEFAULT_AUDIO.volume;
  return {
    muted: typeof s.muted === 'boolean' ? s.muted : DEFAULT_AUDIO.muted,
    volume: Math.round(volume * 100) / 100,
    engine: typeof s.engine === 'boolean' ? s.engine : DEFAULT_AUDIO.engine,
  };
};

export const loadAudioSettings = (storage) => {
  try {
    return sanitiseAudio(JSON.parse(storage?.getItem(AUDIO_KEY) ?? 'null'));
  } catch {
    return { ...DEFAULT_AUDIO };
  }
};

export const saveAudioSettings = (storage, settings) => {
  const clean = sanitiseAudio(settings);
  try {
    storage?.setItem(AUDIO_KEY, JSON.stringify(clean));
  } catch {
    // Private mode or a full quota: the settings just won't persist.
  }
  return clean;
};
