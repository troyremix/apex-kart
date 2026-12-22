import * as THREE from 'three';

/**
 * High-precision 3D Track Spline & Shortcut spatial engine.
 * Computes smooth closed Catmull-Rom road frames with twist-free banking,
 * elevation, variable width, surface type, boost pads, ramps, and layer-locked
 * closest-point projection (so 3D overpasses never mis-snap between decks!).
 */
export class TrackSpline {
  constructor(trackConfig, sampleCount = 960) {
    this.config = trackConfig;
    this.sampleCount = sampleCount;

    const pts = trackConfig.points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.5);
    this.totalLength = this.curve.getLength();

    // Pre-sample control metadata along normalized t in [0, 1)
    this.ctrlCount = trackConfig.points.length;
    this.samples = [];
    this._buildMainSamples();

    // Build shortcuts
    this.shortcuts = (trackConfig.shortcuts || []).map((sc, idx) => this._buildShortcut(sc, idx));

    // Precompute bounding box for minimap rendering
    this.bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
    for (const s of this.samples) {
      if (s.pos.x < this.bounds.minX) this.bounds.minX = s.pos.x;
      if (s.pos.x > this.bounds.maxX) this.bounds.maxX = s.pos.x;
      if (s.pos.z < this.bounds.minZ) this.bounds.minZ = s.pos.z;
      if (s.pos.z > this.bounds.maxZ) this.bounds.maxZ = s.pos.z;
    }
  }

  _lerpControlAttr(t, colIdx, isBoolean = false) {
    const n = this.ctrlCount;
    const scaled = (((t % 1) + 1) % 1) * n;
    const i0 = Math.floor(scaled) % n;
    const i1 = (i0 + 1) % n;
    const f = scaled - Math.floor(scaled);
    const v0 = this.config.points[i0][colIdx];
    const v1 = this.config.points[i1][colIdx];
    if (isBoolean) return f < 0.5 ? v0 : v1;
    // Smoothstep blend for width/bank
    const s = f * f * (3 - 2 * f);
    return v0 + (v1 - v0) * s;
  }

  _buildMainSamples() {
    const N = this.sampleCount;
    const worldUp = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < N; i++) {
      const t = i / N;
      const pos = this.curve.getPointAt(t);
      const tangent = this.curve.getTangentAt(t).normalize();

      // Twist-free horizontal left vector (cross(worldUp, forward) = +X when forward = +Z)
      const flatLeft = new THREE.Vector3().crossVectors(worldUp, tangent);
      if (flatLeft.lengthSq() < 1e-6) flatLeft.set(1, 0, 0);
      flatLeft.normalize();
      const baseUp = new THREE.Vector3().crossVectors(tangent, flatLeft).normalize();

      const halfWidth = this._lerpControlAttr(t, 3, false);
      const bankDeg = this._lerpControlAttr(t, 4, false);
      const bankRad = THREE.MathUtils.degToRad(bankDeg);
      const surface = this._lerpControlAttr(t, 5, true);
      const hasWalls = this._lerpControlAttr(t, 6, true);

      // Apply roll around tangent preserving right-handed (left, up, forward) basis
      const qBank = new THREE.Quaternion().setFromAxisAngle(tangent, bankRad);
      const left = flatLeft.clone().applyQuaternion(qBank).normalize();
      const right = left.clone().negate();
      const up = baseUp.clone().applyQuaternion(qBank).normalize();

      this.samples.push({
        index: i,
        t,
        dist: t * this.totalLength,
        pos,
        forward: tangent,
        left,
        right,
        up,
        halfWidth,
        bankRad,
        surface,
        hasWalls,
      });
    }

    // Compute signed curvature (>0 = turning left, <0 = turning right) normalized over ~20m window
    const stepWin = Math.max(4, Math.round(N * 0.008));
    for (let i = 0; i < N; i++) {
      const prev = this.samples[(i - stepWin + N) % N];
      const next = this.samples[(i + stepWin) % N];
      const curr = this.samples[i];
      const dF = next.forward.clone().sub(prev.forward);
      curr.curvature = dF.dot(curr.left);
    }
  }

  _buildShortcut(sc, idx) {
    const pts = sc.points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
    const length = curve.getLength();
    const count = 64;
    const samples = [];
    const worldUp = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i <= count; i++) {
      const u = i / count;
      const pos = curve.getPointAt(u);
      const forward = curve.getTangentAt(u).normalize();
      const left = new THREE.Vector3().crossVectors(worldUp, forward).normalize();
      const right = left.clone().negate();
      const up = new THREE.Vector3().crossVectors(forward, left).normalize();
      // Map progress smoothly between startT and endT (handle wrap if needed)
      let span = sc.endT - sc.startT;
      if (span < 0) span += 1;
      const mainT = (sc.startT + span * u) % 1;

      samples.push({
        u,
        t: mainT,
        pos,
        forward,
        left,
        right,
        up,
        halfWidth: sc.width * 0.5,
        bankRad: 0,
        surface: sc.surface || 'offroad',
        hasWalls: !!sc.hasWalls,
      });
    }
    return { ...sc, idx, curve, length, samples };
  }

  getSampleAtT(t) {
    const wrapped = ((t % 1) + 1) % 1;
    const fIdx = wrapped * this.sampleCount;
    const i0 = Math.floor(fIdx) % this.sampleCount;
    const i1 = (i0 + 1) % this.sampleCount;
    const alpha = fIdx - Math.floor(fIdx);
    const a = this.samples[i0];
    const b = this.samples[i1];

    const pos = a.pos.clone().lerp(b.pos, alpha);
    const forward = a.forward.clone().lerp(b.forward, alpha).normalize();
    const up = a.up.clone().lerp(b.up, alpha).normalize();
    const right = new THREE.Vector3().crossVectors(forward, up).normalize();
    const left = right.clone().negate();

    return {
      t: wrapped,
      pos,
      forward,
      up,
      right,
      left,
      halfWidth: THREE.MathUtils.lerp(a.halfWidth, b.halfWidth, alpha),
      bankRad: THREE.MathUtils.lerp(a.bankRad, b.bankRad, alpha),
      surface: alpha < 0.5 ? a.surface : b.surface,
      hasWalls: alpha < 0.5 ? a.hasWalls : b.hasWalls,
      curvature: THREE.MathUtils.lerp(a.curvature, b.curvature, alpha),
    };
  }

  /**
   * Layer-locked closest point projection on main track + active shortcuts.
   * `hintT` restricts initial search window around the kart's last known track progress
   * so elevated overpasses NEVER snap to the deck above/below.
   */
  projectPoint(worldPos, hintT = null) {
    const N = this.sampleCount;
    let bestMain = null;
    let bestScore = Infinity;

    const evalSample = (s) => {
      const dx = worldPos.x - s.pos.x;
      const dy = worldPos.y - s.pos.y;
      const dz = worldPos.z - s.pos.z;
      // Weight vertical separation heavier to prevent snapping across overpass levels!
      const score = dx * dx + dz * dz + dy * dy * 4.5;
      if (score < bestScore) {
        bestScore = score;
        bestMain = s;
      }
    };

    if (hintT !== null && Number.isFinite(hintT)) {
      const centerIdx = Math.floor((((hintT % 1) + 1) % 1) * N);
      const windowRadius = Math.max(48, Math.round(N * 0.08)); // ~8% of track length around current progress
      for (let d = -windowRadius; d <= windowRadius; d++) {
        evalSample(this.samples[(centerIdx + d + N) % N]);
      }
    }

    // Fallback global scan only if way off
    if (!bestMain || bestScore > 4500) {
      for (let i = 0; i < N; i++) evalSample(this.samples[i]);
    }

    // Smoothly interpolate between neighbor samples so roadY and road normal are C1-continuous (zero flicker!)
    const refineMain = (idx) => {
      const sCurr = this.samples[idx];
      const sPrev = this.samples[(idx - 1 + N) % N];
      const sNext = this.samples[(idx + 1) % N];
      const delta = worldPos.clone().sub(sCurr.pos);
      const along = delta.dot(sCurr.forward);

      let a = sCurr;
      let b = sNext;
      let alpha = 0;
      if (along >= 0) {
        const segLen = Math.max(0.001, sNext.pos.distanceTo(sCurr.pos));
        alpha = THREE.MathUtils.clamp(along / segLen, 0, 1);
      } else {
        a = sPrev;
        b = sCurr;
        const segLen = Math.max(0.001, sCurr.pos.distanceTo(sPrev.pos));
        alpha = THREE.MathUtils.clamp(1 + along / segLen, 0, 1);
      }

      const centerPos = a.pos.clone().lerp(b.pos, alpha);
      const forward = a.forward.clone().lerp(b.forward, alpha).normalize();
      const up = a.up.clone().lerp(b.up, alpha).normalize();
      const left = new THREE.Vector3().crossVectors(up, forward).normalize();
      const right = left.clone().negate();

      const rel = worldPos.clone().sub(centerPos);
      const lateral = rel.dot(right);
      const heightAbove = rel.dot(up);
      const surfacePos = centerPos.clone().addScaledVector(right, lateral);

      let dtSeg = b.t - a.t;
      if (dtSeg < -0.5) dtSeg += 1;
      const t = ((a.t + dtSeg * alpha) % 1 + 1) % 1;

      return {
        t,
        surfacePos,
        centerPos,
        forward,
        up,
        right,
        left,
        lateral,
        heightAbove,
        halfWidth: THREE.MathUtils.lerp(a.halfWidth, b.halfWidth, alpha),
        surface: alpha < 0.5 ? a.surface : b.surface,
        hasWalls: alpha < 0.5 ? a.hasWalls : b.hasWalls,
        bankRad: THREE.MathUtils.lerp(a.bankRad, b.bankRad, alpha),
        curvature: THREE.MathUtils.lerp(a.curvature || 0, b.curvature || 0, alpha),
        onShortcut: false,
        shortcutName: null,
      };
    };

    const refineShortcut = (sc, sIdx) => {
      const arr = sc.samples;
      const sCurr = arr[sIdx];
      const delta = worldPos.clone().sub(sCurr.pos);
      const along = delta.dot(sCurr.forward);
      let a = sCurr;
      let b = arr[Math.min(arr.length - 1, sIdx + 1)];
      let alpha = 0;
      if (along >= 0 && sIdx < arr.length - 1) {
        alpha = THREE.MathUtils.clamp(along / Math.max(0.001, b.pos.distanceTo(a.pos)), 0, 1);
      } else if (along < 0 && sIdx > 0) {
        a = arr[sIdx - 1];
        b = sCurr;
        alpha = THREE.MathUtils.clamp(1 + along / Math.max(0.001, b.pos.distanceTo(a.pos)), 0, 1);
      }
      const centerPos = a.pos.clone().lerp(b.pos, alpha);
      const forward = a.forward.clone().lerp(b.forward, alpha).normalize();
      const up = a.up.clone().lerp(b.up, alpha).normalize();
      const left = new THREE.Vector3().crossVectors(up, forward).normalize();
      const right = left.clone().negate();
      const rel = worldPos.clone().sub(centerPos);
      const lateral = rel.dot(right);
      return {
        t: THREE.MathUtils.lerp(a.t, b.t, alpha) % 1,
        surfacePos: centerPos.clone().addScaledVector(right, lateral),
        centerPos,
        forward,
        up,
        right,
        left,
        lateral,
        heightAbove: rel.dot(up),
        halfWidth: a.halfWidth,
        surface: a.surface,
        hasWalls: a.hasWalls,
        bankRad: 0,
        curvature: 0,
        onShortcut: true,
        shortcutName: sc.name,
      };
    };

    let result = refineMain(bestMain.index);

    // Check if kart is closer to / squarely on a shortcut deck
    for (const sc of this.shortcuts) {
      let bestScIdx = -1;
      let bestScDistSq = Infinity;
      for (let k = 0; k < sc.samples.length; k++) {
        const s = sc.samples[k];
        const dx = worldPos.x - s.pos.x;
        const dy = worldPos.y - s.pos.y;
        const dz = worldPos.z - s.pos.z;
        const scScore = dx * dx + dz * dz + dy * dy * 4.5;
        if (scScore < bestScDistSq) {
          bestScDistSq = scScore;
          bestScIdx = k;
        }
      }
      if (bestScIdx >= 0) {
        const scProj = refineShortcut(sc, bestScIdx);
        const insideSc = Math.abs(scProj.lateral) <= scProj.halfWidth + 1.8 && Math.abs(scProj.heightAbove) < 6.5;
        const outsideMain = Math.abs(result.lateral) > result.halfWidth + 0.5;
        if (insideSc && (outsideMain || bestScDistSq < bestScore * 0.85)) {
          result = scProj;
        }
      }
    }

    return result;
  }

  /**
   * Returns active boost pad or ramp under a kart if intersecting.
   */
  checkTrackFeature(t, lateral, onShortcut = false) {
    const wrapDiff = (a, b) => {
      let d = a - b;
      if (d > 0.5) d -= 1;
      if (d < -0.5) d += 1;
      return d;
    };

    for (const bp of this.config.boostPads || []) {
      const dtLen = (bp.length / this.totalLength) * 0.6;
      if (Math.abs(wrapDiff(t, bp.t)) <= dtLen && Math.abs(lateral - bp.lateral) <= bp.width * 0.62) {
        return { kind: 'boost', data: bp };
      }
    }
    for (const rp of this.config.ramps || []) {
      const dtLen = (rp.length / this.totalLength) * 0.55;
      if (Math.abs(wrapDiff(t, rp.t)) <= dtLen && Math.abs(lateral - rp.lateral) <= rp.width * 0.65) {
        return { kind: 'ramp', data: rp };
      }
    }
    if (onShortcut) {
      // Check shortcut center boost strip if surface === 'boost'
      return null;
    }
    return null;
  }
}
