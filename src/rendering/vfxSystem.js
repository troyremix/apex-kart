import * as THREE from 'three';

/**
 * High-performance pooled particle & skidmark VFX system:
 * - Rear-wheel drift sparks (Orange -> Electric Blue Optimal -> Violet CWW)
 * - Ground rubber/ice skidmark stamps during drifts
 * - Theme weather ambiance (Sakura petals, Glacier snow, Caldera embers, Neo-Tokyo rain, Celestial stardust)
 * - Slipstream wind streaks
 */
export class VFXSystem {
  constructor(scene, textureFactory) {
    this.scene = scene;
    this.tf = textureFactory;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    // 1. Pooled additive Spark / Boost / Skill particles (Points buffer)
    this.maxSparks = 720;
    this.sparkPos = new Float32Array(this.maxSparks * 3);
    this.sparkCol = new Float32Array(this.maxSparks * 3);
    this.sparkVel = new Float32Array(this.maxSparks * 3);
    this.sparkLife = new Float32Array(this.maxSparks);
    this.sparkCursor = 0;

    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3));
    sparkGeo.setAttribute('color', new THREE.BufferAttribute(this.sparkCol, 3));
    const sparkMat = new THREE.PointsMaterial({
      size: 0.29,
      map: textureFactory.getSoftGlowSprite(),
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.sparkPoints = new THREE.Points(sparkGeo, sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.group.add(this.sparkPoints);

    // 2. Pooled Ground Skidmark Quads (InstancedMesh ring buffer)
    this.maxSkids = 360;
    this.skidCursor = 0;
    const skidGeo = new THREE.PlaneGeometry(0.32, 0.95);
    skidGeo.rotateX(-Math.PI * 0.5);
    const skidMat = new THREE.MeshBasicMaterial({
      color: '#111622',
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    this.skidInst = new THREE.InstancedMesh(skidGeo, skidMat, this.maxSkids);
    this.skidInst.frustumCulled = false;
    const zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.maxSkids; i++) this.skidInst.setMatrixAt(i, zeroM);
    this.group.add(this.skidInst);

    // 3. Ambient thematic weather particles
    this.ambientKind = 'none';
    this.ambientCount = 420;
    this.ambientPos = new Float32Array(this.ambientCount * 3);
    this.ambientSeeds = new Float32Array(this.ambientCount * 3);
    const ambGeo = new THREE.BufferGeometry();
    ambGeo.setAttribute('position', new THREE.BufferAttribute(this.ambientPos, 3));
    this.ambientMat = new THREE.PointsMaterial({
      size: 0.85,
      map: textureFactory.getSoftGlowSprite(),
      color: '#ffffff',
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.ambientPoints = new THREE.Points(ambGeo, this.ambientMat);
    this.ambientPoints.frustumCulled = false;
    this.ambientPoints.visible = false;
    this.group.add(this.ambientPoints);

    this._dummy = new THREE.Object3D();
    this._tmpColor = new THREE.Color();
    this.skidAccum = 0;
  }

  configureTheme(particleKind) {
    // The garage and sunny tracks also need to clear the previous race.
    const zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.maxSkids; i++) this.skidInst.setMatrixAt(i, zeroM);
    this.skidInst.instanceMatrix.needsUpdate = true;
    this.skidAccum = 0;
    this.sparkLife.fill(0);
    this.sparkCol.fill(0);
    this.sparkPoints.geometry.attributes.color.needsUpdate = true;
    this.ambientKind = particleKind || 'none';
    if (this.ambientKind === 'none') {
      this.ambientPoints.visible = false;
      return;
    }
    this.ambientPoints.visible = true;
    const cfg = {
      sakura:   { color: '#ff9ec7', size: 0.85, blending: THREE.NormalBlending, opacity: 0.9 },
      snow:     { color: '#e6f7ff', size: 0.65, blending: THREE.AdditiveBlending, opacity: 0.82 },
      embers:   { color: '#ff6a1a', size: 0.95, blending: THREE.AdditiveBlending, opacity: 0.95 },
      rain:     { color: '#7dd3fc', size: 0.45, blending: THREE.AdditiveBlending, opacity: 0.65 },
      stardust: { color: '#fef08a', size: 1.05, blending: THREE.AdditiveBlending, opacity: 0.92 },
    }[this.ambientKind] || { color: '#ffffff', size: 0.7, blending: THREE.AdditiveBlending, opacity: 0.8 };

    this.ambientMat.color.set(cfg.color);
    this.ambientMat.size = cfg.size;
    this.ambientMat.blending = cfg.blending;
    this.ambientMat.opacity = cfg.opacity;
    this.ambientMat.needsUpdate = true;

    for (let i = 0; i < this.ambientCount; i++) {
      this.ambientSeeds[i * 3 + 0] = (Math.random() - 0.5) * 140;
      this.ambientSeeds[i * 3 + 1] = Math.random() * 48 - 4;
      this.ambientSeeds[i * 3 + 2] = (Math.random() - 0.5) * 140;
    }
  }

  spawnSpark(pos, vel, hexColor, life = 0.36) {
    const i = this.sparkCursor;
    this.sparkCursor = (this.sparkCursor + 1) % this.maxSparks;
    this.sparkPos[i * 3 + 0] = pos.x;
    this.sparkPos[i * 3 + 1] = pos.y;
    this.sparkPos[i * 3 + 2] = pos.z;
    this.sparkVel[i * 3 + 0] = vel.x;
    this.sparkVel[i * 3 + 1] = vel.y;
    this.sparkVel[i * 3 + 2] = vel.z;
    this._tmpColor.set(hexColor);
    this.sparkCol[i * 3 + 0] = this._tmpColor.r;
    this.sparkCol[i * 3 + 1] = this._tmpColor.g;
    this.sparkCol[i * 3 + 2] = this._tmpColor.b;
    this.sparkLife[i] = life;
  }

  stampSkid(pos, heading, upVec, isIce = false) {
    const idx = this.skidCursor;
    this.skidCursor = (this.skidCursor + 1) % this.maxSkids;
    this._dummy.position.copy(pos).addScaledVector(upVec, 0.05);
    this._dummy.rotation.set(0, heading, 0);
    this._dummy.scale.set(1, 1, 1);
    this._dummy.updateMatrix();
    this.skidInst.setMatrixAt(idx, this._dummy.matrix);
    this.skidInst.material.color.set(isIce ? '#e0f7ff' : '#101520');
    this.skidInst.instanceMatrix.needsUpdate = true;
  }

  emitKartVFX(kart, dt) {
    if (kart.airborne || kart.respawnTimer > 0) return;

    const fwdX = Math.sin(kart.heading);
    const fwdZ = Math.cos(kart.heading);
    const leftX = Math.cos(kart.heading);
    const leftZ = -Math.sin(kart.heading);
    const rearOffset = -kart.config.blueprint.length * 0.32;
    const halfTrack = kart.config.blueprint.width * 0.48;

    // 1. Drift Sparks & Tire Skidmarks
    if (kart.sparkLevel > 0) {
      const sparkHex = kart.sparkLevel === 3 ? '#d946ef' : kart.sparkLevel === 2 ? '#22f7ff' : '#ff9922';
      const count = kart.isPlayer ? 3 : 1;
      for (const side of [-1, 1]) {
        const wx = kart.pos.x + fwdX * rearOffset + leftX * (side * halfTrack);
        const wy = kart.pos.y + 0.14;
        const wz = kart.pos.z + fwdZ * rearOffset + leftZ * (side * halfTrack);
        for (let k = 0; k < count; k++) {
          this.spawnSpark(
            { x: wx, y: wy, z: wz },
            {
              x: -fwdX * (8 + Math.random() * 10) + (Math.random() - 0.5) * 6,
              y: 2.2 + Math.random() * 4.5,
              z: -fwdZ * (8 + Math.random() * 10) + (Math.random() - 0.5) * 6,
            },
            sparkHex,
            0.26 + Math.random() * 0.18
          );
        }
        if (kart.isPlayer && this.skidAccum <= 0) {
          this.stampSkid(new THREE.Vector3(wx, kart.pos.y, wz), kart.velAngle, kart.up, kart.surfaceType === 'ice');
        }
      }
    }

    // 2. Boost Plasma / Skill Trail Sparks
    if (kart.nitroTimer > 0 || kart.miniBoostTimer > 0 || kart.skillSystem.isActive) {
      const col = kart.cwwTimer > 0 ? '#c026d3' :
        kart.skillSystem.isActive ? kart.config.skill.color :
        kart.nitroTimer > 0 ? kart.config.palette.flameOuter : '#ff8c24';
      const ex = kart.pos.x - fwdX * 1.65;
      const ey = kart.pos.y + 0.48;
      const ez = kart.pos.z - fwdZ * 1.65;
      this.spawnSpark(
        { x: ex + (Math.random() - 0.5) * 0.4, y: ey, z: ez + (Math.random() - 0.5) * 0.4 },
        { x: -fwdX * 16 + (Math.random() - 0.5) * 3, y: (Math.random() - 0.3) * 2.5, z: -fwdZ * 16 + (Math.random() - 0.5) * 3 },
        col,
        0.22
      );
    }

    // 3. Slipstream drafting wind streaks
    if (kart.isPlayer && kart.draftCharge > 0.1) {
      for (const side of [-1, 1]) {
        const sx = kart.pos.x + fwdX * 1.4 + leftX * (side * 1.15);
        const sy = kart.pos.y + 0.55 + (Math.random() - 0.5) * 0.35;
        const sz = kart.pos.z + fwdZ * 1.4 + leftZ * (side * 1.15);
        this.spawnSpark(
          { x: sx, y: sy, z: sz },
          { x: -fwdX * 22, y: 0.4, z: -fwdZ * 22 },
          '#d8f3ff',
          0.16
        );
      }
    }
  }

  update(dt, focusPos, elapsed) {
    this.skidAccum = this.skidAccum <= 0 ? 0.032 : this.skidAccum - dt;

    // Update active spark particles
    for (let i = 0; i < this.maxSparks; i++) {
      if (this.sparkLife[i] > 0) {
        this.sparkLife[i] -= dt;
        if (this.sparkLife[i] <= 0) {
          this.sparkPos[i * 3 + 1] = -9999;
        } else {
          this.sparkPos[i * 3 + 0] += this.sparkVel[i * 3 + 0] * dt;
          this.sparkPos[i * 3 + 1] += this.sparkVel[i * 3 + 1] * dt;
          this.sparkPos[i * 3 + 2] += this.sparkVel[i * 3 + 2] * dt;
          this.sparkVel[i * 3 + 1] -= 14.0 * dt;
        }
      } else {
        this.sparkPos[i * 3 + 1] = -9999;
      }
    }
    this.sparkPoints.geometry.attributes.position.needsUpdate = true;
    this.sparkPoints.geometry.attributes.color.needsUpdate = true;

    // Update ambient weather volume around camera/player
    if (this.ambientPoints.visible && focusPos) {
      for (let i = 0; i < this.ambientCount; i++) {
        const bx = this.ambientSeeds[i * 3 + 0];
        let by = this.ambientSeeds[i * 3 + 1];
        const bz = this.ambientSeeds[i * 3 + 2];

        if (this.ambientKind === 'embers') {
          by = ((by + elapsed * 4.5) % 44) - 4;
        } else if (this.ambientKind === 'rain') {
          by = 40 - ((40 - by + elapsed * 36.0) % 44);
        } else if (this.ambientKind === 'sakura') {
          by = 40 - ((40 - by + elapsed * 3.8) % 44);
        } else if (this.ambientKind === 'snow') {
          by = 40 - ((40 - by + elapsed * 5.2) % 44);
        } else {
          by = by + Math.sin(elapsed * 1.4 + i) * 0.6;
        }

        const sway = this.ambientKind === 'sakura' ? Math.sin(elapsed * 2.1 + i) * 3.2 : Math.sin(elapsed + i) * 0.8;
        this.ambientPos[i * 3 + 0] = focusPos.x + bx + sway;
        this.ambientPos[i * 3 + 1] = focusPos.y + by;
        this.ambientPos[i * 3 + 2] = focusPos.z + bz;
      }
      this.ambientPoints.geometry.attributes.position.needsUpdate = true;
    }
  }
}
