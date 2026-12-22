import * as THREE from 'three';

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

const AI_DIFFICULTIES = {
  rookie: { speedScale: 0.84, driftSkill: 0.45, nitroProb: 0.35, shortcutProb: 0.12, rubberBand: 0.04 },
  pro:    { speedScale: 0.96, driftSkill: 0.78, nitroProb: 0.78, shortcutProb: 0.48, rubberBand: 0.06 },
  master: { speedScale: 1.04, driftSkill: 0.96, nitroProb: 0.96, shortcutProb: 0.85, rubberBand: 0.05 },
};

export const AI_ROSTER_NAMES = [
  '凌风 · ZEPHYR',
  '星瞳 · NOVA',
  '烈焰 · BLAZE',
  '幻影 · SPECTER',
  '重炮 · TITAN',
  '流光 · PRISM',
  '疾电 · VOLT',
];

/**
 * Smart KartRider AI Driver Controller.
 * Drives through the EXACT SAME KartPhysics engine as the player:
 * - Reads upcoming spline curvature to initiate genuine apex drifts & blue sparks
 * - Triggers mini-boosts, saves & fires N2O on straights, activates kart-specific skills
 * - Chooses shortcuts probabilistically and avoids collisions with rival karts
 */
export class AIDriver {
  constructor(kartPhysics, trackSpline, difficulty = 'pro', laneBias = 0) {
    this.kart = kartPhysics;
    this.track = trackSpline;
    this.cfg = AI_DIFFICULTIES[difficulty] || AI_DIFFICULTIES.pro;
    this.laneBias = laneBias; // -0.55 .. +0.55
    this.activeShortcut = null;
    this.decisionSeed = Math.random();
    this.miniTapCooldown = 0;
  }

  computeInput(dt, playerKart, allKarts) {
    const k = this.kart;
    this.miniTapCooldown = Math.max(0, this.miniTapCooldown - dt);

    // Determine target lookahead point along main spline (or active shortcut)
    const lookDist = THREE.MathUtils.clamp(13 + k.speed * 0.44, 13, 36);
    const lookDt = lookDist / this.track.totalLength;
    const targetT = (k.trackT + lookDt) % 1;

    // Shortcut decision when approaching shortcut entry
    if (!this.activeShortcut && this.track.shortcuts.length > 0) {
      for (const sc of this.track.shortcuts) {
        let diff = sc.startT - k.trackT;
        if (diff < -0.5) diff += 1;
        if (diff > 0.004 && diff < 0.028 && this.decisionSeed < this.cfg.shortcutProb) {
          this.activeShortcut = sc;
          break;
        }
      }
    }

    let targetPos;
    let upcomingCurvature = 0;

    if (this.activeShortcut) {
      let bestU = 0;
      let minD = Infinity;
      for (const s of this.activeShortcut.samples) {
        const d = s.pos.distanceToSquared(k.pos);
        if (d < minD) {
          minD = d;
          bestU = s.u;
        }
      }
      if (bestU > 0.92) {
        this.activeShortcut = null;
        const s = this.track.getSampleAtT(targetT);
        targetPos = s.pos.clone();
        upcomingCurvature = s.curvature;
      } else {
        const nextU = Math.min(1, bestU + 0.14);
        targetPos = this.activeShortcut.curve.getPointAt(nextU);
      }
    } else {
      const s = this.track.getSampleAtT(targetT);
      const sFar = this.track.getSampleAtT((k.trackT + lookDt * 1.7) % 1);
      upcomingCurvature = Math.abs(s.curvature) > Math.abs(sFar.curvature) ? s.curvature : sFar.curvature;

      let desiredLat = this.laneBias * s.halfWidth * 0.42;
      if (Math.abs(upcomingCurvature) > 0.14) {
        desiredLat = -Math.sign(upcomingCurvature) * s.halfWidth * 0.56;
      }
      for (const rival of allKarts) {
        if (rival === k) continue;
        const dSq = rival.pos.distanceToSquared(k.pos);
        if (dSq < 32) {
          const rel = rival.pos.clone().sub(k.pos);
          const side = rel.dot(s.right);
          desiredLat += (side > 0 ? -1.8 : 1.8);
        }
      }
      desiredLat = THREE.MathUtils.clamp(desiredLat, -s.halfWidth * 0.72, s.halfWidth * 0.72);
      targetPos = s.pos.clone().addScaledVector(s.right, desiredLat);
    }

    const desiredHeading = Math.atan2(targetPos.x - k.pos.x, targetPos.z - k.pos.z);
    const angleErr = wrapAngle(desiredHeading - k.heading);

    const steer = THREE.MathUtils.clamp(angleErr * 2.05, -1, 1);

    // Initiate authentic KartRider drifting on corners & hairpins!
    const sharpCorner = Math.abs(upcomingCurvature) > 0.22 || Math.abs(angleErr) > 0.36;
    const holdDrift = sharpCorner && k.speed > 21 && this.cfg.driftSkill > 0.35;

    let accel = true;
    if (k.miniWindowTimer > 0 && k.miniCharges > 0 && this.miniTapCooldown <= 0 && !k.assistMode) {
      accel = !k.prevInput.accel;
      if (accel) this.miniTapCooldown = 0.25;
    }

    const isStraight = Math.abs(upcomingCurvature) < 0.18 && Math.abs(angleErr) < 0.22;
    const wantNitro = k.nitroBottles > 0 && k.nitroTimer <= 0 && isStraight && Math.random() < this.cfg.nitroProb * dt * 4.5;
    const wantSkill = k.skillSystem.isReady && k.speed > 24 && Math.random() < dt * 1.4;

    // Fair dynamic pacing relative to player (gentle, never teleports)
    if (playerKart && !k.finished && !playerKart.finished) {
      const gap = k.totalProgress - playerKart.totalProgress; // positive = AI ahead
      let targetCap = k.p.maxSpeed * this.cfg.speedScale;
      if (gap > 0.14) targetCap *= (1 - this.cfg.rubberBand);
      else if (gap < -0.14) targetCap *= (1 + this.cfg.rubberBand * 1.25);

      if (k.speed > targetCap && k.nitroTimer <= 0 && k.miniBoostTimer <= 0 && k.padBoostTimer <= 0) {
        accel = false;
      }
    }

    return {
      accel,
      brake: false,
      steer,
      drift: holdDrift,
      nitro: wantNitro,
      skill: wantSkill,
    };
  }
}
