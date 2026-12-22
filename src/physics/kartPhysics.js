import * as THREE from 'three';
import { SkillSystem } from './skillSystem.js';

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * V4 Fluid 2D-Momentum KartRider Physics & Realistic Capsule Collision Engine.
 *
 * Key upgrades over rigid fixed-angle drift:
 * - True 2D planar velocity vector (vx, vz) + rotational inertia (angularVel)
 * - Continuous variable-radius drift arc control:
 *     * Steer INSIDE  -> tighten into hairpin apex & deepen slip angle
 *     * NEUTRAL       -> silky wide sweeping arc
 *     * COUNTER-STEER -> smoothly open line wide / straighten away from inside wall WITHOUT killing drift!
 * - Progressive lateral tire grip recovery on drift exit (zero abrupt snapping into walls)
 * - Authentic KartRider mechanics: Super Start, Tap Drift, Optimal Blue-Spark Drift,
 *   Drag Drift, Mini-Turbo, Cut-Drift Double Boost, Chain Drift, CWW Nitro Extension, Slipstream
 * - True Newtonian 2-sphere capsule kart-to-kart collisions with realistic momentum exchange,
 *   mass ratio (heavy Titanium vs nimble Phantom), gentle bumper restitution & yaw torque.
 */
export class KartPhysics {
  constructor(kartConfig, trackSpline, { id = 'player', name = 'Player', isPlayer = false, assistMode = false } = {}) {
    this.id = id;
    this.name = name;
    this.isPlayer = isPlayer;
    this.assistMode = assistMode;
    this.config = kartConfig;
    this.p = kartConfig.physics;
    this.track = trackSpline;
    this.skillSystem = new SkillSystem(kartConfig);

    // Spatial & 2D planar momentum state (+ previous snapshot for silky render interpolation)
    this.pos = new THREE.Vector3();
    this.prevPos = new THREE.Vector3();
    this.vel = new THREE.Vector3(); // True world-space planar velocity (vx, 0, vz)
    this.up = new THREE.Vector3(0, 1, 0);
    this.prevUp = new THREE.Vector3(0, 1, 0);
    this.heading = 0; // 0 = +Z, +PI/2 = +X (left)
    this.prevHeading = 0;
    this.angularVel = 0;
    this.velAngle = 0;
    this.slipAngle = 0;
    this.speed = 0; // Signed forward speed along heading
    this.lateralSpeed = 0; // Sideways slide speed along local left
    this.verticalVel = 0;
    this.airborne = false;
    this.airTime = 0;

    // Fluid Drift & Boost state machine
    this.driftState = 'none'; // 'none' | 'drifting' | 'drag'
    this.driftDir = 0;        // +1 left, -1 right
    this.lastDriftDir = 0;
    this.driftTime = 0;
    this.driftKickTimer = 0;
    this.gripRecovery = 1.0;  // Smoothly ramps back to 1.0 after exiting drift
    this.smoothedSteer = 0;
    this.isOptimalDrift = false;
    this.sparkLevel = 0;
    this.sinceLastDriftEnd = 99;
    this.chainCount = 0;
    this.maxChain = 0;

    // Mini-turbo & Cut-drift Double Boost
    this.miniWindowTimer = 0;
    this.miniCharges = 0;
    this.cutDriftUpgraded = false;
    this.miniCooldown = 0;
    this.miniBoostTimer = 0;
    this.miniBoostStrength = 0;
    this.autoMiniDelay = 0;

    // Nitro system (2 bottles + live gauge 0..1)
    this.nitroCharge = 0;
    this.nitroBottles = 0;
    this.superNitroBottles = 0;
    this.nitroTimer = 0;
    this.nitroMaxDuration = 1;
    this.isSuperNitro = false;
    this.cwwTimer = 0;
    this.padBoostTimer = 0;
    this.superStartTimer = 0;

    // Drafting (Slipstream)
    this.draftCharge = 0;
    this.draftBoostTimer = 0;

    // Track progress & lap stats
    this.trackT = 0;
    this.lastTrackT = 0;
    this.lap = 1;
    this.totalProgress = 0;
    this.finished = false;
    this.finishTime = 0;
    this.bestLapTime = Infinity;
    this.currentLapStart = 0;
    this.topSpeedRecorded = 0;
    this.nitrosUsed = 0;
    this.wrongWay = false;
    this.surfaceType = 'asphalt';
    this.onShortcut = false;

    // Recovery & input edges
    this.respawnTimer = 0;
    this.lastSafePos = new THREE.Vector3();
    this.lastSafeHeading = 0;
    this.lastSafeT = 0;
    this.prevInput = { accel: false, drift: false, nitro: false, skill: false };
    this.accelBuffer = 0;
    this.driftBuffer = 0;
    this.bumpCooldown = 0;
    this.wallHitCooldown = 0;
    this.events = [];
    this.visualSteer = 0;
  }

  placeOnGrid(gridIndex) {
    const row = Math.floor(gridIndex / 2);
    const col = gridIndex % 2;
    const distBehind = 8 + row * 6.4;
    const startT = ((1 - distBehind / this.track.totalLength) % 1 + 1) % 1;
    const s = this.track.getSampleAtT(startT);
    const latOffset = col === 0 ? -3.0 : 3.0;

    this.pos.copy(s.pos).addScaledVector(s.right, latOffset).addScaledVector(s.up, 0.04);
    this.prevPos.copy(this.pos);
    this.up.copy(s.up);
    this.prevUp.copy(this.up);
    this.heading = Math.atan2(s.forward.x, s.forward.z);
    this.prevHeading = this.heading;
    this.velAngle = this.heading;
    this.angularVel = 0;
    this.slipAngle = 0;
    this.vel.set(0, 0, 0);
    this.speed = 0;
    this.lateralSpeed = 0;
    this.verticalVel = 0;
    this.airborne = false;
    this.airTime = 0;

    this.trackT = startT;
    this.lastTrackT = startT;
    this.lap = 1;
    this.totalProgress = startT - 1;
    this.finished = false;
    this.finishTime = 0;
    this.bestLapTime = Infinity;
    this.currentLapStart = 0;
    this.topSpeedRecorded = 0;
    this.nitrosUsed = 0;
    this.chainCount = 0;
    this.maxChain = 0;
    this.nitroCharge = 0;
    this.nitroBottles = 0;
    this.superNitroBottles = 0;
    this.nitroTimer = 0;
    this.miniBoostTimer = 0;
    this.miniWindowTimer = 0;
    this.miniCharges = 0;
    this.cutDriftUpgraded = false;
    this.cwwTimer = 0;
    this.padBoostTimer = 0;
    this.superStartTimer = 0;
    this.draftCharge = 0;
    this.draftBoostTimer = 0;
    this.driftState = 'none';
    this.driftKickTimer = 0;
    this.gripRecovery = 1.0;
    this.smoothedSteer = 0;
    this.respawnTimer = 0;
    this.bumpCooldown = 0;
    this.skillSystem.reset();

    this.lastSafePos.copy(this.pos);
    this.lastSafeHeading = this.heading;
    this.lastSafeT = startT;
    this.events.length = 0;
  }

  emit(type, payload = {}) {
    this.events.push({ type, ...payload });
  }

  _addForwardImpulse(deltaV) {
    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    this.vel.x += fx * deltaV;
    this.vel.z += fz * deltaV;
    this._syncPlanarScalars();
  }

  _setForwardSpeedAtLeast(minSpeed) {
    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    const curFwd = this.vel.x * fx + this.vel.z * fz;
    if (curFwd < minSpeed) {
      const add = minSpeed - curFwd;
      this.vel.x += fx * add;
      this.vel.z += fz * add;
      this._syncPlanarScalars();
    }
  }

  _syncPlanarScalars() {
    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    const lx = Math.cos(this.heading);
    const lz = -Math.sin(this.heading);
    this.speed = this.vel.x * fx + this.vel.z * fz;
    this.lateralSpeed = this.vel.x * lx + this.vel.z * lz;
    const mag = Math.hypot(this.vel.x, this.vel.z);
    if (mag > 1.2) {
      this.velAngle = Math.atan2(this.vel.x, this.vel.z);
      this.slipAngle = wrapAngle(this.heading - this.velAngle);
    } else {
      this.velAngle = this.heading;
      this.slipAngle = 0;
    }
  }

  addNitroGauge(amount) {
    if (amount <= 0) return;
    this.nitroCharge += amount;
    while (this.nitroCharge >= 1.0) {
      if (this.nitroBottles < 2) {
        this.nitroCharge -= 1.0;
        this.nitroBottles += 1;
        this.emit('NITRO_READY', { bottles: this.nitroBottles });
      } else {
        this.nitroCharge = 1.0;
        break;
      }
    }
  }

  triggerSuperStart() {
    const bonus = this.config.passive.id === 'thermal_surge' ? 1.24 : 1.16;
    this.superStartTimer = 1.20;
    this._setForwardSpeedAtLeast(this.p.maxSpeed * 0.78 * bonus);
    this.addNitroGauge(0.22);
    this.emit('SUPER_START', { label: '超级起步 PERFECT START!' });
  }

  triggerMiniBoost(isDouble = false, fromSkill = false) {
    const mods = this.skillSystem.getModifiers();
    const power = this.p.miniBoostSpeed * mods.miniBoostPowerMult * (isDouble ? 1.18 : 1.0);
    this.miniBoostTimer = this.p.miniBoostDuration * (isDouble ? 1.15 : 1.0);
    this.miniBoostStrength = power;
    this._addForwardImpulse(power * 0.44);
    this.skillSystem.addEnergy(0.06);

    if (this.nitroTimer > 0) {
      this.cwwTimer = Math.max(this.cwwTimer, 1.35);
      const cwwBonus = this.config.passive.id === 'thermal_surge' ? 4.4 : 3.2;
      this._addForwardImpulse(cwwBonus);
      this.emit('CWW_BOOST', { label: '氮气延续 CWW 突破!' });
    } else if (!fromSkill) {
      this.emit(isDouble ? 'DOUBLE_BOOST' : 'MINI_BOOST', {
        label: isDouble ? '断位双喷 DOUBLE BOOST!' : '小喷 MINI TURBO!',
      });
    }
  }

  tryTriggerNitro() {
    if (this.nitroBottles <= 0) return false;
    this.nitroBottles -= 1;
    const useSuper = this.superNitroBottles > 0;
    if (useSuper) this.superNitroBottles -= 1;

    this.isSuperNitro = useSuper;
    this.nitroMaxDuration = this.p.nitroDuration * (useSuper ? 1.35 : 1.0);
    this.nitroTimer = this.nitroMaxDuration;
    this.nitrosUsed += 1;
    this._addForwardImpulse(useSuper ? 6.2 : 4.4);

    if (this.miniBoostTimer > 0 || this.padBoostTimer > 0) {
      this.cwwTimer = Math.max(this.cwwTimer, 1.5);
      this._addForwardImpulse(3.2);
      this.emit('CWW_BOOST', { label: 'CWW 极限叠加氮气!' });
    } else {
      this.emit('NITRO_USE', { super: useSuper, label: useSuper ? '超蓝极光氮气!' : 'N2O 氮气爆发!' });
    }
    return true;
  }

  triggerManualReset() {
    this.respawnTimer = 0.01;
  }

  step(dt, input, raceClock, totalLaps = 3, otherKarts = []) {
    this.events.length = 0;
    this.prevPos.copy(this.pos);
    this.prevUp.copy(this.up);
    this.prevHeading = this.heading;

    const accelJust = input.accel && !this.prevInput.accel;
    const driftJust = input.drift && !this.prevInput.drift;
    const nitroJust = input.nitro && !this.prevInput.nitro;
    const skillJust = input.skill && !this.prevInput.skill;
    this.prevInput = {
      accel: !!input.accel,
      drift: !!input.drift,
      nitro: !!input.nitro,
      skill: !!input.skill,
    };

    if (accelJust) this.accelBuffer = 0.14;
    else this.accelBuffer = Math.max(0, this.accelBuffer - dt);
    if (driftJust) this.driftBuffer = 0.14;
    else this.driftBuffer = Math.max(0, this.driftBuffer - dt);
    if (this.bumpCooldown > 0) this.bumpCooldown = Math.max(0, this.bumpCooldown - dt);
    if (this.wallHitCooldown > 0) this.wallHitCooldown = Math.max(0, this.wallHitCooldown - dt);

    // Respawn recovery
    if (this.respawnTimer > 0) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) {
        const s = this.track.getSampleAtT(this.lastSafeT);
        this.pos.copy(s.pos).addScaledVector(s.up, 0.35);
        this.prevPos.copy(this.pos);
        this.up.copy(s.up);
        this.prevUp.copy(this.up);
        this.heading = Math.atan2(s.forward.x, s.forward.z);
        this.prevHeading = this.heading;
        this.vel.set(Math.sin(this.heading) * 16, 0, Math.cos(this.heading) * 16);
        this.angularVel = 0;
        this._syncPlanarScalars();
        this.verticalVel = 0;
        this.airborne = false;
        this.driftState = 'none';
        this.driftKickTimer = 0;
        this.smoothedSteer = 0;
        this.emit('RESPAWN');
      }
      return;
    }

    // Skill system
    this.skillSystem.update(dt);
    if (skillJust && this.skillSystem.isReady) {
      const prevSpd = this.speed;
      const skEvt = this.skillSystem.tryActivate(this);
      if (skEvt) {
        // Reflect any skill speed boost or phase-snap directly into 2D velocity vector
        if (skEvt.id === 'phase_snap') {
          const mag = Math.max(Math.hypot(this.vel.x, this.vel.z), this.speed);
          this.vel.set(Math.sin(this.heading) * mag, 0, Math.cos(this.heading) * mag);
          this.angularVel *= 0.2;
        } else if (this.speed > prevSpd) {
          this._setForwardSpeedAtLeast(this.speed);
        }
        this.emit('SKILL_USE', { label: `技能 · ${skEvt.name}!`, ...skEvt });
        if (skEvt.knockback) {
          for (const other of otherKarts) {
            if (other === this) continue;
            const d = other.pos.clone().sub(this.pos);
            if (d.lengthSq() < 42 && d.lengthSq() > 0.01) {
              d.y = 0;
              d.normalize();
              other.vel.x += d.x * 11.0;
              other.vel.z += d.z * 11.0;
              other._syncPlanarScalars();
            }
          }
        }
      }
    }

    const mods = this.skillSystem.getModifiers();

    // Update timers
    const wasNitroActive = this.nitroTimer > 0;
    if (this.nitroTimer > 0) this.nitroTimer = Math.max(0, this.nitroTimer - dt);
    if (wasNitroActive && this.nitroTimer <= 0 && this.config.passive.id === 'quantum_siphon') {
      this.skillSystem.addEnergy(0.16);
    }
    if (this.miniBoostTimer > 0) this.miniBoostTimer = Math.max(0, this.miniBoostTimer - dt);
    if (this.cwwTimer > 0) this.cwwTimer = Math.max(0, this.cwwTimer - dt);
    if (this.padBoostTimer > 0) this.padBoostTimer = Math.max(0, this.padBoostTimer - dt);
    if (this.superStartTimer > 0) this.superStartTimer = Math.max(0, this.superStartTimer - dt);
    if (this.draftBoostTimer > 0) this.draftBoostTimer = Math.max(0, this.draftBoostTimer - dt);
    if (this.miniWindowTimer > 0) this.miniWindowTimer = Math.max(0, this.miniWindowTimer - dt);
    if (this.miniCooldown > 0) this.miniCooldown = Math.max(0, this.miniCooldown - dt);
    this.sinceLastDriftEnd += dt;

    if (nitroJust) this.tryTriggerNitro();

    this._syncPlanarScalars();
    const planarSpeed = Math.hypot(this.vel.x, this.vel.z);

    if (planarSpeed > 15) {
      this.skillSystem.addEnergy(dt * 0.022);
      if (mods.autoChargeRate > 0) this.addNitroGauge(dt * mods.autoChargeRate);
    }

    // Track spline projection
    const proj = this.track.projectPoint(this.pos, this.trackT);
    this.surfaceType = proj.surface;
    this.onShortcut = proj.onShortcut;

    // Slipstream drafting behind rivals
    let inDraft = false;
    if (!this.airborne && planarSpeed > 22 && otherKarts.length > 1) {
      const fwdX = Math.sin(this.heading);
      const fwdZ = Math.cos(this.heading);
      for (const rival of otherKarts) {
        if (rival === this) continue;
        const dx = rival.pos.x - this.pos.x;
        const dz = rival.pos.z - this.pos.z;
        const forwardDist = dx * fwdX + dz * fwdZ;
        if (forwardDist > 4.2 && forwardDist < 22.0) {
          const sideDist = Math.abs(dx * fwdZ - dz * fwdX);
          if (sideDist < 2.8 && Math.abs(rival.pos.y - this.pos.y) < 3.0) {
            inDraft = true;
            break;
          }
        }
      }
    }
    if (inDraft) {
      const draftRate = this.config.passive.id === 'quantum_siphon' ? 0.72 : 0.60;
      this.draftCharge = Math.min(1, this.draftCharge + dt * draftRate);
      this.addNitroGauge(dt * 0.06 * mods.chargeRateMult);
      if (this.draftCharge >= 1) {
        this.draftCharge = 0;
        this.draftBoostTimer = 1.3;
        this._addForwardImpulse(4.2);
        this.emit('DRAFT_BOOST', { label: '尾流加速 SLIPSTREAM!' });
      }
    } else {
      this.draftCharge = Math.max(0, this.draftCharge - dt * 0.45);
    }

    // =========================================================================
    // 1. TARGET TOP SPEED & LONGITUDINAL ENGINE DRIVE
    // =========================================================================
    const isIce = this.surfaceType === 'ice';
    const isOffroad = this.surfaceType === 'offroad' && !mods.ignoreOffroad;
    let targetMax = this.p.maxSpeed * mods.speedMult;

    if (this.nitroTimer > 0) targetMax *= this.p.nitroSpeedMult * (this.isSuperNitro ? 1.07 : 1.0);
    if (this.cwwTimer > 0) targetMax += this.config.passive.id === 'thermal_surge' ? 7.2 : 5.6;
    else if (this.miniBoostTimer > 0) targetMax += this.miniBoostStrength;
    if (this.padBoostTimer > 0) targetMax += 7.5;
    if (this.superStartTimer > 0) targetMax += 5.8;
    if (this.draftBoostTimer > 0) targetMax += 5.0;
    if (isOffroad && this.nitroTimer <= 0) targetMax *= this.p.offroadGrip;

    if (!this.airborne && Math.abs(proj.forward.y) > 0.03) {
      targetMax += THREE.MathUtils.clamp(-proj.forward.y * 5.5, -2.0, 3.8);
    }

    // Mild organic speed scrub only at deep slip angles (Cloud Nine loses least!)
    if (this.driftState === 'drifting') {
      const retention = Math.min(0.99, this.p.driftSpeedRetention + mods.driftRetentionBonus);
      const slipLoss = 1 - Math.min(0.14, Math.abs(this.slipAngle) * (1 - retention) * 1.9);
      targetMax *= slipLoss;
    } else if (this.driftState === 'drag') {
      targetMax *= 0.985;
    }

    const hardSpeedCap = this.p.maxSpeed * 1.46;
    targetMax = Math.min(targetMax, hardSpeedCap);

    // =========================================================================
    // 2. SMOOTH PROGRESSIVE STEERING & FLUID VARIABLE-ANGLE DRIFT STATE MACHINE
    // =========================================================================
    const rawSteer = THREE.MathUtils.clamp(input.steer || 0, -1, 1);
    const rampRate = Math.abs(rawSteer) > Math.abs(this.smoothedSteer) ? 8.5 : 12.0;
    this.smoothedSteer += (rawSteer - this.smoothedSteer) * Math.min(1, dt * rampRate);
    if (Math.abs(rawSteer) < 0.01 && Math.abs(this.smoothedSteer) < 0.01) this.smoothedSteer = 0;

    const absSm = Math.abs(this.smoothedSteer);
    const curvedSteer = Math.sign(this.smoothedSteer) * (0.62 * absSm + 0.38 * absSm * absSm);
    this.visualSteer = this.smoothedSteer;

    const steerScale = Math.min(1, planarSpeed / 9.5);
    const reverseSign = this.speed < -0.5 ? -1 : 1;
    const highSpeedStability = 1 - Math.min(0.22, Math.max(0, (planarSpeed - 24) / 85));

    let effectiveSteer = curvedSteer;
    if (this.assistMode && !this.airborne && Math.abs(proj.lateral) > proj.halfWidth * 0.78) {
      const inwardSign = proj.lateral > 0 ? 1 : -1;
      effectiveSteer = THREE.MathUtils.clamp(effectiveSteer + inwardSign * 0.24, -1, 1);
    }

    let targetYawRate = 0;
    let lateralGrip = isIce ? 3.8 : 9.8;

    if (this.driftState === 'none') {
      this.sparkLevel = 0;
      this.isOptimalDrift = false;
      this.driftTime = 0;
      this.driftKickTimer = 0;
      // Smoothly restore lateral tire grip over ~0.18s after exiting drift (zero jarring snap!)
      this.gripRecovery = Math.min(1.0, this.gripRecovery + dt * 5.6);
      lateralGrip = THREE.MathUtils.lerp(3.6, isIce ? 4.2 : 10.2, this.gripRecovery);

      // Graceful Cut-Drift Double Boost upgrade (tap Shift + counter-steer within 0.28s of ending drift)
      if (!this.cutDriftUpgraded && this.sinceLastDriftEnd < 0.28 && this.miniWindowTimer > 0 && this.miniCharges === 1 &&
          this.driftBuffer > 0 && rawSteer * this.lastDriftDir < -0.45) {
        this.driftBuffer = 0;
        this.cutDriftUpgraded = true;
        this.lateralSpeed *= 0.22;
        this.angularVel *= 0.25;
        this.miniCharges = 2;
        this.miniWindowTimer = Math.max(this.miniWindowTimer, this.p.miniWindow);
        this.emit('CUT_DRIFT_ARMED', { label: '断位切漂 · 连按油门双喷!' });
      } else if (!this.airborne && planarSpeed > 13 && input.drift && Math.abs(rawSteer) > 0.14) {
        // Initiate fluid powerslide drift!
        this.driftState = 'drifting';
        this.driftDir = Math.sign(rawSteer);
        this.lastDriftDir = this.driftDir;
        this.driftTime = 0;
        this.driftKickTimer = 0.16;
        this.gripRecovery = 0.0;

        // Chained Drift detection (连漂!)
        if (this.miniBoostTimer > 0 || this.sinceLastDriftEnd < 1.40) {
          this.chainCount += 1;
          this.maxChain = Math.max(this.maxChain, this.chainCount);
          this.emit('CHAIN_DRIFT', { count: this.chainCount, label: `连漂 CHAIN x${this.chainCount}!` });
        } else {
          this.chainCount = 1;
        }
      } else {
        const turnRate = this.p.turnRate * mods.turnMult * highSpeedStability * (isIce ? 0.88 : 1.0);
        targetYawRate = effectiveSteer * turnRate * steerScale * reverseSign;
      }
    } else {
      this.driftTime += dt;
      // Relative steering inside drift:
      // +1 = steering deeper INTO turn (tight hairpin), 0 = neutral (sweeping glide), -1 = counter-steering OUTWARD (open line wide!)
      const relSteer = this.smoothedSteer * this.driftDir;
      const isStrongCounter = rawSteer * this.driftDir < -0.5;
      const cutTriggered = this.driftTime > 0.24 && isStrongCounter && this.driftBuffer > 0;

      if (cutTriggered) {
        // Smooth Cut-Drift snap straight -> arm Double Boost!
        this.driftBuffer = 0;
        this.lateralSpeed *= 0.22;
        this.angularVel *= 0.2;
        this._finishDrift(true);
      } else if (planarSpeed < 10) {
        this._finishDrift(false, true);
      } else {
        if (!input.drift) {
          if (this.driftTime < 0.16) {
            // Tap Drift (点漂)
            this.addNitroGauge(0.12 * mods.chargeRateMult);
            this.emit('TAP_DRIFT', { label: '点漂补气' });
            this._finishDrift(false, true);
          } else if (this.driftState === 'drifting' && (planarSpeed > this.p.maxSpeed * 0.72 || this.nitroTimer > 0) && !isStrongCounter && Math.abs(this.slipAngle) > 0.16) {
            // Fluid Drag Drift (拖漂): release Shift at high speed to glide smoothly around wide bends!
            this.driftState = 'drag';
          } else if (isStrongCounter || Math.abs(this.slipAngle) < 0.16) {
            // Smooth exit when player lets go of Shift and straightens out!
            this._finishDrift(false);
          }
        } else {
          this.driftState = 'drifting';
        }

        if (this.driftState !== 'none') {
          const driftBase = this.p.driftTurnRate * mods.driftTurnMult * (isIce ? 1.08 : 1.0);

          // FLUID CONTINUOUS VARIABLE-RADIUS ARC CONTROL:
          // relSteer = -1 (full counter-steer) -> curveFactor = -0.10 (widens / straightens effortlessly!)
          // relSteer =  0 (neutral)            -> curveFactor = +0.44 (smooth sweeping drift, NEVER plunges into inside wall!)
          // relSteer = +1 (full inside steer)  -> curveFactor = +1.28 (tight 180° hairpin cut!)
          let curveFactor;
          if (relSteer >= 0) {
            curveFactor = THREE.MathUtils.lerp(this.driftState === 'drag' ? 0.34 : 0.44, 1.28, relSteer);
          } else {
            curveFactor = THREE.MathUtils.lerp(this.driftState === 'drag' ? 0.34 : 0.44, -0.10, -relSteer);
          }

          let entryKick = 0;
          if (this.driftKickTimer > 0) {
            this.driftKickTimer = Math.max(0, this.driftKickTimer - dt);
            entryKick = this.driftDir * (this.p.driftKickRate || 1.35) * 0.52;
          }

          targetYawRate = this.driftDir * curveFactor * driftBase + entryKick;

          // Dynamic lateral tire grip: looser when carving deep (+relSteer), slightly crisper when widening (-relSteer)
          // so counter-steering visibly & immediately opens your racing line away from the inside wall!
          const baseDriftGrip = isIce ? 1.85 : (this.driftState === 'drag' ? 2.55 : 2.85);
          lateralGrip = baseDriftGrip + Math.max(0, -relSteer) * 1.95;

          // Optimal Drift Zone (最佳化蓝火区: fluid 12°..42° sweet spot!)
          const absSlip = Math.abs(this.slipAngle);
          this.isOptimalDrift = absSlip >= 0.20 && absSlip <= 0.72 && planarSpeed > 20;
          this.sparkLevel = this.cwwTimer > 0 ? 3 : this.isOptimalDrift ? 2 : 1;

          // Charge Nitro & Skill Energy smoothly
          const chainBonus = 1 + Math.min(0.30, Math.max(0, this.chainCount - 1) * 0.06);
          const optimalMult = this.isOptimalDrift ? this.p.optimalChargeBonus * mods.optimalChargeMult : 1.0;
          const dragBonus = this.driftState === 'drag' ? (this.config.passive.id === 'quantum_siphon' ? 1.32 : 1.18) : 1.0;
          const iceBonus = isIce ? 1.18 : 1.0;
          const speedRatio = Math.min(1.35, planarSpeed / this.p.maxSpeed);
          // Even gentle wide drifts charge reliably so players aren't forced into extreme angles!
          const slipChargeFactor = Math.min(1.35, 0.35 + absSlip * 2.0);

          const chargeDelta = dt * this.p.driftChargeRate * 1.72 * speedRatio * slipChargeFactor * optimalMult * dragBonus * chainBonus * iceBonus * mods.chargeRateMult;
          this.addNitroGauge(chargeDelta);
          this.skillSystem.addEnergy(chargeDelta * 0.36);

          if (this.driftState === 'drag' && absSlip < 0.12 && this.driftTime > 0.35) {
            this._finishDrift(false);
          }
        }
      }
    }

    // Smooth rotational inertia (crisp in grip mode, fluid & organic in drift mode!)
    const yawResp = this.driftState !== 'none' ? 10.0 : 18.0;
    this.angularVel += (targetYawRate - this.angularVel) * Math.min(1, dt * yawResp);
    this.heading = wrapAngle(this.heading + this.angularVel * dt);

    // =========================================================================
    // 3. TRUE 2D PLANAR VELOCITY UPDATE (FORWARD THRUST + PROGRESSIVE LATERAL GRIP)
    // =========================================================================
    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    const lx = Math.cos(this.heading);
    const lz = -Math.sin(this.heading);

    // Decompose current world momentum into the new heading frame
    let vFwd = this.vel.x * fx + this.vel.z * fz;
    let vLat = this.vel.x * lx + this.vel.z * lz;

    // Longitudinal engine acceleration / braking / coast drag
    let accel = this.p.accelForce;
    if (this.nitroTimer > 0 || this.miniBoostTimer > 0 || this.padBoostTimer > 0) accel *= 1.55;

    if (input.accel) {
      if (vFwd < targetMax) {
        vFwd = Math.min(targetMax, vFwd + accel * dt);
      } else {
        vFwd += (targetMax - vFwd) * Math.min(1, dt * 3.5);
      }
    } else if (input.brake) {
      if (vFwd > 0) vFwd = Math.max(0, vFwd - this.p.brakeForce * dt);
      else vFwd = Math.max(-12, vFwd - 16 * dt);
    } else {
      const drag = vFwd > 0 ? 10.0 : 18.0;
      if (Math.abs(vFwd) < drag * dt) vFwd = 0;
      else vFwd -= Math.sign(vFwd) * drag * dt;
    }

    // Apply smooth exponential lateral tire friction (carves naturally without locked slip angle!)
    vLat *= Math.exp(-lateralGrip * dt);

    // Cap extreme sideways velocity so kart NEVER spins out uncontrollably
    const maxLat = Math.max(6.0, Math.abs(vFwd) * (isIce ? 0.78 : 0.66));
    if (Math.abs(vLat) > maxLat) {
      vLat = Math.sign(vLat) * maxLat;
    }

    // Reconstruct world 2D velocity vector & enforce calm hard speed ceiling
    this.vel.x = fx * vFwd + lx * vLat;
    this.vel.z = fz * vFwd + lz * vLat;
    const totalSpd = Math.hypot(this.vel.x, this.vel.z);
    if (totalSpd > hardSpeedCap * 1.03) {
      const s = (hardSpeedCap * 1.03) / totalSpd;
      this.vel.x *= s;
      this.vel.z *= s;
    }
    this._syncPlanarScalars();

    // =========================================================================
    // 4. MINI-TURBO / DOUBLE BOOST TRIGGERING
    // =========================================================================
    if (this.miniWindowTimer > 0 && this.miniCharges > 0 && this.miniCooldown <= 0) {
      if (this.assistMode) {
        this.autoMiniDelay -= dt;
        if (this.autoMiniDelay <= 0) {
          const isSecond = this.miniCharges === 1 && this.miniBoostTimer > 0;
          this.miniCharges -= 1;
          this.miniCooldown = 0.26;
          this.autoMiniDelay = 0.28;
          this.triggerMiniBoost(isSecond);
        }
      } else if (this.accelBuffer > 0) {
        this.accelBuffer = 0;
        const isSecond = this.miniCharges === 1 && this.miniBoostTimer > 0;
        this.miniCharges -= 1;
        this.miniCooldown = 0.22;
        this.triggerMiniBoost(isSecond);
      }
    }

    // =========================================================================
    // 5. 3D POSITION INTEGRATION, ROAD FOLLOWING & SMOOTH TANGENTIAL GUARDRAILS
    // =========================================================================
    if (!this.airborne) {
      const dx = this.vel.x * dt;
      const dz = this.vel.z * dt;
      const slopeFollow = proj.forward.y * (dx * proj.forward.x + dz * proj.forward.z);
      this.pos.x += dx;
      this.pos.z += dz;
      this.pos.y += slopeFollow;
    } else {
      this.airTime += dt;
      this.verticalVel -= 26.0 * dt;
      this.pos.x += this.vel.x * dt;
      this.pos.z += this.vel.z * dt;
      this.pos.y += this.verticalVel * dt;
    }

    const nextProj = this.track.projectPoint(this.pos, this.trackT);
    const roadY = nextProj.surfacePos.y;
    const withinDeck = Math.abs(nextProj.lateral) <= nextProj.halfWidth + 1.35;

    if (!this.airborne) {
      if (withinDeck || nextProj.hasWalls) {
        this.pos.y += (roadY - this.pos.y) * Math.min(1, dt * 24);
        this.up.lerp(nextProj.up, Math.min(1, dt * 12)).normalize();
        this.verticalVel = 0;
      } else {
        this.airborne = true;
        this.airTime = 0;
        this.verticalVel = -2.0;
      }
    } else {
      this.up.lerp(new THREE.Vector3(0, 1, 0), Math.min(1, dt * 4)).normalize();
      if (withinDeck && this.verticalVel <= 0 && this.pos.y <= roadY + 0.65 && this.pos.y >= roadY - 3.5) {
        this.pos.y = roadY;
        this.airborne = false;
        this.verticalVel = 0;
        if (this.airTime > 0.55) {
          this.triggerMiniBoost(false);
          this.emit('LANDING_BOOST', { label: '落地喷 LANDING BOOST!' });
        }
        this.airTime = 0;
      } else if (this.pos.y < Math.min(this.track.config.groundY - 6, roadY - 22)) {
        this.respawnTimer = 0.85;
        this.emit('FALL_OFF', { label: '坠落复位中...' });
        return;
      }
    }

    // Track features (kept intact if any custom track ever adds pads/ramps)
    if (!this.airborne) {
      const feat = this.track.checkTrackFeature(nextProj.t, nextProj.lateral, nextProj.onShortcut);
      if (feat) {
        if (feat.kind === 'boost') {
          if (this.padBoostTimer < 0.7) {
            this.emit('PAD_BOOST', { label: '加速带 BOOST PAD!' });
            this.addNitroGauge(0.14);
          }
          this.padBoostTimer = 1.05;
          this._setForwardSpeedAtLeast(this.p.maxSpeed * 1.22);
        } else if (feat.kind === 'ramp') {
          this.airborne = true;
          this.airTime = 0;
          this.verticalVel = feat.data.launchVy || 12.0;
          this.emit('JUMP_RAMP', { label: '凌空飞跃 AIR LAUNCH!' });
        }
      }
    }

    // Smooth Physical Guardrail Sliding Collision (removes outward normal velocity, slides cleanly!)
    if (!this.airborne && nextProj.hasWalls) {
      const wallLimit = nextProj.halfWidth - this.p.collisionRadius * 0.65;
      if (Math.abs(nextProj.lateral) > wallLimit) {
        const sign = Math.sign(nextProj.lateral); // +1 = right wall, -1 = left wall
        const pushIn = (Math.abs(nextProj.lateral) - wallLimit) + 0.04;
        this.pos.addScaledVector(nextProj.right, -sign * pushIn);

        // Outward wall normal in XZ plane
        const nx = nextProj.right.x * sign;
        const nz = nextProj.right.z * sign;
        const vOut = this.vel.x * nx + this.vel.z * nz;

        if (vOut > 0) {
          // Cancel outward velocity with soft 15% elastic rebound so kart glides cleanly along guardrail!
          this.vel.x -= nx * vOut * 1.15;
          this.vel.z -= nz * vOut * 1.15;

          const spd = Math.hypot(this.vel.x, this.vel.z);
          if (vOut > 7.5 && spd > 14 && this.wallHitCooldown <= 0) {
            this.wallHitCooldown = 0.28;
            const impactRatio = Math.min(1, vOut / 24);
            const keep = THREE.MathUtils.lerp(0.95, this.p.wallSpeedKeep, impactRatio);
            this.vel.x *= keep;
            this.vel.z *= keep;
            this.nitroCharge *= THREE.MathUtils.lerp(0.96, this.p.wallChargeKeep, impactRatio);
            this.emit('WALL_HIT', { intensity: impactRatio });
          } else {
            // Light wall scrape: minimal speed loss, doesn't stall or ruin drift flow!
            this.vel.x *= 0.992;
            this.vel.z *= 0.992;
          }

          // Gently guide nose parallel to wall so kart glides smoothly instead of digging in
          const trackYaw = Math.atan2(nextProj.forward.x, nextProj.forward.z);
          this.heading = wrapAngle(this.heading + wrapAngle(trackYaw - this.heading) * 0.28);
          this.angularVel *= 0.45;
          this._syncPlanarScalars();
        }
      }
    }

    if (!this.airborne && !nextProj.onShortcut && Math.abs(nextProj.lateral) < nextProj.halfWidth * 0.8) {
      this.lastSafePos.copy(this.pos);
      this.lastSafeHeading = this.heading;
      this.lastSafeT = nextProj.t;
    }

    // =========================================================================
    // 6. LAP & PROGRESS TRACKING
    // =========================================================================
    const prevT = this.trackT;
    this.trackT = nextProj.t;
    let deltaT = this.trackT - prevT;
    if (deltaT < -0.5) {
      deltaT += 1.0;
      if (this.totalProgress >= 0.65) {
        const lapDur = raceClock - this.currentLapStart;
        if (this.lap >= 1 && lapDur > 5) {
          this.bestLapTime = Math.min(this.bestLapTime, lapDur);
        }
        this.currentLapStart = raceClock;
        this.lap += 1;
        if (this.lap > totalLaps && !this.finished) {
          this.finished = true;
          this.finishTime = raceClock;
          this.emit('FINISH', { finishTime: raceClock });
        } else if (!this.finished) {
          this.emit('NEW_LAP', { lap: this.lap, totalLaps });
        }
      }
    } else if (deltaT > 0.5) {
      deltaT -= 1.0;
    }

    this.totalProgress += deltaT;
    const trackYaw = Math.atan2(nextProj.forward.x, nextProj.forward.z);
    this.wrongWay = Math.abs(wrapAngle(this.heading - trackYaw)) > Math.PI * 0.68 && this.speed > 7;

    const kmh = this.getKmh();
    if (kmh > this.topSpeedRecorded) this.topSpeedRecorded = kmh;
  }

  _finishDrift(isCutDrift = false, suppressMini = false) {
    const dur = this.driftTime;
    const wasOptimal = this.isOptimalDrift;
    this.driftState = 'none';
    this.driftDir = 0;
    this.driftTime = 0;
    this.driftKickTimer = 0;
    this.sparkLevel = 0;
    this.isOptimalDrift = false;
    this.sinceLastDriftEnd = 0;

    if (!suppressMini && dur >= 0.22) {
      this.miniWindowTimer = this.p.miniWindow;
      this.miniCharges = isCutDrift ? 2 : 1;
      this.cutDriftUpgraded = isCutDrift;
      this.autoMiniDelay = 0.06;
      if (wasOptimal) this.emit('OPTIMAL_DRIFT', { label: '最佳化漂移 OPTIMAL!' });
      if (isCutDrift) this.emit('CUT_DRIFT_ARMED', { label: '断位切漂 · 连按油门双喷!' });
    }
  }

  getKmh() {
    return Math.round(Math.max(0, Math.hypot(this.vel.x, this.vel.z) * 5.15));
  }

  getVisualState() {
    let boostMode = 'none';
    let boostIntensity = 0;
    if (this.cwwTimer > 0) {
      boostMode = 'cww';
      boostIntensity = 1.45;
    } else if (this.superStartTimer > 0) {
      boostMode = 'super';
      boostIntensity = 1.25;
    } else if (this.nitroTimer > 0) {
      boostMode = this.isSuperNitro ? 'super' : 'nitro';
      boostIntensity = this.isSuperNitro ? 1.35 : 1.1;
    } else if (this.skillSystem.isActive) {
      boostMode = 'skill';
      boostIntensity = 0.95;
    } else if (this.padBoostTimer > 0 || this.miniBoostTimer > 0 || this.draftBoostTimer > 0) {
      boostMode = 'mini';
      boostIntensity = 0.72;
    }

    return {
      speed: this.speed,
      steer: this.visualSteer,
      slipAngle: this.slipAngle,
      isDrifting: this.driftState !== 'none',
      boostIntensity,
      boostMode,
      skillActive: this.skillSystem.isActive,
      airborne: this.airborne,
    };
  }
}

/**
 * Realistic 2-Sphere Capsule Rigid-Body Impulse Kart-to-Kart Collision Solver!
 * Models each kart's real rectangular footprint (front bumper + rear bumper spheres along heading),
 * exchanges true Newtonian linear momentum & gentle yaw torque proportional to mass,
 * eliminates magnetic side repulsion, sticky vibrating bumpers, and unnatural velocity freezes.
 */
export function resolveKartCollisions(karts) {
  const halfLen = 0.72; // Distance from center to front/rear capsule sphere centers (total footprint ~3.1m x 1.8m)
  const sphereR = 0.88; // Matches true kart width (~1.76m)
  const minDist = sphereR * 2;
  const minDistSq = minDist * minDist;
  const restitution = 0.28; // Solid rubber kart bumper bounce (natural, never pinball!)
  const friction = 0.14;    // Smooth door-to-door rubbing

  for (let i = 0; i < karts.length; i++) {
    const a = karts[i];
    if (a.respawnTimer > 0) continue;
    const aFx = Math.sin(a.heading);
    const aFz = Math.cos(a.heading);

    for (let j = i + 1; j < karts.length; j++) {
      const b = karts[j];
      if (b.respawnTimer > 0) continue;
      if (Math.abs(b.pos.y - a.pos.y) > 2.0) continue;

      // Broadphase check
      const cdx = b.pos.x - a.pos.x;
      const cdz = b.pos.z - a.pos.z;
      if (cdx * cdx + cdz * cdz > 16.0) continue;

      const bFx = Math.sin(b.heading);
      const bFz = Math.cos(b.heading);

      // Find deepest contact pair among the 4 (front/rear) x (front/rear) capsule spheres
      let bestOverlap = 0;
      let bestNx = 0;
      let bestNz = 0;
      let bestArmA = 0;
      let bestArmB = 0;

      for (const sa of [-halfLen, halfLen]) {
        const ax = a.pos.x + aFx * sa;
        const az = a.pos.z + aFz * sa;
        for (const sb of [-halfLen, halfLen]) {
          const bx = b.pos.x + bFx * sb;
          const bz = b.pos.z + bFz * sb;
          const dx = bx - ax;
          const dz = bz - az;
          const dSq = dx * dx + dz * dz;
          if (dSq > 1e-6 && dSq < minDistSq) {
            const dist = Math.sqrt(dSq);
            const overlap = minDist - dist;
            if (overlap > bestOverlap) {
              bestOverlap = overlap;
              bestNx = dx / dist;
              bestNz = dz / dist;
              bestArmA = sa;
              bestArmB = sb;
            }
          }
        }
      }

      if (bestOverlap <= 0.005) continue;

      const invMassA = 1 / a.p.mass;
      const invMassB = 1 / b.p.mass;
      const invSum = invMassA + invMassB;

      // 1. Gentle positional separation (slop prevents micro-jitter)
      const corr = Math.max(0, bestOverlap - 0.015) * 0.82;
      a.pos.x -= bestNx * corr * (invMassA / invSum);
      a.pos.z -= bestNz * corr * (invMassA / invSum);
      b.pos.x += bestNx * corr * (invMassB / invSum);
      b.pos.z += bestNz * corr * (invMassB / invSum);

      // 2. True Newtonian Normal Momentum Exchange (rear-ending pushes front car forward!)
      const rvx = b.vel.x - a.vel.x;
      const rvz = b.vel.z - a.vel.z;
      const vn = rvx * bestNx + rvz * bestNz;

      if (vn < 0) {
        const jImpulse = (-(1 + restitution) * vn) / invSum;
        const ix = bestNx * jImpulse;
        const iz = bestNz * jImpulse;

        a.vel.x -= ix * invMassA;
        a.vel.z -= iz * invMassA;
        b.vel.x += ix * invMassB;
        b.vel.z += iz * invMassB;

        // 3. Mild Tangential Door-Rubbing Friction
        const tx = -bestNz;
        const tz = bestNx;
        const vt = rvx * tx + rvz * tz;
        const jt = THREE.MathUtils.clamp(-vt / invSum, -jImpulse * friction, jImpulse * friction);
        a.vel.x -= tx * jt * invMassA;
        a.vel.z -= tz * jt * invMassA;
        b.vel.x += tx * jt * invMassB;
        b.vel.z += tz * jt * invMassB;

        // 4. Subtle Realistic Yaw Torque Nudge (right-handed tau_y = r_z * J_x - r_x * J_z)
        const crossA = (aFx * bestArmA) * bestNz - (aFz * bestArmA) * bestNx;
        const crossB = (bFx * bestArmB) * bestNz - (bFz * bestArmB) * bestNx;
        a.angularVel += THREE.MathUtils.clamp( crossA * jImpulse * invMassA * 0.06, -0.45, 0.45);
        b.angularVel += THREE.MathUtils.clamp(-crossB * jImpulse * invMassB * 0.06, -0.45, 0.45);

        a._syncPlanarScalars();
        b._syncPlanarScalars();

        // Emit tactile bump feedback when impact is noticeable
        const impactSpeed = -vn;
        if (impactSpeed > 2.2) {
          const intensity = Math.min(1, impactSpeed / 16);
          if (a.bumpCooldown <= 0) {
            a.bumpCooldown = 0.22;
            a.emit('KART_BUMP', { intensity });
          }
          if (b.bumpCooldown <= 0) {
            b.bumpCooldown = 0.22;
            b.emit('KART_BUMP', { intensity });
          }
        }
      }
    }
  }
}
