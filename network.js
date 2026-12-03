(() => {
const INTRO_DELAY_MS = 4350;
const EXPERT_HOVER_RADIUS = 28;
const EXPERT_HOVER_LEAVE_RADIUS = 34;

const EXPERT_TOPICS = [
  'Arms & Procurement Intel',
  'National Security',
  'Cyber Threat Intel',
  'Conflict Intelligence',
  'Battlefield Intelligence',
  'Geopolitical Flashpoints',
];

const COLORS = {
  turquoiseRgb: '80, 191, 183',
  coralRgb: '226, 83, 63',
  pulseRgb: '214, 246, 243',
};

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
  tabHidden: document.hidden,
  contentSkipped: false,
  nextExpertId: 1,
  hoveredExpertId: null,
  pointerX: -9999,
  pointerY: -9999,
  pointerActive: false,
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

function isInsideExclusion(x, y, extraPad = 0) {
  const { cx, cy, rx, ry } = state.exclusion;
  const erx = Math.max(40, rx + extraPad);
  const ery = Math.max(40, ry + extraPad);
  const nx = (x - cx) / erx;
  const ny = (y - cy) / ery;
  return nx * nx + ny * ny <= 1;
}

/**
 * Checks whether segment (x1, y1)-(x2, y2) intersects the center exclusion ellipse.
 * Transforms into unit-circle space around the ellipse center so connections
 * never pass across the centered logo and brand title.
 */
function segmentIntersectsEllipse(x1, y1, x2, y2, cx, cy, rx, ry) {
  const erx = Math.max(40, rx);
  const ery = Math.max(40, ry);
  const ax = (x1 - cx) / erx;
  const ay = (y1 - cy) / ery;
  const bx = (x2 - cx) / erx;
  const by = (y2 - cy) / ery;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  if (lenSq < 1e-6) {
    return ax * ax + ay * ay < 1;
  }

  const t = clamp(-(ax * dx + ay * dy) / lenSq, 0, 1);
  const closestX = ax + t * dx;
  const closestY = ay + t * dy;
  return closestX * closestX + closestY * closestY < 1;
}

function updateExclusionZone() {
  const vw = state.width;
  const vh = state.height;

  if (!heroCard || vw === 0 || vh === 0) {
    state.exclusion = {
      cx: vw * 0.5,
      cy: vh * 0.48,
      rx: Math.min(vw * 0.36, 260),
      ry: Math.min(vh * 0.28, 210),
    };
    return;
  }

  const rect = heroCard.getBoundingClientRect();
  const isCompact = vw < 640;
  const padX = isCompact ? 26 : clamp(vw * 0.055, 52, 88);
  const padY = isCompact ? 28 : clamp(vh * 0.06, 44, 72);

  // Clamp radii on narrow screens so top/bottom regions remain open for nodes
  // while blocking top-to-bottom lines from crossing behind the center card.
  const maxRx = isCompact ? vw * 0.49 : vw * 0.4;
  const maxRy = isCompact ? vh * 0.3 : vh * 0.36;

  state.exclusion = {
    cx: rect.left + rect.width * 0.5,
    cy: rect.top + rect.height * 0.5,
    rx: Math.min(rect.width * 0.5 + padX, maxRx),
    ry: Math.min(rect.height * 0.5 + padY, maxRy),
  };
}

function getTargetExpertCount() {
  if (state.width >= 1024) return 6;
  if (state.width >= 680) return 5;
  return 4;
}

function getTargetSeekerCount() {
  const area = state.width * state.height;
  if (state.width >= 1200) return clamp(Math.round(area / 120000), 8, 12);
  if (state.width >= 700) return clamp(Math.round(area / 95000), 6, 9);
  return clamp(Math.round(area / 55000), 5, 7);
}

function getConnectionBounds() {
  if (state.width >= 640) {
    return {
      minDist: 85,
      maxDist: clamp(Math.min(state.width, state.height) * 0.28, 165, 255),
    };
  }
  return {
    minDist: 58,
    maxDist: clamp(Math.min(state.width, state.height) * 0.42, 125, 180),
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

function pickUniqueExpertTopic() {
  const used = new Set(state.experts.map((expert) => expert.topic));
  const available = EXPERT_TOPICS.filter((topic) => !used.has(topic));
  const pool = available.length > 0 ? available : EXPERT_TOPICS;
  return pool[Math.floor(Math.random() * pool.length)];
}

function createExpertLabelEl(topic) {
  if (!expertLabelsLayer) return null;
  const el = document.createElement('span');
  el.className = 'expert-label';
  el.textContent = topic;
  expertLabelsLayer.appendChild(el);
  return el;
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
  expert.labelEl.classList.toggle('is-below', expert.y < 58);

  const shouldShow =
    state.introComplete &&
    state.hoveredExpertId === expert.id &&
    expert.state !== 'exiting' &&
    expert.opacity > 0.35;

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

function createExpert(_sectorIndex, _totalSectors, startVisible = false) {
  const w = state.width;
  const h = state.height;
  const edgeMargin = w < 640 ? 36 : 56;
  const minExpertSpacing = w < 640 ? 145 : 230;

  const chosen = findValidOuterPoint(edgeMargin, 28, state.experts, minExpertSpacing);
  if (!chosen) return null;

  const angleDrift = randomRange(0, Math.PI * 2);
  const speed = randomRange(2.0, 4.5); // px per second — very calm drift
  const topic = pickUniqueExpertTopic();

  const expert = {
    id: state.nextExpertId++,
    x: chosen.x,
    y: chosen.y,
    vx: Math.cos(angleDrift) * speed,
    vy: Math.sin(angleDrift) * speed,
    radius: w < 640 ? randomRange(3.0, 3.7) : randomRange(3.3, 4.1),
    haloPhase: randomRange(0, Math.PI * 2),
    opacity: startVisible ? 1 : 0,
    state: startVisible ? 'active' : 'entering',
    ripples: [],
    idleTimer: 0,
    relocateAfter: randomRange(26, 38),
    topic,
    hoverLevel: 0,
    labelEl: createExpertLabelEl(topic),
  };

  syncExpertLabel(expert);
  return expert;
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

function createSeeker(initialProgress = null) {
  const edgeMargin = state.width < 640 ? 22 : 30;
  const minSeekerSpacing = state.width < 640 ? 64 : 96;
  const activeSeekers = state.seekers.filter((s) => s.phase !== 'waiting');

  for (let attempt = 0; attempt < 45; attempt += 1) {
    const pt = findValidOuterPoint(edgeMargin, 16, activeSeekers, minSeekerSpacing);
    if (!pt) return null;

    const expert = chooseExpertForSeeker(pt.x, pt.y);
    if (!expert) continue;

    const fadeInDur = randomRange(1.4, 2.0);
    const connectDur = randomRange(1.1, 1.6);
    const holdDur = randomRange(3.0, 5.0);
    const fadeOutDur = randomRange(2.0, 2.8);
    const totalDur = fadeInDur + connectDur + holdDur + fadeOutDur;
    const elapsed = initialProgress !== null ? totalDur * initialProgress : 0;

    return {
      x: pt.x,
      y: pt.y,
      radius: randomRange(1.6, 2.3),
      expertId: expert.id,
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

  const vw = window.innerWidth;
  const vh = window.innerHeight;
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
  const edgeMargin = state.width < 640 ? 36 : 56;
  const minExpertSpacing = state.width < 640 ? 145 : 260;

  for (let i = 0; i < state.experts.length; i += 1) {
    const expert = state.experts[i];
    expert.x = clamp(expert.x, edgeMargin, Math.max(edgeMargin, state.width - edgeMargin));
    expert.y = clamp(expert.y, edgeMargin, Math.max(edgeMargin, state.height - edgeMargin));

    if (isInsideExclusion(expert.x, expert.y, 20)) {
      const others = state.experts.filter((e) => e !== expert);
      const replacement = findValidOuterPoint(edgeMargin, 28, others, minExpertSpacing * 0.8);
      if (replacement) {
        expert.x = replacement.x;
        expert.y = replacement.y;
      }
    }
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

  const { cx, cy, rx, ry } = state.exclusion;
  const { maxDist } = getConnectionBounds();
  for (let i = state.seekers.length - 1; i >= 0; i -= 1) {
    const seeker = state.seekers[i];
    if (seeker.phase !== 'alive') continue;
    const expert = findExpertById(seeker.expertId);
    if (
      seeker.x < 12 ||
      seeker.x > state.width - 12 ||
      seeker.y < 12 ||
      seeker.y > state.height - 12 ||
      isInsideExclusion(seeker.x, seeker.y, 12) ||
      !expert ||
      distance(seeker.x, seeker.y, expert.x, expert.y) > maxDist * 1.18 ||
      segmentIntersectsEllipse(seeker.x, seeker.y, expert.x, expert.y, cx, cy, rx, ry)
    ) {
      state.seekers.splice(i, 1);
    }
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
  const edgeMargin = state.width < 640 ? 36 : 56;
  const { cx, cy, rx, ry } = state.exclusion;
  const { maxDist } = getConnectionBounds();

  // Update rare red expert nodes
  for (let i = 0; i < state.experts.length; i += 1) {
    const expert = state.experts[i];
    expert.haloPhase += dt * 0.95; // gentle breathing (~0.15 Hz)

    if (expert.state === 'entering') {
      expert.opacity = Math.min(1, expert.opacity + dt * 0.55);
      if (expert.opacity >= 1) expert.state = 'active';
    } else if (expert.state === 'exiting') {
      expert.opacity = Math.max(0, expert.opacity - dt * 0.55);
      if (expert.opacity <= 0) {
        if (state.hoveredExpertId === expert.id) {
          state.hoveredExpertId = null;
        }
        removeExpertLabelEl(expert);
        expert.topic = null;
        const fresh = createExpert(i, state.experts.length, false);
        if (fresh) state.experts[i] = fresh;
        continue;
      }
    }

    const isHovered = state.hoveredExpertId === expert.id && expert.state !== 'exiting';
    expert.hoverLevel = isHovered
      ? Math.min(1, expert.hoverLevel + dt * 5.5)
      : Math.max(0, expert.hoverLevel - dt * 5.5);

    // Pause drift gently while hovered so the expert dot stays steady under the pointer
    const driftFactor = 1 - expert.hoverLevel;
    const nextX = expert.x + expert.vx * dt * driftFactor;
    const nextY = expert.y + expert.vy * dt * driftFactor;

    if (nextX < edgeMargin || nextX > state.width - edgeMargin) {
      expert.vx = -expert.vx;
    } else if (nextY < edgeMargin || nextY > state.height - edgeMargin) {
      expert.vy = -expert.vy;
    } else if (isInsideExclusion(nextX, nextY, 26)) {
      const awayX = expert.x - cx;
      const awayY = expert.y - cy;
      const mag = Math.hypot(awayX, awayY) || 1;
      const speed = Math.hypot(expert.vx, expert.vy) || 3;
      expert.vx = (awayX / mag) * speed;
      expert.vy = (awayY / mag) * speed;
    } else {
      expert.x = nextX;
      expert.y = nextY;
    }

    syncExpertLabel(expert);

    // Update connection arrival ripples
    for (let r = expert.ripples.length - 1; r >= 0; r -= 1) {
      expert.ripples[r].progress += dt * 0.68;
      if (expert.ripples[r].progress >= 1) {
        expert.ripples.splice(r, 1);
      }
    }

    // Check if any active seeker points to this expert
    const hasActiveSeeker = state.seekers.some(
      (s) => s.phase === 'alive' && s.expertId === expert.id
    );
    if (hasActiveSeeker) {
      expert.idleTimer = 0;
    } else if (expert.state === 'active') {
      expert.idleTimer += dt;
      if (expert.idleTimer >= expert.relocateAfter) {
        expert.state = 'exiting';
      }
    }
  }

  // Update turquoise seeker dots and their connections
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
    const expert = findExpertById(seeker.expertId);

    // If assigned expert vanished, drifted too far, or line crosses center, gently fade out
    if (
      !expert ||
      distance(seeker.x, seeker.y, expert.x, expert.y) > maxDist * 1.18 ||
      segmentIntersectsEllipse(
        seeker.x,
        seeker.y,
        expert.x,
        expert.y,
        cx,
        cy,
        rx * 0.9,
        ry * 0.9
      )
    ) {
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
      seeker.waitTimer = randomRange(1.2, 3.2);
    }
  }
}

function renderFrame() {
  if (!ctx) return;

  ctx.clearRect(0, 0, state.width, state.height);

  // 1. Draw connecting lines & consultation pulses behind nodes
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

    const effectiveLineAlpha = lineAlpha * expert.opacity;
    if (lineProgress > 0.01 && effectiveLineAlpha > 0.01) {
      const endX = seeker.x + (expert.x - seeker.x) * lineProgress;
      const endY = seeker.y + (expert.y - seeker.y) * lineProgress;

      const grad = ctx.createLinearGradient(seeker.x, seeker.y, expert.x, expert.y);
      grad.addColorStop(0, `rgba(${COLORS.turquoiseRgb}, ${(0.22 * effectiveLineAlpha).toFixed(3)})`);
      grad.addColorStop(0.65, `rgba(${COLORS.turquoiseRgb}, ${(0.13 * effectiveLineAlpha).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${COLORS.coralRgb}, ${(0.28 * effectiveLineAlpha).toFixed(3)})`);

      ctx.beginPath();
      ctx.moveTo(seeker.x, seeker.y);
      ctx.lineTo(endX, endY);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 0.85;
      ctx.stroke();

      // Delicate consultation pulse traveling from turquoise seeker toward red expert
      if (pulseT >= 0 && pulseT <= 1) {
        const px = seeker.x + (expert.x - seeker.x) * pulseT;
        const py = seeker.y + (expert.y - seeker.y) * pulseT;
        const pulseFade = Math.sin(pulseT * Math.PI);

        const pGrad = ctx.createRadialGradient(px, py, 0, px, py, 3.6);
        pGrad.addColorStop(0, `rgba(${COLORS.pulseRgb}, ${(0.4 * pulseFade * effectiveLineAlpha).toFixed(3)})`);
        pGrad.addColorStop(1, `rgba(${COLORS.turquoiseRgb}, 0)`);

        ctx.beginPath();
        ctx.arc(px, py, 3.6, 0, Math.PI * 2);
        ctx.fillStyle = pGrad;
        ctx.fill();
      }
    }

    // 2. Draw turquoise seeker dot
    if (dotAlpha > 0.01) {
      const glowRadius = seeker.radius * 3.2;
      const sGrad = ctx.createRadialGradient(seeker.x, seeker.y, 0, seeker.x, seeker.y, glowRadius);
      sGrad.addColorStop(0, `rgba(${COLORS.turquoiseRgb}, ${(0.18 * dotAlpha).toFixed(3)})`);
      sGrad.addColorStop(1, `rgba(${COLORS.turquoiseRgb}, 0)`);

      ctx.beginPath();
      ctx.arc(seeker.x, seeker.y, glowRadius, 0, Math.PI * 2);
      ctx.fillStyle = sGrad;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(seeker.x, seeker.y, seeker.radius, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${COLORS.turquoiseRgb}, ${(0.72 * dotAlpha).toFixed(3)})`;
      ctx.fill();
    }
  }

  // 3. Draw rare coral-red expert nodes
  for (let i = 0; i < state.experts.length; i += 1) {
    const expert = state.experts[i];
    if (expert.opacity <= 0.01) continue;

    const breath = 0.88 + 0.12 * Math.sin(expert.haloPhase);
    const haloRadius = expert.radius * (3.8 + expert.hoverLevel * 1.4) * breath;

    const eGrad = ctx.createRadialGradient(expert.x, expert.y, 0, expert.x, expert.y, haloRadius);
    eGrad.addColorStop(0, `rgba(${COLORS.coralRgb}, ${((0.2 + expert.hoverLevel * 0.16) * expert.opacity).toFixed(3)})`);
    eGrad.addColorStop(0.45, `rgba(${COLORS.coralRgb}, ${((0.07 + expert.hoverLevel * 0.06) * expert.opacity).toFixed(3)})`);
    eGrad.addColorStop(1, `rgba(${COLORS.coralRgb}, 0)`);

    ctx.beginPath();
    ctx.arc(expert.x, expert.y, haloRadius, 0, Math.PI * 2);
    ctx.fillStyle = eGrad;
    ctx.fill();

    if (expert.hoverLevel > 0.01) {
      const focusRadius = expert.radius + 4 + expert.hoverLevel * 3;
      const focusAlpha = 0.38 * expert.hoverLevel * expert.opacity;
      ctx.beginPath();
      ctx.arc(expert.x, expert.y, focusRadius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${COLORS.coralRgb}, ${focusAlpha.toFixed(3)})`;
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }

    // Connection arrival ripple rings
    for (let r = 0; r < expert.ripples.length; r += 1) {
      const p = expert.ripples[r].progress;
      const ringRadius = expert.radius + p * 14;
      const ringAlpha = (1 - p) * 0.22 * expert.opacity;

      ctx.beginPath();
      ctx.arc(expert.x, expert.y, ringRadius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${COLORS.coralRgb}, ${ringAlpha.toFixed(3)})`;
      ctx.lineWidth = 0.85;
      ctx.stroke();
    }

    // Crisp core + subtle inner highlight
    ctx.beginPath();
    ctx.arc(expert.x, expert.y, expert.radius, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${COLORS.coralRgb}, ${(0.84 * expert.opacity).toFixed(3)})`;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(expert.x, expert.y, expert.radius * 0.38, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 224, 218, ${(0.22 * expert.opacity).toFixed(3)})`;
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

        float ign(vec2 p) {
          return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
        }

        float lightPool(vec2 frag, vec2 center, float radius, float peak) {
          float d = length(frag - center) / radius;
          return exp(-d * d * 2.8) * peak;
        }

        vec3 sampleWorldMap(vec2 frag) {
          if (u_mapReady <= 0.001) return vec3(0.0);

          vec2 uv = frag / u_resolution;
          uv.y = 1.0 - uv.y;

          float screenAspect = u_resolution.x / max(1.0, u_resolution.y);
          float mapAspect = 2.0;
          vec2 centered = uv - 0.5;

          if (screenAspect < mapAspect) {
            centered.x *= screenAspect / mapAspect;
          } else {
            centered.y *= mapAspect / screenAspect;
          }

          centered /= 0.90;
          vec2 mapUv = centered + 0.5;

          if (mapUv.x < 0.0 || mapUv.x > 1.0 || mapUv.y < 0.0 || mapUv.y > 1.0) {
            return vec3(0.0);
          }

          vec3 m = texture2D(u_mapTex, mapUv).rgb;
          float hTL = texture2D(u_mapTex, mapUv + vec2(-1.6 / 2048.0, -1.6 / 1024.0)).g;
          float hBR = texture2D(u_mapTex, mapUv + vec2(1.6 / 2048.0, 1.6 / 1024.0)).g;

          float slope = hTL - hBR;
          float bevelLight = clamp(slope * 2.2, 0.0, 1.0) * (1.0 - m.r * 0.35);
          float innerShadow = m.r * (1.0 - m.b) + clamp(-slope * 2.0, 0.0, 1.0) * m.r;

          return vec3(m.r, bevelLight, clamp(innerShadow, 0.0, 1.0)) * u_mapReady;
        }

        void main() {
          vec3 base = vec3(12.0, 12.0, 12.0) / 255.0;
          float minDim = max(1.0, min(u_resolution.x, u_resolution.y));

          float total = 0.0;
          total += lightPool(
            gl_FragCoord.xy,
            vec2(
              0.30 + 0.20 * sin(u_time * 0.24) + 0.06 * cos(u_time * 0.41),
              0.72 + 0.16 * cos(u_time * 0.19) + 0.05 * sin(u_time * 0.33)
            ) * u_resolution,
            minDim * 0.50,
            0.105 * (0.88 + 0.12 * sin(u_time * 0.27))
          );
          total += lightPool(
            gl_FragCoord.xy,
            vec2(
              0.72 + 0.19 * cos(u_time * 0.21 + 0.9) + 0.05 * sin(u_time * 0.37),
              0.68 + 0.18 * sin(u_time * 0.18 + 0.5)
            ) * u_resolution,
            minDim * 0.42,
            0.090 * (0.88 + 0.12 * cos(u_time * 0.23))
          );
          total += lightPool(
            gl_FragCoord.xy,
            vec2(
              0.28 + 0.18 * cos(u_time * 0.18 + 1.7),
              0.28 + 0.17 * sin(u_time * 0.25 + 0.4) + 0.05 * cos(u_time * 0.39)
            ) * u_resolution,
            minDim * 0.40,
            0.085 * (0.88 + 0.12 * sin(u_time * 0.21 + 1.1))
          );
          total += lightPool(
            gl_FragCoord.xy,
            vec2(
              0.70 + 0.21 * sin(u_time * 0.20 + 2.3),
              0.26 + 0.16 * cos(u_time * 0.24 + 1.2)
            ) * u_resolution,
            minDim * 0.55,
            0.098 * (0.88 + 0.12 * cos(u_time * 0.19 + 0.7))
          );
          total += lightPool(
            gl_FragCoord.xy,
            vec2(
              0.20 + 0.16 * sin(u_time * 0.17 + 1.4),
              0.50 + 0.22 * cos(u_time * 0.15 + 0.6)
            ) * u_resolution,
            minDim * 0.45,
            0.078 * (0.88 + 0.12 * sin(u_time * 0.25 + 2.0))
          );
          total += lightPool(
            gl_FragCoord.xy,
            vec2(
              0.80 + 0.16 * cos(u_time * 0.16 + 2.1),
              0.48 + 0.22 * sin(u_time * 0.14 + 1.0)
            ) * u_resolution,
            minDim * 0.41,
            0.078 * (0.88 + 0.12 * cos(u_time * 0.22 + 1.5))
          );

          float dm = length(gl_FragCoord.xy - u_mouse) / max(1.0, u_mouseRadius);
          total += exp(-dm * dm * 2.4) * u_mouseAlpha * 0.078;

          vec3 mapData = sampleWorldMap(gl_FragCoord.xy);
          float cutoutMask = mapData.x;
          float bevelLight = mapData.y;
          float cutoutShadow = mapData.z;

          float lit = clamp(total * 1.15, 0.0, 0.26);
          float wallLight = lit * (1.0 - cutoutMask * 0.44);
          float rimHighlight = lit * bevelLight * 1.55;
          float recessedShadow = lit * cutoutShadow * 0.85;
          float surface = max(0.0, wallLight + rimHighlight - recessedShadow);

          float dither = (ign(gl_FragCoord.xy) + ign(gl_FragCoord.xy + vec2(17.0, 31.0)) - 1.0) * (1.35 / 255.0);
          vec3 color = base + vec3(surface) + vec3(dither);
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
    const vw = window.innerWidth;
    const vh = window.innerHeight;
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
      gl.uniform1f(uniforms.mouseRadius, 195.0 * dpr);
      if (mapTexture) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, mapTexture);
        gl.uniform1i(uniforms.mapTex, 0);
      }
      gl.uniform1f(uniforms.mapReady, mapReady);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      return;
    }

    if (ctx2d) {
      ctx2d.fillStyle = '#0c0c0c';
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
    if (rafId === null && !state.reducedMotion && !state.tabHidden) {
      lastTs = 0;
      rafId = window.requestAnimationFrame(tickAmbient);
    }
  };

  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType === 'touch') {
        return;
      }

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

  const hidePointer = () => {
    pointer.active = false;
    state.pointerActive = false;
    state.hoveredExpertId = null;
    syncAllExpertLabels();
  };

  document.documentElement.addEventListener('pointerleave', hidePointer);
  window.addEventListener('blur', hidePointer);

  resize();
  drawAmbient();
  if (!state.reducedMotion && !state.tabHidden) {
    start();
  }

  return {
    resize,
    syncMotionState: () => {
      if (state.reducedMotion || state.tabHidden) {
        stop();
        pointer.active = false;
        pointer.alpha = 0;
        if (!state.tabHidden) {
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

function init() {
  if (!canvas || !ctx) return;

  setupMotionPreferences();
  resizeCanvas(false);
  ctx.clearRect(0, 0, state.width, state.height);
  ambientController = setupAmbientLighting();
  setupBackgroundPauseLifecycle();

  const onResize = () => {
    resizeCanvas(state.introComplete);
    if (state.introComplete) {
      renderFrame();
    }
  };

  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(onResize);
    observer.observe(document.documentElement);
    if (heroCard) observer.observe(heroCard);
  } else {
    window.addEventListener('resize', onResize);
  }

  if (state.reducedMotion) {
    state.introComplete = true;
    if (bgContainer) bgContainer.dataset.ready = 'true';
    seedWorld(false);
    renderFrame();
    return;
  }

  state.introTimerId = window.setTimeout(() => {
    state.introTimerId = null;
    state.introComplete = true;
    updateExclusionZone();
    seedWorld(true);
    if (bgContainer) bgContainer.dataset.ready = 'true';
    renderFrame();
    syncAnimationLoop();
  }, INTRO_DELAY_MS);
}

init();
})();
