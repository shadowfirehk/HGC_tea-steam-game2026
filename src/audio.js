const teaAudio = (() => {
  const AudioEngine = window.AudioContext || window.webkitAudioContext;
  const controls = document.querySelectorAll("[data-audio]");
  const settings = { music: true, effects: true };
  const storageKey = "hgc-tea-audio-v1";
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    for (const key of Object.keys(settings)) {
      if (typeof saved?.[key] === "boolean") settings[key] = saved[key];
    }
  } catch { /* Preferences last for this visit when storage is unavailable. */ }

  // Eight bars in D pentatonic. Each pair gives the eighth-note offset and MIDI pitch.
  const melody = [
    [[0, 69], [3, 73 - 2], [4, 74], [6, 69]],
    [[0, 66], [2, 64], [4, 62]],
    [[1, 64], [3, 66], [4, 69], [7, 71]],
    [[0, 69], [4, 66]],
    [[0, 74], [2, 76], [4, 78], [6, 76]],
    [[0, 74], [3, 71], [5, 69]],
    [[0, 66], [2, 69], [4, 64], [7, 66]],
    [[0, 62]]
  ];
  const bass = [50, 47, 52, 45, 50, 47, 45, 50];
  const eighth = 0.36;
  let context;
  let musicBus;
  let effectsBus;
  let timer = null;
  let step = 0;
  let nextBeat = 0;

  function tone(bus, time, hz, duration, volume, type = "sine", endHz = hz) {
    const voice = context.createOscillator();
    const envelope = context.createGain();
    voice.type = type;
    voice.frequency.setValueAtTime(hz, time);
    voice.frequency.exponentialRampToValueAtTime(endHz, time + duration);
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.exponentialRampToValueAtTime(volume, time + 0.009);
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    voice.connect(envelope).connect(bus);
    voice.onended = () => { voice.disconnect(); envelope.disconnect(); };
    voice.start(time);
    voice.stop(time + duration);
  }

  function scheduleMusic() {
    if (context.state !== "running" || document.hidden || !settings.music) return;
    nextBeat = Math.max(nextBeat, context.currentTime);
    while (nextBeat < context.currentTime + 0.16) {
      const bar = Math.floor(step / 8);
      const offset = step % 8;
      for (const [beat, pitch] of melody[bar]) {
        if (beat !== offset) continue;
        const hz = 440 * 2 ** ((pitch - 69) / 12);
        tone(musicBus, nextBeat, hz, 1.1, 0.16, "triangle");
        tone(musicBus, nextBeat, hz * 2.002, 0.28, 0.055);
        tone(musicBus, nextBeat + 0.11, hz, 0.65, 0.024);
      }
      if (offset === 0 || offset === 4) {
        const pitch = bass[bar] + (offset === 4 ? 7 : 0);
        tone(musicBus, nextBeat, 440 * 2 ** ((pitch - 69) / 12), 1.35, 0.14);
      }
      step = (step + 1) % (melody.length * 8);
      nextBeat += eighth;
    }
  }

  function syncMusic() {
    if (timer !== null && (!settings.music || document.hidden || context.state !== "running")) {
      clearInterval(timer);
      timer = null;
    }
    if (settings.music && !document.hidden && context.state === "running" && timer === null) {
      nextBeat = context.currentTime + 0.02;
      scheduleMusic();
      timer = setInterval(scheduleMusic, 80);
    }
  }

  async function activate() {
    if (!AudioEngine || document.hidden || (!settings.music && !settings.effects)) return false;
    try {
      if (!context) {
        context = new AudioEngine();
        musicBus = context.createGain();
        effectsBus = context.createGain();
        musicBus.gain.value = settings.music ? 0.42 : 0;
        effectsBus.gain.value = settings.effects ? 0.8 : 0;
        musicBus.connect(context.destination);
        effectsBus.connect(context.destination);
        context.addEventListener("statechange", syncMusic);
      }
      if (context.state !== "running") await context.resume();
      syncMusic();
      return context.state === "running" && !document.hidden;
    } catch { return false; }
  }

  // Cue notes are [delay, start frequency, duration, end frequency].
  const cues = {
    start: [[0, 440, 0.22], [0.12, 587, 0.38]],
    correct: [[0, 587, 0.17], [0.1, 740, 0.28]],
    retry: [[0, 330, 0.15], [0.12, 294, 0.22]],
    gather: [[0, 660, 0.09], [0.065, 880, 0.18]],
    tap: [[0, 420, 0.075, 160], [0.085, 630, 0.095, 220]],
    pour: [[0, 470, 0.09, 710], [0.07, 560, 0.12, 830], [0.17, 490, 0.15, 700]],
    simmer: [[0, 155, 0.13, 330], [0.14, 210, 0.12, 420], [0.32, 180, 0.15, 380]],
    finish: [[0, 440, 0.28], [0.15, 587, 0.3], [0.30, 740, 0.3], [0.48, 880, 0.65]]
  };

  async function play(cue) {
    if (!(await activate()) || !settings.effects) return;
    const now = context.currentTime;
    for (const [delay, hz, duration, endHz] of cues[cue]) {
      tone(effectsBus, now + delay, hz, duration, 0.15, "sine", endHz);
    }
  }

  function showSetting(button) {
    const on = Boolean(AudioEngine && settings[button.dataset.audio]);
    button.disabled = !AudioEngine;
    button.setAttribute("aria-pressed", String(on));
    button.querySelector("span").textContent = on ? "開" : "關";
  }

  for (const button of controls) {
    showSetting(button);
    button.addEventListener("click", () => {
      const key = button.dataset.audio;
      settings[key] = !settings[key];
      showSetting(button);
      try { localStorage.setItem(storageKey, JSON.stringify(settings)); } catch { /* Optional. */ }
      if (context) {
        const bus = key === "music" ? musicBus : effectsBus;
        const level = key === "music" ? 0.42 : 0.8;
        bus.gain.setTargetAtTime(settings[key] ? level : 0, context.currentTime, 0.015);
        syncMusic();
      }
      if (key === "effects" && settings.effects) play("gather");
      else if (settings[key]) activate();
    });
  }

  document.addEventListener("click", event => {
    if (event.target.closest('a[href="#tea-menu"], [data-tea]')) activate();
  });
  document.addEventListener("visibilitychange", () => {
    if (!context) return;
    if (document.hidden) {
      syncMusic();
      context.suspend().catch(() => {});
    } else {
      activate();
    }
  });
  return { play };
})();

window.teaAudio = teaAudio;
