import * as THREE from 'three';

const CAM_PRESETS = [
  { name: '经典跑跑', dist: 7.9, height: 3.45, lookAhead: 10.5, baseFov: 60 },
  { name: '近距沉浸', dist: 6.1, height: 2.65, lookAhead: 9.5, baseFov: 64 },
  { name: '宽阔视野', dist: 9.8, height: 4.35, lookAhead: 12.0, baseFov: 58 },
];

/**
 * Spring-damped KartRider Racing Camera Rig:
 * - Smooth corner-anticipation lateral swing during drifts
 * - Elastic FOV surge & subtle shake during Nitro / CWW / Super Start
 * - 3 camera presets [C], Rear-view mirror [B], Finish Celebration Orbit
 */
export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.presetIdx = 0;
    this.currentPos = new THREE.Vector3(0, 5, -10);
    this.currentLook = new THREE.Vector3(0, 1, 0);
    this.smoothHeading = 0;
    this.shakeTime = 0;
    this.shakeAmp = 0;
    this.finishOrbitAngle = 0;
  }

  cyclePreset() {
    this.presetIdx = (this.presetIdx + 1) % CAM_PRESETS.length;
    return CAM_PRESETS[this.presetIdx].name;
  }

  addShake(amp = 0.25, duration = 0.24) {
    this.shakeAmp = Math.max(this.shakeAmp, amp);
    this.shakeTime = Math.max(this.shakeTime, duration);
  }

  snapToKart(kart) {
    const p = CAM_PRESETS[this.presetIdx];
    this.smoothHeading = kart.heading;
    const fx = Math.sin(kart.heading);
    const fz = Math.cos(kart.heading);
    this.currentPos.set(kart.pos.x - fx * p.dist, kart.pos.y + p.height, kart.pos.z - fz * p.dist);
    this.currentLook.set(kart.pos.x + fx * p.lookAhead, kart.pos.y + 1.2, kart.pos.z + fz * p.lookAhead);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
    this.camera.fov = p.baseFov;
    this.camera.updateProjectionMatrix();
  }

  update(dt, kart, { lookBack = false, celebrate = false } = {}) {
    const p = CAM_PRESETS[this.presetIdx];

    if (celebrate) {
      this.finishOrbitAngle += dt * 0.72;
      const r = 7.6;
      const targetPos = new THREE.Vector3(
        kart.pos.x + Math.sin(this.finishOrbitAngle) * r,
        kart.pos.y + 3.1,
        kart.pos.z + Math.cos(this.finishOrbitAngle) * r
      );
      this.currentPos.lerp(targetPos, Math.min(1, dt * 4));
      this.currentLook.lerp(new THREE.Vector3(kart.pos.x, kart.pos.y + 0.9, kart.pos.z), Math.min(1, dt * 6));
      this.camera.position.copy(this.currentPos);
      this.camera.lookAt(this.currentLook);
      return;
    }

    // Blend chase heading between velAngle and kart heading for juicy drift visibility!
    const targetAng = kart.driftState !== 'none'
      ? kart.velAngle + kart.slipAngle * 0.42
      : kart.heading;
    let diff = targetAng - this.smoothHeading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.smoothHeading += diff * Math.min(1, dt * 7.8);

    const dirSign = lookBack ? -1 : 1;
    const fx = Math.sin(this.smoothHeading) * dirSign;
    const fz = Math.cos(this.smoothHeading) * dirSign;
    const lx = Math.cos(this.smoothHeading);
    const lz = -Math.sin(this.smoothHeading);

    // Dynamic zoom-out & FOV stretch on Nitro / CWW
    const boostLvl = kart.cwwTimer > 0 ? 1.35 : kart.nitroTimer > 0 ? 1.0 : kart.miniBoostTimer > 0 || kart.padBoostTimer > 0 ? 0.55 : 0;
    const dynDist = p.dist + boostLvl * 1.15;
    const driftShift = lookBack ? 0 : -kart.slipAngle * 1.45;

    const desiredPos = new THREE.Vector3(
      kart.pos.x - fx * dynDist + lx * driftShift,
      kart.pos.y + p.height + (kart.airborne ? 0.7 : 0),
      kart.pos.z - fz * dynDist + lz * driftShift
    );
    const desiredLook = new THREE.Vector3(
      kart.pos.x + fx * p.lookAhead - lx * driftShift * 0.4,
      kart.pos.y + 1.15,
      kart.pos.z + fz * p.lookAhead - lz * driftShift * 0.4
    );

    const smoothPosRate = lookBack ? 28 : 11.5;
    this.currentPos.lerp(desiredPos, Math.min(1, dt * smoothPosRate));
    this.currentLook.lerp(desiredLook, Math.min(1, dt * 15));

    // Apply micro camera shake on boosts / wall hits
    const shakeOffset = new THREE.Vector3();
    if (this.shakeTime > 0) {
      this.shakeTime -= dt;
      const a = this.shakeAmp * Math.max(0, this.shakeTime * 4);
      shakeOffset.set((Math.random() - 0.5) * a, (Math.random() - 0.5) * a, 0);
    }

    this.camera.position.copy(this.currentPos).add(shakeOffset);
    this.camera.lookAt(this.currentLook);

    // Elastic FOV
    const speedRatio = Math.min(1.3, kart.speed / kart.p.maxSpeed);
    const targetFov = p.baseFov + speedRatio * 5.0 + boostLvl * 11.5;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 6.5);
    this.camera.updateProjectionMatrix();
  }
}
