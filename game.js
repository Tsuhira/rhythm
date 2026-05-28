'use strict';

// ── Audio ────────────────────────────────────────────────────────────────────

const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

function playHit(lane, quality) {
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.connect(gain);
  gain.connect(audioCtx.destination);

  const freqs = [392, 440, 494, 523]; // G4 A4 B4 C5
  osc.frequency.value = freqs[lane];
  osc.type = 'sine';

  const vol = quality === 'perfect' ? 0.4 : quality === 'good' ? 0.25 : 0.1;
  gain.gain.setValueAtTime(vol, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.15);

  osc.start(audioCtx.currentTime);
  osc.stop(audioCtx.currentTime + 0.15);
}

function playMiss() {
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.type = 'sawtooth';
  osc.frequency.value = 120;
  gain.gain.setValueAtTime(0.08, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.12);
  osc.start(audioCtx.currentTime);
  osc.stop(audioCtx.currentTime + 0.12);
}

function playMetronome(accent) {
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.type = 'sine';
  osc.frequency.value = accent ? 880 : 440;
  gain.gain.setValueAtTime(0.12, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.05);
  osc.start(audioCtx.currentTime);
  osc.stop(audioCtx.currentTime + 0.05);
}

// ── Chart Generation ─────────────────────────────────────────────────────────

function generateChart(difficulty) {
  const bpm = { easy: 90, normal: 120, hard: 150 }[difficulty];
  const beat = 60000 / bpm; // ms per beat
  const bars = 16;
  const notes = [];

  const patterns = {
    easy: [
      [0, 0], [2, 0], [1, 0.5], [3, 0],
      [0, 0], [2, 0], [1, 0.5], [3, 0],
    ],
    normal: [
      [0, 0], [1, 0.5], [2, 0], [3, 0.5],
      [1, 0], [0, 0.25], [2, 0.75], [3, 0],
      [0, 0], [2, 0.5], [1, 0.25], [3, 0.75],
      [2, 0], [0, 0.5], [3, 0.25], [1, 0],
    ],
    hard: [
      [0, 0], [1, 0.25], [2, 0.5], [3, 0.75],
      [3, 0], [2, 0.25], [1, 0.5], [0, 0.75],
      [0, 0], [2, 0], [1, 0.25], [3, 0.25], [0, 0.5], [2, 0.75],
      [1, 0], [3, 0.5], [0, 0.25], [2, 0.75], [1, 0.5], [3, 0],
    ],
  };

  const pat = patterns[difficulty];
  const beatsPerBar = 4;

  for (let bar = 0; bar < bars; bar++) {
    const patIndex = bar % (pat.length / (difficulty === 'hard' ? 4 : difficulty === 'normal' ? 4 : 2));
    const slice = difficulty === 'hard' ? pat.slice(patIndex * 4, patIndex * 4 + 6)
                : difficulty === 'normal' ? pat.slice((bar % 4) * 4, (bar % 4) * 4 + 4)
                : pat.slice((bar % 2) * 4, (bar % 2) * 4 + 4);

    for (const [lane, offset] of slice) {
      const time = (bar * beatsPerBar + offset) * beat;
      if (!notes.find(n => n.time === time && n.lane === lane)) {
        notes.push({ time, lane, hit: false, missed: false });
      }
    }
  }

  notes.sort((a, b) => a.time - b.time);
  return { notes, bpm, duration: bars * beatsPerBar * beat };
}

// ── Game State ────────────────────────────────────────────────────────────────

const LANE_KEYS = ['d', 'f', 'j', 'k'];
const LANE_COLORS = ['#ff6b9d', '#a78bfa', '#60a5fa', '#34d399'];
const NOTE_SPEED_PX_S = 400; // pixels per second
const HIT_ZONE_Y = 0.82; // fraction from top
const PERFECT_WINDOW = 55;  // ms
const GOOD_WINDOW = 110;    // ms
const MISS_WINDOW = 180;    // ms

let state = {
  screen: 'start',
  difficulty: 'easy',
  chart: null,
  startTime: 0,
  elapsed: 0,
  score: 0,
  combo: 0,
  maxCombo: 0,
  counts: { perfect: 0, good: 0, miss: 0 },
  animFrame: null,
  metronomeInterval: null,
  judgmentTimer: null,
};

// ── Canvas / Rendering ────────────────────────────────────────────────────────

const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

function resizeCanvas() {
  const field = document.getElementById('field');
  canvas.width = field.clientWidth;
  canvas.height = field.clientHeight;
}

function drawFrame(elapsed) {
  const W = canvas.width;
  const H = canvas.height;
  const hitY = H * HIT_ZONE_Y;
  const laneW = W / 4;

  ctx.clearRect(0, 0, W, H);

  // Lane separators
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(i * laneW, 0);
    ctx.lineTo(i * laneW, H);
    ctx.stroke();
  }

  // Hit zone line
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, hitY);
  ctx.lineTo(W, hitY);
  ctx.stroke();

  // Hit zone circles
  for (let i = 0; i < 4; i++) {
    const x = (i + 0.5) * laneW;
    ctx.beginPath();
    ctx.arc(x, hitY, 20, 0, Math.PI * 2);
    ctx.strokeStyle = LANE_COLORS[i] + '80';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Notes
  if (!state.chart) return;
  for (const note of state.chart.notes) {
    if (note.hit || note.missed) continue;

    const timeToHit = note.time - elapsed;
    const travelTime = (H * HIT_ZONE_Y) / (NOTE_SPEED_PX_S * H / 1000);
    const progress = 1 - timeToHit / (travelTime * 1000);
    const y = progress * hitY;

    if (y < -30 || y > H) continue;

    const x = (note.lane + 0.5) * laneW;
    const color = LANE_COLORS[note.lane];

    // Note shadow glow
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;

    // Note body
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(note.lane * laneW + 8, y - 12, laneW - 16, 24, 6);
    ctx.fill();

    ctx.shadowBlur = 0;
  }
}

// ── Game Logic ────────────────────────────────────────────────────────────────

function showJudgment(text, color) {
  const el = document.getElementById('judgment-text');
  el.textContent = text;
  el.style.color = color;
  el.style.opacity = '1';
  clearTimeout(state.judgmentTimer);
  state.judgmentTimer = setTimeout(() => { el.style.opacity = '0'; }, 400);
}

function updateScore(quality) {
  const points = { perfect: 300, good: 100, miss: 0 };
  if (quality !== 'miss') {
    state.combo++;
    state.maxCombo = Math.max(state.maxCombo, state.combo);
    state.score += points[quality] * (1 + Math.floor(state.combo / 10) * 0.1);
  } else {
    state.combo = 0;
  }
  state.counts[quality]++;
  document.getElementById('score').textContent = Math.floor(state.score).toLocaleString();
  document.getElementById('combo').textContent = state.combo;
}

function tryHit(lane) {
  if (!state.chart || state.screen !== 'game') return;

  const elapsed = performance.now() - state.startTime;
  let best = null;
  let bestDiff = Infinity;

  for (const note of state.chart.notes) {
    if (note.hit || note.missed || note.lane !== lane) continue;
    const diff = Math.abs(note.time - elapsed);
    if (diff < bestDiff && diff < MISS_WINDOW) {
      bestDiff = diff;
      best = note;
    }
  }

  if (best) {
    best.hit = true;
    let quality;
    if (bestDiff <= PERFECT_WINDOW) quality = 'perfect';
    else quality = 'good';

    playHit(lane, quality);
    updateScore(quality);
    showJudgment(
      quality === 'perfect' ? 'PERFECT!' : 'GOOD',
      quality === 'perfect' ? '#fbbf24' : '#34d399'
    );
    flashLane(lane, quality);
  } else {
    // Empty tap: slight visual only
    flashLane(lane, 'tap');
  }
}

function flashLane(lane, quality) {
  const laneEl = document.querySelectorAll('.lane')[lane];
  laneEl.classList.add('pressed');
  setTimeout(() => laneEl.classList.remove('pressed'), 120);
}

function checkMisses(elapsed) {
  if (!state.chart) return;
  for (const note of state.chart.notes) {
    if (!note.hit && !note.missed && note.time < elapsed - MISS_WINDOW) {
      note.missed = true;
      updateScore('miss');
      showJudgment('MISS', '#f87171');
      playMiss();
    }
  }
}

function updateProgress(elapsed) {
  const pct = Math.min(100, (elapsed / state.chart.duration) * 100);
  document.getElementById('progress-fill').style.width = pct + '%';
}

function gameLoop() {
  state.elapsed = performance.now() - state.startTime;
  checkMisses(state.elapsed);
  drawFrame(state.elapsed);
  updateProgress(state.elapsed);

  if (state.elapsed >= state.chart.duration + 500) {
    endGame();
    return;
  }

  state.animFrame = requestAnimationFrame(gameLoop);
}

function startGame() {
  audioCtx.resume();
  resizeCanvas();

  state.chart = generateChart(state.difficulty);
  state.score = 0;
  state.combo = 0;
  state.maxCombo = 0;
  state.counts = { perfect: 0, good: 0, miss: 0 };
  state.startTime = performance.now();

  document.getElementById('score').textContent = '0';
  document.getElementById('combo').textContent = '0';
  document.getElementById('progress-fill').style.width = '0%';

  switchScreen('game');

  // Metronome
  const beatMs = 60000 / state.chart.bpm;
  let beat = 0;
  state.metronomeInterval = setInterval(() => {
    playMetronome(beat % 4 === 0);
    beat++;
  }, beatMs);

  state.animFrame = requestAnimationFrame(gameLoop);
}

function endGame() {
  cancelAnimationFrame(state.animFrame);
  clearInterval(state.metronomeInterval);

  const total = state.counts.perfect + state.counts.good + state.counts.miss;
  const accuracy = total > 0 ? (state.counts.perfect * 1 + state.counts.good * 0.5) / total : 0;
  const rank = accuracy >= 0.95 ? 'S' : accuracy >= 0.85 ? 'A' : accuracy >= 0.7 ? 'B' : accuracy >= 0.5 ? 'C' : 'D';

  document.getElementById('rank-display').textContent = rank;
  document.getElementById('result-score').textContent = Math.floor(state.score).toLocaleString();
  document.getElementById('result-combo').textContent = state.maxCombo;
  document.getElementById('result-perfect').textContent = state.counts.perfect;
  document.getElementById('result-good').textContent = state.counts.good;
  document.getElementById('result-miss').textContent = state.counts.miss;

  const rankEl = document.getElementById('rank-display');
  const colors = { S: '#fbbf24', A: '#34d399', B: '#60a5fa', C: '#a78bfa', D: '#f87171' };
  rankEl.style.background = `linear-gradient(135deg, ${colors[rank]}, ${colors[rank]}aa)`;
  rankEl.style.webkitBackgroundClip = 'text';
  rankEl.style.backgroundClip = 'text';

  switchScreen('result');
}

// ── Screen Management ─────────────────────────────────────────────────────────

function switchScreen(name) {
  state.screen = name;
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(name + '-screen').classList.add('active');
}

// ── Event Listeners ───────────────────────────────────────────────────────────

document.getElementById('start-btn').addEventListener('click', startGame);

document.getElementById('retry-btn').addEventListener('click', startGame);

document.getElementById('menu-btn').addEventListener('click', () => {
  cancelAnimationFrame(state.animFrame);
  clearInterval(state.metronomeInterval);
  switchScreen('start');
});

document.querySelectorAll('.diff-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.diff-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.difficulty = btn.dataset.diff;
  });
});

document.addEventListener('keydown', e => {
  if (e.repeat) return;
  const lane = LANE_KEYS.indexOf(e.key.toLowerCase());
  if (lane !== -1 && state.screen === 'game') {
    tryHit(lane);
  }
  if (e.key === 'Enter' && state.screen === 'start') startGame();
});

window.addEventListener('resize', () => {
  if (state.screen === 'game') resizeCanvas();
});

// Touch support for mobile
let touchLanes = null;
document.getElementById('lanes')?.addEventListener('touchstart', e => {
  e.preventDefault();
  const field = document.getElementById('field');
  const W = field.clientWidth;
  const laneW = W / 4;
  for (const touch of e.changedTouches) {
    const rect = field.getBoundingClientRect();
    const x = touch.clientX - rect.left;
    const lane = Math.floor(x / laneW);
    if (lane >= 0 && lane < 4) tryHit(lane);
  }
}, { passive: false });
