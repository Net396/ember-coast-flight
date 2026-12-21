// Ember Coast — Sunset Ring Run
// An original arcade flight game: chase-view flying over a low-poly island coast at
// sunset. Thread the glowing rings before fuel and daylight run out, then bring
// the little orange plane home to the runway. Keyboard + mouse, no assets, no
// network: terrain, aircraft, HUD and sound are all generated in code.

const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
let W = 1280, H = 720;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize); resize();

const TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const wrapAngle = a => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
function hash2(x, z) {
  let n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
function mixColor(c1, c2, t) {
  return [lerp(c1[0], c2[0], t) | 0, lerp(c1[1], c2[1], t) | 0, lerp(c1[2], c2[2], t) | 0];
}
const css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

// ---------------------------------------------------------------- terrain
// A hand-shaped archipelago: gaussian islands, a ridged spine, and a flattened
// home airfield. Sea level is y = 0; heights are in metres.
const ISLANDS = [
  { x: 0, z: 300, r: 950, h: 150 },      // home island
  { x: -1250, z: 1500, r: 780, h: 235 }, // ember peak
  { x: 1350, z: 1750, r: 860, h: 190 },
  { x: 250, z: 2850, r: 1050, h: 285 },  // far crown
  { x: -1850, z: -350, r: 700, h: 130 },
  { x: 1900, z: -250, r: 760, h: 165 },
  { x: -700, z: 3900, r: 800, h: 210 },
  { x: 1600, z: 3700, r: 700, h: 150 },
];
function terrainHeight(x, z) {
  let h = -26;
  for (const isl of ISLANDS) {
    const dx = x - isl.x, dz = z - isl.z;
    const d2 = (dx * dx + dz * dz) / (isl.r * isl.r);
    if (d2 < 4) h += isl.h * Math.exp(-d2 * 1.55);
  }
  // ridged detail so coasts and slopes read as low-poly facets
  const ridge = Math.sin(x * 0.0042 + Math.sin(z * 0.0031) * 2.1) *
                Math.cos(z * 0.0037 + Math.sin(x * 0.0026) * 1.7);
  h += ridge * 26 * clamp((h + 10) / 90, 0, 1);
  h += Math.sin(x * 0.021) * Math.cos(z * 0.019) * 3.2 * clamp(h / 60, 0, 1);
  // home airfield plateau + runway strip (x in [-26,26], z in [-980,-330])
  const ax = clamp(1 - Math.max(0, Math.abs(x) - 60) / 260, 0, 1);
  const az = clamp(1 - Math.max(0, Math.abs(z + 650) - 380) / 320, 0, 1);
  const flat = Math.min(ax, az);
  if (flat > 0) h = lerp(h, 14, flat * flat * (3 - 2 * flat));
  return h;
}
const RUNWAY = { x: 0, z0: -980, z1: -330, y: 14.4, half: 17 };

// ---------------------------------------------------------------- course
// Ring courses per level: waypoints sweep the islands; later levels shrink the
// rings, add wind and tighten the clock.
const COURSES = [
  [[0, 95, 60], [-260, 120, 620], [-720, 150, 1080], [-1150, 210, 1560],
   [-560, 170, 2050], [420, 150, 2050], [1180, 190, 1780], [760, 130, 1050],
   [300, 105, 420], [60, 80, -60]],
  [[0, 85, 40], [520, 120, 560], [1250, 200, 1500], [700, 260, 2400],
   [-250, 300, 2900], [-1250, 240, 2100], [-900, 150, 1100], [-320, 110, 420],
   [40, 75, -80]],
  [[0, 75, 20], [-620, 130, 700], [-1400, 260, 1650], [-500, 330, 2750],
   [650, 300, 3050], [1500, 220, 2050], [900, 140, 900], [260, 95, 260],
   [30, 65, -120]],
];
function buildRings(level) {
  const pts = COURSES[Math.min(level - 1, COURSES.length - 1)];
  return pts.map((p, i) => {
    const prev = pts[Math.max(i - 1, 0)], q = pts[Math.min(i + 1, pts.length - 1)];
    return {
      x: p[0], y: p[1], z: p[2],
      // face along the course through this ring (prev -> next bisector)
      yaw: Math.atan2(q[0] - prev[0], q[2] - prev[2]),
      r: Math.max(30, 52 - level * 6),
      done: false,
    };
  });
}

// ---------------------------------------------------------------- state
const S = {
  mode: 'title',           // title | flying | paused | crashed | landed | complete
  level: 1, score: 0, best: Number(localStorage.getItem('ember-best') || 0),
  pos: { x: 0, y: 90, z: -1250 }, yaw: 0, pitch: 0.02, roll: 0,
  speed: 62, throttle: 0.62, fuel: 100, time: 150, rings: [], ringAt: 0,
  msg: '', msgT: 0, shake: 0, cockpit: false, muted: false, t: 0,
  wind: 0, combo: 0, demo: false, demoScene: 0, prop: 0, landedSoft: false,
};
const particles = [];
function reset(level, keepScore) {
  S.level = level;
  if (!keepScore) S.score = 0;
  S.rings = buildRings(level);
  S.ringAt = 0; S.combo = 0;
  S.pos = { x: 0, y: 88, z: -1280 };
  S.yaw = 0; S.pitch = 0.03; S.roll = 0;
  S.speed = 64; S.throttle = 0.64;
  S.fuel = 100; S.time = 165 - level * 15;
  S.wind = level >= 2 ? (level - 1) * 2.2 : 0;
  S.msg = `LEVEL ${level} — THREAD ${S.rings.length} RINGS, THEN LAND`;
  S.msgT = 4; S.shake = 0; particles.length = 0;
}
reset(1, false);

// Demo scenes (used for screenshots): seeded, framed mid-action states.
const params = new URLSearchParams(location.search);
if (params.get('demo') === '1') {
  S.demo = true; S.demoScene = Number(params.get('scene') || 1);
  const sc = S.demoScene;
  if (sc === 1) {           // title over the home coast, first ring ahead
    S.mode = 'title'; S.pos = { x: -185, y: 112, z: -345 }; S.yaw = 0.02;
    S.pitch = -0.03; S.roll = -0.16; S.speed = 71; S.score = 0;
  } else if (sc === 2) {    // over the sea toward the east island ring, banking
    S.mode = 'flying'; S.level = 1; S.rings = buildRings(1);
    S.rings.forEach((r, i) => { r.done = i < 6; }); S.ringAt = 6;
    S.pos = { x: 800, y: 178, z: 1915 }; S.yaw = 1.82; S.pitch = -0.02;
    S.roll = 0.42; S.speed = 88; S.score = 7100; S.combo = 6;
    S.time = 104; S.fuel = 71; S.msg = 'RING 6/10 — COMBO x6'; S.msgT = 9;
  } else if (sc === 3) {    // offset final approach, lit runway ahead-left
    S.mode = 'flying'; S.rings = buildRings(1);
    S.rings.forEach(r => { r.done = true; }); S.ringAt = S.rings.length;
    S.pos = { x: 122, y: 80, z: -1225 }; S.yaw = -0.27; S.pitch = -0.11;
    S.roll = -0.18; S.speed = 54; S.throttle = 0.34; S.score = 9800;
    S.time = 41; S.fuel = 33; S.msg = 'ALL RINGS CLEAR — LAND ON THE RUNWAY'; S.msgT = 9;
  } else {                  // high run at the far crown, level banner
    S.mode = 'flying'; S.level = 2; S.rings = buildRings(2);
    S.rings.forEach((r, i) => { r.done = i < 4; }); S.ringAt = 4;
    S.pos = { x: 120, y: 345, z: 2680 }; S.yaw = -0.86; S.pitch = 0.01;
    S.roll = -0.3; S.speed = 96; S.score = 12750; S.combo = 4;
    S.time = 88; S.fuel = 58; S.msg = 'LEVEL 2 — WIND FROM THE WEST'; S.msgT = 9;
  }
}

// ---------------------------------------------------------------- input
const keys = {};
let mouse = { x: 0, y: 0, active: false };
window.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'Enter' || e.code === 'Space') primaryAction();
  if (e.code === 'KeyR' && S.mode !== 'title') { reset(S.level, true); S.mode = 'flying'; }
  if (e.code === 'KeyP' && (S.mode === 'flying' || S.mode === 'paused'))
    S.mode = S.mode === 'flying' ? 'paused' : 'flying';
  if (e.code === 'KeyC') S.cockpit = !S.cockpit;
  if (e.code === 'KeyM') { S.muted = !S.muted; if (audio.gain) audio.gain.gain.value = S.muted ? 0 : 0.5; }
});
window.addEventListener('keyup', e => { keys[e.code] = false; });
cv.addEventListener('mousemove', e => {
  mouse.x = (e.clientX / W - 0.5) * 2;
  mouse.y = (e.clientY / H - 0.5) * 2;
  mouse.active = true;
});
cv.addEventListener('mousedown', () => primaryAction());
cv.addEventListener('wheel', e => {
  S.throttle = clamp(S.throttle - Math.sign(e.deltaY) * 0.06, 0, 1);
}, { passive: true });
function primaryAction() {
  initAudio();
  if (S.mode === 'title') { reset(1, false); S.mode = 'flying'; }
  else if (S.mode === 'crashed' || S.mode === 'landed') { reset(S.level, true); S.mode = 'flying'; }
  else if (S.mode === 'complete') { reset(S.level + 1, true); S.mode = 'flying'; }
}

// ---------------------------------------------------------------- audio
const audio = { ctx: null, gain: null, osc: null, oscGain: null };
function initAudio() {
  if (audio.ctx || S.demo) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    audio.ctx = new AC();
    audio.gain = audio.ctx.createGain(); audio.gain.gain.value = S.muted ? 0 : 0.5;
    audio.gain.connect(audio.ctx.destination);
    audio.osc = audio.ctx.createOscillator(); audio.osc.type = 'sawtooth';
    const filt = audio.ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 420;
    audio.oscGain = audio.ctx.createGain(); audio.oscGain.gain.value = 0.0;
    audio.osc.connect(filt); filt.connect(audio.oscGain); audio.oscGain.connect(audio.gain);
    audio.osc.start();
  } catch (err) { /* sound is optional */ }
}
function beep(freq, dur, type = 'sine', vol = 0.22, slide = 0) {
  if (!audio.ctx || S.muted) return;
  const t = audio.ctx.currentTime;
  const o = audio.ctx.createOscillator(), g = audio.ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(audio.gain); o.start(t); o.stop(t + dur);
}

// ---------------------------------------------------------------- physics
function forwardVec() {
  return {
    x: Math.sin(S.yaw) * Math.cos(S.pitch),
    y: Math.sin(S.pitch),
    z: Math.cos(S.yaw) * Math.cos(S.pitch),
  };
}
function burst(x, y, z, color, n = 26) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, b = Math.random() * TAU, sp = 6 + Math.random() * 22;
    particles.push({
      x, y, z, vx: Math.cos(a) * sp, vy: Math.sin(b) * sp * 0.6, vz: Math.sin(a) * sp,
      life: 0.9 + Math.random() * 0.7, color,
    });
  }
}
function step(dt) {
  S.t += dt; S.prop += dt * (14 + S.throttle * 46);
  if (S.msgT > 0) S.msgT -= dt;
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.life -= dt;
    if (p.life <= 0) particles.splice(i, 1);
  }
  if (S.demo) return;                    // seeded screenshot state holds its frame
  if (S.mode === 'title') {              // gentle autopilot behind the title
    S.yaw += Math.sin(S.t * 0.16) * 0.05 * dt;
    S.roll = Math.sin(S.t * 0.16 + 0.6) * 0.16;
    const f = forwardVec();
    S.pos.x += f.x * S.speed * dt; S.pos.z += f.z * S.speed * dt;
    S.pos.y += Math.sin(S.t * 0.5) * 2.2 * dt;
    if (S.pos.z > 900) { S.pos.z = -420; S.pos.x = -40; }
    return;
  }
  if (S.mode !== 'flying') return;

  // --- controls: arrows / A,D bank and pitch, mouse steers, W,S or wheel throttle
  let rollIn = 0, pitchIn = 0;
  if (keys.ArrowLeft || keys.KeyA) rollIn -= 1;
  if (keys.ArrowRight || keys.KeyD) rollIn += 1;
  if (keys.ArrowUp) pitchIn += 1;
  if (keys.ArrowDown) pitchIn -= 1;
  if (mouse.active && rollIn === 0 && pitchIn === 0) {
    rollIn = clamp(mouse.x * 1.5, -1, 1);
    pitchIn = clamp(-mouse.y * 1.3, -1, 1);
    if (Math.abs(rollIn) < 0.07) rollIn = 0;
    if (Math.abs(pitchIn) < 0.07) pitchIn = 0;
  }
  if (keys.KeyW || keys.ShiftLeft) S.throttle = clamp(S.throttle + dt * 0.55, 0, 1);
  if (keys.KeyS || keys.ControlLeft) S.throttle = clamp(S.throttle - dt * 0.55, 0, 1);
  const boost = keys.Space && S.fuel > 0;

  const targetRoll = rollIn * 1.05;
  S.roll += (targetRoll - S.roll) * Math.min(1, dt * 3.4);
  S.yaw += Math.sin(S.roll) * (S.speed / 95) * 0.85 * dt;
  S.pitch = clamp(S.pitch + pitchIn * dt * 0.85, -0.72, 0.62);
  if (pitchIn === 0) S.pitch += (0.015 - S.pitch) * dt * 0.55;   // settle to cruise

  const thrust = S.throttle * 58 + (boost ? 26 : 0);
  const drag = 0.0038 * S.speed * S.speed;
  const gravity = -Math.sin(S.pitch) * 34;
  S.speed = clamp(S.speed + (thrust - drag + gravity) * dt, 16, 138);
  if (S.speed < 30) S.pitch = clamp(S.pitch - dt * 0.35, -0.72, 0.62);  // stall mush

  const f = forwardVec();
  S.pos.x += (f.x * S.speed + S.wind) * dt;
  S.pos.y += f.y * S.speed * dt;
  S.pos.z += f.z * S.speed * dt;
  S.pos.y = Math.min(S.pos.y, 720);
  // soft world edge: nudge back toward the archipelago
  const dc = Math.hypot(S.pos.x, S.pos.z - 1400);
  if (dc > 3400) S.yaw += wrapAngle(Math.atan2(-S.pos.x, 1400 - S.pos.z) - S.yaw) * dt * 0.5;

  S.fuel = Math.max(0, S.fuel - dt * (0.32 + S.throttle * 0.75 + (boost ? 1.1 : 0)));
  S.time -= dt;
  if (S.fuel <= 0) S.throttle = Math.max(0, S.throttle - dt * 0.4);
  if (S.time <= 0) { endRun('crashed', 'DAYLIGHT GONE — THE COAST WENT DARK'); return; }

  // --- rings: pass near the centre of the next ring to clear it
  const ring = S.rings[S.ringAt];
  if (ring) {
    const d = Math.hypot(S.pos.x - ring.x, S.pos.y - ring.y, S.pos.z - ring.z);
    if (d < ring.r * 0.92) {
      ring.done = true; S.ringAt++; S.combo++;
      const gained = 400 + S.combo * 150 + Math.round(S.speed);
      S.score += gained; S.time += 7; S.fuel = Math.min(100, S.fuel + 5);
      burst(ring.x, ring.y, ring.z, '#ffd76a', 34);
      beep(880 + S.combo * 70, 0.28, 'sine', 0.25, 520);
      S.msg = S.ringAt >= S.rings.length
        ? 'ALL RINGS CLEAR — LAND ON THE RUNWAY'
        : `RING ${S.ringAt}/${S.rings.length}  +${gained}  COMBO x${S.combo}`;
      S.msgT = 3.2;
    }
  }

  // --- ground contact: runway landing, water/terrain crash
  const ground = terrainHeight(S.pos.x, S.pos.z);
  const onRunway = Math.abs(S.pos.x - RUNWAY.x) < RUNWAY.half + 6 &&
                   S.pos.z > RUNWAY.z0 && S.pos.z < RUNWAY.z1;
  if (S.pos.y <= Math.max(ground, 0) + 2.2) {
    const sink = -Math.sin(S.pitch) * S.speed;
    if (onRunway && sink < 9 && Math.abs(S.roll) < 0.4 && S.speed < 86) {
      S.pos.y = RUNWAY.y + 2.2;
      if (S.ringAt >= S.rings.length) {
        const bonus = Math.round(S.time) * 25 + Math.round(S.fuel) * 18;
        S.score += bonus;
        endRun('complete', `TOUCHDOWN! TIME + FUEL BONUS +${bonus}`);
      } else {
        endRun('landed', 'LANDED — BUT RINGS REMAIN. FLY THE COURSE FIRST');
      }
      beep(523, 0.4, 'triangle', 0.25); beep(784, 0.55, 'triangle', 0.22);
    } else {
      burst(S.pos.x, S.pos.y + 3, S.pos.z, '#ff8a4a', 46);
      S.shake = 1;
      endRun('crashed', ground <= 0 ? 'DITCHED IN THE EMBER SEA' : 'HIT THE HILLSIDE');
      beep(140, 0.7, 'sawtooth', 0.3, -90);
    }
  }
  if (audio.osc) {
    audio.osc.frequency.value = 52 + S.throttle * 96 + S.speed * 0.22;
    audio.oscGain.gain.value = S.mode === 'flying' ? 0.028 + S.throttle * 0.05 : 0;
  }
}
function endRun(mode, msg) {
  S.mode = mode; S.msg = msg; S.msgT = 999;
  if (S.score > S.best) { S.best = S.score; localStorage.setItem('ember-best', String(S.best)); }
  if (audio.oscGain) audio.oscGain.gain.value = 0;
}

// ---------------------------------------------------------------- camera
let cam = null;
function makeCamera() {
  const f = forwardVec();
  const r0 = { x: Math.cos(S.yaw), y: 0, z: -Math.sin(S.yaw) };
  const u0 = {
    x: f.y * r0.z - f.z * r0.y,
    y: f.z * r0.x - f.x * r0.z,
    z: f.x * r0.y - f.y * r0.x,
  };
  const cr = Math.cos(S.roll), sr = Math.sin(S.roll);
  const r = { x: r0.x * cr - u0.x * sr, y: r0.y * cr - u0.y * sr, z: r0.z * cr - u0.z * sr };
  const u = { x: u0.x * cr + r0.x * sr, y: u0.y * cr + r0.y * sr, z: u0.z * cr + r0.z * sr };
  const back = S.cockpit ? -2 : 30, lift = S.cockpit ? 2.4 : 9.5;
  cam = {
    x: S.pos.x - f.x * back + u.x * lift,
    y: S.pos.y - f.y * back + u.y * lift,
    z: S.pos.z - f.z * back + u.z * lift,
    f, r, u, focal: H * 0.92,
  };
}
function project(x, y, z) {
  const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
  const cz = dx * cam.f.x + dy * cam.f.y + dz * cam.f.z;
  if (cz < 4) return null;
  const cx = dx * cam.r.x + dy * cam.r.y + dz * cam.r.z;
  const cy = dx * cam.u.x + dy * cam.u.y + dz * cam.u.z;
  return { x: W / 2 + (cx / cz) * cam.focal, y: H / 2 - (cy / cz) * cam.focal, z: cz };
}
const HAZE = [247, 166, 116];
function fogged(color, dist) {
  const t = clamp(1 - Math.exp(-dist / 2100), 0, 0.86);
  return css(mixColor(color, HAZE, t));
}
function poly(pts, fill) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = fill; ctx.lineWidth = 1.1; ctx.stroke();
}

// ---------------------------------------------------------------- scenery
function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#241243'); g.addColorStop(0.34, '#5b2560');
  g.addColorStop(0.55, '#b8456b'); g.addColorStop(0.72, '#f07f4f');
  g.addColorStop(0.86, '#ffb35c'); g.addColorStop(1, '#ffd98a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // early stars up top
  ctx.fillStyle = 'rgba(255,240,220,0.75)';
  for (let i = 0; i < 90; i++) {
    const sx = hash2(i, 7) * W, sy = hash2(i, 13) * H * 0.34;
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(S.t * 0.8 + i));
    ctx.globalAlpha = tw * (1 - sy / (H * 0.4));
    ctx.fillRect(sx, sy, 1.8, 1.8);
  }
  ctx.globalAlpha = 1;
  // the low sun, fixed over the western sea
  const sunDir = { x: -0.52, y: 0.135, z: 0.845 };
  const sp = project(cam.x + sunDir.x * 6000, cam.y + sunDir.y * 6000, cam.z + sunDir.z * 6000);
  if (sp) {
    const R = H * 0.42;
    const sg = ctx.createRadialGradient(sp.x, sp.y, 0, sp.x, sp.y, R);
    sg.addColorStop(0, 'rgba(255,246,200,0.95)');
    sg.addColorStop(0.16, 'rgba(255,205,110,0.75)');
    sg.addColorStop(0.45, 'rgba(255,140,80,0.28)');
    sg.addColorStop(1, 'rgba(255,120,70,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(sp.x - R, sp.y - R, R * 2, R * 2);
    ctx.beginPath(); ctx.arc(sp.x, sp.y, H * 0.04, 0, TAU);
    const disc = ctx.createRadialGradient(sp.x, sp.y - H * 0.02, 2, sp.x, sp.y, H * 0.04);
    disc.addColorStop(0, '#fff8dc'); disc.addColorStop(0.7, '#ffd76a'); disc.addColorStop(1, '#ff9a3c');
    ctx.fillStyle = disc; ctx.fill();
  }
  // drifting sunset clouds (billboard puffs anchored in the world)
  for (let i = 0; i < 46; i++) {
    const cx0 = (hash2(i, 31) - 0.5) * 7000;
    const cz0 = (hash2(i, 47) - 0.5) * 7000 + 1400;
    const cy0 = 330 + hash2(i, 59) * 260;
    const p = project(cx0, cy0, cz0);
    if (!p || p.z > 6500) continue;
    const s = clamp(cam.focal * (150 + hash2(i, 61) * 220) / p.z, 8, 340);
    if (p.x < -s * 2 || p.x > W + s * 2 || p.y < -s || p.y > H) continue;
    const warm = clamp(1 - p.z / 6000, 0.25, 1);
    for (let k = 0; k < 5; k++) {
      const ox = (k - 2) * s * 0.42, oy = Math.sin(i * 3 + k * 1.7) * s * 0.1;
      const cg = ctx.createRadialGradient(p.x + ox, p.y + oy, 0, p.x + ox, p.y + oy, s * 0.52);
      cg.addColorStop(0, `rgba(255,${190 + warm * 40 | 0},${170 + warm * 40 | 0},${0.34 * warm})`);
      cg.addColorStop(0.7, `rgba(214,110,140,${0.2 * warm})`);
      cg.addColorStop(1, 'rgba(160,80,130,0)');
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.arc(p.x + ox, p.y + oy, s * 0.52, 0, TAU); ctx.fill();
    }
  }
}

function terrainColor(h, slope, jitter) {
  let c;
  if (h < -14) c = [24, 62, 110];
  else if (h < -3) c = [32, 96, 140];
  else if (h < 1.5) c = [64, 150, 160];
  else if (h < 6) c = [238, 205, 150];        // sand
  else if (h < 34) c = [96, 168, 92];         // meadow
  else if (h < 78) c = [52, 128, 78];         // forest green
  else if (h < 128) c = [110, 104, 88];       // rock
  else if (h < 185) c = [126, 96, 92];        // ember rock
  else c = [236, 214, 200];                   // snowy crown
  if (slope > 0.55 && h > 4) c = mixColor(c, [122, 96, 92], 0.55);
  const warm = 0.9 + jitter * 0.2;
  // sunset light from the west: warm the facets a touch
  return [clamp(c[0] * warm * 1.06, 0, 255), clamp(c[1] * warm, 0, 255), clamp(c[2] * warm * 0.92, 0, 255)];
}
function drawTerrain() {
  const cell = 56, range = 26;
  const gx = Math.round(S.pos.x / cell), gz = Math.round(S.pos.z / cell);
  const quads = [];
  for (let i = -range; i < range; i++) {
    for (let j = -range; j < range; j++) {
      const x0 = (gx + i) * cell, z0 = (gz + j) * cell;
      const cxw = x0 + cell / 2, czw = z0 + cell / 2;
      const dist = Math.hypot(cxw - cam.x, czw - cam.z);
      if (dist > 2900) continue;
      quads.push({ x0, z0, dist });
    }
  }
  quads.sort((a, b) => b.dist - a.dist);
  for (const q of quads) {
    const { x0, z0 } = q, x1 = x0 + cell, z1 = z0 + cell;
    const h00 = terrainHeight(x0, z0), h10 = terrainHeight(x1, z0);
    const h01 = terrainHeight(x0, z1), h11 = terrainHeight(x1, z1);
    const y00 = Math.max(h00, 0), y10 = Math.max(h10, 0);
    const y01 = Math.max(h01, 0), y11 = Math.max(h11, 0);
    const p00 = project(x0, y00, z0), p10 = project(x1, y10, z0);
    const p11 = project(x1, y11, z1), p01 = project(x0, y01, z1);
    if (!p00 || !p10 || !p11 || !p01) continue;
    if (Math.max(p00.x, p10.x, p11.x, p01.x) < -60 || Math.min(p00.x, p10.x, p11.x, p01.x) > W + 60) continue;
    if (Math.min(p00.y, p10.y, p11.y, p01.y) > H + 60) continue;
    const hAvg = (h00 + h10 + h01 + h11) / 4;
    const slope = Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00)) / cell;
    const jitter = hash2(x0 / cell, z0 / cell);
    // two triangles with slightly different light = faceted low-poly look
    const cA = terrainColor(hAvg, slope, jitter);
    const cB = terrainColor(hAvg, slope, 1 - jitter * 0.7);
    poly([p00, p10, p11], fogged(cA, q.dist));
    poly([p00, p11, p01], fogged(cB, q.dist));
    // sun glitter on open water
    if (hAvg < -4 && jitter > 0.72 && q.dist < 1800) {
      const gp = project(x0 + cell * jitter, 0.4, z0 + cell * (1 - jitter));
      if (gp) {
        ctx.strokeStyle = `rgba(255,205,130,${0.5 * (1 - q.dist / 1800)})`;
        ctx.lineWidth = 1.6;
        const len = clamp(cam.focal * 14 / gp.z, 3, 42);
        ctx.beginPath(); ctx.moveTo(gp.x - len / 2, gp.y); ctx.lineTo(gp.x + len / 2, gp.y); ctx.stroke();
      }
    }
  }
}

function drawObjects() {
  const items = [];
  // pine trees scattered by deterministic hash on green slopes
  const cell = 130, range = 10;
  const gx = Math.round(S.pos.x / cell), gz = Math.round(S.pos.z / cell);
  for (let i = -range; i < range; i++) for (let j = -range; j < range; j++) {
    const cx0 = gx + i, cz0 = gz + j;
    const hsh = hash2(cx0 * 3.1, cz0 * 7.7);
    if (hsh < 0.42) continue;
    const x = cx0 * cell + hsh * 90, z = cz0 * cell + hash2(cz0, cx0) * 90;
    const h = terrainHeight(x, z);
    if (h < 7 || h > 92) continue;
    if (Math.abs(x) < 90 && z > -1150 && z < -180) continue;   // keep airfield clear
    const dist = Math.hypot(x - cam.x, z - cam.z);
    if (dist > 1500) continue;
    items.push({ kind: 'tree', x, y: h, z, dist, s: 11 + hsh * 13 });
  }
  // harbour houses + lighthouse near the home coast
  const houses = [[-370, -310], [-300, -90], [240, -210], [330, -40], [-420, 160], [430, 220], [180, 520], [-260, 560]];
  for (const [x, z] of houses) {
    const h = terrainHeight(x, z);
    if (h < 2) continue;
    items.push({ kind: 'house', x, y: h, z, dist: Math.hypot(x - cam.x, z - cam.z), s: 15 });
  }
  items.push({ kind: 'light', x: -560, y: terrainHeight(-560, -520), z: -520,
               dist: Math.hypot(-560 - cam.x, -520 - cam.z), s: 42 });
  items.sort((a, b) => b.dist - a.dist);
  for (const it of items) {
    const base = project(it.x, it.y, it.z);
    if (!base) continue;
    const px = cam.focal / base.z;
    if (it.kind === 'tree') {
      const wdt = it.s * 0.62 * px, hgt = it.s * 1.9 * px;
      if (hgt < 2) continue;
      ctx.fillStyle = fogged([74, 52, 38], it.dist);
      ctx.fillRect(base.x - wdt * 0.07, base.y - hgt * 0.22, wdt * 0.14, hgt * 0.22);
      for (let k = 0; k < 3; k++) {
        const ty = base.y - hgt * (0.18 + k * 0.27), tw = wdt * (1 - k * 0.26);
        ctx.beginPath();
        ctx.moveTo(base.x - tw / 2, ty); ctx.lineTo(base.x + tw / 2, ty);
        ctx.lineTo(base.x, ty - hgt * 0.42); ctx.closePath();
        ctx.fillStyle = fogged(mixColor([34, 96, 58], [70, 140, 74], k / 2), it.dist);
        ctx.fill();
      }
    } else if (it.kind === 'house') {
      const wdt = it.s * 1.7 * px, hgt = it.s * px;
      if (wdt < 3) continue;
      ctx.fillStyle = fogged([246, 232, 210], it.dist);
      ctx.fillRect(base.x - wdt / 2, base.y - hgt, wdt, hgt);
      ctx.beginPath();
      ctx.moveTo(base.x - wdt * 0.62, base.y - hgt);
      ctx.lineTo(base.x + wdt * 0.62, base.y - hgt);
      ctx.lineTo(base.x, base.y - hgt * 1.65); ctx.closePath();
      ctx.fillStyle = fogged([196, 84, 62], it.dist); ctx.fill();
      ctx.fillStyle = 'rgba(255,214,120,0.95)';   // lit windows at dusk
      ctx.fillRect(base.x - wdt * 0.3, base.y - hgt * 0.62, wdt * 0.18, hgt * 0.3);
      ctx.fillRect(base.x + wdt * 0.12, base.y - hgt * 0.62, wdt * 0.18, hgt * 0.3);
    } else {  // lighthouse with a sweeping beam
      const wdt = 9 * px, hgt = it.s * px;
      if (hgt < 4) continue;
      for (let k = 0; k < 4; k++) {
        ctx.fillStyle = fogged(k % 2 ? [226, 70, 58] : [248, 240, 226], it.dist);
        const y0 = base.y - hgt * (k / 4), y1 = base.y - hgt * ((k + 1) / 4);
        const w0 = wdt * (1 - k * 0.13), w1 = wdt * (1 - (k + 1) * 0.13);
        ctx.beginPath();
        ctx.moveTo(base.x - w0 / 2, y0); ctx.lineTo(base.x + w0 / 2, y0);
        ctx.lineTo(base.x + w1 / 2, y1); ctx.lineTo(base.x - w1 / 2, y1);
        ctx.closePath(); ctx.fill();
      }
      const lampY = base.y - hgt;
      const beamA = Math.sin(S.t * 0.7) * 0.9;
      const bg = ctx.createLinearGradient(base.x, lampY, base.x + Math.cos(beamA) * hgt * 5, lampY + Math.sin(beamA) * hgt * 1.2);
      bg.addColorStop(0, 'rgba(255,240,180,0.5)'); bg.addColorStop(1, 'rgba(255,240,180,0)');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.moveTo(base.x, lampY);
      ctx.lineTo(base.x + Math.cos(beamA - 0.06) * hgt * 5, lampY + Math.sin(beamA - 0.06) * hgt * 1.2);
      ctx.lineTo(base.x + Math.cos(beamA + 0.06) * hgt * 5, lampY + Math.sin(beamA + 0.06) * hgt * 1.2);
      ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.arc(base.x, lampY, Math.max(2.5, wdt * 0.34), 0, TAU);
      ctx.fillStyle = '#fff6cf'; ctx.fill();
    }
  }
}

function drawRunway() {
  const segs = 14;
  for (let i = 0; i < segs; i++) {
    const z0 = RUNWAY.z0 + (RUNWAY.z1 - RUNWAY.z0) * i / segs;
    const z1 = RUNWAY.z0 + (RUNWAY.z1 - RUNWAY.z0) * (i + 1) / segs;
    const pts = [
      project(RUNWAY.x - RUNWAY.half, RUNWAY.y, z0),
      project(RUNWAY.x + RUNWAY.half, RUNWAY.y, z0),
      project(RUNWAY.x + RUNWAY.half, RUNWAY.y, z1),
      project(RUNWAY.x - RUNWAY.half, RUNWAY.y, z1),
    ];
    if (pts.some(p => !p)) continue;
    const dist = Math.hypot(RUNWAY.x - cam.x, (z0 + z1) / 2 - cam.z);
    poly(pts, fogged([34, 36, 50], dist));
    // centreline dashes
    if (i % 2 === 0) {
      const dash = [
        project(RUNWAY.x - 1.1, RUNWAY.y + 0.15, z0 + 8),
        project(RUNWAY.x + 1.1, RUNWAY.y + 0.15, z0 + 8),
        project(RUNWAY.x + 1.1, RUNWAY.y + 0.15, z1 - 8),
        project(RUNWAY.x - 1.1, RUNWAY.y + 0.15, z1 - 8),
      ];
      if (dash.every(p => p)) poly(dash, fogged([250, 244, 220], dist));
    }
    // glowing edge lights
    for (const side of [-1, 1]) {
      const lp = project(RUNWAY.x + side * (RUNWAY.half + 2.5), RUNWAY.y + 1, z0);
      if (!lp) continue;
      const r = clamp(cam.focal * 1.5 / lp.z, 1.2, 6);
      const pulse = 0.75 + 0.25 * Math.sin(S.t * 4 - i * 0.7);
      ctx.beginPath(); ctx.arc(lp.x, lp.y, r, 0, TAU);
      ctx.fillStyle = `rgba(255,196,92,${pulse})`;
      ctx.shadowColor = '#ffb84d'; ctx.shadowBlur = 12; ctx.fill(); ctx.shadowBlur = 0;
    }
  }
  // threshold piano keys at the near end
  for (let k = -2; k <= 2; k++) {
    const pts = [
      project(RUNWAY.x + k * 6 - 1.8, RUNWAY.y + 0.15, RUNWAY.z0 + 6),
      project(RUNWAY.x + k * 6 + 1.8, RUNWAY.y + 0.15, RUNWAY.z0 + 6),
      project(RUNWAY.x + k * 6 + 1.8, RUNWAY.y + 0.15, RUNWAY.z0 + 34),
      project(RUNWAY.x + k * 6 - 1.8, RUNWAY.y + 0.15, RUNWAY.z0 + 34),
    ];
    if (pts.every(p => p)) poly(pts, 'rgba(252,248,232,0.95)');
  }
}

function drawRings() {
  const order = S.rings.map((r, i) => ({ r, i, d: Math.hypot(r.x - cam.x, r.z - cam.z) }))
    .sort((a, b) => b.d - a.d);
  for (const { r, i, d } of order) {
    if (r.done) continue;
    const isNext = i === S.ringAt;
    const right = { x: Math.cos(r.yaw), z: -Math.sin(r.yaw) };
    const pts = [];
    let ok = true;
    for (let k = 0; k <= 44; k++) {
      const a = k / 44 * TAU;
      const px = r.x + right.x * Math.cos(a) * r.r;
      const pz = r.z + right.z * Math.cos(a) * r.r;
      const py = r.y + Math.sin(a) * r.r;
      const p = project(px, py, pz);
      if (!p) { ok = false; break; }
      pts.push(p);
    }
    if (!ok) continue;
    const pulse = isNext ? 0.82 + 0.18 * Math.sin(S.t * 5) : 0.5;
    const col = isNext ? `rgba(255,205,74,${pulse})` : 'rgba(94,234,255,0.55)';
    ctx.beginPath();
    pts.forEach((p, k) => k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.strokeStyle = col;
    ctx.lineWidth = clamp(cam.focal * (isNext ? 3.4 : 2.2) / Math.max(d, 60), 2, 15);
    ctx.shadowColor = isNext ? '#ffb52e' : '#22c8ee';
    ctx.shadowBlur = isNext ? 26 : 12;
    ctx.stroke(); ctx.shadowBlur = 0;
    // inner bright core
    ctx.beginPath();
    pts.forEach((p, k) => k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.strokeStyle = isNext ? 'rgba(255,250,224,0.95)' : 'rgba(220,250,255,0.6)';
    ctx.lineWidth = Math.max(1.2, ctx.lineWidth * 0.32);
    ctx.stroke();
    // chevron markers around the next ring
    if (isNext && d < 1600) {
      for (let k = 0; k < 8; k++) {
        const a = k / 8 * TAU + S.t * 0.9;
        const px = r.x + right.x * Math.cos(a) * (r.r + 9);
        const pz = r.z + right.z * Math.cos(a) * (r.r + 9);
        const py = r.y + Math.sin(a) * (r.r + 9);
        const p = project(px, py, pz);
        if (!p) continue;
        ctx.beginPath(); ctx.arc(p.x, p.y, clamp(cam.focal * 2.2 / p.z, 1.6, 7), 0, TAU);
        ctx.fillStyle = '#ffe9a8'; ctx.shadowColor = '#ffbe3c'; ctx.shadowBlur = 14;
        ctx.fill(); ctx.shadowBlur = 0;
      }
      // beacon pillar so the target reads from far away
      const top = project(r.x, r.y + 260, r.z), bot = project(r.x, Math.max(terrainHeight(r.x, r.z), 0), r.z);
      if (top && bot) {
        const bg = ctx.createLinearGradient(bot.x, bot.y, top.x, top.y);
        bg.addColorStop(0, 'rgba(255,190,70,0.30)'); bg.addColorStop(1, 'rgba(255,190,70,0)');
        ctx.strokeStyle = bg;
        ctx.lineWidth = clamp(cam.focal * 5 / Math.max(d, 80), 2, 20);
        ctx.beginPath(); ctx.moveTo(bot.x, bot.y); ctx.lineTo(top.x, top.y); ctx.stroke();
      }
    }
  }
}

function drawParticles() {
  for (const p of particles) {
    const sp = project(p.x, p.y, p.z);
    if (!sp) continue;
    ctx.globalAlpha = clamp(p.life, 0, 1);
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, clamp(cam.focal * 1.6 / sp.z, 1, 6), 0, TAU);
    ctx.fillStyle = p.color; ctx.fill();
  }
  ctx.globalAlpha = 1;
  // wingtip vapour trails in hard turns / at speed
  if (S.mode === 'flying' && (Math.abs(S.roll) > 0.45 || S.speed > 105) && Math.random() < 0.75) {
    const f = forwardVec();
    particles.push({
      x: S.pos.x - f.x * 6 + (Math.random() - 0.5) * 16,
      y: S.pos.y - 1, z: S.pos.z - f.z * 6 + (Math.random() - 0.5) * 16,
      vx: -f.x * 4, vy: -1, vz: -f.z * 4, life: 0.8, color: '#ffe8d8',
    });
  }
}

// ---------------------------------------------------------------- aircraft
// The little orange Ember, drawn as layered vector shapes in chase view.
function drawPlane() {
  if (S.cockpit) { drawCockpit(); return; }
  const cx = W / 2, cy = H * 0.635 + Math.sin(S.t * 2.1) * 3;
  const s = Math.min(W, H) / 720 * 1.12;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-S.roll * 0.62);
  ctx.scale(s, s);
  const bob = Math.sin(S.t * 7) * 1.2;
  ctx.translate(0, bob);

  // soft shadow-glow under the airframe
  ctx.beginPath(); ctx.ellipse(0, 46, 150, 20, 0, 0, TAU);
  ctx.fillStyle = 'rgba(40,10,40,0.22)'; ctx.fill();

  // main wing (swept, orange tips, cream top)
  const wing = (side) => {
    ctx.beginPath();
    ctx.moveTo(side * 16, 6);
    ctx.lineTo(side * 168, -30);
    ctx.lineTo(side * 178, -16);
    ctx.lineTo(side * 40, 30);
    ctx.lineTo(side * 14, 26);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, -32, 0, 32);
    g.addColorStop(0, '#fff1d8'); g.addColorStop(0.55, '#f6c98b'); g.addColorStop(1, '#c97e4a');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(90,40,30,0.55)'; ctx.lineWidth = 2; ctx.stroke();
    // orange tip + aileron line
    ctx.beginPath();
    ctx.moveTo(side * 132, -22); ctx.lineTo(side * 168, -30);
    ctx.lineTo(side * 178, -16); ctx.lineTo(side * 140, -4);
    ctx.closePath(); ctx.fillStyle = '#ff7a2e'; ctx.fill();
    ctx.beginPath();
    ctx.moveTo(side * 52, 22); ctx.lineTo(side * 150, -12);
    ctx.strokeStyle = 'rgba(120,60,35,0.5)'; ctx.lineWidth = 2.4; ctx.stroke();
  };
  wing(-1); wing(1);

  // tailplane + fin
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 8, 52); ctx.lineTo(side * 62, 38);
    ctx.lineTo(side * 66, 48); ctx.lineTo(side * 12, 64);
    ctx.closePath(); ctx.fillStyle = '#f2b879'; ctx.fill();
    ctx.strokeStyle = 'rgba(90,40,30,0.5)'; ctx.lineWidth = 1.6; ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-5, 58); ctx.lineTo(0, 6); ctx.lineTo(7, 58);
  ctx.closePath();
  const finG = ctx.createLinearGradient(0, 0, 0, 60);
  finG.addColorStop(0, '#ff8a3c'); finG.addColorStop(1, '#d6542a');
  ctx.fillStyle = finG; ctx.fill();
  ctx.beginPath(); ctx.arc(1, 30, 6.5, 0, TAU);
  ctx.fillStyle = '#fff3d0'; ctx.fill();          // sun roundel on the fin

  // fuselage, tapering away from the viewer toward the nose
  ctx.beginPath();
  ctx.moveTo(-21, 58);
  ctx.bezierCurveTo(-27, 18, -22, -26, -11, -58);
  ctx.bezierCurveTo(-5, -74, 5, -74, 11, -58);
  ctx.bezierCurveTo(22, -26, 27, 18, 21, 58);
  ctx.bezierCurveTo(10, 68, -10, 68, -21, 58);
  ctx.closePath();
  const fg = ctx.createLinearGradient(-26, 0, 26, 0);
  fg.addColorStop(0, '#b85a34'); fg.addColorStop(0.32, '#ff9a4a');
  fg.addColorStop(0.55, '#ffc078'); fg.addColorStop(1, '#a84e2e');
  ctx.fillStyle = fg; ctx.fill();
  ctx.strokeStyle = 'rgba(80,34,24,0.6)'; ctx.lineWidth = 2; ctx.stroke();
  // cream cheatline
  ctx.beginPath();
  ctx.moveTo(-22, 34); ctx.quadraticCurveTo(0, 44, 22, 34);
  ctx.lineTo(21, 46); ctx.quadraticCurveTo(0, 56, -21, 46);
  ctx.closePath(); ctx.fillStyle = 'rgba(255,240,210,0.9)'; ctx.fill();

  // canopy with a sunset glint and the pilot's silhouette
  ctx.beginPath();
  ctx.ellipse(0, -16, 14.5, 30, 0, 0, TAU);
  const cg = ctx.createLinearGradient(-14, -46, 14, 14);
  cg.addColorStop(0, '#bfe9ff'); cg.addColorStop(0.45, '#3d6f9e'); cg.addColorStop(1, '#1c3350');
  ctx.fillStyle = cg; ctx.fill();
  ctx.strokeStyle = 'rgba(20,30,50,0.8)'; ctx.lineWidth = 2.4; ctx.stroke();
  ctx.beginPath(); ctx.arc(0, -4, 7.5, 0, TAU);
  ctx.fillStyle = 'rgba(24,20,34,0.9)'; ctx.fill();       // helmet
  ctx.beginPath(); ctx.ellipse(-5.5, -30, 4.2, 13, 0.35, 0, TAU);
  ctx.fillStyle = 'rgba(255,226,170,0.85)'; ctx.fill();   // glint

  // engine cowling + spinning prop disc ahead of the nose
  ctx.beginPath(); ctx.ellipse(0, -66, 13, 10, 0, 0, TAU);
  ctx.fillStyle = '#8a3f26'; ctx.fill();
  ctx.save();
  ctx.translate(0, -72);
  ctx.beginPath(); ctx.ellipse(0, 0, 52, 13, 0, 0, TAU);
  ctx.fillStyle = 'rgba(255,235,205,0.10)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,240,215,0.22)'; ctx.lineWidth = 1.6; ctx.stroke();
  for (let k = 0; k < 2; k++) {
    const a = S.prop + k * Math.PI;
    ctx.beginPath();
    ctx.ellipse(Math.cos(a) * 26, Math.sin(a) * 6.5, 27, 4.6, Math.atan2(Math.sin(a) * 6.5, Math.cos(a) * 26), 0, TAU);
    ctx.fillStyle = 'rgba(52,34,30,0.55)'; ctx.fill();
  }
  ctx.beginPath(); ctx.arc(0, 0, 6, 0, TAU);
  ctx.fillStyle = '#ffd98a'; ctx.fill();
  ctx.restore();

  // navigation lights: red left, green right, white tail strobe
  const blink = (S.t % 1.1) < 0.12;
  const light = (x, y, col, r) => {
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 16; ctx.fill(); ctx.shadowBlur = 0;
  };
  light(-174, -22, '#ff4a4a', 5);
  light(174, -22, '#3dff8a', 5);
  if (blink) light(0, 62, '#ffffff', 5.5);
  ctx.restore();
}
function drawCockpit() {
  // nose + spinning prop low in frame, lit instrument panel across the bottom
  const cx = W / 2;
  ctx.save();
  ctx.translate(cx, H);
  ctx.rotate(-S.roll * 0.35);
  const s = Math.min(W, H) / 720;
  ctx.scale(s, s);
  ctx.beginPath();
  ctx.moveTo(-70, 0); ctx.quadraticCurveTo(-46, -150, 0, -168);
  ctx.quadraticCurveTo(46, -150, 70, 0); ctx.closePath();
  const g = ctx.createLinearGradient(-70, 0, 70, 0);
  g.addColorStop(0, '#a84e2e'); g.addColorStop(0.5, '#ff9a4a'); g.addColorStop(1, '#8a3f26');
  ctx.fillStyle = g; ctx.fill();
  ctx.save(); ctx.translate(0, -172);
  ctx.beginPath(); ctx.ellipse(0, 0, 118, 20, 0, 0, TAU);
  ctx.fillStyle = 'rgba(255,235,205,0.14)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,240,215,0.35)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.restore();
  ctx.restore();
  // panel
  const ph = H * 0.21;
  ctx.fillStyle = 'rgba(18,16,28,0.92)';
  ctx.beginPath();
  ctx.moveTo(0, H); ctx.lineTo(0, H - ph * 0.72);
  ctx.quadraticCurveTo(W / 2, H - ph * 1.25, W, H - ph * 0.72);
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,190,110,0.5)'; ctx.lineWidth = 2; ctx.stroke();
  drawGauge(W * 0.36, H - ph * 0.42, ph * 0.34, 'RPM', S.throttle);
  drawGauge(W * 0.5, H - ph * 0.46, ph * 0.4, 'ATT', null);
  drawGauge(W * 0.64, H - ph * 0.42, ph * 0.34, 'FUEL', S.fuel / 100);
}
function drawGauge(x, y, r, label, frac) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = '#101828'; ctx.fill();
  ctx.strokeStyle = 'rgba(160,220,255,0.75)'; ctx.lineWidth = 2.4; ctx.stroke();
  if (label === 'ATT') {
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, r - 3, 0, TAU); ctx.clip();
    ctx.translate(x, y); ctx.rotate(-S.roll);
    ctx.fillStyle = '#3d7ab8'; ctx.fillRect(-r, -r + S.pitch * r * 0.9, r * 2, r);
    ctx.fillStyle = '#a86a3e'; ctx.fillRect(-r, S.pitch * r * 0.9, r * 2, r);
    ctx.fillStyle = '#fff'; ctx.fillRect(-r, S.pitch * r * 0.9 - 1.4, r * 2, 2.8);
    ctx.restore();
    ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x - r * 0.55, y); ctx.lineTo(x - r * 0.16, y);
    ctx.moveTo(x + r * 0.16, y); ctx.lineTo(x + r * 0.55, y); ctx.stroke();
  } else {
    for (let k = 0; k <= 10; k++) {
      const a = Math.PI * 0.75 + k / 10 * Math.PI * 1.5;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r * 0.78, y + Math.sin(a) * r * 0.78);
      ctx.lineTo(x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92);
      ctx.strokeStyle = 'rgba(220,240,255,0.8)'; ctx.lineWidth = 2; ctx.stroke();
    }
    const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8);
    ctx.strokeStyle = '#ffb52e'; ctx.lineWidth = 3.4; ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, 4, 0, TAU); ctx.fillStyle = '#ffe9a8'; ctx.fill();
  }
  ctx.fillStyle = 'rgba(200,230,255,0.9)';
  ctx.font = `700 ${Math.max(10, r * 0.3)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(label, x, y + r * 0.62);
}

// ---------------------------------------------------------------- HUD
function panel(x, y, w, h, r = 12) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = 'rgba(16,14,34,0.58)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,140,0.45)'; ctx.lineWidth = 1.4; ctx.stroke();
}
function hudText(txt, x, y, size, color = '#fff4e0', align = 'left', weight = 700) {
  ctx.font = `${weight} ${size}px system-ui, 'Segoe UI', sans-serif`;
  ctx.textAlign = align; ctx.fillStyle = color;
  ctx.shadowColor = 'rgba(20,8,30,0.8)'; ctx.shadowBlur = 4;
  ctx.fillText(txt, x, y); ctx.shadowBlur = 0;
}
function tape(x, y, w, h, value, step, fmt, label, accent) {
  panel(x, y, w, h, 10);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.clip();
  const midY = y + h / 2, pxPer = h / (step * 4.4);
  ctx.textAlign = 'center';
  for (let v = Math.floor((value - step * 3) / step) * step; v < value + step * 3; v += step) {
    if (v < 0) continue;
    const ty = midY + (value - v) * pxPer;
    ctx.strokeStyle = 'rgba(200,235,255,0.65)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(x + w * 0.62, ty); ctx.lineTo(x + w * 0.9, ty); ctx.stroke();
    ctx.font = '600 13px system-ui, sans-serif'; ctx.fillStyle = 'rgba(220,242,255,0.9)';
    ctx.fillText(fmt(v), x + w * 0.34, ty + 4.5);
  }
  ctx.restore();
  // current value bug
  ctx.beginPath();
  ctx.moveTo(x + w, midY); ctx.lineTo(x + w - 12, midY - 11);
  ctx.lineTo(x + w - 12, midY + 11); ctx.closePath();
  ctx.fillStyle = accent; ctx.fill();
  panel(x - 4, midY - 17, w - 6, 34, 7);
  hudText(fmt(Math.round(value)), x + w / 2 - 4, midY + 7, 21, '#ffffff', 'center', 800);
  hudText(label, x + w / 2, y + h + 19, 12, 'rgba(255,226,180,0.95)', 'center', 700);
}
function drawHUD() {
  const heading = ((S.yaw * 180 / Math.PI) % 360 + 360) % 360;
  const alt = Math.max(0, S.pos.y);
  const kmh = S.speed * 3.6;
  // top-left: score / rings / level
  panel(18, 16, 252, 86);
  hudText('SCORE', 36, 42, 13, '#ffc98a');
  hudText(String(S.score).padStart(6, '0'), 36, 74, 32, '#ffffff', 'left', 800);
  hudText(`RINGS ${Math.min(S.ringAt, S.rings.length)}/${S.rings.length}`, 158, 42, 15, '#8ef2ff');
  hudText(`LEVEL ${S.level}`, 158, 68, 15, '#ffd76a');
  if (S.combo > 1) hudText(`COMBO x${S.combo}`, 158, 90, 14, '#ff9a6a');
  // top-right: daylight timer + fuel
  panel(W - 270, 16, 252, 86);
  const mm = Math.max(0, Math.floor(S.time / 60)), ss = Math.max(0, Math.floor(S.time % 60));
  hudText('DAYLIGHT', W - 252, 42, 13, '#ffc98a');
  hudText(`${mm}:${String(ss).padStart(2, '0')}`, W - 252, 74, 32,
    S.time < 25 ? '#ff7a6a' : '#ffffff', 'left', 800);
  hudText('FUEL', W - 138, 42, 13, '#ffc98a');
  ctx.beginPath(); ctx.roundRect(W - 138, 52, 102, 15, 7);
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fill();
  ctx.beginPath(); ctx.roundRect(W - 138, 52, 102 * clamp(S.fuel / 100, 0, 1), 15, 7);
  ctx.fillStyle = S.fuel < 22 ? '#ff6a4a' : '#ffb52e'; ctx.fill();
  hudText(`${Math.round(S.fuel)}%`, W - 138, 90, 14, '#ffe9c8');
  // compass tape, top centre
  const cw = 380, cx0 = W / 2 - cw / 2;
  panel(cx0, 16, cw, 46, 10);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(cx0, 16, cw, 46, 10); ctx.clip();
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = -60; d <= 60; d += 5) {
    const deg = Math.round((heading + d) / 5) * 5;
    const off = wrapAngle((deg - heading) * Math.PI / 180) * 180 / Math.PI;
    const x = W / 2 + off * (cw / 130);
    const norm = ((deg % 360) + 360) % 360;
    ctx.strokeStyle = 'rgba(220,242,255,0.75)'; ctx.lineWidth = norm % 45 === 0 ? 2.4 : 1.3;
    ctx.beginPath(); ctx.moveTo(x, 46); ctx.lineTo(x, norm % 45 === 0 ? 34 : 40); ctx.stroke();
    if (names[norm]) hudText(names[norm], x, 32, 16, norm === 0 ? '#ffd76a' : '#eaf6ff', 'center', 800);
    else if (norm % 30 === 0) hudText(String(norm / 10), x, 32, 12, 'rgba(220,242,255,0.85)', 'center', 600);
  }
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(W / 2, 62); ctx.lineTo(W / 2 - 8, 50); ctx.lineTo(W / 2 + 8, 50);
  ctx.closePath(); ctx.fillStyle = '#ffd76a'; ctx.fill();
  hudText(`${String(Math.round(heading)).padStart(3, '0')}°`, W / 2, 84, 17, '#ffffff', 'center', 800);
  // speed + altitude tapes
  tape(20, H * 0.34, 92, 210, kmh, 40, v => String(v), 'KM/H', '#8ef2ff');
  tape(W - 112, H * 0.34, 92, 210, alt, 50, v => String(v), 'ALT M', '#ffd76a');
  // centre reticle + pitch ladder hints
  ctx.strokeStyle = 'rgba(160,240,255,0.9)'; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.arc(W / 2, H / 2, 17, 0, TAU); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(W / 2 - 40, H / 2); ctx.lineTo(W / 2 - 21, H / 2);
  ctx.moveTo(W / 2 + 21, H / 2); ctx.lineTo(W / 2 + 40, H / 2);
  ctx.moveTo(W / 2, H / 2 - 34); ctx.lineTo(W / 2, H / 2 - 21);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(W / 2, H / 2, 2.6, 0, TAU);
  ctx.fillStyle = '#ffd76a'; ctx.fill();
  // throttle + attitude mini-gauges, bottom corners
  drawGauge(86, H - 78, 52, 'PWR', S.throttle);
  drawGauge(W - 86, H - 78, 52, 'ATT', null);
  hudText(`${Math.round(S.throttle * 100)}%`, 86, H - 8, 14, '#ffe9c8', 'center', 700);
  hudText(`VS ${Math.sin(S.pitch) * S.speed >= 0 ? '+' : ''}${(Math.sin(S.pitch) * S.speed).toFixed(0)} M/S`,
    W - 86, H - 8, 14, '#cfeaff', 'center', 700);
  // target direction arrow when the next ring / runway is off-centre
  const target = S.rings[S.ringAt] || { x: RUNWAY.x, y: 40, z: (RUNWAY.z0 + RUNWAY.z1) / 2 };
  const tp = project(target.x, target.y, target.z);
  const distT = Math.round(Math.hypot(target.x - S.pos.x, target.z - S.pos.z));
  if (tp && tp.x > 70 && tp.x < W - 70 && tp.y > 90 && tp.y < H - 70) {
    ctx.save(); ctx.translate(tp.x, tp.y); ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 3;
    ctx.strokeRect(-13, -13, 26, 26); ctx.restore();
    hudText(`${distT} M`, tp.x, tp.y + 38, 15, '#ffe9a8', 'center', 800);
  } else {
    const bearing = wrapAngle(Math.atan2(target.x - S.pos.x, target.z - S.pos.z) - S.yaw);
    const ax = W / 2 + Math.sin(bearing) * 190, ay = 128;
    ctx.save(); ctx.translate(ax, ay); ctx.rotate(bearing);
    ctx.beginPath(); ctx.moveTo(0, -17); ctx.lineTo(11, 12); ctx.lineTo(0, 5); ctx.lineTo(-11, 12);
    ctx.closePath(); ctx.fillStyle = '#ffd76a';
    ctx.shadowColor = '#ffb52e'; ctx.shadowBlur = 12; ctx.fill(); ctx.restore();
    hudText(`${S.rings[S.ringAt] ? 'NEXT RING' : 'RUNWAY'} ${distT} M`, ax, ay + 36, 14, '#ffe9a8', 'center', 800);
  }
  // mission message banner
  if (S.msg && S.msgT > 0 && S.mode === 'flying') {
    const a = clamp(S.msgT, 0, 1);
    ctx.globalAlpha = a;
    const tw = ctx.measureText(S.msg).width;
    panel(W / 2 - Math.max(240, tw * 0.62), 104, Math.max(480, tw * 1.24), 44, 22);
    hudText(S.msg, W / 2, 133, 21, '#fff2d8', 'center', 800);
    ctx.globalAlpha = 1;
  }
  if (S.wind) hudText(`WIND ${S.wind.toFixed(0)} M/S →`, 36, H - 148, 14, '#aee6ff');
  panel(W / 2 - 330, H - 36, 660, 28, 14);
  hudText('←→ bank · ↑ climb · ↓ dive · W/S throttle · SPACE boost · C cockpit · P pause · R restart',
    W / 2, H - 17, 13.5, 'rgba(255,240,220,0.92)', 'center', 600);
}

function drawOverlay() {
  if (S.mode === 'flying') return;
  if (S.mode === 'paused') {
    ctx.fillStyle = 'rgba(14,8,30,0.45)'; ctx.fillRect(0, 0, W, H);
    hudText('PAUSED', W / 2, H / 2 - 10, 54, '#fff2d8', 'center', 800);
    hudText('Press P to keep flying', W / 2, H / 2 + 34, 20, '#cfeaff', 'center', 600);
    return;
  }
  if (S.mode === 'title') {
    const g = ctx.createLinearGradient(0, 0, 0, H * 0.62);
    g.addColorStop(0, 'rgba(20,10,44,0.62)'); g.addColorStop(1, 'rgba(20,10,44,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H * 0.62);
    hudText('EMBER COAST', W / 2, H * 0.145, 80, '#fff3d8', 'center', 900);
    hudText('— SUNSET RING RUN —', W / 2, H * 0.145 + 42, 26, '#ffd76a', 'center', 800);
    hudText('Thread the golden rings over the islands, then land before dark.',
      W / 2, H * 0.145 + 78, 19, '#eaf2ff', 'center', 600);
    const bw = 404, bx = W / 2 - bw / 2, by = H * 0.145 + 98;
    panel(bx, by, bw, 104, 16);
    hudText('← →  or mouse — bank & turn', W / 2, by + 32, 17.5, '#ffffff', 'center', 600);
    hudText('↑ climb    ↓ dive    W / S throttle', W / 2, by + 58, 17.5, '#ffffff', 'center', 600);
    hudText('SPACE boost · C cockpit · M sound', W / 2, by + 84, 17.5, '#ffffff', 'center', 600);
    const pulse = 0.8 + 0.2 * Math.sin(S.t * 4);
    ctx.globalAlpha = pulse;
    panel(W / 2 - 238, by + 118, 476, 46, 23);
    hudText('▶  CLICK OR PRESS ENTER TO FLY', W / 2, by + 149, 24, '#ffd76a', 'center', 900);
    ctx.globalAlpha = 1;
    if (S.best > 0) hudText(`BEST ${S.best}`, W / 2, by + 196, 17, '#aee6ff', 'center', 700);
    return;
  }
  // crashed / landed / complete
  ctx.fillStyle = 'rgba(14,8,30,0.42)'; ctx.fillRect(0, 0, W, H);
  const title = S.mode === 'complete' ? `LEVEL ${S.level} COMPLETE!`
    : S.mode === 'landed' ? 'SAFE ON THE GROUND' : 'DOWN IN THE DUSK';
  hudText(title, W / 2, H * 0.34, 58, S.mode === 'complete' ? '#ffd76a' : '#fff2d8', 'center', 900);
  hudText(S.msg, W / 2, H * 0.34 + 48, 22, '#eaf2ff', 'center', 700);
  panel(W / 2 - 210, H * 0.34 + 76, 420, 104, 16);
  hudText(`SCORE  ${S.score}`, W / 2, H * 0.34 + 118, 30, '#ffffff', 'center', 800);
  hudText(`RINGS ${Math.min(S.ringAt, S.rings.length)}/${S.rings.length}    BEST ${S.best}`,
    W / 2, H * 0.34 + 154, 19, '#aee6ff', 'center', 700);
  const pulse = 0.75 + 0.25 * Math.sin(S.t * 4);
  ctx.globalAlpha = pulse;
  hudText(S.mode === 'complete' ? '▶  ENTER — NEXT LEVEL, WIND RISING' : '▶  ENTER — FLY AGAIN',
    W / 2, H * 0.34 + 228, 24, '#ffd76a', 'center', 900);
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------- loop
let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  step(dt);
  makeCamera();
  ctx.save();
  if (S.shake > 0) {
    ctx.translate((Math.random() - 0.5) * 18 * S.shake, (Math.random() - 0.5) * 18 * S.shake);
    S.shake = Math.max(0, S.shake - dt * 1.6);
  }
  drawSky();
  drawTerrain();
  drawRunway();
  drawObjects();
  drawRings();
  drawParticles();
  ctx.restore();
  drawPlane();
  drawHUD();
  drawOverlay();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// hooks for headless self-tests (not used in play)
window.__ember = { S, terrainHeight, reset, step, buildRings };
