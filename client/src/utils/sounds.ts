const SOUND_STORAGE_KEY = 'guess-who-sound-enabled';
const CARD_FLIP_COOLDOWN_MS = 40;

let audioCtx: AudioContext | null = null;
let lastCardFlipAt = 0;
let soundEnabled = (() => {
  try {
    return localStorage.getItem(SOUND_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
})();

export function isSoundEnabled(): boolean {
  return soundEnabled;
}

export function setSoundEnabled(enabled: boolean): void {
  soundEnabled = enabled;
  try {
    localStorage.setItem(SOUND_STORAGE_KEY, String(enabled));
  } catch {
    // Игнорируем ограничения localStorage в приватном режиме.
  }
}

function getContext(): AudioContext | null {
  if (!soundEnabled || typeof window === 'undefined') return null;
  try {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!audioCtx) audioCtx = new Ctor();
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function playTone(
  ctx: AudioContext,
  options: {
    startFreq: number;
    endFreq?: number;
    delay?: number;
    duration: number;
    gain: number;
    type?: OscillatorType;
  }
): void {
  const now = ctx.currentTime + (options.delay ?? 0);
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = options.type ?? 'sine';
  osc.frequency.setValueAtTime(options.startFreq, now);
  if (options.endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, options.endFreq), now + options.duration);
  }
  amp.gain.setValueAtTime(0.0001, now);
  amp.gain.linearRampToValueAtTime(options.gain, now + 0.008);
  amp.gain.exponentialRampToValueAtTime(0.0001, now + options.duration);
  osc.onended = () => {
    osc.onended = null;
    try {
      osc.disconnect();
      amp.disconnect();
    } catch {
      // Игнорируем повторное отключение узлов при закрытии контекста.
    }
  };
  osc.connect(amp);
  amp.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + options.duration + 0.015);
}

function playFilteredTap(ctx: AudioContext, centerFreq: number, duration: number, gain: number, delay = 0): void {
  const sampleCount = Math.max(64, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i += 1) {
    const envelope = Math.pow(1 - i / sampleCount, 2.2);
    data[i] = (Math.random() * 2 - 1) * envelope;
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = centerFreq;
  filter.Q.value = 1.6;
  const amp = ctx.createGain();
  const now = ctx.currentTime + delay;
  amp.gain.setValueAtTime(gain, now);
  amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  source.onended = () => {
    source.onended = null;
    try {
      source.disconnect();
      filter.disconnect();
      amp.disconnect();
    } catch {
      // Игнорируем повторное отключение узлов при закрытии контекста.
    }
  };
  source.connect(filter);
  filter.connect(amp);
  amp.connect(ctx.destination);
  source.start(now);
}

/** Мягкий тактильный стук/переворот карточки на столе. */
export function playCardFlip(eliminated: boolean): void {
  try {
    const ctx = getContext();
    if (!ctx) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - lastCardFlipAt < CARD_FLIP_COOLDOWN_MS) return;
    lastCardFlipAt = nowMs;
    if (eliminated) {
      playFilteredTap(ctx, 680, 0.04, 0.14);
      playTone(ctx, { startFreq: 175, endFreq: 92, duration: 0.06, gain: 0.075, type: 'triangle' });
    } else {
      playFilteredTap(ctx, 1320, 0.032, 0.11);
      playTone(ctx, { startFreq: 245, endFreq: 365, duration: 0.055, gain: 0.06, type: 'sine' });
    }
  } catch {
    // Никогда не прерываем игру при ограничениях аудио.
  }
}

/** Лёгкий двузвучный перезвон при выборе своего персонажа. */
export function playSelectHero(): void {
  try {
    const ctx = getContext();
    if (!ctx) return;
    playTone(ctx, { startFreq: 523.25, duration: 0.14, gain: 0.065, type: 'sine', delay: 0 });
    playTone(ctx, { startFreq: 659.25, duration: 0.2, gain: 0.07, type: 'triangle', delay: 0.075 });
  } catch {
    // Игнорируем ошибки Web Audio API.
  }
}

/** Тёплый аккорд готовности колоды. */
export function playDeckReady(): void {
  try {
    const ctx = getContext();
    if (!ctx) return;
    playTone(ctx, { startFreq: 440, duration: 0.28, gain: 0.05, type: 'triangle', delay: 0 });
    playTone(ctx, { startFreq: 554.37, duration: 0.3, gain: 0.048, type: 'sine', delay: 0.045 });
    playTone(ctx, { startFreq: 659.25, duration: 0.36, gain: 0.055, type: 'sine', delay: 0.09 });
  } catch {
    // Игнорируем ошибки Web Audio API.
  }
}

/** Тихий сигнал событий комнаты (вход соперника, новый раунд). */
export function playRoomPing(): void {
  try {
    const ctx = getContext();
    if (!ctx) return;
    playTone(ctx, { startFreq: 587.33, endFreq: 783.99, duration: 0.12, gain: 0.055, type: 'sine' });
  } catch {
    // Игнорируем ошибки Web Audio API.
  }
}

/** Быстрый веерный шорох при сбросе вычеркнутых карт. */
export function playReset(): void {
  try {
    const ctx = getContext();
    if (!ctx) return;
    playFilteredTap(ctx, 420, 0.035, 0.09, 0);
    playFilteredTap(ctx, 760, 0.035, 0.09, 0.038);
    playFilteredTap(ctx, 1140, 0.04, 0.1, 0.076);
  } catch {
    // Игнорируем ошибки Web Audio API.
  }
}

/** Тёплый победный перезвон при угадывании героя. */
export function playGuessWin(): void {
  try {
    const ctx = getContext();
    if (!ctx) return;
    playTone(ctx, { startFreq: 523.25, duration: 0.18, gain: 0.07, type: 'triangle', delay: 0 });
    playTone(ctx, { startFreq: 659.25, duration: 0.2, gain: 0.07, type: 'sine', delay: 0.08 });
    playTone(ctx, { startFreq: 783.99, duration: 0.34, gain: 0.08, type: 'sine', delay: 0.16 });
  } catch {
    // Игнорируем ошибки Web Audio API.
  }
}

/** Мягкий приглушённый двойной стук при промахе с догадкой. */
export function playGuessMiss(): void {
  try {
    const ctx = getContext();
    if (!ctx) return;
    playTone(ctx, { startFreq: 196, endFreq: 146, duration: 0.11, gain: 0.075, type: 'triangle', delay: 0 });
    playTone(ctx, { startFreq: 146, endFreq: 110, duration: 0.15, gain: 0.07, type: 'sine', delay: 0.1 });
  } catch {
    // Игнорируем ошибки Web Audio API.
  }
}
