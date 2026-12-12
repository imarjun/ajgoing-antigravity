(() => {
  'use strict';

  // Logical canvas coordinates (scaled crisply with devicePixelRatio)
  const W = 900;
  const H = 420;
  const GROUND_Y = 336;

  // Physics constants
  const GRAVITY = 2150;
  const JUMP_VELOCITY = -730;
  const VARIABLE_JUMP_DAMP = 0.56;
  const COYOTE_TIME = 0.09;
  const JUMP_BUFFER_TIME = 0.11;

  // Speed & scoring
  const BASE_SPEED = 310;
  const MAX_SPEED = 690;
  const STAR_BONUS = 50;
  const SHATTER_BONUS = 25;
  const FIRE_COOLDOWN = 0.2;
  const BULLET_SPEED = 840;
  const RESTART_LOCKOUT = 0.28;

  // localStorage keys
  const STORAGE_BEST_KEY = 'ridge_runner_high_score_v1';
  const STORAGE_MUTE_KEY = 'ridge_runner_muted_v1';

  // DOM Elements
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');

  const scoreEl = document.getElementById('score-value');
  const starsEl = document.getElementById('stars-value');
  const bestEl = document.getElementById('best-value');
  const paceEl = document.getElementById('pace-value');

  const startOverlay = document.getElementById('start-overlay');
  const pauseOverlay = document.getElementById('pause-overlay');
  const gameoverOverlay = document.getElementById('gameover-overlay');

  const startBestBanner = document.getElementById('start-best-banner');
  const startBestScore = document.getElementById('start-best-score');
  const gameoverReason = document.getElementById('gameover-reason');
  const newBestBadge = document.getElementById('new-best-badge');
  const finalScoreEl = document.getElementById('final-score');
  const finalStarsEl = document.getElementById('final-stars');
  const finalBestEl = document.getElementById('final-best');

  const startBtn = document.getElementById('start-btn');
  const resumeBtn = document.getElementById('resume-btn');
  const restartBtn = document.getElementById('restart-btn');
  const fireBtn = document.getElementById('fire-btn');
  const pauseBtn = document.getElementById('pause-btn');
  const muteBtn = document.getElementById('mute-btn');

  // ---------------------------------------------------------------------------
  // High-DPI Canvas Setup
  // ---------------------------------------------------------------------------
  function setupCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  setupCanvas();
  window.addEventListener('resize', setupCanvas);

  // ---------------------------------------------------------------------------
  // Safe Storage Helpers
  // ---------------------------------------------------------------------------
  function readStorage(key, fallback) {
    try {
      const value = window.localStorage.getItem(key);
      return value === null ? fallback : value;
    } catch {
      return fallback;
    }
  }

  function writeStorage(key, value) {
    try {
      window.localStorage.setItem(key, String(value));
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }

  // ---------------------------------------------------------------------------
  // Web Audio API Procedural Sound Engine (Zero external files)
  // ---------------------------------------------------------------------------
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = readStorage(STORAGE_MUTE_KEY, 'false') === 'true';
    }

    ensureContext() {
      if (this.muted) return null;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setMuted(flag) {
      this.muted = Boolean(flag);
      writeStorage(STORAGE_MUTE_KEY, this.muted);
    }

    playJump() {
      const ac = this.ensureContext();
      if (!ac) return;
      const now = ac.currentTime;

      const osc = ac.createOscillator();
      const gain = ac.createGain();
      const filter = ac.createBiquadFilter();

      osc.type = 'square';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(560, now + 0.11);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1600, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ac.destination);

      osc.start(now);
      osc.stop(now + 0.14);
    }

    playLand() {
      const ac = this.ensureContext();
      if (!ac) return;
      const now = ac.currentTime;
      const bufferSize = Math.floor(ac.sampleRate * 0.045);
      const buffer = ac.createBuffer(1, bufferSize, ac.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
      }

      const noise = ac.createBufferSource();
      noise.buffer = buffer;

      const filter = ac.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(750, now);

      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ac.destination);

      noise.start(now);
    }

    playStar() {
      const ac = this.ensureContext();
      if (!ac) return;
      const now = ac.currentTime;
      const notes = [880, 1174.66, 1567.98]; // A5 -> D6 -> G6 bright retro chime

      notes.forEach((freq, i) => {
        const start = now + i * 0.045;
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = i === 2 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.12, start + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);

        osc.connect(gain);
        gain.connect(ac.destination);

        osc.start(start);
        osc.stop(start + 0.17);
      });
    }

    playMilestone() {
      const ac = this.ensureContext();
      if (!ac) return;
      const now = ac.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5];

      notes.forEach((freq, i) => {
        const start = now + i * 0.055;
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.09, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.18);

        osc.connect(gain);
        gain.connect(ac.destination);

        osc.start(start);
        osc.stop(start + 0.19);
      });
    }

    playShoot() {
      const ac = this.ensureContext();
      if (!ac) return;
      const now = ac.currentTime;

      const osc = ac.createOscillator();
      const gain = ac.createGain();
      const filter = ac.createBiquadFilter();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(860, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.085);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2200, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ac.destination);

      osc.start(now);
      osc.stop(now + 0.1);
    }

    playShatter() {
      const ac = this.ensureContext();
      if (!ac) return;
      const now = ac.currentTime;

      // Crisp ice-burst noise
      const bufferSize = Math.floor(ac.sampleRate * 0.09);
      const buffer = ac.createBuffer(1, bufferSize, ac.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
      }
      const noise = ac.createBufferSource();
      noise.buffer = buffer;

      const filter = ac.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(1400, now);

      const nGain = ac.createGain();
      nGain.gain.setValueAtTime(0.09, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(ac.destination);
      noise.start(now);

      // Crystalline dual-tone ping
      [1240, 1680].forEach((freq, i) => {
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        const t0 = now + i * 0.025;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t0);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.18, t0 + 0.09);

        gain.gain.setValueAtTime(0.001, t0);
        gain.gain.linearRampToValueAtTime(0.09, t0 + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.1);

        osc.connect(gain);
        gain.connect(ac.destination);
        osc.start(t0);
        osc.stop(t0 + 0.11);
      });
    }

    playRicochet() {
      const ac = this.ensureContext();
      if (!ac) return;
      const now = ac.currentTime;

      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1320, now);
      osc.frequency.exponentialRampToValueAtTime(1920, now + 0.055);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.06, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.07);
    }

    playGameOver() {
      const ac = this.ensureContext();
      if (!ac) return;
      const now = ac.currentTime;
      const steps = [
        { freq: 330, dur: 0.11 },
        { freq: 247, dur: 0.12 },
        { freq: 146, dur: 0.24 },
      ];

      let cursor = now;
      steps.forEach((step) => {
        const osc = ac.createOscillator();
        const filter = ac.createBiquadFilter();
        const gain = ac.createGain();

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(step.freq, cursor);
        osc.frequency.exponentialRampToValueAtTime(step.freq * 0.78, cursor + step.dur);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(920, cursor);

        gain.gain.setValueAtTime(0.001, cursor);
        gain.gain.linearRampToValueAtTime(0.12, cursor + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, cursor + step.dur);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ac.destination);

        osc.start(cursor);
        osc.stop(cursor + step.dur + 0.02);
        cursor += step.dur * 0.88;
      });
    }
  }

  const sound = new SoundEngine();

  // ---------------------------------------------------------------------------
  // Parallax Background & Atmospheric Assets (Procedural)
  // ---------------------------------------------------------------------------
  function createSkyStars(count) {
    const colors = ['#ffffff', '#e6f5ff', '#fff2c9', '#b8e2f8'];
    const list = [];
    for (let i = 0; i < count; i++) {
      const depth = i < count * 0.55 ? 0 : i < count * 0.85 ? 1 : 2;
      list.push({
        x: Math.random() * W,
        y: 12 + Math.random() * (GROUND_Y - 120),
        size: depth === 0 ? 1.2 : depth === 1 ? 1.8 : 2.4,
        speed: depth === 0 ? 4 : depth === 1 ? 10 : 18,
        phase: Math.random() * Math.PI * 2,
        twinkleSpeed: 1.4 + Math.random() * 2.8,
        color: colors[Math.floor(Math.random() * colors.length)],
        cross: depth === 2 && Math.random() < 0.45,
      });
    }
    return list;
  }

  function createMountainRange(spanWidth, peakCount, minHeight, maxHeight, baseY, jaggedness) {
    const peaks = [];
    const step = spanWidth / peakCount;
    for (let i = 0; i < peakCount; i++) {
      const center = i * step + step * (0.28 + Math.random() * 0.44);
      const height = minHeight + Math.random() * (maxHeight - minHeight);
      const halfWidth = step * (0.68 + Math.random() * 0.48);
      const shoulderOffset = (Math.random() - 0.5) * halfWidth * jaggedness;
      peaks.push({
        cx: center,
        baseY,
        peakY: baseY - height,
        leftX: center - halfWidth,
        rightX: center + halfWidth,
        ridgeShift: shoulderOffset,
        snowRatio: 0.28 + Math.random() * 0.18,
      });
    }
    return { spanWidth, peaks };
  }

  function createFoothillProps(spanWidth) {
    const items = [];
    let x = 30;
    while (x < spanWidth - 60) {
      if (Math.random() < 0.28) {
        // Himalayan prayer flag pair
        const span = 56 + Math.random() * 34;
        items.push({ type: 'flags', x, span, h: 24 + Math.random() * 10 });
        x += span + 70 + Math.random() * 120;
      } else {
        // Cluster of retro alpine pine silhouettes
        const count = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < count; i++) {
          items.push({
            type: 'pine',
            x: x + i * 16 + Math.random() * 5,
            h: 20 + Math.random() * 22,
          });
        }
        x += 85 + Math.random() * 120;
      }
    }
    return { spanWidth, items };
  }

  function createSnowflakes(count) {
    const flakes = [];
    for (let i = 0; i < count; i++) {
      flakes.push({
        x: Math.random() * W,
        y: Math.random() * GROUND_Y,
        r: 1 + Math.random() * 1.9,
        vx: -28 - Math.random() * 55,
        vy: 18 + Math.random() * 36,
        alpha: 0.25 + Math.random() * 0.5,
      });
    }
    return flakes;
  }

  const skyStars = createSkyStars(88);
  const farMountains = createMountainRange(1260, 7, 130, 225, GROUND_Y - 12, 0.24);
  const midMountains = createMountainRange(1120, 8, 72, 145, GROUND_Y, 0.3);
  const foothillProps = createFoothillProps(1200);
  const snowflakes = createSnowflakes(48);

  // ---------------------------------------------------------------------------
  // Game State
  // ---------------------------------------------------------------------------
  let highScore = Math.max(0, parseInt(readStorage(STORAGE_BEST_KEY, '0'), 10) || 0);

  const state = {
    mode: 'start', // 'start' | 'playing' | 'paused' | 'gameover'
    elapsed: 0,
    worldTime: 0,
    speed: BASE_SPEED,
    distance: 0,
    starPoints: 0,
    shatterPoints: 0,
    starsCollected: 0,
    shatteredCount: 0,
    score: 0,
    nextMilestone: 500,
    scrollFar: 0,
    scrollMid: 0,
    scrollNear: 0,
    scrollGround: 0,
    nextSpawnX: W + 160,
    nextFallTimer: 2.2,
    shakeTime: 0,
    shakeStrength: 0,
    gameoverLockout: 0,
    isNewBest: false,
    deathReason: '',
    shootingStar: null,
    shootingStarTimer: 3.5,
    jumpHeld: false,
    fireHeld: false,
  };

  const player = {
    x: 148,
    y: GROUND_Y - 42,
    w: 28,
    h: 42,
    vy: 0,
    onGround: true,
    fallingIntoCrevasse: false,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    runPhase: 0,
    squash: 0,
    footstepTimer: 0,
    fireCooldown: 0,
    muzzleFlash: 0,
    aimAngle: -0.08,
    recoil: 0,
  };

  let rocks = [];
  let crevasses = [];
  let collectibles = [];
  let fallingHazards = [];
  let bullets = [];
  let particles = [];
  let popups = [];

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
  function formatScore(val) {
    return String(Math.floor(val)).padStart(5, '0');
  }

  function syncHud() {
    scoreEl.textContent = formatScore(state.score);
    starsEl.textContent = `★ ${state.starsCollected}`;
    bestEl.textContent = formatScore(highScore);
    const mult = (state.speed / BASE_SPEED).toFixed(1);
    paceEl.textContent = `${mult}×`;

    muteBtn.textContent = sound.muted ? 'SFX: OFF' : 'SFX: ON';
    muteBtn.setAttribute('aria-pressed', String(sound.muted));

    if (highScore > 0) {
      startBestBanner.hidden = false;
      startBestScore.textContent = String(highScore);
    } else {
      startBestBanner.hidden = true;
    }
  }

  function resetRun() {
    state.mode = 'playing';
    state.elapsed = 0;
    state.speed = BASE_SPEED;
    state.distance = 0;
    state.starPoints = 0;
    state.shatterPoints = 0;
    state.starsCollected = 0;
    state.shatteredCount = 0;
    state.score = 0;
    state.nextMilestone = 500;
    state.nextSpawnX = W + 180;
    state.nextFallTimer = 2.1;
    state.shakeTime = 0;
    state.shakeStrength = 0;
    state.gameoverLockout = 0;
    state.isNewBest = false;
    state.deathReason = '';
    state.jumpHeld = false;
    state.fireHeld = false;

    player.y = GROUND_Y - player.h;
    player.vy = 0;
    player.onGround = true;
    player.fallingIntoCrevasse = false;
    player.coyoteTimer = 0;
    player.jumpBufferTimer = 0;
    player.runPhase = 0;
    player.squash = 0;
    player.footstepTimer = 0;
    player.fireCooldown = 0;
    player.muzzleFlash = 0;
    player.aimAngle = -0.08;
    player.recoil = 0;

    rocks = [];
    crevasses = [];
    collectibles = [];
    fallingHazards = [];
    bullets = [];
    particles = [];
    popups = [];

    // Seed a welcoming first collectible star arc before the first hazard
    spawnStarArc(W * 0.72, GROUND_Y - 56, 3, 44, 18);

    startOverlay.hidden = true;
    pauseOverlay.hidden = true;
    gameoverOverlay.hidden = true;
    fireBtn.hidden = false;
    pauseBtn.hidden = false;
    pauseBtn.textContent = 'PAUSE';
    syncHud();
  }

  function triggerGameOver(reason) {
    if (state.mode === 'gameover') return;
    state.mode = 'gameover';
    state.deathReason = reason;
    state.gameoverLockout = RESTART_LOCKOUT;
    state.shakeTime = 0.24;
    state.shakeStrength = 7;

    sound.playGameOver();

    // Burst snow + parka spark particles
    spawnBurst(player.x + player.w * 0.5, player.y + player.h * 0.5, 18, [
      '#e8f5fb',
      '#79cde0',
      '#f5ca5c',
      '#e66b42',
    ]);

    if (state.score > highScore) {
      highScore = state.score;
      state.isNewBest = true;
      writeStorage(STORAGE_BEST_KEY, highScore);
    }

    gameoverReason.textContent = reason.toUpperCase();
    finalScoreEl.textContent = String(state.score);
    finalStarsEl.textContent = `★ ${state.starsCollected}`;
    finalBestEl.textContent = String(highScore);
    newBestBadge.hidden = !state.isNewBest;

    fireBtn.hidden = true;
    pauseBtn.hidden = true;
    pauseOverlay.hidden = true;
    gameoverOverlay.hidden = false;
    syncHud();
  }

  function togglePause() {
    if (state.mode === 'playing') {
      state.mode = 'paused';
      pauseOverlay.hidden = false;
      pauseBtn.textContent = 'RESUME';
    } else if (state.mode === 'paused') {
      state.mode = 'playing';
      pauseOverlay.hidden = true;
      pauseBtn.textContent = 'PAUSE';
      lastFrameTime = performance.now();
    }
  }

  // ---------------------------------------------------------------------------
  // Jump, Gun & Input Handling
  // ---------------------------------------------------------------------------
  function executeJump() {
    player.vy = JUMP_VELOCITY;
    player.onGround = false;
    player.coyoteTimer = 0;
    player.jumpBufferTimer = 0;
    player.squash = -0.22;
    sound.playJump();
    spawnSnowPuff(player.x + player.w * 0.35, GROUND_Y, 8, -1);
  }

  function fireGun() {
    if (state.mode !== 'playing' || player.fireCooldown > 0) return;

    const muzzleX = player.x + player.w + 4;
    const muzzleY = player.y + 18;

    // Smart-lead aim toward nearest incoming falling obstacle in front/above the runner
    let bestTarget = null;
    let bestDistSq = Infinity;
    for (const fh of fallingHazards) {
      if (fh.x < player.x - 10 || fh.y < -18 || fh.y > GROUND_Y - 4) continue;
      const dx = fh.x - muzzleX;
      const dy = fh.y - muzzleY;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestTarget = fh;
      }
    }

    let angle = -0.06; // Crisp slightly-elevated forward shot when sky is clear
    if (bestTarget) {
      const approxT = Math.sqrt(bestDistSq) / BULLET_SPEED;
      const aimX = bestTarget.x + bestTarget.vx * approxT * 0.85;
      const aimY = bestTarget.y + bestTarget.vy * approxT * 0.85;
      const rawAngle = Math.atan2(aimY - muzzleY, Math.max(24, aimX - muzzleX));
      angle = Math.max(-1.26, Math.min(0.16, rawAngle));
    }

    player.aimAngle = angle;
    player.fireCooldown = FIRE_COOLDOWN;
    player.muzzleFlash = 0.085;
    player.recoil = 1;

    bullets.push({
      x: muzzleX,
      y: muzzleY,
      vx: Math.cos(angle) * BULLET_SPEED,
      vy: Math.sin(angle) * BULLET_SPEED,
      angle,
      life: 1.2,
    });

    sound.playShoot();

    // Small muzzle spark puff
    spawnBurst(muzzleX + Math.cos(angle) * 6, muzzleY + Math.sin(angle) * 6, 4, [
      '#ffffff',
      '#79cde0',
      '#f5ca5c',
    ]);
  }

  function requestJumpPress() {
    sound.ensureContext();

    if (state.mode === 'start') {
      resetRun();
      return;
    }

    if (state.mode === 'gameover') {
      if (state.gameoverLockout <= 0) {
        resetRun();
      }
      return;
    }

    if (state.mode === 'paused') {
      togglePause();
      return;
    }

    state.jumpHeld = true;
    if (player.onGround || player.coyoteTimer > 0) {
      executeJump();
    } else {
      player.jumpBufferTimer = JUMP_BUFFER_TIME;
    }
  }

  function requestJumpRelease() {
    state.jumpHeld = false;
    if (state.mode === 'playing' && player.vy < -280) {
      player.vy *= VARIABLE_JUMP_DAMP;
    }
  }

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
      e.preventDefault();
      if (!e.repeat) {
        requestJumpPress();
      }
    } else if (e.code === 'KeyQ') {
      e.preventDefault();
      sound.ensureContext();
      state.fireHeld = true;
      fireGun();
    } else if (e.code === 'KeyP' || e.code === 'Escape') {
      if (state.mode === 'playing' || state.mode === 'paused') {
        e.preventDefault();
        togglePause();
      }
    } else if (e.code === 'KeyM') {
      e.preventDefault();
      sound.setMuted(!sound.muted);
      syncHud();
    } else if (e.code === 'Enter') {
      if (state.mode === 'start' || (state.mode === 'gameover' && state.gameoverLockout <= 0)) {
        e.preventDefault();
        sound.ensureContext();
        resetRun();
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
      requestJumpRelease();
    } else if (e.code === 'KeyQ') {
      state.fireHeld = false;
    }
  });

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    requestJumpPress();
  });

  window.addEventListener('pointerup', () => {
    requestJumpRelease();
  });

  startBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    sound.ensureContext();
    resetRun();
  });

  resumeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePause();
  });

  restartBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    sound.ensureContext();
    resetRun();
  });

  fireBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    e.preventDefault();
    fireBtn.blur();
    sound.ensureContext();
    fireGun();
  });

  pauseBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    pauseBtn.blur();
    togglePause();
  });

  muteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    muteBtn.blur();
    sound.setMuted(!sound.muted);
    if (!sound.muted) {
      sound.ensureContext();
    }
    syncHud();
  });

  // Auto-pause if tab loses focus during a run
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.mode === 'playing') {
      togglePause();
    }
  });

  // ---------------------------------------------------------------------------
  // Spawning: Rocks, Crevasses, Falling Sky Hazards & Star Patterns
  // ---------------------------------------------------------------------------
  function spawnStarArc(startX, baseY, count, spacing, arcLift) {
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const lift = Math.sin(t * Math.PI) * arcLift;
      collectibles.push({
        x: startX + i * spacing,
        y: baseY - lift,
        r: 11,
        phase: Math.random() * Math.PI * 2,
        collected: false,
      });
    }
  }

  function spawnFallingHazard() {
    const speedRatio = (state.speed - BASE_SPEED) / (MAX_SPEED - BASE_SPEED);
    const kind = Math.random() < 0.58 ? 'icicle' : 'avalanche';
    const fallTime = Math.max(1.05, 1.55 - speedRatio * 0.36 + Math.random() * 0.25);
    const vy = (GROUND_Y - 10) / fallTime;
    const vx = -state.speed * (0.52 + Math.random() * 0.14);

    // Aim trajectory so the falling hazard crosses in front of the player's zone
    const targetX = player.x + 14 + Math.random() * 190;
    const startX = Math.max(player.x + 150, Math.min(W - 24, targetX - vx * fallTime));

    fallingHazards.push({
      kind,
      x: startX,
      y: -26,
      vx,
      vy,
      r: kind === 'icicle' ? 14 : 15,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: kind === 'avalanche' ? (Math.random() < 0.5 ? -4.2 : 4.2) : 0,
      trailTimer: 0,
    });
  }

  function spawnHazardChunk() {
    const speedRatio = (state.speed - BASE_SPEED) / (MAX_SPEED - BASE_SPEED);
    const fullAirTime = (2 * Math.abs(JUMP_VELOCITY)) / GRAVITY;
    const maxJumpSpan = state.speed * fullAirTime;

    const spawnX = Math.max(W + 60, state.nextSpawnX);

    // Choose between alpine boulder or icy crevasse
    const crevasseChance = 0.36 + speedRatio * 0.14;
    const spawnCrevasse = Math.random() < crevasseChance;

    let hazardWidth = 0;

    if (spawnCrevasse) {
      // Always keep crevasse width well inside safe jumpability (~54% of max jump span)
      const minW = 74 + speedRatio * 24;
      const maxW = Math.min(138, maxJumpSpan * 0.54);
      const cw = Math.round(minW + Math.random() * Math.max(12, maxW - minW));
      hazardWidth = cw;

      crevasses.push({
        x: spawnX,
        w: cw,
        mistPhase: Math.random() * Math.PI * 2,
      });

      // Place glowing stars arcing invitingly across the crevasse
      if (Math.random() < 0.72) {
        const starCount = cw > 102 ? 3 : 2;
        const span = cw * 0.76;
        const step = starCount > 1 ? span / (starCount - 1) : 0;
        spawnStarArc(
          spawnX + (cw - span) * 0.5,
          GROUND_Y - 74,
          starCount,
          step,
          26
        );
      }
    } else {
      // Faceted alpine rock (3 visual variants)
      const variantRoll = Math.random();
      let rw, rh, variant;
      if (variantRoll < 0.36) {
        variant = 'small';
        rw = 32;
        rh = 30;
      } else if (variantRoll < 0.72) {
        variant = 'wide';
        rw = 48;
        rh = 36;
      } else {
        variant = 'crag';
        rw = 38;
        rh = 46;
      }
      hazardWidth = rw;

      rocks.push({
        x: spawnX,
        w: rw,
        h: rh,
        variant,
      });

      // Rewarding star above the rock apex
      if (Math.random() < 0.65) {
        collectibles.push({
          x: spawnX + rw * 0.5,
          y: GROUND_Y - rh - 52,
          r: 11,
          phase: Math.random() * Math.PI * 2,
          collected: false,
        });
      }
    }

    // Compute guaranteed safe recovery gap before the next hazard
    const minRecovery = Math.max(255, state.speed * 0.84);
    const extraGap = 85 + Math.random() * (210 - speedRatio * 75);
    const totalGap = minRecovery + extraGap;

    // Occasionally place a bonus star line in the open ridge runway
    if (totalGap > 340 && Math.random() < 0.42) {
      const runwayCenter = spawnX + hazardWidth + totalGap * 0.48;
      const elevated = Math.random() < 0.55;
      spawnStarArc(
        runwayCenter - 40,
        elevated ? GROUND_Y - 82 : GROUND_Y - 30,
        3,
        40,
        elevated ? 16 : 0
      );
    }

    state.nextSpawnX = spawnX + hazardWidth + totalGap;
  }

  // ---------------------------------------------------------------------------
  // Particles & Floating Score Popups
  // ---------------------------------------------------------------------------
  function spawnSnowPuff(x, y, count, dirBias = -1) {
    for (let i = 0; i < count; i++) {
      particles.push({
        x: x + (Math.random() - 0.5) * 10,
        y: y - Math.random() * 4,
        vx: dirBias * (45 + Math.random() * 95) + (Math.random() - 0.5) * 40,
        vy: -35 - Math.random() * 90,
        r: 2 + Math.random() * 2.4,
        life: 0.25 + Math.random() * 0.22,
        maxLife: 0.45,
        color: Math.random() < 0.6 ? '#eef8fc' : '#b7d9eb',
        gravity: 360,
      });
    }
  }

  function spawnBurst(x, y, count, palette) {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = 70 + Math.random() * 170;
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 35,
        r: 2 + Math.random() * 2.6,
        life: 0.32 + Math.random() * 0.28,
        maxLife: 0.55,
        color: palette[i % palette.length],
        gravity: 280,
      });
    }
  }

  function spawnPopup(x, y, text, color) {
    popups.push({
      x,
      y,
      text,
      color,
      life: 0.78,
      maxLife: 0.78,
    });
  }

  // ---------------------------------------------------------------------------
  // Update Loop
  // ---------------------------------------------------------------------------
  function updateEnvironment(dt, activeSpeed) {
    state.worldTime += dt;

    // Scroll parallax layers smoothly
    state.scrollFar = (state.scrollFar + activeSpeed * 0.11 * dt) % farMountains.spanWidth;
    state.scrollMid = (state.scrollMid + activeSpeed * 0.28 * dt) % midMountains.spanWidth;
    state.scrollNear = (state.scrollNear + activeSpeed * 0.54 * dt) % foothillProps.spanWidth;
    state.scrollGround = (state.scrollGround + activeSpeed * dt) % 64;

    // Drift background stars gently
    for (const s of skyStars) {
      s.x -= (s.speed + activeSpeed * 0.015) * dt;
      if (s.x < -4) {
        s.x = W + 4;
        s.y = 12 + Math.random() * (GROUND_Y - 120);
      }
    }

    // Occasional shooting star
    if (state.shootingStar) {
      const ss = state.shootingStar;
      ss.x += ss.vx * dt;
      ss.y += ss.vy * dt;
      ss.life -= dt;
      if (ss.life <= 0) state.shootingStar = null;
    } else {
      state.shootingStarTimer -= dt;
      if (state.shootingStarTimer <= 0) {
        state.shootingStar = {
          x: W * (0.45 + Math.random() * 0.5),
          y: 22 + Math.random() * 75,
          vx: -460 - Math.random() * 140,
          vy: 120 + Math.random() * 70,
          life: 0.55,
          maxLife: 0.55,
        };
        state.shootingStarTimer = 5 + Math.random() * 7;
      }
    }

    // Drift falling snow
    for (const f of snowflakes) {
      f.x += (f.vx - activeSpeed * 0.18) * dt;
      f.y += f.vy * dt;
      if (f.x < -6) f.x = W + 6;
      if (f.y > GROUND_Y + 6) {
        f.y = -6;
        f.x = Math.random() * (W + 120);
      }
    }
  }

  function isOverCrevasse(footX) {
    for (const c of crevasses) {
      // Slight 7px lip forgiveness at each edge so near-edge jumps feel great
      if (footX > c.x + 7 && footX < c.x + c.w - 7) {
        return true;
      }
    }
    return false;
  }

  function updatePlaying(dt) {
    state.elapsed += dt;
    // Smooth asymptotic speed ramp
    state.speed = BASE_SPEED + (MAX_SPEED - BASE_SPEED) * (1 - Math.exp(-state.elapsed / 92));

    updateEnvironment(dt, state.speed);

    // Distance & total score
    state.distance += state.speed * dt * 0.085;
    state.score = Math.floor(state.distance) + state.starPoints + state.shatterPoints;

    if (state.score >= state.nextMilestone) {
      sound.playMilestone();
      spawnPopup(player.x + 14, player.y - 18, `${state.nextMilestone}m!`, '#79cde0');
      state.nextMilestone += 500;
    }

    // Timers
    if (player.coyoteTimer > 0) player.coyoteTimer -= dt;
    if (player.jumpBufferTimer > 0) player.jumpBufferTimer -= dt;
    if (player.fireCooldown > 0) player.fireCooldown = Math.max(0, player.fireCooldown - dt);
    if (player.muzzleFlash > 0) player.muzzleFlash = Math.max(0, player.muzzleFlash - dt);
    player.recoil *= Math.pow(0.0005, dt);
    player.squash *= Math.pow(0.001, dt);

    // Allow holding Q for continuous rapid fire
    if (state.fireHeld && player.fireCooldown <= 0) {
      fireGun();
    }

    // Move obstacles & collectibles
    const dx = state.speed * dt;
    state.nextSpawnX -= dx;
    if (state.nextSpawnX <= W + 140) {
      spawnHazardChunk();
    }

    // Spawn falling sky obstacles on an escalating rhythm
    state.nextFallTimer -= dt;
    if (state.nextFallTimer <= 0) {
      spawnFallingHazard();
      const speedRatio = (state.speed - BASE_SPEED) / (MAX_SPEED - BASE_SPEED);
      state.nextFallTimer = Math.max(1.05, 2.35 - speedRatio * 1.1) + Math.random() * 0.7;
    }

    for (const c of crevasses) c.x -= dx;
    crevasses = crevasses.filter((c) => c.x + c.w > -40);

    for (const r of rocks) r.x -= dx;
    rocks = rocks.filter((r) => r.x + r.w > -40);

    for (const st of collectibles) st.x -= dx;
    collectibles = collectibles.filter((st) => !st.collected && st.x > -30);

    // Update falling obstacles from top
    for (const fh of fallingHazards) {
      fh.x += fh.vx * dt;
      fh.y += fh.vy * dt;
      fh.rot += fh.rotSpeed * dt;
      fh.trailTimer -= dt;
      if (fh.trailTimer <= 0 && fh.y > 0) {
        fh.trailTimer = 0.055;
        particles.push({
          x: fh.x + (Math.random() - 0.5) * 6,
          y: fh.y - 6,
          vx: -fh.vx * 0.15 + (Math.random() - 0.5) * 20,
          vy: -35 - Math.random() * 25,
          r: 2,
          life: 0.22,
          maxLife: 0.22,
          color: fh.kind === 'icicle' ? '#b7ebff' : '#d2e5f0',
          gravity: 40,
        });
      }

      if (fh.y + fh.r >= GROUND_Y) {
        fh.destroyed = true;
        spawnBurst(fh.x, GROUND_Y - 4, 9,
          fh.kind === 'icicle'
            ? ['#eefaff', '#79cde0', '#4ba3c3']
            : ['#d7eaf5', '#3e5e7a', '#23384a']
        );
      }
    }
    fallingHazards = fallingHazards.filter((fh) => !fh.destroyed && fh.x > -40);

    // Update player bullets & check hits against falling hazards and rocks
    for (const b of bullets) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;

      if (b.x > W + 30 || b.y < -30 || b.y > GROUND_Y + 8) {
        b.dead = true;
        continue;
      }

      // Check hit against falling sky hazards (generous arcade hitbox)
      for (const fh of fallingHazards) {
        if (fh.destroyed) continue;
        const ddx = b.x - fh.x;
        const ddy = b.y - fh.y;
        const hitR = fh.r + 12;
        if (ddx * ddx + ddy * ddy <= hitR * hitR) {
          fh.destroyed = true;
          b.dead = true;
          state.shatteredCount += 1;
          state.shatterPoints += SHATTER_BONUS;
          state.score = Math.floor(state.distance) + state.starPoints + state.shatterPoints;
          sound.playShatter();
          spawnBurst(
            fh.x,
            fh.y,
            14,
            fh.kind === 'icicle'
              ? ['#ffffff', '#a6ecff', '#5ec2df', '#f5ca5c']
              : ['#eef8fc', '#7ea3bd', '#3a556e', '#f5ca5c']
          );
          spawnPopup(fh.x, fh.y - 12, `+${SHATTER_BONUS} ✦`, '#79cde0');
          break;
        }
      }

      if (b.dead) continue;

      // Ricochet sparks off solid ground granite boulders
      for (const r of rocks) {
        if (b.x >= r.x && b.x <= r.x + r.w && b.y >= GROUND_Y - r.h && b.y <= GROUND_Y) {
          b.dead = true;
          sound.playRicochet();
          spawnBurst(b.x, b.y, 6, ['#fff6cc', '#f5ca5c', '#e66b42']);
          break;
        }
      }
    }
    bullets = bullets.filter((b) => !b.dead && b.life > 0);
    fallingHazards = fallingHazards.filter((fh) => !fh.destroyed);

    // Player vertical physics & crevasse detection
    const footX = player.x + player.w * 0.5;
    const overGap = isOverCrevasse(footX);
    const wasOnGround = player.onGround;

    if (player.onGround) {
      if (overGap) {
        // Stepped off the snow lip into a crevasse — grant brief coyote window
        player.onGround = false;
        player.coyoteTimer = COYOTE_TIME;
      } else {
        player.runPhase += dt * (10 + (state.speed / BASE_SPEED) * 4.2);
        player.footstepTimer -= dt;
        if (player.footstepTimer <= 0) {
          spawnSnowPuff(player.x + 8, GROUND_Y, 2, -1);
          player.footstepTimer = 0.16;
        }
      }
    }

    if (!player.onGround) {
      player.vy += GRAVITY * dt;
      player.y += player.vy * dt;

      const feetY = player.y + player.h;

      if (!player.fallingIntoCrevasse && player.vy >= 0 && feetY >= GROUND_Y) {
        if (overGap) {
          // Missed the snow ridge — plunge into the crevasse!
          player.fallingIntoCrevasse = true;
        } else {
          // Clean landing on snow
          player.y = GROUND_Y - player.h;
          player.vy = 0;
          player.onGround = true;
          player.squash = 0.24;
          if (!wasOnGround) {
            sound.playLand();
            spawnSnowPuff(player.x + player.w * 0.5, GROUND_Y, 7, -0.5);
          }
          if (player.jumpBufferTimer > 0) {
            executeJump();
          }
        }
      }

      if (player.fallingIntoCrevasse && player.y + player.h > GROUND_Y + 42) {
        triggerGameOver('Fell into a glacial crevasse');
        return;
      }
    }

    // Star collection check (generous pickup radius)
    const pCenterX = player.x + player.w * 0.5;
    const pCenterY = player.y + player.h * 0.5;
    for (const st of collectibles) {
      if (st.collected) continue;
      const distX = pCenterX - st.x;
      const distY = pCenterY - st.y;
      if (distX * distX + distY * distY <= 29 * 29) {
        st.collected = true;
        state.starsCollected += 1;
        state.starPoints += STAR_BONUS;
        state.score = Math.floor(state.distance) + state.starPoints + state.shatterPoints;
        sound.playStar();
        spawnBurst(st.x, st.y, 12, ['#fff8cc', '#f5ca5c', '#ffd966', '#79cde0']);
        spawnPopup(st.x, st.y - 12, `+${STAR_BONUS} ★`, '#f5ca5c');
      }
    }

    // Rock collision check (forgiving inner hitboxes for crisp fairness)
    const px1 = player.x + 5;
    const py1 = player.y + 5;
    const px2 = player.x + player.w - 5;
    const py2 = player.y + player.h - 3;

    for (const r of rocks) {
      const rx1 = r.x + r.w * 0.16;
      const ry1 = GROUND_Y - r.h + r.h * 0.18;
      const rx2 = r.x + r.w * 0.84;
      const ry2 = GROUND_Y;

      if (px2 > rx1 && px1 < rx2 && py2 > ry1 && py1 < ry2) {
        triggerGameOver('Clipped an alpine boulder');
        return;
      }
    }

    // Falling obstacle collision check
    for (const fh of fallingHazards) {
      const fDistX = pCenterX - fh.x;
      const fDistY = pCenterY - fh.y;
      const hitRadius = fh.r + 9;
      if (fDistX * fDistX + fDistY * fDistY <= hitRadius * hitRadius) {
        triggerGameOver(
          fh.kind === 'icicle' ? 'Struck by a falling ice shard' : 'Hit by falling avalanche debris'
        );
        return;
      }
    }

    updateParticlesAndPopups(dt);
    syncHud();
  }

  function updateParticlesAndPopups(dt) {
    for (const p of particles) {
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
    }
    particles = particles.filter((p) => p.life > 0);

    for (const pop of popups) {
      pop.y -= 44 * dt;
      pop.life -= dt;
    }
    popups = popups.filter((pop) => pop.life > 0);
  }

  // ---------------------------------------------------------------------------
  // Rendering: Retro Procedural Himalayan Night Scene
  // ---------------------------------------------------------------------------
  function drawSky() {
    const grad = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
    grad.addColorStop(0, '#06111e');
    grad.addColorStop(0.5, '#0d233a');
    grad.addColorStop(0.84, '#183c52');
    grad.addColorStop(1, '#27556b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle alpine aurora shimmer near the horizon
    const shimmerY = 128 + Math.sin(state.worldTime * 0.45) * 8;
    const aurora = ctx.createRadialGradient(W * 0.34, shimmerY, 15, W * 0.34, shimmerY, 260);
    aurora.addColorStop(0, 'rgba(116, 214, 212, 0.11)');
    aurora.addColorStop(0.55, 'rgba(84, 174, 194, 0.04)');
    aurora.addColorStop(1, 'rgba(84, 174, 194, 0)');
    ctx.fillStyle = aurora;
    ctx.fillRect(0, 0, W, GROUND_Y);

    // Twinkling stars
    for (const s of skyStars) {
      const twinkle = 0.42 + 0.58 * (0.5 + 0.5 * Math.sin(state.worldTime * s.twinkleSpeed + s.phase));
      ctx.globalAlpha = twinkle;
      ctx.fillStyle = s.color;
      ctx.fillRect(Math.round(s.x), Math.round(s.y), s.size, s.size);

      if (s.cross && twinkle > 0.72) {
        ctx.fillRect(Math.round(s.x) - 2, Math.round(s.y) + 0.5, s.size + 4, 1);
        ctx.fillRect(Math.round(s.x) + 0.5, Math.round(s.y) - 2, 1, s.size + 4);
      }
    }
    ctx.globalAlpha = 1;

    // Shooting star
    if (state.shootingStar) {
      const ss = state.shootingStar;
      const alpha = Math.max(0, ss.life / ss.maxLife);
      ctx.save();
      ctx.strokeStyle = `rgba(240, 250, 255, ${alpha * 0.85})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ss.x, ss.y);
      ctx.lineTo(ss.x - ss.vx * 0.08, ss.y - ss.vy * 0.08);
      ctx.stroke();
      ctx.restore();
    }

    // Crescent moon & soft halo
    const moonX = W - 138;
    const moonY = 74;
    const halo = ctx.createRadialGradient(moonX, moonY, 12, moonX, moonY, 74);
    halo.addColorStop(0, 'rgba(225, 244, 255, 0.24)');
    halo.addColorStop(0.5, 'rgba(165, 214, 235, 0.08)');
    halo.addColorStop(1, 'rgba(165, 214, 235, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(moonX, moonY, 74, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.fillStyle = '#f2f8fc';
    ctx.beginPath();
    ctx.arc(moonX, moonY, 22, 0, Math.PI * 2);
    ctx.fill();
    // Cut crescent shadow using sky color
    ctx.fillStyle = '#09192b';
    ctx.beginPath();
    ctx.arc(moonX - 9, moonY - 4, 19, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawMountainLayer(range, scrollX, shadowColor, litColor, snowColor) {
    const span = range.spanWidth;
    for (let copy = -1; copy <= 1; copy++) {
      const offsetX = -scrollX + copy * span;
      for (const pk of range.peaks) {
        const lx = pk.leftX + offsetX;
        const rx = pk.rightX + offsetX;
        if (rx < -40 || lx > W + 40) continue;

        const cx = pk.cx + offsetX;
        const ridgeMidX = cx + pk.ridgeShift;

        // Shadowed left slope
        ctx.fillStyle = shadowColor;
        ctx.beginPath();
        ctx.moveTo(lx, pk.baseY);
        ctx.lineTo(cx, pk.peakY);
        ctx.lineTo(ridgeMidX, pk.baseY);
        ctx.closePath();
        ctx.fill();

        // Moonlit right slope
        ctx.fillStyle = litColor;
        ctx.beginPath();
        ctx.moveTo(cx, pk.peakY);
        ctx.lineTo(rx, pk.baseY);
        ctx.lineTo(ridgeMidX, pk.baseY);
        ctx.closePath();
        ctx.fill();

        // Crisp snow cap on the lit Himalayan summit
        const snowY = pk.peakY + (pk.baseY - pk.peakY) * pk.snowRatio;
        const t = pk.snowRatio;
        const snowLeftX = cx + (lx - cx) * t;
        const snowRightX = cx + (rx - cx) * t;
        const snowRidgeX = cx + (ridgeMidX - cx) * t;

        ctx.fillStyle = snowColor;
        ctx.beginPath();
        ctx.moveTo(cx, pk.peakY);
        ctx.lineTo(snowRightX, snowY);
        ctx.lineTo(snowRidgeX + (snowRightX - snowRidgeX) * 0.35, snowY - 5);
        ctx.lineTo(snowRidgeX, snowY + 4);
        ctx.lineTo(snowLeftX + (snowRidgeX - snowLeftX) * 0.55, snowY - 2);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  function drawFoothillProps() {
    const span = foothillProps.spanWidth;
    const flagColors = ['#d94e4e', '#e8b84b', '#4d94c4', '#eef5fa', '#48a36d'];
    const baseY = GROUND_Y + 2;

    for (let copy = -1; copy <= 1; copy++) {
      const offsetX = -state.scrollNear + copy * span;
      for (const item of foothillProps.items) {
        const x = item.x + offsetX;
        if (x < -120 || x > W + 120) continue;

        if (item.type === 'pine') {
          const h = item.h;
          ctx.fillStyle = '#0b1b29';
          // 3 stacked retro pine tiers
          for (let tier = 0; tier < 3; tier++) {
            const topY = baseY - h + tier * (h * 0.24);
            const botY = topY + h * 0.44;
            const halfW = 5 + tier * 3.5;
            ctx.beginPath();
            ctx.moveTo(x, topY);
            ctx.lineTo(x - halfW, botY);
            ctx.lineTo(x + halfW, botY);
            ctx.closePath();
            ctx.fill();
          }
          // Subtle snow dusting on pine crown
          ctx.fillStyle = 'rgba(210, 236, 248, 0.35)';
          ctx.beginPath();
          ctx.moveTo(x, baseY - h);
          ctx.lineTo(x - 3.5, baseY - h + 6);
          ctx.lineTo(x + 3.5, baseY - h + 6);
          ctx.closePath();
          ctx.fill();
        } else if (item.type === 'flags') {
          const x2 = x + item.span;
          const postTopY = baseY - item.h;
          // Wooden poles
          ctx.fillStyle = '#15293b';
          ctx.fillRect(x - 1, postTopY, 2, item.h);
          ctx.fillRect(x2 - 1, postTopY + 2, 2, item.h - 2);

          // Rope & fluttering Tibetan prayer flags
          ctx.strokeStyle = 'rgba(180, 210, 228, 0.45)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x, postTopY + 2);
          ctx.quadraticCurveTo((x + x2) * 0.5, postTopY + 12, x2, postTopY + 4);
          ctx.stroke();

          const count = 5;
          for (let i = 0; i < count; i++) {
            const t = (i + 0.5) / count;
            const fx = x + (x2 - x) * t;
            const sag = 4 * t * (1 - t) * 9;
            const fy = postTopY + 2 + sag;
            const flutter = Math.sin(state.worldTime * 8 + i * 1.1) * 2.2;

            ctx.fillStyle = flagColors[i % flagColors.length];
            ctx.globalAlpha = 0.72;
            ctx.beginPath();
            ctx.moveTo(fx - 3, fy);
            ctx.lineTo(fx + 4, fy);
            ctx.lineTo(fx + 3 + flutter, fy + 7);
            ctx.lineTo(fx - 4 + flutter, fy + 6);
            ctx.closePath();
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
      }
    }
  }

  function drawRidgeAndCrevasses() {
    // Collect solid ridge segments separated by crevasses
    const sorted = [...crevasses].sort((a, b) => a.x - b.x);
    const segments = [];
    let cursor = 0;
    for (const c of sorted) {
      if (c.x > cursor) {
        segments.push({ x1: cursor, x2: Math.min(W, c.x) });
      }
      cursor = Math.max(cursor, c.x + c.w);
    }
    if (cursor < W) {
      segments.push({ x1: cursor, x2: W });
    }

    // Draw abyssal glacial chasm behind crevasses first
    for (const c of sorted) {
      const abyss = ctx.createLinearGradient(0, GROUND_Y, 0, H);
      abyss.addColorStop(0, '#0a2234');
      abyss.addColorStop(0.45, '#071522');
      abyss.addColorStop(1, '#030910');
      ctx.fillStyle = abyss;
      ctx.fillRect(c.x, GROUND_Y, c.w, H - GROUND_Y);

      // Crystalline icy left & right crevasse walls
      ctx.fillStyle = '#3c86a3';
      ctx.beginPath();
      ctx.moveTo(c.x, GROUND_Y);
      ctx.lineTo(c.x + 8, GROUND_Y + 18);
      ctx.lineTo(c.x + 4, GROUND_Y + 46);
      ctx.lineTo(c.x + 11, H);
      ctx.lineTo(c.x, H);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#2b6a85';
      ctx.beginPath();
      ctx.moveTo(c.x + c.w, GROUND_Y);
      ctx.lineTo(c.x + c.w - 8, GROUND_Y + 22);
      ctx.lineTo(c.x + c.w - 4, GROUND_Y + 52);
      ctx.lineTo(c.x + c.w - 10, H);
      ctx.lineTo(c.x + c.w, H);
      ctx.closePath();
      ctx.fill();

      // Glowing frost mist rising gently out of the crevasse
      const mistWave = Math.sin(state.worldTime * 3.2 + c.mistPhase) * 4;
      const mistGrad = ctx.createLinearGradient(0, GROUND_Y - 6, 0, GROUND_Y + 34);
      mistGrad.addColorStop(0, 'rgba(130, 216, 238, 0.24)');
      mistGrad.addColorStop(1, 'rgba(130, 216, 238, 0)');
      ctx.fillStyle = mistGrad;
      ctx.fillRect(c.x + 4, GROUND_Y + mistWave * 0.4, c.w - 8, 34);
    }

    // Draw solid snowy Himalayan ridge segments
    for (const seg of segments) {
      const sw = seg.x2 - seg.x1;
      if (sw <= 0) continue;

      // Dark granite cliff base
      const rockGrad = ctx.createLinearGradient(0, GROUND_Y + 12, 0, H);
      rockGrad.addColorStop(0, '#182b3d');
      rockGrad.addColorStop(0.5, '#101f2d');
      rockGrad.addColorStop(1, '#09121b');
      ctx.fillStyle = rockGrad;
      ctx.fillRect(seg.x1, GROUND_Y + 10, sw, H - GROUND_Y - 10);

      // Scrolling faceted rock strata texture (clipped to this segment)
      ctx.save();
      ctx.beginPath();
      ctx.rect(seg.x1, GROUND_Y + 12, sw, H - GROUND_Y - 12);
      ctx.clip();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
      const startTile = Math.floor((seg.x1 + state.scrollGround) / 64) * 64 - state.scrollGround;
      for (let tx = startTile - 64; tx < seg.x2 + 64; tx += 64) {
        ctx.beginPath();
        ctx.moveTo(tx, GROUND_Y + 26);
        ctx.lineTo(tx + 24, GROUND_Y + 16);
        ctx.lineTo(tx + 44, GROUND_Y + 38);
        ctx.lineTo(tx + 12, GROUND_Y + 56);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = 'rgba(6, 14, 22, 0.35)';
        ctx.fillRect(tx + 34, GROUND_Y + 46, 22, 10);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
      }
      ctx.restore();

      // Thick snow crust layers
      ctx.fillStyle = '#8db7cf';
      ctx.fillRect(seg.x1, GROUND_Y + 9, sw, 6);

      ctx.fillStyle = '#cbe4f2';
      ctx.fillRect(seg.x1, GROUND_Y + 4, sw, 6);

      ctx.fillStyle = '#eef8fc';
      ctx.fillRect(seg.x1, GROUND_Y, sw, 5);

      // Subtle snow sparkle dashes scrolling along the ridge
      ctx.fillStyle = '#ffffff';
      const sparkleStart = Math.floor((seg.x1 + state.scrollGround) / 64) * 64 - state.scrollGround;
      for (let sx = sparkleStart; sx < seg.x2; sx += 64) {
        if (sx >= seg.x1 + 4 && sx + 12 <= seg.x2 - 4) {
          ctx.fillRect(sx, GROUND_Y + 1, 10, 2);
        }
      }
    }
  }

  function drawRocks() {
    for (const r of rocks) {
      const baseY = GROUND_Y + 1;
      const x = r.x;
      const w = r.w;
      const h = r.h;

      // Ground contact shadow
      ctx.fillStyle = 'rgba(9, 24, 38, 0.35)';
      ctx.fillRect(x - 3, GROUND_Y, w + 6, 4);

      if (r.variant === 'small') {
        // Dark granite body
        ctx.fillStyle = '#203344';
        ctx.beginPath();
        ctx.moveTo(x, baseY);
        ctx.lineTo(x + w * 0.25, baseY - h * 0.82);
        ctx.lineTo(x + w * 0.62, baseY - h);
        ctx.lineTo(x + w, baseY);
        ctx.closePath();
        ctx.fill();

        // Lit right facet
        ctx.fillStyle = '#36526b';
        ctx.beginPath();
        ctx.moveTo(x + w * 0.62, baseY - h);
        ctx.lineTo(x + w, baseY);
        ctx.lineTo(x + w * 0.56, baseY);
        ctx.closePath();
        ctx.fill();

        // Snow cap
        ctx.fillStyle = '#e7f5fb';
        ctx.beginPath();
        ctx.moveTo(x + w * 0.25, baseY - h * 0.82);
        ctx.lineTo(x + w * 0.62, baseY - h);
        ctx.lineTo(x + w * 0.78, baseY - h * 0.58);
        ctx.lineTo(x + w * 0.52, baseY - h * 0.64);
        ctx.lineTo(x + w * 0.22, baseY - h * 0.56);
        ctx.closePath();
        ctx.fill();
      } else if (r.variant === 'wide') {
        ctx.fillStyle = '#1d3040';
        ctx.beginPath();
        ctx.moveTo(x, baseY);
        ctx.lineTo(x + w * 0.16, baseY - h * 0.74);
        ctx.lineTo(x + w * 0.44, baseY - h);
        ctx.lineTo(x + w * 0.76, baseY - h * 0.84);
        ctx.lineTo(x + w, baseY);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#345069';
        ctx.beginPath();
        ctx.moveTo(x + w * 0.44, baseY - h);
        ctx.lineTo(x + w * 0.76, baseY - h * 0.84);
        ctx.lineTo(x + w, baseY);
        ctx.lineTo(x + w * 0.48, baseY);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#e7f5fb';
        ctx.beginPath();
        ctx.moveTo(x + w * 0.16, baseY - h * 0.74);
        ctx.lineTo(x + w * 0.44, baseY - h);
        ctx.lineTo(x + w * 0.76, baseY - h * 0.84);
        ctx.lineTo(x + w * 0.84, baseY - h * 0.55);
        ctx.lineTo(x + w * 0.54, baseY - h * 0.62);
        ctx.lineTo(x + w * 0.24, baseY - h * 0.52);
        ctx.closePath();
        ctx.fill();
      } else {
        // Tall jagged crag
        ctx.fillStyle = '#1e3244';
        ctx.beginPath();
        ctx.moveTo(x, baseY);
        ctx.lineTo(x + w * 0.22, baseY - h * 0.62);
        ctx.lineTo(x + w * 0.54, baseY - h);
        ctx.lineTo(x + w * 0.82, baseY - h * 0.54);
        ctx.lineTo(x + w, baseY);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#385873';
        ctx.beginPath();
        ctx.moveTo(x + w * 0.54, baseY - h);
        ctx.lineTo(x + w * 0.82, baseY - h * 0.54);
        ctx.lineTo(x + w, baseY);
        ctx.lineTo(x + w * 0.56, baseY);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#edf8fd';
        ctx.beginPath();
        ctx.moveTo(x + w * 0.36, baseY - h * 0.74);
        ctx.lineTo(x + w * 0.54, baseY - h);
        ctx.lineTo(x + w * 0.72, baseY - h * 0.68);
        ctx.lineTo(x + w * 0.54, baseY - h * 0.62);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  function drawCollectibleStars() {
    for (const st of collectibles) {
      if (st.collected) continue;
      const bob = Math.sin(state.worldTime * 5 + st.phase) * 4;
      const pulse = 0.88 + 0.16 * Math.sin(state.worldTime * 7 + st.phase);
      const sx = st.x;
      const sy = st.y + bob;

      // Soft warm golden glow
      const glow = ctx.createRadialGradient(sx, sy, 2, sx, sy, 24 * pulse);
      glow.addColorStop(0, 'rgba(255, 232, 130, 0.65)');
      glow.addColorStop(0.5, 'rgba(245, 202, 92, 0.22)');
      glow.addColorStop(1, 'rgba(245, 202, 92, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(sx, sy, 24 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Rotating 4-point retro starburst
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(Math.sin(state.worldTime * 2.4 + st.phase) * 0.28);

      ctx.fillStyle = '#f5ca5c';
      ctx.beginPath();
      const outer = 11 * pulse;
      const inner = 4.2 * pulse;
      for (let i = 0; i < 8; i++) {
        const radius = i % 2 === 0 ? outer : inner;
        const angle = (i * Math.PI) / 4;
        const px = Math.cos(angle) * radius;
        const py = Math.sin(angle) * radius;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();

      // Bright white star core
      ctx.fillStyle = '#fffef2';
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawPlayer() {
    const px = player.x;
    const py = player.y;
    const cx = px + player.w * 0.5;
    const footY = py + player.h;

    // Ground shadow when above solid snow
    if (!player.fallingIntoCrevasse && !isOverCrevasse(cx)) {
      const heightAbove = Math.max(0, GROUND_Y - footY);
      const shadowScale = Math.max(0.3, 1 - heightAbove / 170);
      ctx.fillStyle = `rgba(8, 22, 36, ${0.32 * shadowScale})`;
      ctx.beginPath();
      ctx.ellipse(cx, GROUND_Y + 2, 14 * shadowScale, 3.5 * shadowScale, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.save();
    // Apply subtle squash-and-stretch around the runner's feet
    ctx.translate(cx, footY);
    const scaleX = 1 + player.squash * 0.55;
    const scaleY = 1 - player.squash * 0.45;
    ctx.scale(scaleX, scaleY);

    // Subtle forward lean while sprinting
    const isRunning = state.mode === 'playing' && player.onGround;
    const isIdle = state.mode === 'start';
    const lean = player.onGround ? (isIdle ? 0.02 : 0.12) : player.vy < 0 ? -0.06 : 0.14;
    ctx.rotate(lean);

    const stride = isRunning ? Math.sin(player.runPhase) : isIdle ? 0 : 0.85;
    const bob = isRunning ? Math.abs(Math.sin(player.runPhase)) * -3.5 : isIdle ? Math.sin(state.worldTime * 3) * 1.2 : 0;

    // Fluttering alpine scarf trailing behind neck
    const scarfY = -28 + bob;
    ctx.strokeStyle = '#f5ca5c';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-4, scarfY);
    for (let seg = 1; seg <= 4; seg++) {
      const sx = -4 - seg * 6.5;
      const wave =
        Math.sin(state.worldTime * 14 - seg * 1.1) * (2.2 + seg * 0.7) +
        (player.onGround ? 0 : Math.max(-5, Math.min(6, -player.vy * 0.008 * seg)));
      ctx.lineTo(sx, scarfY + wave + seg * 0.7);
    }
    ctx.stroke();

    // Expedition backpack
    ctx.fillStyle = '#c4832b';
    ctx.fillRect(-13, -27 + bob, 8, 14);
    ctx.fillStyle = '#e5a846';
    ctx.fillRect(-12, -26 + bob, 6, 4);

    // Back leg
    ctx.strokeStyle = '#152330';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-2, -14 + bob);
    if (player.onGround) {
      ctx.lineTo(-2 - stride * 9, -3);
    } else {
      ctx.lineTo(-7, -5);
    }
    ctx.stroke();

    // Front leg
    ctx.strokeStyle = '#203547';
    ctx.beginPath();
    ctx.moveTo(2, -14 + bob);
    if (player.onGround) {
      ctx.lineTo(2 + stride * 9, -3);
    } else {
      ctx.lineTo(8, -7);
    }
    ctx.stroke();

    // Snow boots
    ctx.fillStyle = '#d9e9f2';
    if (player.onGround) {
      ctx.fillRect(-5 - stride * 9, -4, 7, 4);
      ctx.fillRect(-1 + stride * 9, -4, 7, 4);
    } else {
      ctx.fillRect(-10, -7, 7, 4);
      ctx.fillRect(5, -9, 7, 4);
    }

    // Alpine parka torso (high-visibility saffron terracotta)
    ctx.fillStyle = '#e66b42';
    ctx.beginPath();
    ctx.roundRect(-7, -30 + bob, 15, 17, 4);
    ctx.fill();

    // Parka highlight stripe
    ctx.fillStyle = '#f5986e';
    ctx.fillRect(2, -28 + bob, 4, 13);

    // Front arm holding retro alpine flare-blaster
    const aimTilt = player.muzzleFlash > 0 || player.fireCooldown > 0 ? player.aimAngle : -0.08;
    ctx.save();
    ctx.translate(3, -24 + bob);
    ctx.rotate(aimTilt);

    const kick = player.recoil * 3.5;
    ctx.strokeStyle = '#cf5732';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(8 - kick * 0.5, 0);
    ctx.stroke();

    // Blaster body & glowing cyan barrel tip
    ctx.fillStyle = '#22364a';
    ctx.fillRect(6 - kick, -3, 11, 5);
    ctx.fillStyle = '#5f849e';
    ctx.fillRect(8 - kick, -2.5, 7, 2);
    ctx.fillStyle = '#79cde0';
    ctx.fillRect(15 - kick, -2, 3, 3);

    // Bright muzzle flash when firing
    if (player.muzzleFlash > 0) {
      const flashR = 8 + player.muzzleFlash * 55;
      const mGrad = ctx.createRadialGradient(20 - kick, -0.5, 1, 20 - kick, -0.5, flashR);
      mGrad.addColorStop(0, '#ffffff');
      mGrad.addColorStop(0.45, 'rgba(245, 202, 92, 0.85)');
      mGrad.addColorStop(1, 'rgba(121, 205, 224, 0)');
      ctx.fillStyle = mGrad;
      ctx.beginPath();
      ctx.arc(20 - kick, -0.5, flashR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Head
    ctx.fillStyle = '#f2d3b8';
    ctx.beginPath();
    ctx.arc(1, -35 + bob, 6.2, 0, Math.PI * 2);
    ctx.fill();

    // Retro ski goggles
    ctx.fillStyle = '#1b354a';
    ctx.fillRect(2, -37 + bob, 6, 3.5);
    ctx.fillStyle = '#79cde0';
    ctx.fillRect(3, -36.5 + bob, 4.5, 2.2);

    // Knitted beanie + pom-pom
    ctx.fillStyle = '#255c78';
    ctx.beginPath();
    ctx.arc(1, -37.5 + bob, 6.5, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#eef8fc';
    ctx.fillRect(-5.5, -38.5 + bob, 13, 2.2);
    ctx.beginPath();
    ctx.arc(-2, -44.5 + bob, 2.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawFallingHazards() {
    for (const fh of fallingHazards) {
      // Pulsing top-edge warning chevron while incoming from upper sky
      if (fh.y < 95 && fh.x > 16 && fh.x < W - 16) {
        const pulse = 0.55 + 0.45 * Math.sin(state.worldTime * 18);
        ctx.save();
        ctx.globalAlpha = pulse;
        ctx.fillStyle = '#e66b42';
        ctx.beginPath();
        ctx.moveTo(fh.x, 22);
        ctx.lineTo(fh.x - 8, 10);
        ctx.lineTo(fh.x + 8, 10);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fff5e6';
        ctx.fillRect(fh.x - 1, 12, 2, 5);
        ctx.restore();
      }

      ctx.save();
      ctx.translate(fh.x, fh.y);

      if (fh.kind === 'icicle') {
        // Align icicle slightly along its diagonal fall angle
        const fallAngle = Math.atan2(fh.vy, fh.vx) - Math.PI * 0.5;
        ctx.rotate(fallAngle * 0.45);

        // Soft icy aura for clear readability against dark sky
        const aura = ctx.createRadialGradient(0, 0, 2, 0, 0, 22);
        aura.addColorStop(0, 'rgba(136, 224, 245, 0.32)');
        aura.addColorStop(1, 'rgba(136, 224, 245, 0)');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(0, 0, 22, 0, Math.PI * 2);
        ctx.fill();

        // Faceted glacial icicle spear
        ctx.fillStyle = '#5bb9d8';
        ctx.beginPath();
        ctx.moveTo(0, 18);
        ctx.lineTo(-9, -6);
        ctx.lineTo(-4, -16);
        ctx.lineTo(4, -14);
        ctx.lineTo(9, -5);
        ctx.closePath();
        ctx.fill();

        // Bright moonlit crystal edge
        ctx.fillStyle = '#dff7ff';
        ctx.beginPath();
        ctx.moveTo(0, 18);
        ctx.lineTo(0, -14);
        ctx.lineTo(4, -14);
        ctx.lineTo(9, -5);
        ctx.closePath();
        ctx.fill();
      } else {
        // Tumbling snow-dusted avalanche boulder
        ctx.rotate(fh.rot);

        ctx.fillStyle = '#253c52';
        ctx.beginPath();
        ctx.moveTo(-14, -4);
        ctx.lineTo(-6, -15);
        ctx.lineTo(9, -12);
        ctx.lineTo(15, 2);
        ctx.lineTo(6, 14);
        ctx.lineTo(-10, 11);
        ctx.closePath();
        ctx.fill();

        // Lit rock facet
        ctx.fillStyle = '#3f6280';
        ctx.beginPath();
        ctx.moveTo(-6, -15);
        ctx.lineTo(9, -12);
        ctx.lineTo(15, 2);
        ctx.lineTo(0, 2);
        ctx.closePath();
        ctx.fill();

        // Snow crust patch
        ctx.fillStyle = '#e7f5fb';
        ctx.beginPath();
        ctx.moveTo(-10, -8);
        ctx.lineTo(-6, -15);
        ctx.lineTo(9, -12);
        ctx.lineTo(5, -6);
        ctx.closePath();
        ctx.fill();
      }

      ctx.restore();
    }
  }

  function drawBullets() {
    for (const b of bullets) {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle);

      // Tapered glowing energy trail
      const trailGrad = ctx.createLinearGradient(-22, 0, 8, 0);
      trailGrad.addColorStop(0, 'rgba(121, 205, 224, 0)');
      trailGrad.addColorStop(0.6, 'rgba(245, 202, 92, 0.85)');
      trailGrad.addColorStop(1, '#ffffff');
      ctx.fillStyle = trailGrad;
      ctx.beginPath();
      ctx.moveTo(-22, 0);
      ctx.lineTo(6, -3.5);
      ctx.lineTo(9, 0);
      ctx.lineTo(6, 3.5);
      ctx.closePath();
      ctx.fill();

      // Bright core tip
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(5, 0, 2.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  function drawSnowAndParticles() {
    // Falling ambient snow
    ctx.fillStyle = '#e9f6fc';
    for (const f of snowflakes) {
      ctx.globalAlpha = f.alpha;
      ctx.fillRect(Math.round(f.x), Math.round(f.y), f.r, f.r);
    }
    ctx.globalAlpha = 1;

    // Gameplay burst & snow-kick particles
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x - p.r * 0.5), Math.round(p.y - p.r * 0.5), p.r, p.r);
    }
    ctx.globalAlpha = 1;

    // Floating score popups
    ctx.font = 'bold 14px ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    for (const pop of popups) {
      const alpha = Math.max(0, pop.life / pop.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#06111e';
      ctx.fillText(pop.text, pop.x + 1, pop.y + 1);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  }

  function render() {
    ctx.save();

    // Brief crisp screen shake on impact
    if (state.shakeTime > 0) {
      const mag = state.shakeStrength * (state.shakeTime / 0.24);
      const sx = (Math.random() - 0.5) * mag * 2;
      const sy = (Math.random() - 0.5) * mag * 2;
      ctx.translate(sx, sy);
    }

    drawSky();
    drawMountainLayer(farMountains, state.scrollFar, '#10253a', '#234a66', '#cde6f2');
    drawMountainLayer(midMountains, state.scrollMid, '#0d2031', '#1b3c54', '#85b3cb');
    drawFoothillProps();
    drawRidgeAndCrevasses();
    drawRocks();
    drawCollectibleStars();
    drawFallingHazards();
    drawBullets();
    drawPlayer();
    drawSnowAndParticles();

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Main 60fps requestAnimationFrame Loop
  // ---------------------------------------------------------------------------
  let lastFrameTime = performance.now();

  function frame(now) {
    // Clamp dt so tab switches or hiccups never teleport the player
    const dt = Math.min(0.05, Math.max(0, (now - lastFrameTime) / 1000));
    lastFrameTime = now;

    if (state.shakeTime > 0) {
      state.shakeTime = Math.max(0, state.shakeTime - dt);
    }

    if (state.mode === 'start') {
      // Gentle living Himalayan night backdrop behind Start overlay
      updateEnvironment(dt, 48);
    } else if (state.mode === 'playing') {
      updatePlaying(dt);
    } else if (state.mode === 'gameover') {
      if (state.gameoverLockout > 0) {
        state.gameoverLockout = Math.max(0, state.gameoverLockout - dt);
      }
      updateEnvironment(dt, 18);
      updateParticlesAndPopups(dt);
    }

    render();
    requestAnimationFrame(frame);
  }

  syncHud();
  requestAnimationFrame(frame);
})();
