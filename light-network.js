(() => {
const INTRO_DELAY_MS = 3100;
const EXPERT_HOVER_RADIUS = 28;
const EXPERT_HOVER_LEAVE_RADIUS = 34;
const EXPERT_TOUCH_RADIUS = 38;
const MAP_SCALE = 1.04;

const EXPERT_ANCHORS = [
  { topic: 'National Security', lon: -95.0, lat: 40.0, mobileLon: -74.0, mobileLat: 41.0 },
  { topic: 'Geopolitical Flashpoints', lon: 35.0, lat: -3.0, mobileLon: 78.0, mobileLat: 21.0 },
  { topic: 'Battlefield Intelligence', lon: 30.0, lat: 50.0, mobileLon: 65.0, mobileLat: 62.0 },
  { topic: 'Conflict Intelligence', lon: 36.0, lat: 32.0, mobileLon: 60.0, mobileLat: 32.0 },
  { topic: 'Cyber Threat Intel', lon: 116.0, lat: 36.0, mobileLon: 95.0, mobileLat: 38.0 },
  { topic: 'Arms & Procurement Intel', lon: 51.0, lat: 25.0, mobileLon: -92.0, mobileLat: 33.0 },
];

const DARK_COLORS = {
  turquoiseRgb: '80, 191, 183',
  coralRgb: '226, 83, 63',
  pulseRgb: '214, 246, 243',
};

const LIGHT_COLORS = {
  turquoiseRgb: '32, 184, 174',
  coralRgb: '229, 76, 56',
  pulseRgb: '48, 206, 196',
};

const COLORS = { ...DARK_COLORS };

const bgAmbient = document.querySelector('.bg-ambient');
const bgContainer = document.getElementById('bg-network');
const canvas = document.getElementById('network-canvas');
const ctx = canvas ? canvas.getContext('2d') : null;
const ambientCanvas = document.getElementById('ambient-canvas');
const heroCard = document.getElementById('hero-card');
const expertLabelsLayer = document.getElementById('expert-labels');

const state = {
  width: 0,
  height: 0,
  dpr: 1,
  exclusion: { cx: 0, cy: 0, rx: 220, ry: 180 },
  experts: [],
  seekers: [],
  rafId: null,
  lastTimestamp: 0,
  introComplete: false,
  introTimerId: null,
  reducedMotion: false,
  isLightMode: false,
  globe: {
    rotLon: -0.45,
    targetRotLon: -0.45,
    rotLat: 0.32,
    velLon: 0,
    velLat: 0,
    dragging: false,
    dragMoved: false,
    lastX: 0,
    lastY: 0,
    lastMoveTime: 0,
    pointerId: null,
  },
  tabHidden: document.hidden,
  contentSkipped: false,
  nextExpertId: 1,
  hoveredExpertId: null,
  touchTimerId: null,
  lastTouchTime: 0,
  pointerX: -9999,
  pointerY: -9999,
  pointerActive: false,
  mapMaskData: null,
  mapMaskW: 0,
  mapMaskH: 0,
};

function randomRange(min, max) {
  return min + Math.random() * (max - min);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutQuad(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function distance(x1, y1, x2, y2) {
  return Math.hypot(x2 - x1, y2 - y1);
}

function getGlobeLayout(vw, vh) {
  if (vw <= 860) {
    return {
      cx: vw * 0.5,
      cy: vh * 0.46,
      r: Math.min(vw * 0.42, vh * 0.3),
    };
  }
  const sideMargin = clamp(vw * 0.072, 44, 120);
  const r = Math.min(vw * 0.225, vh * 0.36);
  return {
    cx: vw - sideMargin - r,
    cy: vh * 0.5,
    r,
  };
}

function lonLatToVec3(lonDeg, latDeg) {
  const lon = (lonDeg * Math.PI) / 180;
  const lat = (clamp(latDeg, -85, 85) * Math.PI) / 180;
  const cosLat = Math.cos(lat);
  return {
    x: cosLat * Math.sin(lon),
    y: Math.sin(lat),
    z: cosLat * Math.cos(lon),
  };
}

function projectVec3ToScreen(v, globe, lift = 1) {
  const { rotLon, rotLat } = state.globe;
  const cosLon = Math.cos(rotLon);
  const sinLon = Math.sin(rotLon);
  const cosLat = Math.cos(rotLat);
  const sinLat = Math.sin(rotLat);

  const x1 = v.x * cosLon - v.z * sinLon;
  const z1 = v.x * sinLon + v.z * cosLon;
  const y2 = v.y * cosLat - z1 * sinLat;
  const z2 = v.y * sinLat + z1 * cosLat;

  const r = globe.r * lift;
  return {
    x: globe.cx + x1 * r,
    y: globe.cy - y2 * r,
    z: z2,
    vis: clamp((z2 - 0.02) / 0.22, 0, 1),
  };
}

function projectGlobeToScreen(lonDeg, latDeg) {
  const vw = state.width || window.innerWidth;
  const vh = state.height || window.innerHeight;
  const globe = getGlobeLayout(vw, vh);
  return projectVec3ToScreen(lonLatToVec3(lonDeg, latDeg), globe, 1);
}

function lonLatToMapUV(lonDeg, latDeg) {
  const A0 = 0.8707;
  const A1 = -0.131979;
  const A2 = -0.013791;
  const A3 = 0.003971;
  const A4 = -0.001529;
  const B0 = 1.007226;
  const B1 = 0.015085;
  const B2 = -0.044475;
  const B3 = 0.028874;
  const B4 = -0.005916;

  const lam = (lonDeg * Math.PI) / 180;
  const phi = (clamp(latDeg, -58.0, 83.0) * Math.PI) / 180;
  const phi2 = phi * phi;
  const phi4 = phi2 * phi2;

  const px = lam * (A0 + phi2 * (A1 + phi2 * (A2 + phi4 * (A3 + phi2 * A4))));
  const py = phi * (B0 + phi2 * (B1 + phi4 * (B2 + phi2 * (B3 + phi2 * B4))));

  return {
    u: (px - -2.74) / (2.74 - -2.74),
    v: (1.36 - py) / (1.36 - -1.04),
  };
}

function isLandLonLat(lonDeg, latDeg) {
  if (!state.mapMaskData || !state.mapMaskW || !state.mapMaskH) return true;
  const { u, v } = lonLatToMapUV(lonDeg, latDeg);
  if (u < 0 || u > 1 || v < 0 || v > 1) return false;
  const px = clamp(Math.floor(u * state.mapMaskW), 0, state.mapMaskW - 1);
  const py = clamp(Math.floor(v * state.mapMaskH), 0, state.mapMaskH - 1);
  const idx = (py * state.mapMaskW + px) * 4;
  return state.mapMaskData[idx] >= 110;
}

function isInsideExclusion(x, y, extraPad = 0) {
  const vw = state.width || window.innerWidth;
  if (vw <= 860) {
    return false;
  }
  return x <= vw * 0.35 + extraPad;
}

function segmentIntersectsEllipse() {
  return false;
}

function updateExclusionZone() {
  const vw = state.width;
  const vh = state.height;
  const globe = getGlobeLayout(vw, vh);
  state.exclusion = {
    cx: globe.cx,
    cy: globe.cy,
    rx: globe.r,
    ry: globe.r,
  };
}

function projectMapToScreen(lon, lat) {
  return projectGlobeToScreen(lon, lat);
}

function getTargetExpertCount() {
  return EXPERT_ANCHORS.length;
}

function getTargetSeekerCount() {
  const area = state.width * state.height;
  if (state.width >= 1200) return clamp(Math.round(area / 120000), 8, 12);
  if (state.width >= 700) return clamp(Math.round(area / 95000), 6, 9);
  return clamp(Math.round(area / 45000), 7, 9);
}

function getConnectionBounds() {
  if (state.width > 860) {
    return {
      minDist: 56,
      maxDist: clamp(Math.min(state.width * 0.5, state.height) * 0.44, 170, 290),
    };
  }
  return {
    minDist: 42,
    maxDist: clamp(Math.min(state.width, state.height * 0.45) * 0.58, 140, 220),
  };
}

function findValidOuterPoint(edgeMargin, exclusionPad, existingPoints = [], minSpacing = 45) {
  const w = state.width;
  const h = state.height;
  if (w < edgeMargin * 2 + 20 || h < edgeMargin * 2 + 20) return null;

  let bestFallback = null;
  let bestDist = -1;

  for (let attempt = 0; attempt < 90; attempt += 1) {
    const x = randomRange(edgeMargin, w - edgeMargin);
    const y = randomRange(edgeMargin, h - edgeMargin);

    if (isInsideExclusion(x, y, exclusionPad)) continue;

    let nearest = Infinity;
    for (let i = 0; i < existingPoints.length; i += 1) {
      const d = distance(x, y, existingPoints[i].x, existingPoints[i].y);
      if (d < nearest) nearest = d;
    }

    if (nearest >= minSpacing) {
      return { x, y };
    }

    if (nearest > bestDist) {
      bestDist = nearest;
      bestFallback = { x, y };
    }
  }

  return bestFallback;
}

function createExpertLabelEl(topic) {
  if (!expertLabelsLayer) return null;
  const el = document.createElement('span');
  el.className = 'expert-label';
  el.textContent = topic;
  expertLabelsLayer.appendChild(el);
  return el;
}

function getAnchorCoords(anchor) {
  return {
    lon: anchor.lon,
    lat: anchor.lat,
  };
}

function createExpert(index, _totalSectors, startVisible = false) {
  const anchor = EXPERT_ANCHORS[index % EXPERT_ANCHORS.length];
  const coords = getAnchorCoords(anchor);
  const vec3 = lonLatToVec3(coords.lon, coords.lat);
  const pos = projectMapToScreen(coords.lon, coords.lat);
  const w = state.width;

  const expert = {
    id: state.nextExpertId++,
    anchorIndex: index % EXPERT_ANCHORS.length,
    x: pos.x,
    y: pos.y,
    vis: pos.vis,
    vec3,
    lon: coords.lon,
    lat: coords.lat,
    radius: w < 640 ? randomRange(2.3, 2.8) : randomRange(3.3, 4.1),
    haloPhase: randomRange(0, Math.PI * 2),
    opacity: startVisible ? 1 : 0,
    state: startVisible ? 'active' : 'entering',
    ripples: [],
    topic: anchor.topic,
    hoverLevel: 0,
    labelEl: createExpertLabelEl(anchor.topic),
  };

  syncExpertLabel(expert);
  return expert;
}

function removeExpertLabelEl(expert) {
  if (expert && expert.labelEl && expert.labelEl.parentNode) {
    expert.labelEl.parentNode.removeChild(expert.labelEl);
    expert.labelEl = null;
  }
}

function syncExpertLabel(expert) {
  if (!expert || !expert.labelEl) return;
  const labelX = clamp(expert.x, 105, Math.max(105, state.width - 105));
  expert.labelEl.style.left = `${labelX.toFixed(1)}px`;
  expert.labelEl.style.top = `${expert.y.toFixed(1)}px`;
  const placeBelow =
    expert.y < 58 ||
    (expert.y > state.exclusion.cy && expert.y < state.height - 64);
  expert.labelEl.classList.toggle('is-below', placeBelow);

  const shouldShow =
    state.introComplete &&
    state.hoveredExpertId === expert.id &&
    expert.state !== 'exiting' &&
    expert.opacity > 0.35 &&
    expert.vis > 0.25;

  expert.labelEl.classList.toggle('is-visible', shouldShow);
}

function syncAllExpertLabels() {
  for (let i = 0; i < state.experts.length; i += 1) {
    syncExpertLabel(state.experts[i]);
  }
}

function updateHoveredExpert(targetEl = null) {
  if (!state.introComplete || !state.pointerActive || state.tabHidden) {
    state.hoveredExpertId = null;
    syncAllExpertLabels();
    return;
  }

  if (targetEl && typeof targetEl.closest === 'function' && targetEl.closest('a, button')) {
    state.hoveredExpertId = null;
    syncAllExpertLabels();
    return;
  }

  let bestId = null;
  let bestDist = Infinity;

  for (let i = 0; i < state.experts.length; i += 1) {
    const expert = state.experts[i];
    if (expert.state === 'exiting' || expert.opacity <= 0.35) continue;

    const threshold =
      expert.id === state.hoveredExpertId ? EXPERT_HOVER_LEAVE_RADIUS : EXPERT_HOVER_RADIUS;
    const d = distance(state.pointerX, state.pointerY, expert.x, expert.y);
    if (d <= threshold && d < bestDist) {
      bestDist = d;
      bestId = expert.id;
    }
  }

  state.hoveredExpertId = bestId;
  syncAllExpertLabels();
}

function chooseExpertForSeeker(sx, sy) {
  const { cx, cy, rx, ry } = state.exclusion;
  const { minDist, maxDist } = getConnectionBounds();

  const candidates = [];

  for (let i = 0; i < state.experts.length; i += 1) {
    const expert = state.experts[i];
    if (expert.state === 'exiting') continue;

    const d = distance(sx, sy, expert.x, expert.y);
    if (d < minDist || d > maxDist) continue;

    if (segmentIntersectsEllipse(sx, sy, expert.x, expert.y, cx, cy, rx, ry)) {
      continue;
    }

    candidates.push({ expert, d });
  }

  if (candidates.length === 0) return null;

  return candidates[Math.floor(Math.random() * candidates.length)].expert;
}

function pickBalancedExpertForSpawn() {
  const visible = state.experts.filter(
    (e) => e.state !== 'exiting' && e.vis > 0.18
  );
  const pool = visible.length > 0 ? visible : state.experts;
  if (pool.length === 0) return null;

  // Count active seekers per expert so all red dots receive a fair, balanced share
  const counts = new Map();
  for (let i = 0; i < pool.length; i += 1) {
    counts.set(pool[i].id, 0);
  }
  for (let i = 0; i < state.seekers.length; i += 1) {
    const s = state.seekers[i];
    if (s.phase === 'alive' && counts.has(s.expertId)) {
      counts.set(s.expertId, counts.get(s.expertId) + 1);
    }
  }

  let minCount = Infinity;
  for (const c of counts.values()) {
    if (c < minCount) minCount = c;
  }
  const leastServed = pool.filter((e) => counts.get(e.id) === minCount);
  return leastServed[Math.floor(Math.random() * leastServed.length)];
}

function createSeeker(initialProgress = null) {
  const vw = state.width || window.innerWidth;
  const vh = state.height || window.innerHeight;
  const globe = getGlobeLayout(vw, vh);
  const activeSeekers = state.seekers.filter((s) => s.phase !== 'waiting');

  const targetExpert = pickBalancedExpertForSpawn();
  if (!targetExpert) return null;

  for (let attempt = 0; attempt < 95; attempt += 1) {
    const relaxed = attempt >= 60;
    const dLon = randomRange(relaxed ? 10 : 14, relaxed ? 54 : 44) * (Math.random() < 0.5 ? -1 : 1);
    const dLat = randomRange(relaxed ? 6 : 8, relaxed ? 36 : 28) * (Math.random() < 0.5 ? -1 : 1);
    let lon = targetExpert.lon + dLon;
    if (lon > 180) lon -= 360;
    if (lon < -180) lon += 360;
    const lat = clamp(targetExpert.lat + dLat, -55, 75);

    if (!isLandLonLat(lon, lat)) continue;

    const vec3 = lonLatToVec3(lon, lat);
    const pos = projectVec3ToScreen(vec3, globe, 1);
    if (pos.vis <= 0.15) continue;

    const minSpacing = vw < 640 ? 28 : 42;
    const tooClose = activeSeekers.some(
      (s) => distance(pos.x, pos.y, s.x, s.y) < (relaxed ? minSpacing * 0.55 : minSpacing)
    );
    if (tooClose) continue;

    const fadeInDur = randomRange(1.4, 2.0);
    const connectDur = randomRange(1.1, 1.6);
    const holdDur = randomRange(3.0, 5.0);
    const fadeOutDur = randomRange(2.0, 2.8);
    const totalDur = fadeInDur + connectDur + holdDur + fadeOutDur;
    const elapsed = initialProgress !== null ? totalDur * initialProgress : 0;

    return {
      lon,
      lat,
      vec3,
      x: pos.x,
      y: pos.y,
      vis: pos.vis,
      radius: randomRange(1.7, 2.4),
      expertId: targetExpert.id,
      fadeInDur,
      connectDur,
      holdDur,
      fadeOutDur,
      totalDur,
      elapsed,
      waitTimer: 0,
      phase: 'alive',
      rippleTriggered: elapsed > fadeInDur + connectDur,
    };
  }

  return null;
}

function seedWorld(gentleEntry = false) {
  for (let i = 0; i < state.experts.length; i += 1) {
    removeExpertLabelEl(state.experts[i]);
  }
  state.experts = [];
  state.seekers = [];
  state.hoveredExpertId = null;

  const expertTarget = getTargetExpertCount();
  for (let i = 0; i < expertTarget; i += 1) {
    const expert = createExpert(i, expertTarget, !gentleEntry);
    if (expert) state.experts.push(expert);
  }

  const seekerTarget = getTargetSeekerCount();
  for (let i = 0; i < seekerTarget; i += 1) {
    if (gentleEntry) {
      state.seekers.push({
        phase: 'waiting',
        waitTimer: randomRange(0.45, 2.35),
      });
      continue;
    }

    if (Math.random() < 0.3) {
      state.seekers.push({
        phase: 'waiting',
        waitTimer: randomRange(0.5, 2.4),
      });
      continue;
    }

    // Stagger initial lifecycles so the composition looks calm and organic.
    const progress = randomRange(0.08, 0.85);
    const seeker = createSeeker(progress);
    if (seeker) {
      state.seekers.push(seeker);
    } else {
      state.seekers.push({
        phase: 'waiting',
        waitTimer: randomRange(0.5, 2.4),
      });
    }
  }
}

function resizeCanvas(allowSeed = state.introComplete) {
  if (!canvas || !ctx) return;

  const vw = canvas.clientWidth || document.documentElement.clientWidth || window.innerWidth;
  const vh = canvas.clientHeight || window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  state.width = vw;
  state.height = vh;
  state.dpr = dpr;

  canvas.width = Math.round(vw * dpr);
  canvas.height = Math.round(vh * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  if (ambientController) {
    ambientController.resize();
  }

  updateExclusionZone();

  if (!allowSeed) return;

  if (state.experts.length === 0) {
    seedWorld(false);
  } else {
    reconcileEntitiesAfterResize();
  }
}

function reconcileEntitiesAfterResize() {
  const globe = getGlobeLayout(state.width, state.height);
  for (let i = 0; i < state.experts.length; i += 1) {
    const expert = state.experts[i];
    const anchor = EXPERT_ANCHORS[expert.anchorIndex ?? (i % EXPERT_ANCHORS.length)];
    const coords = getAnchorCoords(anchor);
    expert.lon = coords.lon;
    expert.lat = coords.lat;
    expert.vec3 = lonLatToVec3(coords.lon, coords.lat);
    const pos = projectVec3ToScreen(expert.vec3, globe, 1);
    expert.x = pos.x;
    expert.y = pos.y;
    expert.vis = pos.vis;
  }

  const targetExperts = getTargetExpertCount();
  while (state.experts.length < targetExperts) {
    const expert = createExpert(state.experts.length, targetExperts, true);
    if (!expert) break;
    state.experts.push(expert);
  }
  if (state.experts.length > targetExperts) {
    for (let i = targetExperts; i < state.experts.length; i += 1) {
      removeExpertLabelEl(state.experts[i]);
    }
    state.experts.length = targetExperts;
  }

  syncAllExpertLabels();

  for (let i = state.seekers.length - 1; i >= 0; i -= 1) {
    const seeker = state.seekers[i];
    if (seeker.phase !== 'alive') continue;
    const expert = findExpertById(seeker.expertId);
    if (!expert) {
      state.seekers.splice(i, 1);
      continue;
    }
    const pos = projectVec3ToScreen(seeker.vec3, globe, 1);
    seeker.x = pos.x;
    seeker.y = pos.y;
    seeker.vis = pos.vis;
  }

  const targetSeekers = getTargetSeekerCount();
  while (state.seekers.length < targetSeekers) {
    const seeker = createSeeker(randomRange(0.08, 0.78));
    if (!seeker) break;
    state.seekers.push(seeker);
  }
  if (state.seekers.length > targetSeekers) {
    state.seekers.length = targetSeekers;
  }
}

function findExpertById(id) {
  for (let i = 0; i < state.experts.length; i += 1) {
    if (state.experts[i].id === id) return state.experts[i];
  }
  return null;
}

function updateSimulation(dt) {
  const globe = getGlobeLayout(state.width, state.height);

  if (state.globe.dragging) {
    const smoothK = 1 - Math.exp(-26 * dt);
    state.globe.rotLon += (state.globe.targetRotLon - state.globe.rotLon) * smoothK;
  } else {
    state.globe.targetRotLon += (0.065 + state.globe.velLon) * dt;
    state.globe.rotLon = state.globe.targetRotLon;
    const decay = Math.exp(-3.4 * dt);
    state.globe.velLon *= decay;
  }

  // Project and update coral-red expert nodes on the 3D globe
  for (let i = 0; i < state.experts.length; i += 1) {
    const expert = state.experts[i];
    expert.haloPhase += dt * 0.95; // gentle breathing (~0.15 Hz)

    const pos = projectVec3ToScreen(expert.vec3, globe, 1);
    expert.x = pos.x;
    expert.y = pos.y;
    expert.vis = pos.vis;

    if (expert.state === 'entering') {
      expert.opacity = Math.min(1, expert.opacity + dt * 0.55);
      if (expert.opacity >= 1) expert.state = 'active';
    }

    const isHovered = state.hoveredExpertId === expert.id && expert.vis > 0.25;
    expert.hoverLevel = isHovered
      ? Math.min(1, expert.hoverLevel + dt * 5.5)
      : Math.max(0, expert.hoverLevel - dt * 5.5);

    syncExpertLabel(expert);

    // Update connection arrival ripples
    for (let r = expert.ripples.length - 1; r >= 0; r -= 1) {
      expert.ripples[r].progress += dt * 0.68;
      if (expert.ripples[r].progress >= 1) {
        expert.ripples.splice(r, 1);
      }
    }
  }

  // Project and update turquoise seeker dots and their 3D arcs
  for (let i = 0; i < state.seekers.length; i += 1) {
    const seeker = state.seekers[i];

    if (seeker.phase === 'waiting') {
      seeker.waitTimer -= dt;
      if (seeker.waitTimer <= 0) {
        const replacement = createSeeker(0);
        if (replacement) {
          state.seekers[i] = replacement;
        } else {
          seeker.waitTimer = 1.0;
        }
      }
      continue;
    }

    seeker.elapsed += dt;
    const pos = projectVec3ToScreen(seeker.vec3, globe, 1);
    seeker.x = pos.x;
    seeker.y = pos.y;
    seeker.vis = pos.vis;

    const expert = findExpertById(seeker.expertId);
    if (!expert || (expert.vis <= 0.02 && seeker.vis <= 0.02)) {
      const fadeOutStart = seeker.totalDur - seeker.fadeOutDur;
      if (seeker.elapsed < fadeOutStart) {
        seeker.elapsed = fadeOutStart;
      }
    }

    const connectStart = seeker.fadeInDur;
    const connectEnd = connectStart + seeker.connectDur;

    if (!seeker.rippleTriggered && seeker.elapsed >= connectEnd && expert) {
      seeker.rippleTriggered = true;
      if (expert.ripples.length < 3) {
        expert.ripples.push({ progress: 0 });
      }
    }

    if (seeker.elapsed >= seeker.totalDur) {
      seeker.phase = 'waiting';
      seeker.waitTimer = randomRange(1.0, 2.6);
    }
  }
}

function interpolateGlobeArc(vA, vB, t, globe) {
  const lx = vA.x + (vB.x - vA.x) * t;
  const ly = vA.y + (vB.y - vA.y) * t;
  const lz = vA.z + (vB.z - vA.z) * t;
  const len = Math.hypot(lx, ly, lz) || 1;
  const lift = 1 + 0.055 * Math.sin(t * Math.PI);
  return projectVec3ToScreen({ x: lx / len, y: ly / len, z: lz / len }, globe, lift);
}

function renderFrame() {
  if (!ctx) return;

  ctx.clearRect(0, 0, state.width, state.height);
  const globe = getGlobeLayout(state.width, state.height);
  const lightBoost = state.isLightMode ? 1.35 : 1.0;

  // 1. Draw curved 3D arcs & consultation pulses behind nodes
  for (let i = 0; i < state.seekers.length; i += 1) {
    const seeker = state.seekers[i];
    if (seeker.phase !== 'alive') continue;

    const expert = findExpertById(seeker.expertId);
    if (!expert || expert.opacity <= 0.01) continue;

    const t = seeker.elapsed;
    const { fadeInDur, connectDur, holdDur, fadeOutDur } = seeker;
    const connectStart = fadeInDur;
    const holdStart = connectStart + connectDur;
    const fadeOutStart = holdStart + holdDur;

    let dotAlpha = 1;
    let lineProgress = 0;
    let lineAlpha = 0;
    let pulseT = -1;

    if (t < connectStart) {
      dotAlpha = easeOutCubic(clamp(t / fadeInDur, 0, 1));
    } else if (t < holdStart) {
      lineProgress = easeInOutQuad(clamp((t - connectStart) / connectDur, 0, 1));
      lineAlpha = 0.85 * Math.min(1, lineProgress * 1.4);
    } else if (t < fadeOutStart) {
      lineProgress = 1;
      lineAlpha = 1;
      const holdRatio = clamp((t - holdStart) / holdDur, 0, 1);
      if (holdRatio >= 0.08 && holdRatio <= 0.88) {
        pulseT = easeInOutQuad((holdRatio - 0.08) / 0.8);
      }
    } else {
      const outRatio = clamp((t - fadeOutStart) / fadeOutDur, 0, 1);
      const remain = 1 - easeInOutQuad(outRatio);
      dotAlpha = remain;
      lineProgress = 1;
      lineAlpha = remain;
    }

    const horizonAlpha = Math.min(expert.vis, seeker.vis);
    const effectiveLineAlpha = lineAlpha * expert.opacity * horizonAlpha;
    if (lineProgress > 0.01 && effectiveLineAlpha > 0.01) {
      const steps = 12;
      const endPt = interpolateGlobeArc(expert.vec3, seeker.vec3, lineProgress, globe);
      const grad = ctx.createLinearGradient(expert.x, expert.y, endPt.x, endPt.y);
      grad.addColorStop(0, `rgba(${COLORS.coralRgb}, ${(0.32 * lightBoost * effectiveLineAlpha).toFixed(3)})`);
      grad.addColorStop(0.4, `rgba(${COLORS.turquoiseRgb}, ${(0.16 * lightBoost * effectiveLineAlpha).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${COLORS.turquoiseRgb}, ${(0.26 * lightBoost * effectiveLineAlpha).toFixed(3)})`);

      ctx.beginPath();
      const startPt = interpolateGlobeArc(expert.vec3, seeker.vec3, 0, globe);
      ctx.moveTo(startPt.x, startPt.y);
      for (let s = 1; s <= steps; s += 1) {
        const arcPt = interpolateGlobeArc(expert.vec3, seeker.vec3, (s / steps) * lineProgress, globe);
        ctx.lineTo(arcPt.x, arcPt.y);
      }
      ctx.strokeStyle = grad;
      ctx.lineWidth = 0.95;
      ctx.stroke();

      // Delicate consultation pulse traveling along the 3D arc
      if (pulseT >= 0 && pulseT <= 1) {
        const pulsePt = interpolateGlobeArc(expert.vec3, seeker.vec3, pulseT, globe);
        const pulseFade = Math.sin(pulseT * Math.PI) * pulsePt.vis;

        const pGrad = ctx.createRadialGradient(pulsePt.x, pulsePt.y, 0, pulsePt.x, pulsePt.y, 3.8);
        pGrad.addColorStop(0, `rgba(${COLORS.pulseRgb}, ${(0.45 * lightBoost * pulseFade * effectiveLineAlpha).toFixed(3)})`);
        pGrad.addColorStop(1, `rgba(${COLORS.turquoiseRgb}, 0)`);

        ctx.beginPath();
        ctx.arc(pulsePt.x, pulsePt.y, 3.8, 0, Math.PI * 2);
        ctx.fillStyle = pGrad;
        ctx.fill();
      }
    }

    // 2. Draw turquoise seeker dot
    const seekerAlpha = dotAlpha * seeker.vis;
    if (seekerAlpha > 0.01) {
      const glowRadius = seeker.radius * 3.2;
      const sGrad = ctx.createRadialGradient(seeker.x, seeker.y, 0, seeker.x, seeker.y, glowRadius);
      sGrad.addColorStop(0, `rgba(${COLORS.turquoiseRgb}, ${(0.22 * lightBoost * seekerAlpha).toFixed(3)})`);
      sGrad.addColorStop(1, `rgba(${COLORS.turquoiseRgb}, 0)`);

      ctx.beginPath();
      ctx.arc(seeker.x, seeker.y, glowRadius, 0, Math.PI * 2);
      ctx.fillStyle = sGrad;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(seeker.x, seeker.y, seeker.radius, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${COLORS.turquoiseRgb}, ${((state.isLightMode ? 0.95 : 0.82) * seekerAlpha).toFixed(3)})`;
      ctx.fill();
    }
  }

  // 3. Draw coral-red expert nodes
  for (let i = 0; i < state.experts.length; i += 1) {
    const expert = state.experts[i];
    const exOpacity = expert.opacity * expert.vis;
    if (exOpacity <= 0.01) continue;

    const breath = 0.88 + 0.12 * Math.sin(expert.haloPhase);
    const haloRadius = expert.radius * (3.8 + expert.hoverLevel * 1.4) * breath;

    const eGrad = ctx.createRadialGradient(expert.x, expert.y, 0, expert.x, expert.y, haloRadius);
    eGrad.addColorStop(0, `rgba(${COLORS.coralRgb}, ${((0.22 + expert.hoverLevel * 0.16) * lightBoost * exOpacity).toFixed(3)})`);
    eGrad.addColorStop(0.45, `rgba(${COLORS.coralRgb}, ${((0.08 + expert.hoverLevel * 0.06) * lightBoost * exOpacity).toFixed(3)})`);
    eGrad.addColorStop(1, `rgba(${COLORS.coralRgb}, 0)`);

    ctx.beginPath();
    ctx.arc(expert.x, expert.y, haloRadius, 0, Math.PI * 2);
    ctx.fillStyle = eGrad;
    ctx.fill();

    if (expert.hoverLevel > 0.01) {
      const focusRadius = expert.radius + 4 + expert.hoverLevel * 3;
      const focusAlpha = 0.42 * expert.hoverLevel * exOpacity;
      ctx.beginPath();
      ctx.arc(expert.x, expert.y, focusRadius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${COLORS.coralRgb}, ${focusAlpha.toFixed(3)})`;
      ctx.lineWidth = 0.95;
      ctx.stroke();
    }

    // Connection arrival ripple rings
    for (let r = 0; r < expert.ripples.length; r += 1) {
      const p = expert.ripples[r].progress;
      const ringRadius = expert.radius + p * 14;
      const ringAlpha = (1 - p) * 0.26 * exOpacity;

      ctx.beginPath();
      ctx.arc(expert.x, expert.y, ringRadius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${COLORS.coralRgb}, ${ringAlpha.toFixed(3)})`;
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }

    // Crisp core + subtle inner highlight
    ctx.beginPath();
    ctx.arc(expert.x, expert.y, expert.radius, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${COLORS.coralRgb}, ${((state.isLightMode ? 0.96 : 0.88) * exOpacity).toFixed(3)})`;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(expert.x, expert.y, expert.radius * 0.38, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 232, 226, ${((state.isLightMode ? 0.42 : 0.24) * exOpacity).toFixed(3)})`;
    ctx.fill();
  }
}

function shouldRunAnimation() {
  return (
    state.introComplete &&
    !state.reducedMotion &&
    !state.tabHidden &&
    !state.contentSkipped
  );
}

function tick(timestamp) {
  if (!shouldRunAnimation()) {
    state.rafId = null;
    return;
  }

  if (state.lastTimestamp === 0) {
    state.lastTimestamp = timestamp;
  }

  const rawDt = (timestamp - state.lastTimestamp) / 1000;
  state.lastTimestamp = timestamp;
  const dt = Math.min(rawDt, 0.08);

  updateSimulation(dt);
  if (ambientController && typeof ambientController.draw === 'function') {
    ambientController.draw();
  }
  renderFrame();

  state.rafId = window.requestAnimationFrame(tick);
}

function startAnimation() {
  if (state.rafId !== null || !shouldRunAnimation()) return;
  state.lastTimestamp = 0;
  state.rafId = window.requestAnimationFrame(tick);
}

function stopAnimation() {
  if (state.rafId !== null) {
    window.cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }
}

let ambientController = null;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createShaderProgram(gl, vertSrc, fragSrc) {
  const vert = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const frag = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  if (!vert || !frag) return null;

  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  gl.deleteShader(vert);
  gl.deleteShader(frag);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

function setupAmbientLighting() {
  const pointer = {
    initialized: false,
    active: false,
    targetX: 0,
    targetY: 0,
    curX: 0,
    curY: 0,
    alpha: 0,
  };

  let rafId = null;
  let lastTs = 0;
  let elapsed = 0;

  let gl = null;
  let program = null;
  let uniforms = null;
  let ctx2d = null;

  if (ambientCanvas) {
    gl = ambientCanvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
    });

    if (gl) {
      const vertSrc = `
        attribute vec2 a_pos;
        void main() {
          gl_Position = vec4(a_pos, 0.0, 1.0);
        }
      `;

      const fragSrc = `
        precision highp float;

        uniform vec2 u_resolution;
        uniform float u_dpr;
        uniform float u_time;
        uniform vec2 u_mouse;
        uniform float u_mouseAlpha;
        uniform float u_mouseRadius;
        uniform sampler2D u_mapTex;
        uniform float u_mapReady;
        uniform vec3 u_globeGeom;
        uniform vec2 u_globeRot;
        uniform float u_lightMode;

        float ign(vec2 p) {
          return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
        }

        float lightPool(vec2 frag, vec2 center, float radius, float peak) {
          float d = length(frag - center) / radius;
          return exp(-d * d * 2.8) * peak;
        }

        vec2 lonLatToMapUv(float lam, float phi) {
          float cPhi = clamp(phi, -1.012, 1.448);
          float phi2 = cPhi * cPhi;
          float phi4 = phi2 * phi2;
          float px = lam * (0.8707 + phi2 * (-0.131979 + phi2 * (-0.013791 + phi4 * (0.003971 + phi2 * -0.001529))));
          float py = cPhi * (1.007226 + phi2 * (0.015085 + phi4 * (-0.044475 + phi2 * (0.028874 + phi2 * -0.005916))));
          return vec2((px + 2.74) / 5.48, (1.36 - py) / 2.40);
        }

        vec4 sampleGlobe(vec2 frag) {
          vec2 p = (frag - u_globeGeom.xy) / max(1.0, u_globeGeom.z);
          float len = length(p);
          float sphereMask = 1.0 - smoothstep(0.992, 1.004, len);
          float outerRim = exp(-max(0.0, len - 1.0) * 7.0) * (1.0 - sphereMask * 0.5);
          if (len > 1.004) {
            return vec4(0.0, 0.0, outerRim, 0.0);
          }

          float nz = sqrt(max(0.0, 1.0 - dot(p, p)));
          vec3 N = vec3(p.x, p.y, nz);

          float cLat = cos(u_globeRot.y);
          float sLat = sin(u_globeRot.y);
          float y1 = N.y * cLat + N.z * sLat;
          float z1 = -N.y * sLat + N.z * cLat;

          float cLon = cos(u_globeRot.x);
          float sLon = sin(u_globeRot.x);
          float x0 = N.x * cLon + z1 * sLon;
          float z0 = -N.x * sLon + z1 * cLon;

          float lam = atan(x0, z0);
          float phi = asin(clamp(y1, -1.0, 1.0));
          vec2 mapUv = lonLatToMapUv(lam, phi);

          float mapMask = 0.0;
          float bevelLight = 0.0;
          if (u_mapReady > 0.001 && mapUv.x >= 0.0 && mapUv.x <= 1.0 && mapUv.y >= 0.0 && mapUv.y <= 1.0) {
            vec3 m = texture2D(u_mapTex, mapUv).rgb;
            float hTL = texture2D(u_mapTex, mapUv + vec2(-1.6 / 2048.0, -1.6 / 1024.0)).g;
            float hBR = texture2D(u_mapTex, mapUv + vec2(1.6 / 2048.0, 1.6 / 1024.0)).g;
            float slope = hTL - hBR;
            mapMask = m.r * u_mapReady;
            bevelLight = clamp(slope * 2.2, 0.0, 1.0) * (1.0 - m.r * 0.35) * u_mapReady;
          }

          float diff = clamp(dot(N, normalize(vec3(-0.45, 0.52, 0.72))), 0.0, 1.0);
          float rim = pow(1.0 - nz, 2.8);
          return vec4(mapMask * sphereMask, bevelLight * sphereMask, diff * sphereMask, rim * sphereMask + outerRim);
        }

        void main() {
          vec3 base = vec3(12.0, 12.0, 12.0) / 255.0;
          float minDim = max(1.0, mix(min(u_resolution.x, u_resolution.y), max(u_resolution.x, u_resolution.y), 0.35));

          float total = 0.0;
          total += lightPool(
            gl_FragCoord.xy,
            vec2(
              0.30 + 0.22 * sin(u_time * 0.36) + 0.06 * cos(u_time * 0.58),
              0.72 + 0.17 * cos(u_time * 0.29) + 0.05 * sin(u_time * 0.48)
            ) * u_resolution,
            minDim * 0.36,
            0.115 * (0.88 + 0.12 * sin(u_time * 0.38))
          );
          total += lightPool(
            gl_FragCoord.xy,
            vec2(
              0.72 + 0.20 * cos(u_time * 0.32 + 0.9) + 0.05 * sin(u_time * 0.52),
              0.68 + 0.19 * sin(u_time * 0.27 + 0.5)
            ) * u_resolution,
            minDim * 0.31,
            0.100 * (0.88 + 0.12 * cos(u_time * 0.34))
          );
          total += lightPool(
            gl_FragCoord.xy,
            vec2(
              0.28 + 0.20 * cos(u_time * 0.28 + 1.7),
              0.28 + 0.18 * sin(u_time * 0.36 + 0.4) + 0.05 * cos(u_time * 0.55)
            ) * u_resolution,
            minDim * 0.30,
            0.095 * (0.88 + 0.12 * sin(u_time * 0.31 + 1.1))
          );
          total += lightPool(
            gl_FragCoord.xy,
            vec2(
              0.70 + 0.22 * sin(u_time * 0.30 + 2.3),
              0.26 + 0.17 * cos(u_time * 0.35 + 1.2)
            ) * u_resolution,
            minDim * 0.39,
            0.110 * (0.88 + 0.12 * cos(u_time * 0.28 + 0.7))
          );
          total += lightPool(
            gl_FragCoord.xy,
            vec2(
              0.20 + 0.18 * sin(u_time * 0.26 + 1.4),
              0.50 + 0.22 * cos(u_time * 0.23 + 0.6)
            ) * u_resolution,
            minDim * 0.33,
            0.088 * (0.88 + 0.12 * sin(u_time * 0.35 + 2.0))
          );
          total += lightPool(
            gl_FragCoord.xy,
            vec2(
              0.80 + 0.18 * cos(u_time * 0.25 + 2.1),
              0.48 + 0.22 * sin(u_time * 0.22 + 1.0)
            ) * u_resolution,
            minDim * 0.30,
            0.088 * (0.88 + 0.12 * cos(u_time * 0.32 + 1.5))
          );

          float dm = length(gl_FragCoord.xy - u_mouse) / max(1.0, u_mouseRadius);
          total += exp(-dm * dm * 2.4) * u_mouseAlpha * 0.09;

          vec4 globe = sampleGlobe(gl_FragCoord.xy);
          float mapMask = globe.x;
          float bevelLight = globe.y;
          float diff = globe.z;
          float rim = globe.w;
          vec2 gp = (gl_FragCoord.xy - u_globeGeom.xy) / max(1.0, u_globeGeom.z);
          float gpLen = length(gp);
          float inSphere = 1.0 - smoothstep(0.992, 1.004, gpLen);
          float outerAura = exp(-max(0.0, gpLen - 1.0) * 3.6) * (1.0 - inSphere * 0.85);

          float lit = clamp(total, 0.0, 0.28);
          float shade = 0.28 + 0.72 * diff;
          float darkGlobe = inSphere * (0.014 + 0.022 * diff) + rim * 0.055 + outerAura * 0.085;
          float darkContinents = mapMask * (0.022 + lit * 0.20) * shade + bevelLight * mapMask * (0.018 + lit * 0.26);
          vec3 darkColor = base + vec3(darkGlobe + darkContinents);

          vec3 lightBase = vec3(239.0, 241.0, 243.0) / 255.0;
          vec2 shadowDelta = (gl_FragCoord.xy - (u_globeGeom.xy + vec2(0.035, -0.045) * u_globeGeom.z)) / max(1.0, u_globeGeom.z);
          float outerShadow = exp(-max(0.0, length(shadowDelta) - 0.96) * 3.4) * (1.0 - inSphere);
          float lightGlobeShade = inSphere * (0.024 * (1.0 - diff)) + rim * 0.02 + outerShadow * 0.075;
          float lightContinents = mapMask * (0.048 + lit * 0.10) * (0.55 + 0.45 * (1.0 - diff)) + bevelLight * mapMask * 0.02;
          vec3 lightColor = lightBase - vec3(lightGlobeShade + lightContinents) + vec3(inSphere * diff * 0.025);

          float dither = (ign(gl_FragCoord.xy) + ign(gl_FragCoord.xy + vec2(17.0, 31.0)) - 1.0) * (1.35 / 255.0);
          vec3 color = mix(darkColor, lightColor, u_lightMode) + vec3(dither);
          gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
        }
      `;

      program = createShaderProgram(gl, vertSrc, fragSrc);
      if (program) {
        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
          gl.STATIC_DRAW
        );
        const posLoc = gl.getAttribLocation(program, 'a_pos');
        gl.enableVertexAttribArray(posLoc);
        gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

        uniforms = {
          resolution: gl.getUniformLocation(program, 'u_resolution'),
          dpr: gl.getUniformLocation(program, 'u_dpr'),
          time: gl.getUniformLocation(program, 'u_time'),
          mouse: gl.getUniformLocation(program, 'u_mouse'),
          mouseAlpha: gl.getUniformLocation(program, 'u_mouseAlpha'),
          mouseRadius: gl.getUniformLocation(program, 'u_mouseRadius'),
          mapTex: gl.getUniformLocation(program, 'u_mapTex'),
          mapReady: gl.getUniformLocation(program, 'u_mapReady'),
          globeGeom: gl.getUniformLocation(program, 'u_globeGeom'),
          globeRot: gl.getUniformLocation(program, 'u_globeRot'),
          lightMode: gl.getUniformLocation(program, 'u_lightMode'),
        };
      } else {
        gl = null;
      }
    }

    if (!gl) {
      ctx2d = ambientCanvas.getContext('2d');
    }
  }

  let mapTexture = null;
  let mapReady = 0;

  if (gl && program && uniforms) {
    mapTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, mapTexture);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGB,
      1,
      1,
      0,
      gl.RGB,
      gl.UNSIGNED_BYTE,
      new Uint8Array([0, 0, 0])
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const mapImg = new Image();
    mapImg.onload = () => {
      try {
        const maskCanvas = document.createElement('canvas');
        maskCanvas.width = 256;
        maskCanvas.height = 128;
        const maskCtx = maskCanvas.getContext('2d');
        if (maskCtx) {
          maskCtx.drawImage(mapImg, 0, 0, 256, 128);
          state.mapMaskData = maskCtx.getImageData(0, 0, 256, 128).data;
          state.mapMaskW = 256;
          state.mapMaskH = 128;
        }
      } catch {
        state.mapMaskData = null;
      }
      if (!gl || !mapTexture) return;
      try {
        gl.bindTexture(gl.TEXTURE_2D, mapTexture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, mapImg);
        mapReady = 1;
        drawAmbient();
      } catch {
        mapReady = 0;
      }
    };
    mapImg.src = 'assets/world-map.webp';
  }

  const resize = () => {
    if (!ambientCanvas) return;
    const vw = ambientCanvas.clientWidth || document.documentElement.clientWidth || window.innerWidth;
    const vh = ambientCanvas.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    ambientCanvas.width = Math.round(vw * dpr);
    ambientCanvas.height = Math.round(vh * dpr);

    if (gl) {
      gl.viewport(0, 0, ambientCanvas.width, ambientCanvas.height);
    } else if (ctx2d) {
      ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  };

  const drawAmbient = () => {
    if (!ambientCanvas) return;
    const vw = state.width || window.innerWidth;
    const vh = state.height || window.innerHeight;
    const dpr = state.dpr || Math.min(window.devicePixelRatio || 1, 2);

    if (gl && program && uniforms) {
      gl.useProgram(program);
      gl.uniform2f(uniforms.resolution, ambientCanvas.width, ambientCanvas.height);
      gl.uniform1f(uniforms.dpr, dpr);
      gl.uniform1f(uniforms.time, elapsed);
      gl.uniform2f(uniforms.mouse, pointer.curX * dpr, (vh - pointer.curY) * dpr);
      gl.uniform1f(uniforms.mouseAlpha, pointer.alpha);
      gl.uniform1f(uniforms.mouseRadius, 155.0 * dpr);
      if (mapTexture) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, mapTexture);
        gl.uniform1i(uniforms.mapTex, 0);
      }
      gl.uniform1f(uniforms.mapReady, mapReady);
      gl.uniform1f(uniforms.lightMode, state.isLightMode ? 1.0 : 0.0);
      const globe = getGlobeLayout(vw, vh);
      gl.uniform3f(
        uniforms.globeGeom,
        globe.cx * dpr,
        (vh - globe.cy) * dpr,
        globe.r * dpr
      );
      gl.uniform2f(uniforms.globeRot, state.globe.rotLon, state.globe.rotLat);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      return;
    }

    if (ctx2d) {
      ctx2d.fillStyle = state.isLightMode ? '#eff1f3' : '#0c0c0c';
      ctx2d.fillRect(0, 0, vw, vh);

      const minDim = Math.min(vw, vh);
      const drawPool = (cx, cy, radius, peak) => {
        if (peak <= 0.0005) return;
        const grad = ctx2d.createRadialGradient(cx, cy, 0, cx, cy, radius);
        grad.addColorStop(0, `rgba(255, 255, 255, ${peak.toFixed(4)})`);
        grad.addColorStop(0.5, `rgba(255, 255, 255, ${(peak * 0.25).toFixed(4)})`);
        grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx2d.fillStyle = grad;
        ctx2d.beginPath();
        ctx2d.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx2d.fill();
      };

      drawPool(
        vw * (0.30 + 0.20 * Math.sin(elapsed * 0.24)),
        vh * (0.28 - 0.16 * Math.cos(elapsed * 0.19)),
        minDim * 0.50,
        0.105
      );
      drawPool(
        vw * (0.70 + 0.21 * Math.sin(elapsed * 0.20 + 2.3)),
        vh * (0.74 - 0.16 * Math.cos(elapsed * 0.24 + 1.2)),
        minDim * 0.55,
        0.098
      );
      if (pointer.alpha > 0.005) {
        drawPool(pointer.curX, pointer.curY, 195, 0.078 * pointer.alpha);
      }
    }
  };

  const stop = () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastTs = 0;
  };

  const tickAmbient = (ts) => {
    if (state.reducedMotion || state.tabHidden) {
      rafId = null;
      lastTs = 0;
      return;
    }

    if (lastTs === 0) {
      lastTs = ts;
    }
    const dt = clamp((ts - lastTs) / 1000, 0.001, 0.05);
    lastTs = ts;
    elapsed += dt;

    const kPos = 1 - Math.exp(-16 * dt);
    pointer.curX += (pointer.targetX - pointer.curX) * kPos;
    pointer.curY += (pointer.targetY - pointer.curY) * kPos;

    const targetAlpha = pointer.active ? 1 : 0;
    const kAlpha = 1 - Math.exp(-7 * dt);
    pointer.alpha += (targetAlpha - pointer.alpha) * kAlpha;
    if (!pointer.active && pointer.alpha < 0.002) {
      pointer.alpha = 0;
    }

    drawAmbient();
    rafId = window.requestAnimationFrame(tickAmbient);
  };

  const start = () => {
    if (rafId === null && state.introComplete && !state.reducedMotion && !state.tabHidden) {
      lastTs = 0;
      rafId = window.requestAnimationFrame(tickAmbient);
    }
  };

  const isOverGlobe = (x, y) => {
    if (!state.introComplete || isInsideExclusion(x, y, 0)) return false;
    const globe = getGlobeLayout(state.width || window.innerWidth, state.height || window.innerHeight);
    return distance(x, y, globe.cx, globe.cy) <= globe.r * 1.06;
  };

  window.addEventListener(
    'pointermove',
    (event) => {
      if (state.globe.dragging && event.pointerId === state.globe.pointerId) {
        const now = performance.now();
        const dx = event.clientX - state.globe.lastX;
        const dy = event.clientY - state.globe.lastY;
        if (Math.hypot(dx, dy) > 2) state.globe.dragMoved = true;
        const globe = getGlobeLayout(state.width || window.innerWidth, state.height || window.innerHeight);
        const sens = 1.65 / Math.max(120, globe.r);
        const dLon = -dx * sens;
        const moveDt = Math.max(0.008, (now - (state.globe.lastMoveTime || now)) / 1000);
        const instantVel = clamp(dLon / moveDt, -2.5, 2.5);
        state.globe.targetRotLon += dLon;
        state.globe.velLon = state.globe.velLon * 0.55 + instantVel * 0.45;
        state.globe.velLat = 0;
        state.globe.lastX = event.clientX;
        state.globe.lastY = event.clientY;
        state.globe.lastMoveTime = now;
        return;
      }

      if (
        event.pointerType === 'touch' ||
        state.touchTimerId !== null ||
        performance.now() - state.lastTouchTime < 800
      ) {
        return;
      }

      document.body.classList.toggle('is-globe-hover', isOverGlobe(event.clientX, event.clientY));

      state.pointerX = event.clientX;
      state.pointerY = event.clientY;
      state.pointerActive = true;
      updateHoveredExpert(event.target);

      if (state.reducedMotion || state.tabHidden) {
        return;
      }

      pointer.targetX = event.clientX;
      pointer.targetY = event.clientY;

      if (!pointer.initialized) {
        pointer.initialized = true;
        pointer.curX = pointer.targetX;
        pointer.curY = pointer.targetY;
      }

      pointer.active = true;
      start();
    },
    { passive: true }
  );

  const clearTouchTimer = () => {
    if (state.touchTimerId !== null) {
      window.clearTimeout(state.touchTimerId);
      state.touchTimerId = null;
    }
  };

  window.addEventListener(
    'pointerdown',
    (event) => {
      if (!state.introComplete || state.tabHidden) return;
      if (
        event.target &&
        typeof event.target.closest === 'function' &&
        event.target.closest('a, button')
      ) {
        return;
      }

      if (isOverGlobe(event.clientX, event.clientY)) {
        state.globe.dragging = true;
        state.globe.dragMoved = false;
        state.globe.lastX = event.clientX;
        state.globe.lastY = event.clientY;
        state.globe.lastMoveTime = performance.now();
        state.globe.pointerId = event.pointerId;
        state.globe.velLon = 0;
        state.globe.velLat = 0;
        document.body.classList.add('is-globe-dragging');
      }

      if (event.pointerType !== 'touch') {
        return;
      }
      state.lastTouchTime = performance.now();

      clearTouchTimer();

      let bestId = null;
      let bestDist = Infinity;
      for (let i = 0; i < state.experts.length; i += 1) {
        const expert = state.experts[i];
        if (expert.state === 'exiting' || expert.opacity <= 0.35 || expert.vis <= 0.25) continue;
        const d = distance(event.clientX, event.clientY, expert.x, expert.y);
        if (d <= EXPERT_TOUCH_RADIUS && d < bestDist) {
          bestDist = d;
          bestId = expert.id;
        }
      }

      state.hoveredExpertId = bestId;
      syncAllExpertLabels();
    },
    { passive: true }
  );

  const scheduleTouchHide = (event) => {
    if (state.globe.dragging && (!event || event.pointerId === state.globe.pointerId)) {
      state.globe.dragging = false;
      state.globe.pointerId = null;
      document.body.classList.remove('is-globe-dragging');
    }
    if (!event || event.pointerType !== 'touch') {
      return;
    }
    state.lastTouchTime = performance.now();
    if (state.hoveredExpertId === null) {
      return;
    }
    clearTouchTimer();
    state.touchTimerId = window.setTimeout(() => {
      state.touchTimerId = null;
      state.hoveredExpertId = null;
      syncAllExpertLabels();
    }, 1500);
  };

  window.addEventListener('pointerup', scheduleTouchHide, { passive: true });
  window.addEventListener('pointercancel', scheduleTouchHide, { passive: true });

  const hidePointer = (event) => {
    if (
      event &&
      event.type === 'pointerleave' &&
      (event.pointerType === 'touch' ||
        state.touchTimerId !== null ||
        performance.now() - state.lastTouchTime < 800)
    ) {
      return;
    }
    clearTouchTimer();
    pointer.active = false;
    state.pointerActive = false;
    state.hoveredExpertId = null;
    syncAllExpertLabels();
  };

  document.documentElement.addEventListener('pointerleave', hidePointer);
  window.addEventListener('blur', hidePointer);

  resize();
  drawAmbient();
  if (state.introComplete && !state.reducedMotion && !state.tabHidden) {
    start();
  }

  return {
    resize,
    syncMotionState: () => {
      if (!state.introComplete || state.reducedMotion || state.tabHidden) {
        stop();
        pointer.active = false;
        pointer.alpha = 0;
        if (state.introComplete && !state.tabHidden) {
          drawAmbient();
        }
      } else {
        start();
      }
      if (state.tabHidden) {
        state.pointerActive = false;
        state.hoveredExpertId = null;
        syncAllExpertLabels();
      }
    },
  };
}

function syncAnimationLoop() {
  if (ambientController) {
    ambientController.syncMotionState();
  }
  if (shouldRunAnimation()) {
    startAnimation();
  } else {
    stopAnimation();
    if (state.introComplete) {
      renderFrame();
    }
  }
}

function setupMotionPreferences() {
  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  state.reducedMotion = reducedMotionQuery.matches;

  reducedMotionQuery.addEventListener('change', (event) => {
    state.reducedMotion = event.matches;
    if (event.matches && !state.introComplete) {
      if (state.introTimerId !== null) {
        window.clearTimeout(state.introTimerId);
        state.introTimerId = null;
      }
      state.introComplete = true;
      if (bgAmbient) bgAmbient.dataset.ready = 'true';
      if (bgContainer) bgContainer.dataset.ready = 'true';
      if (state.experts.length === 0) {
        seedWorld(false);
      }
    }
    syncAnimationLoop();
  });
}

function setupBackgroundPauseLifecycle() {
  document.addEventListener('visibilitychange', () => {
    state.tabHidden = document.hidden;
    syncAnimationLoop();
  });

  if (!bgContainer) return;

  const supportsContentVisibility = 'contentVisibility' in document.documentElement.style;
  if (supportsContentVisibility) {
    // Attach directly to the element with content-visibility: auto (event may not bubble).
    bgContainer.addEventListener('contentvisibilityautostatechange', (event) => {
      state.contentSkipped = Boolean(event.skipped);
      syncAnimationLoop();
    });
  } else if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          state.contentSkipped = !entry.isIntersecting;
          syncAnimationLoop();
        });
      },
      { rootMargin: '200px' }
    );
    observer.observe(bgContainer);
  }
}

function alignIntroLogoToCenter() {
  const lockup = document.getElementById('brand-name');
  const logoWrap = document.querySelector('.brand-logo-wrap');
  if (!lockup) return;
  const prevLockupAnim = lockup.style.animation;
  const prevLogoAnim = logoWrap ? logoWrap.style.animation : '';
  lockup.style.animation = 'none';
  if (logoWrap) logoWrap.style.animation = 'none';

  const rect = lockup.getBoundingClientRect();
  const dx = window.innerWidth * 0.5 - (rect.left + rect.width * 0.5);
  const dy = window.innerHeight * 0.5 - (rect.top + rect.height * 0.5);
  document.documentElement.style.setProperty('--lockup-dx', `${dx.toFixed(1)}px`);
  document.documentElement.style.setProperty('--lockup-dy', `${dy.toFixed(1)}px`);

  if (logoWrap) {
    const logoRect = logoWrap.getBoundingClientRect();
    const wOffset = (rect.width - logoRect.width) * 0.5;
    document.documentElement.style.setProperty('--w-center-offset', `${wOffset.toFixed(1)}px`);
    logoWrap.style.animation = prevLogoAnim;
  }
  lockup.style.animation = prevLockupAnim;
}

function setupThemeToggle() {
  const toggleBtn = document.getElementById('theme-toggle');
  const labelEl = toggleBtn ? toggleBtn.querySelector('.theme-toggle-label') : null;
  let userOverrode = false;

  const applyTheme = (isLight) => {
    state.isLightMode = isLight;
    Object.assign(COLORS, isLight ? LIGHT_COLORS : DARK_COLORS);
    if (isLight) {
      document.documentElement.setAttribute('data-theme', 'light');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', isLight ? '#eff1f3' : '#0c0c0c');
    }
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-pressed', isLight ? 'true' : 'false');
      toggleBtn.setAttribute('aria-label', isLight ? 'Switch to dark mode' : 'Switch to light mode');
    }
    if (labelEl) labelEl.textContent = isLight ? 'Dark' : 'Light';
    if (ambientController && typeof ambientController.draw === 'function') {
      ambientController.draw();
    }
    if (state.introComplete) {
      renderFrame();
    }
  };

  const colorQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
  const initialIsLight =
    document.documentElement.getAttribute('data-theme') === 'light' ||
    Boolean(colorQuery && colorQuery.matches);
  applyTheme(initialIsLight);

  if (colorQuery) {
    const onSchemeChange = (event) => {
      if (!userOverrode) {
        applyTheme(event.matches);
      }
    };
    if (typeof colorQuery.addEventListener === 'function') {
      colorQuery.addEventListener('change', onSchemeChange);
    } else if (typeof colorQuery.addListener === 'function') {
      colorQuery.addListener(onSchemeChange);
    }
  }

  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      userOverrode = true;
      applyTheme(!state.isLightMode);
    });
  }
}

function updateMobileScrollReveal() {
  const vw = state.width || window.innerWidth;
  const vh = state.height || window.innerHeight;
  if (vw > 860) {
    document.body.classList.add('is-globe-shown');
    document.body.classList.remove('is-scrolled');
    return;
  }
  const y = window.scrollY;
  document.body.classList.toggle('is-scrolled', y > 36);
  if (y > vh * 0.16) {
    document.body.classList.add('is-globe-shown');
  } else if (y < vh * 0.08) {
    document.body.classList.remove('is-globe-shown');
  }
}

function setupMobileScrollCue() {
  const cueBtn = document.getElementById('mobile-scroll-cue');
  if (!cueBtn) return;
  cueBtn.addEventListener('click', () => {
    cueBtn.classList.add('is-tapped');
    window.setTimeout(() => cueBtn.classList.remove('is-tapped'), 380);
    const vh = state.height || window.innerHeight;
    window.scrollTo({
      top: Math.round(vh * 0.65),
      behavior: state.reducedMotion ? 'auto' : 'smooth',
    });
  });
}

function init() {
  if (!canvas || !ctx) return;

  alignIntroLogoToCenter();
  setupThemeToggle();
  setupMobileScrollCue();
  updateMobileScrollReveal();
  window.addEventListener('scroll', updateMobileScrollReveal, { passive: true });
  setupMotionPreferences();
  resizeCanvas(false);
  ctx.clearRect(0, 0, state.width, state.height);
  ambientController = setupAmbientLighting();
  setupBackgroundPauseLifecycle();

  const onResize = () => {
    resizeCanvas(state.introComplete);
    updateMobileScrollReveal();
    if (state.introComplete) {
      renderFrame();
    }
  };

  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(onResize);
    observer.observe(document.documentElement);
    if (canvas) observer.observe(canvas);
    if (heroCard) observer.observe(heroCard);
  } else {
    window.addEventListener('resize', onResize);
  }

  if (state.reducedMotion) {
    state.introComplete = true;
    if (bgAmbient) bgAmbient.dataset.ready = 'true';
    if (bgContainer) bgContainer.dataset.ready = 'true';
    seedWorld(false);
    renderFrame();
    return;
  }

  state.introTimerId = window.setTimeout(() => {
    state.introTimerId = null;
    state.introComplete = true;
    state.globe.rotLon = -0.45;
    state.globe.targetRotLon = -0.45;
    state.globe.velLon = 0.22;
    updateExclusionZone();
    seedWorld(true);
    if (bgAmbient) bgAmbient.dataset.ready = 'true';
    if (bgContainer) bgContainer.dataset.ready = 'true';
    renderFrame();
    syncAnimationLoop();
  }, INTRO_DELAY_MS);
}

init();
})();
