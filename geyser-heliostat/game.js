const canvas = document.getElementById("game-canvas");
const ctx = canvas.getContext("2d");

const startOverlay = document.getElementById("start-overlay");
const endOverlay = document.getElementById("end-overlay");
const startBtn = document.getElementById("start-btn");
const restartBtn = document.getElementById("restart-btn");

const daylightBar = document.getElementById("daylight-bar");
const daylightText = document.getElementById("daylight-text");
const illumBar = document.getElementById("illumination-bar");
const illumText = document.getElementById("illumination-text");
const batteryABar = document.getElementById("battery-a-bar");
const batteryBBar = document.getElementById("battery-b-bar");
const batteryText = document.getElementById("battery-text");
const scoreText = document.getElementById("score-text");

const endEyebrow = document.getElementById("end-eyebrow");
const endTitle = document.getElementById("end-title");
const endSummary = document.getElementById("end-summary");

const W = canvas.width;
const H = canvas.height;
const DAY_DURATION = 75; // seconds for a full daylight shift

const keys = new Set();
let state = null;
let lastTime = 0;
let rafId = null;

function createInitialState() {
  return {
    running: true,
    elapsed: 0,
    score: 0,
    collectorHealth: 100,
    player: {
      x: 480,
      y: 330,
      vx: 0,
      vy: 0,
      radius: 15,
      baseSpeed: 195,
      dashSpeed: 380,
      batteryA: 100,
      batteryB: 100,
      dashing: false,
      facing: 0
    },
    mirrors: [
      { x: 185, y: 170, angle: 0.5, targetCollector: 0, drift: 0.12 },
      { x: 480, y: 145, angle: 0.9, targetCollector: 1, drift: -0.1 },
      { x: 775, y: 170, angle: 1.3, targetCollector: 2, drift: 0.14 },
      { x: 255, y: 440, angle: -0.4, targetCollector: 0, drift: -0.11 },
      { x: 705, y: 440, angle: -1.0, targetCollector: 2, drift: 0.1 }
    ],
    collectors: [
      { x: 210, y: 295, baseX: 210, baseY: 295, range: 95, speed: 0.7, phase: 0.2, lit: false },
      { x: 480, y: 280, baseX: 480, baseY: 280, range: 130, speed: 0.55, phase: 1.7, lit: false },
      { x: 750, y: 295, baseX: 750, baseY: 295, range: 95, speed: 0.75, phase: 3.1, lit: false }
    ],
    geysers: [
      { x: 340, y: 230, r: 34, cycle: 7.5, timer: 1.0, eruptDuration: 2.3, warnDuration: 1.5 },
      { x: 620, y: 230, r: 34, cycle: 8.2, timer: 4.4, eruptDuration: 2.4, warnDuration: 1.5 },
      { x: 350, y: 395, r: 36, cycle: 9.0, timer: 2.5, eruptDuration: 2.5, warnDuration: 1.6 },
      { x: 610, y: 395, r: 36, cycle: 7.8, timer: 5.8, eruptDuration: 2.2, warnDuration: 1.5 }
    ],
    particles: []
  };
}

function getSunPosition(progress) {
  const angle = Math.PI * (0.12 + progress * 0.76);
  return {
    x: W * 0.5 - Math.cos(angle) * 410,
    y: 90 - Math.sin(angle) * 60
  };
}

function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function isGeyserErupting(g) {
  const t = g.timer % g.cycle;
  return t >= g.cycle - g.eruptDuration;
}

function isGeyserWarning(g) {
  const t = g.timer % g.cycle;
  return t >= g.cycle - g.eruptDuration - g.warnDuration && !isGeyserErupting(g);
}

function calibrateNearestMirror() {
  if (!state || !state.running) return;
  const p = state.player;
  let best = null;
  let bestDist = 78;

  for (const m of state.mirrors) {
    const d = Math.hypot(m.x - p.x, m.y - p.y);
    if (d < bestDist) {
      bestDist = d;
      best = m;
    }
  }

  if (best) {
    const c = state.collectors[best.targetCollector];
    best.angle = Math.atan2(c.y - best.y, c.x - best.x);
    state.score += 15;
    spawnSpark(best.x, best.y, "#ffd166", 10);
  }
}

function spawnSpark(x, y, color, count) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 35 + Math.random() * 85;
    state.particles.push({
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      life: 0.35 + Math.random() * 0.25,
      maxLife: 0.6,
      color
    });
  }
}

function update(dt) {
  if (!state || !state.running) return;

  state.elapsed += dt;
  const progress = Math.min(1, state.elapsed / DAY_DURATION);

  if (progress >= 1) {
    endGame(true);
    return;
  }

  // Update moving collectors
  for (const c of state.collectors) {
    c.x = c.baseX + Math.sin(state.elapsed * c.speed + c.phase) * c.range;
    c.y = c.baseY + Math.cos(state.elapsed * c.speed * 0.7 + c.phase) * 32;
    c.lit = false;
  }

  // Update geysers
  for (const g of state.geysers) {
    g.timer += dt;
    if (isGeyserErupting(g) && Math.random() < 0.35) {
      spawnSpark(g.x + (Math.random() - 0.5) * 20, g.y, "#9be7ff", 2);
    }
  }

  // Player movement & dual-battery dash
  const p = state.player;
  let mx = 0;
  let my = 0;
  if (keys.has("KeyW") || keys.has("ArrowUp")) my -= 1;
  if (keys.has("KeyS") || keys.has("ArrowDown")) my += 1;
  if (keys.has("KeyA") || keys.has("ArrowLeft")) mx -= 1;
  if (keys.has("KeyD") || keys.has("ArrowRight")) mx += 1;

  const moving = mx !== 0 || my !== 0;
  if (moving) {
    const len = Math.hypot(mx, my);
    mx /= len;
    my /= len;
    p.facing = Math.atan2(my, mx);
  }

  const wantsDash = keys.has("ShiftLeft") || keys.has("ShiftRight") || keys.has("Space");
  const hasBattery = p.batteryA > 1 || p.batteryB > 1;
  p.dashing = wantsDash && moving && hasBattery;

  if (p.dashing) {
    const drain = 42 * dt;
    if (p.batteryA > 0) {
      p.batteryA = Math.max(0, p.batteryA - drain);
    } else {
      p.batteryB = Math.max(0, p.batteryB - drain);
    }
  } else {
    const recharge = 18 * dt;
    if (p.batteryB < 100) {
      p.batteryB = Math.min(100, p.batteryB + recharge);
    } else if (p.batteryA < 100) {
      p.batteryA = Math.min(100, p.batteryA + recharge);
    }
  }

  const speed = p.dashing ? p.dashSpeed : p.baseSpeed;
  let nextX = Math.max(24, Math.min(W - 24, p.x + mx * speed * dt));
  let nextY = Math.max(70, Math.min(H - 24, p.y + my * speed * dt));

  // Erupting geysers block the route
  for (const g of state.geysers) {
    if (!isGeyserErupting(g)) continue;
    const dx = nextX - g.x;
    const dy = nextY - g.y;
    const dist = Math.hypot(dx, dy);
    const minDist = g.r + p.radius;
    if (dist < minDist && dist > 0.001) {
      nextX = g.x + (dx / dist) * minDist;
      nextY = g.y + (dy / dist) * minDist;
    }
  }

  p.x = nextX;
  p.y = nextY;

  // Drift mirrors slightly so player must actively track & calibrate
  for (const m of state.mirrors) {
    m.angle = normalizeAngle(m.angle + m.drift * dt * 0.45);
    const c = state.collectors[m.targetCollector];
    const desired = Math.atan2(c.y - m.y, c.x - m.x);
    const diff = Math.abs(normalizeAngle(desired - m.angle));
    if (diff < 0.24) {
      c.lit = true;
    }
  }

  const litCount = state.collectors.filter((c) => c.lit).length;
  const litRatio = litCount / state.collectors.length;
  if (litRatio >= 0.66) {
    state.collectorHealth = Math.min(100, state.collectorHealth + 6 * dt);
    state.score += Math.round(litCount * 12 * dt);
  } else {
    state.collectorHealth = Math.max(0, state.collectorHealth - (1 - litRatio) * 14 * dt);
  }

  if (state.collectorHealth <= 0) {
    endGame(false);
    return;
  }

  // Particles
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const pt = state.particles[i];
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.life -= dt;
    if (pt.life <= 0) state.particles.splice(i, 1);
  }

  updateHud(progress);
}

function updateHud(progress) {
  daylightBar.style.width = `${Math.round(progress * 100)}%`;
  const hour = 6 + Math.floor(progress * 12);
  const min = Math.floor(((progress * 12) % 1) * 60);
  daylightText.textContent = `${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}`;

  const health = Math.round(state.collectorHealth);
  illumBar.style.width = `${health}%`;
  illumText.textContent = `${health}%`;

  batteryABar.style.width = `${Math.round(state.player.batteryA)}%`;
  batteryBBar.style.width = `${Math.round(state.player.batteryB)}%`;
  const totalBat = Math.round((state.player.batteryA + state.player.batteryB) / 2);
  batteryText.textContent = state.player.dashing ? `DASHING ${totalBat}%` : `${totalBat}% READY`;

  scoreText.textContent = `${state.score}`;
}

function draw() {
  ctx.clearRect(0, 0, W, H);

  // Geothermal basin floor
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#152834");
  grad.addColorStop(1, "#0b141a");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle basin grid
  ctx.strokeStyle = "rgba(138, 164, 179, 0.08)";
  ctx.lineWidth = 1;
  for (let x = 40; x < W; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 40; y < H; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  if (!state) return;

  const progress = Math.min(1, state.elapsed / DAY_DURATION);
  const sun = getSunPosition(progress);

  // Sun
  ctx.save();
  ctx.fillStyle = "#ffb703";
  ctx.shadowColor = "#ffb703";
  ctx.shadowBlur = 24;
  ctx.beginPath();
  ctx.arc(sun.x, sun.y, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Geysers
  for (const g of state.geysers) {
    const erupting = isGeyserErupting(g);
    const warning = isGeyserWarning(g);

    ctx.beginPath();
    ctx.arc(g.x, g.y, g.r, 0, Math.PI * 2);
    ctx.fillStyle = erupting
      ? "rgba(56, 189, 248, 0.32)"
      : warning
      ? "rgba(239, 71, 111, 0.24)"
      : "rgba(35, 59, 72, 0.45)";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = erupting ? "#38bdf8" : warning ? "#ef476f" : "#2c4959";
    ctx.stroke();

    if (erupting) {
      ctx.fillStyle = "rgba(186, 230, 253, 0.65)";
      ctx.beginPath();
      ctx.arc(g.x, g.y, g.r * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Sunbeams & Mirrors
  for (const m of state.mirrors) {
    // Incoming sun ray
    ctx.strokeStyle = "rgba(255, 183, 3, 0.22)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sun.x, sun.y);
    ctx.lineTo(m.x, m.y);
    ctx.stroke();

    // Reflected beam
    const c = state.collectors[m.targetCollector];
    const desired = Math.atan2(c.y - m.y, c.x - m.x);
    const aligned = Math.abs(normalizeAngle(desired - m.angle)) < 0.24;
    const beamLen = 260;

    ctx.strokeStyle = aligned ? "rgba(255, 209, 102, 0.85)" : "rgba(255, 209, 102, 0.28)";
    ctx.lineWidth = aligned ? 4 : 2;
    ctx.beginPath();
    ctx.moveTo(m.x, m.y);
    ctx.lineTo(m.x + Math.cos(m.angle) * beamLen, m.y + Math.sin(m.angle) * beamLen);
    ctx.stroke();

    // Mirror mount
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.rotate(m.angle);
    ctx.fillStyle = "#1f3644";
    ctx.strokeStyle = aligned ? "#06d6a0" : "#8aa4b3";
    ctx.lineWidth = 2;
    ctx.fillRect(-14, -7, 28, 14);
    ctx.strokeRect(-14, -7, 28, 14);
    ctx.restore();
  }

  // Moving collectors
  for (const c of state.collectors) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(c.x, c.y, 17, 0, Math.PI * 2);
    ctx.fillStyle = c.lit ? "#06d6a0" : "#334e5e";
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = c.lit ? "#b7f7e4" : "#ef476f";
    ctx.stroke();
    ctx.restore();
  }

  // Player rig
  const p = state.player;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.facing);
  ctx.fillStyle = p.dashing ? "#38bdf8" : "#ffd166";
  ctx.beginPath();
  ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#0b1318";
  ctx.fillRect(4, -4, 10, 8);
  ctx.restore();

  // Particles
  for (const pt of state.particles) {
    ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function loop(ts) {
  const dt = Math.min(0.05, (ts - lastTime) / 1000 || 0);
  lastTime = ts;
  update(dt);
  draw();
  if (state && state.running) {
    rafId = requestAnimationFrame(loop);
  }
}

function startGame() {
  if (rafId) cancelAnimationFrame(rafId);
  state = createInitialState();
  startOverlay.classList.remove("active");
  endOverlay.classList.remove("active");
  lastTime = performance.now();
  rafId = requestAnimationFrame(loop);
}

function endGame(won) {
  state.running = false;
  endEyebrow.textContent = won ? "SHIFT COMPLETE" : "COLLECTORS LOST";
  endTitle.textContent = won ? "DUSK REACHED" : "ARRAY BLACKOUT";
  endSummary.textContent = won
    ? `You kept the geothermal heliostat array illuminated all day! Final Score: ${state.score}`
    : `Collector illumination dropped to 0%. Final Score: ${state.score}`;
  endOverlay.classList.add("active");
}

window.addEventListener("keydown", (e) => {
  keys.add(e.code);
  if (e.code === "KeyE") calibrateNearestMirror();
});

window.addEventListener("keyup", (e) => {
  keys.delete(e.code);
});

canvas.addEventListener("click", () => {
  calibrateNearestMirror();
});

startBtn.addEventListener("click", startGame);
restartBtn.addEventListener("click", startGame);

// Initial render behind start overlay
state = createInitialState();
state.running = false;
draw();
