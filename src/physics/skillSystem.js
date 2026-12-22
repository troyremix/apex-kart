/**
 * Manages the 6 unique kart passive & active skills for APEX KART.
 * Each kart gets genuinely transformative racing tactics without random RNG items.
 */
export class SkillSystem {
  constructor(kartConfig) {
    this.kartConfig = kartConfig;
    this.passiveId = kartConfig.passive.id;
    this.skill = kartConfig.skill;
    this.energy = 0.25; // Start with 25% charge so players enjoy skill use on lap 1
    this.activeTimer = 0;
  }

  reset() {
    this.energy = 0.25;
    this.activeTimer = 0;
  }

  get isActive() {
    return this.activeTimer > 0;
  }

  get isReady() {
    return this.energy >= 1.0 && this.activeTimer <= 0;
  }

  addEnergy(amount) {
    if (this.activeTimer > 0) return;
    this.energy = Math.min(1.0, this.energy + amount);
  }

  /**
   * Computes current passive + active modifiers read by KartPhysics every tick.
   */
  getModifiers() {
    const m = {
      speedMult: 1.0,
      turnMult: 1.0,
      driftTurnMult: 1.0,
      driftRetentionBonus: 0.0,
      miniBoostPowerMult: 1.0,
      chargeRateMult: 1.0,
      optimalChargeMult: 1.0,
      ignoreOffroad: false,
      knockbackAura: false,
      autoChargeRate: 0.0,
    };

    // Always-on passive bonuses
    if (this.passiveId === 'optimal_master') {
      m.optimalChargeMult *= 1.14;
    } else if (this.passiveId === 'silk_drift') {
      m.driftRetentionBonus += 0.015;
    } else if (this.passiveId === 'quantum_siphon') {
      m.chargeRateMult *= 1.18;
    } else if (this.passiveId === 'apex_assassin') {
      m.turnMult *= 1.04;
    }

    // Active skill effects
    if (this.activeTimer > 0) {
      switch (this.skill.id) {
        case 'blade_overdrive':
          m.speedMult *= 1.16;
          m.driftRetentionBonus += 0.04;
          break;
        case 'aero_vortex':
          m.miniBoostPowerMult *= 1.30;
          m.driftTurnMult *= 1.18;
          m.driftRetentionBonus += 0.025;
          break;
        case 'shock_pulse':
          m.speedMult *= 1.10;
          m.ignoreOffroad = true;
          m.knockbackAura = true;
          break;
        case 'core_meltdown':
          m.speedMult *= 1.25;
          m.turnMult *= 0.88;
          break;
        case 'phase_snap':
          m.turnMult *= 1.16;
          m.driftTurnMult *= 1.15;
          break;
        case 'aurora_siphon':
          m.speedMult *= 1.07;
          m.autoChargeRate = 0.24;
          m.chargeRateMult *= 1.25;
          break;
      }
    }
    return m;
  }

  /**
   * Activates the kart's unique skill when energy === 1.0.
   * Returns an event payload describing immediate impulses/effects.
   */
  tryActivate(kartState) {
    if (!this.isReady) return null;
    this.energy = 0;
    this.activeTimer = this.skill.duration;

    const event = {
      id: this.skill.id,
      name: this.skill.name,
      color: this.skill.color,
      knockback: false,
    };

    switch (this.skill.id) {
      case 'blade_overdrive':
        if (kartState.nitroTimer > 0) {
          kartState.nitroTimer += 1.2;
        }
        kartState.speed = Math.max(kartState.speed, kartState.config.physics.maxSpeed * 1.14);
        break;

      case 'aero_vortex':
        kartState.speed += 3.8;
        break;

      case 'shock_pulse':
        kartState.speed += 6.2;
        kartState.addNitroGauge(0.45);
        event.knockback = true;
        break;

      case 'core_meltdown':
        kartState.speed = Math.max(kartState.speed + 6.8, kartState.config.physics.maxSpeed * 1.24);
        break;

      case 'phase_snap':
        // Instantly snaps chaotic slip angle straight along heading and triggers an enhanced Double Mini-Boost!
        kartState.velAngle = kartState.heading;
        kartState.slipAngle = 0;
        kartState.driftState = 'none';
        kartState.triggerMiniBoost(true, true);
        break;

      case 'aurora_siphon':
        // Grants or upgrades 1 bottle to Super Aurora Nitro (+35% duration & power)
        if (kartState.nitroBottles < 2) {
          kartState.nitroBottles += 1;
        }
        kartState.superNitroBottles = Math.min(2, kartState.superNitroBottles + 1);
        break;
    }

    return event;
  }

  update(dt) {
    if (this.activeTimer > 0) {
      this.activeTimer = Math.max(0, this.activeTimer - dt);
    }
  }
}
