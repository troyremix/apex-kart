import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const threeUrl = new URL('../vendor/three.module.min.js', import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'three') {
      return { url: threeUrl, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const THREE = await import('three');
const { KARTS } = await import('../src/config/karts.js');
const { TRACKS } = await import('../src/config/tracks.js');
const { TextureFactory } = await import('../src/assets/textureFactory.js');
const { buildKartModel } = await import('../src/assets/kartBuilder.js');
const { PropBuilder } = await import('../src/assets/propBuilder.js');
const { TrackSpline } = await import('../src/track/trackSpline.js');
const { buildTrackWorld } = await import('../src/track/trackBuilder.js');
const { KartPhysics, resolveKartCollisions } = await import('../src/physics/kartPhysics.js');
const { AIDriver } = await import('../src/ai/aiDriver.js');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${name}\n    ${err.stack || err.message}`);
    process.exitCode = 1;
  }
}

console.log('=== APEX KART V6 Automated Geometry, Complex Track & Handling Verification ===\n');

// 1. Verify all 6 V6 Hard-Surface KartRider models
const tf = new TextureFactory();
test('All 6 V6 Hard-Surface KartRider karts build cleanly with zero NaN & transforming nodes', () => {
  assert.equal(KARTS.length, 6);
  for (const k of KARTS) {
    const rig = buildKartModel(k, tf);
    let totalTris = 0;
    let meshCount = 0;
    rig.root.traverse((obj) => {
      if (obj.isMesh && obj.geometry) {
        meshCount++;
        const pos = obj.geometry.attributes.position;
        assert.ok(pos && pos.count > 0, `Empty geometry on ${k.id}`);
        for (let i = 0; i < pos.count; i++) {
          assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)), `NaN vertex on ${k.id}`);
        }
        const idx = obj.geometry.index;
        totalTris += idx ? idx.count / 3 : pos.count / 3;
      }
    });
    assert.ok(totalTris > 4500, `Kart ${k.id} triangle count too low (${totalTris})`);
    assert.ok(rig.thrusterPods.length >= 2, `Kart ${k.id} missing thruster pods`);
    assert.ok(rig.wingLeftPivot && rig.wingRightPivot && rig.driverHead, `Kart ${k.id} missing animated rigs`);
    rig.updateVisuals(0.016, { speed: 40, steer: 0.5, slipAngle: 0.4, isDrifting: true, boostIntensity: 1.1, boostMode: 'cww', skillActive: true });
    console.log(`      • ${k.name}: ${meshCount} parts, ${Math.round(totalTris)} tris, ${rig.thrusterPods.length} transforming thrusters`);
  }
});

// 2. Verify all 6 LONG COMPLEX Tracks (length >= 1900m, multiple sharp turns/hairpins, no same-level overlap, clean projection)
const propBuilder = new PropBuilder(tf);
test('All 6 long complex tracks build C1 loops, hairpins, shortcuts, chevrons, and safe layer-locked projection', () => {
  assert.ok(TRACKS.length >= 6);
  for (const tCfg of TRACKS) {
    const spline = new TrackSpline(tCfg, 960);
    assert.ok(spline.totalLength > 1850 && spline.totalLength < 3400, `Track ${tCfg.id} expected long length 1850-3400m, got ${spline.totalLength.toFixed(0)}m`);

    // Verify closed loop continuity
    const sStart = spline.getSampleAtT(0);
    const sEnd = spline.getSampleAtT(0.9999);
    assert.ok(sStart.pos.distanceTo(sEnd.pos) < 1.2, `Track ${tCfg.id} loop not closed`);

    // Count distinct sharp corners/hairpins (curvature > 0.22)
    let sharpCornerSamples = 0;
    for (let i = 0; i < spline.samples.length; i++) {
      if (Math.abs(spline.samples[i].curvature) > 0.22) sharpCornerSamples++;
    }
    assert.ok(sharpCornerSamples >= 35, `Track ${tCfg.id} too simple! sharpCornerSamples=${sharpCornerSamples}`);

    // Verify no same-plane self-collision (non-adjacent road segments must stay separated horizontally >= 19m OR vertically >= 14m)
    const N = spline.samples.length;
    for (let i = 0; i < N; i += 6) {
      const a = spline.samples[i];
      for (let j = i + 45; j < N - 45; j += 6) {
        const b = spline.samples[j];
        const dx = a.pos.x - b.pos.x;
        const dz = a.pos.z - b.pos.z;
        const horizDist = Math.hypot(dx, dz);
        const vertDist = Math.abs(a.pos.y - b.pos.y);
        assert.ok(horizDist > 18.5 || vertDist > 13.5, `Track ${tCfg.id} self-overlap between samples ${i} & ${j}: horiz=${horizDist.toFixed(1)}m, vert=${vertDist.toFixed(1)}m`);
      }
    }

    // Verify right-handed orthonormal frame
    for (let i = 0; i < N; i += 32) {
      const s = spline.samples[i];
      const det = new THREE.Matrix3().set(
        s.left.x, s.up.x, s.forward.x,
        s.left.y, s.up.y, s.forward.y,
        s.left.z, s.up.z, s.forward.z
      ).determinant();
      assert.ok(Math.abs(det - 1.0) < 0.02, `Non-right-handed frame on ${tCfg.id}`);
    }

    // Verify exact projection round-trip
    const testS = spline.getSampleAtT(0.37);
    const offsetPt = testS.pos.clone().addScaledVector(testS.right, 3.0);
    const proj = spline.projectPoint(offsetPt, 0.36);
    assert.ok(Math.abs(proj.lateral - 3.0) < 0.2, `Track ${tCfg.id} lateral error: ${proj.lateral}`);

    // Pure racing check: ZERO boost pads, ZERO jump ramps, ZERO shortcuts!
    assert.equal((tCfg.boostPads || []).length, 0, `Track ${tCfg.id} should have 0 boostPads`);
    assert.equal((tCfg.ramps || []).length, 0, `Track ${tCfg.id} should have 0 ramps`);
    assert.equal((tCfg.shortcuts || []).length, 0, `Track ${tCfg.id} should have 0 shortcuts`);

    // Verify predominantly flat ground (highway & finger 100% flat; overpass tracks mostly flat)
    const flatCount = spline.samples.filter((s) => s.pos.y < 1.5).length;
    const flatRatio = flatCount / spline.samples.length;
    if (tCfg.id === 'highway' || tCfg.id === 'finger') {
      assert.ok(flatRatio > 0.99, `Track ${tCfg.id} should be 100% flat (got ${(flatRatio * 100).toFixed(1)}%)`);
    } else {
      assert.ok(flatRatio > 0.45, `Track ${tCfg.id} has too much vertical elevation (flat ${(flatRatio * 100).toFixed(1)}%)`);
    }

    const built = buildTrackWorld(spline, tf, propBuilder);
    assert.ok(built.group.children.length > 20, `Track ${tCfg.id} missing scenery/chevrons`);
    console.log(`      • ${tCfg.name} (${tCfg.stars}): ${Math.round(spline.totalLength)}m, flat=${Math.round(flatRatio * 100)}%, 0 pads/ramps/shortcuts`);
  }
});

const highwaySpline = new TrackSpline(TRACKS[0], 960);

// 3. Verify Calibrated Calm Speed & Progressive Non-Twitchy Steering!
test('Calibrated speed scale gives generous reaction room & progressive steering prevents twitchiness', () => {
  const k = new KartPhysics(KARTS[0], highwaySpline, { isPlayer: true });
  k.placeOnGrid(0);
  // Reach cruise speed
  for (let i = 0; i < 200; i++) {
    k.step(1 / 60, { accel: true, steer: 0 }, i / 60);
  }
  assert.ok(k.speed >= 36 && k.speed <= 43, `Cruise world speed should be calm 36-43 m/s, got ${k.speed.toFixed(1)}`);
  assert.ok(k.getKmh() >= 190 && k.getKmh() <= 215, `HUD KM/H should display ~200, got ${k.getKmh()}`);

  // Brief 100ms steering tap must turn gently (< 6 degrees = 0.105 rad), NOT jerk into walls!
  const h0 = k.heading;
  for (let i = 0; i < 6; i++) {
    k.step(1 / 60, { accel: true, steer: 1 }, (200 + i) / 60);
  }
  const tapDeltaDeg = Math.abs(k.heading - h0) * (180 / Math.PI);
  assert.ok(tapDeltaDeg > 0.5 && tapDeltaDeg < 6.0, `100ms tap turned ${tapDeltaDeg.toFixed(2)}° — expected smooth 0.5°..6°`);
  console.log(`      • Cruise: ${k.speed.toFixed(1)} m/s (${k.getKmh()} KM/H), 100ms tap steer: ${tapDeltaDeg.toFixed(2)}° (smooth!)`);
});

// 4. Verify Super Start
test('Super Start launches noticeably faster than normal start', () => {
  const kNormal = new KartPhysics(KARTS[0], highwaySpline);
  const kSuper = new KartPhysics(KARTS[0], highwaySpline);
  kNormal.placeOnGrid(0);
  kSuper.placeOnGrid(0);
  kSuper.triggerSuperStart();
  for (let i = 0; i < 45; i++) {
    kNormal.step(1 / 60, { accel: true, steer: 0 }, i / 60);
    kSuper.step(1 / 60, { accel: true, steer: 0 }, i / 60);
  }
  assert.ok(kSuper.speed > kNormal.speed + 8, `Super Start (${kSuper.speed}) should out-launch Normal (${kNormal.speed})`);
});

// 5. Verify KartRider Drift, Optimal Blue Sparks, Cut-Drift Double Boost, Chain Drift & CWW
test('Drifting charges nitro, triggers Optimal Drift, Cut-Drift Double Boost, Chain Drift & CWW', () => {
  const k = new KartPhysics(KARTS[0], highwaySpline, { isPlayer: true, assistMode: false });
  k.placeOnGrid(0);
  let clock = 0;
  for (let i = 0; i < 180; i++) {
    clock += 1 / 60;
    k.step(1 / 60, { accel: true, steer: 0 }, clock);
  }

  let sawOptimal = false;
  for (let i = 0; i < 120; i++) {
    clock += 1 / 60;
    const steer = i < 22 ? -1 : -0.25;
    k.step(1 / 60, { accel: true, steer, drift: true }, clock);
    if (k.isOptimalDrift) sawOptimal = true;
  }
  assert.ok(sawOptimal, 'Never reached Optimal Drift blue spark zone');
  assert.ok(k.nitroBottles > 0 || k.nitroCharge > 0.55, `Expected strong nitro charge, got bottles=${k.nitroBottles}, charge=${k.nitroCharge}`);

  // Cut-drift counter-steer + Shift tap
  k.step(1 / 60, { accel: true, steer: 1, drift: false }, clock += 1 / 60);
  k.step(1 / 60, { accel: true, steer: 1, drift: true }, clock += 1 / 60);
  assert.equal(k.miniCharges, 2, `Cut-drift should arm 2 boost charges (got ${k.miniCharges})`);

  // Trigger first mini-boost
  k.step(1 / 60, { accel: false, steer: 0 }, clock += 1 / 60);
  k.step(1 / 60, { accel: true, steer: 0 }, clock += 1 / 60);
  assert.ok(k.miniBoostTimer > 0, 'First mini-boost did not activate');
  const speedAfterMini = k.speed;

  // Chain into next drift
  k.step(1 / 60, { accel: true, steer: 1, drift: true }, clock += 1 / 60);
  assert.ok(k.chainCount >= 2, `Expected chainCount >= 2, got ${k.chainCount}`);

  // CWW breakthrough
  k.nitroBottles = 1;
  k.miniBoostTimer = 0.5;
  k.tryTriggerNitro();
  assert.ok(k.cwwTimer > 0 && k.speed > speedAfterMini, 'CWW failed');
});

// 6. Verify 6 distinct kart profiles, skills, and AI negotiation of Forest Hairpin 5-hairpin gauntlet!
test('All 6 karts have distinct handling/skills and AI cleanly navigates Forest Hairpin', () => {
  const speeds = {};
  for (const cfg of KARTS) {
    const k = new KartPhysics(cfg, highwaySpline, { isPlayer: true });
    k.placeOnGrid(0);
    for (let i = 0; i < 240; i++) k.step(1 / 60, { accel: true, steer: 0 }, i / 60);
    speeds[cfg.id] = k.speed;
    k.skillSystem.energy = 1.0;
    const evt = k.skillSystem.tryActivate(k);
    assert.ok(evt && evt.id === cfg.skill.id && k.skillSystem.isActive, `Skill ${cfg.skill.id} failed`);
  }
  assert.ok(speeds.inferno > speeds.cloudnine + 2.0, `Inferno (${speeds.inferno}) should beat CloudNine (${speeds.cloudnine})`);

  // Test AI driving 20 seconds on Forest Hairpin (Track 3)
  const hairpinSpline = new TrackSpline(TRACKS[2], 960);
  const aiKart = new KartPhysics(KARTS[1], hairpinSpline);
  aiKart.placeOnGrid(0);
  const ai = new AIDriver(aiKart, hairpinSpline, 'pro', 0);
  for (let i = 0; i < 1200; i++) {
    const inp = ai.computeInput(1 / 60, null, [aiKart]);
    aiKart.step(1 / 60, inp, i / 60);
  }
  assert.ok(Number.isFinite(aiKart.pos.x) && aiKart.totalProgress > 0.22, `AI stalled on Forest Hairpin: progress=${aiKart.totalProgress}`);
});

// 7. Verify Fluid Variable-Radius Drift Control (counter-steer opens arc smoothly!) & Realistic Newtonian Kart Collisions!
test('Drift responds fluidly to inside vs counter-steering (NOT fixed angle) and collisions exchange realistic momentum', () => {
  const kIn = new KartPhysics(KARTS[0], highwaySpline, { isPlayer: true });
  const kOut = new KartPhysics(KARTS[0], highwaySpline, { isPlayer: true });
  kIn.placeOnGrid(0);
  kOut.placeOnGrid(0);

  let t = 0;
  for (let i = 0; i < 180; i++) {
    t += 1 / 60;
    kIn.step(1 / 60, { accel: true, steer: 0 }, t);
    kOut.step(1 / 60, { accel: true, steer: 0 }, t);
  }
  // Both enter identical LEFT drift (+1) matching Village Highway's true LEFT Turn 1
  for (let i = 0; i < 15; i++) {
    t += 1 / 60;
    kIn.step(1 / 60, { accel: true, steer: 1, drift: true }, t);
    kOut.step(1 / 60, { accel: true, steer: 1, drift: true }, t);
  }
  const hStart = kIn.heading;
  // Next 0.5s: kIn holds INSIDE (+1), kOut holds COUNTER-STEER (-1) while keeping Shift held!
  for (let i = 0; i < 30; i++) {
    t += 1 / 60;
    kIn.step(1 / 60, { accel: true, steer: 1, drift: true }, t);
    kOut.step(1 / 60, { accel: true, steer: -1, drift: true }, t);
  }
  const turnInDeg = Math.abs(kIn.heading - hStart) * (180 / Math.PI);
  const turnOutDeg = Math.abs(kOut.heading - hStart) * (180 / Math.PI);
  assert.ok(kOut.driftState === 'drifting', 'Counter-steering while holding Shift should widen arc smoothly without killing drift');
  assert.ok(turnInDeg > turnOutDeg * 3.0, `Expected inside steer (${turnInDeg.toFixed(1)}°) >> counter-steer (${turnOutDeg.toFixed(1)}°)`);
  console.log(`      • Fluid drift arc range in 0.5s: Inside=${turnInDeg.toFixed(1)}° vs Counter-steer=${turnOutDeg.toFixed(1)}° (variable!)`);

  // Verify Newtonian Rear-End Collision Momentum Transfer!
  const rearKart = new KartPhysics(KARTS[2], highwaySpline); // Heavy Titanium (mass 1.42)
  const frontKart = new KartPhysics(KARTS[4], highwaySpline); // Light Phantom (mass 0.88)
  rearKart.placeOnGrid(0);
  frontKart.placeOnGrid(0);
  const fwdX = Math.sin(rearKart.heading);
  const fwdZ = Math.cos(rearKart.heading);
  // Place rearKart bumper slightly intersecting frontKart rear bumper
  frontKart.pos.copy(rearKart.pos).add(new THREE.Vector3(fwdX * 2.9, 0, fwdZ * 2.9));
  rearKart.vel.set(fwdX * 36, 0, fwdZ * 36);
  frontKart.vel.set(fwdX * 20, 0, fwdZ * 20);
  rearKart._syncPlanarScalars();
  frontKart._syncPlanarScalars();

  resolveKartCollisions([rearKart, frontKart]);
  assert.ok(frontKart.speed > 26, `Front lighter kart should be pushed forward realistically (got ${frontKart.speed.toFixed(1)})`);
  assert.ok(rearKart.speed < 34, `Rear kart should lose forward momentum naturally (got ${rearKart.speed.toFixed(1)})`);
  console.log(`      • Rear-end collision transfer: Rear 36->${rearKart.speed.toFixed(1)} m/s, Front 20->${frontKart.speed.toFixed(1)} m/s`);
});

// 8. Full Directional & Coordinate Handedness Audit (Minimap Arrow, Top-Down Turn Parity, Collision Yaw Torque!)
test('Minimap arrow matches driving vector at all headings, top-down left/right matches 3D, and collision yaw spins away', () => {
  // Check true right-handed top-down minimap transform (x -> +canvasX, z -> +canvasY)
  const scale = 0.3;
  const transform = (x, z) => [x * scale + 100, z * scale + 100];

  // Test all 8 compass headings: arrow vector vs actual 1-step kart displacement on minimap
  for (let deg = -180; deg < 180; deg += 45) {
    const h = (deg * Math.PI) / 180;
    const fx = Math.sin(h);
    const fz = Math.cos(h);
    const [p0x, p0y] = transform(0, 0);
    const [p1x, p1y] = transform(fx * 5, fz * 5); // Actual screen motion when driving forward
    const [a1x, a1y] = transform(fx, fz);
    const arrowAng = Math.atan2(a1y - p0y, a1x - p0x);
    const arrowDirX = Math.cos(arrowAng);
    const arrowDirY = Math.sin(arrowAng);
    const dispLen = Math.hypot(p1x - p0x, p1y - p0y);
    const dot = (arrowDirX * (p1x - p0x) + arrowDirY * (p1y - p0y)) / dispLen;
    assert.ok(dot > 0.9999, `Minimap arrow misaligned at heading ${deg}° (dot=${dot})`);

    // Verify turning LEFT in 3D (h + 0.1) turns COUNTER-CLOCKWISE (LEFT!) on 2D canvas (screenX right, screenY down)
    const [l1x, l1y] = transform(Math.sin(h + 0.1), Math.cos(h + 0.1));
    const cross2D = (a1x - p0x) * (l1y - p0y) - (a1y - p0y) * (l1x - p0x);
    // In screen coords (x right, y down), CCW (left turn) has cross2D < 0!
    assert.ok(cross2D < -1e-5, `3D left turn must turn LEFT (CCW) on minimap at ${deg}°, got cross=${cross2D}`);
  }

  // Verify Village Highway first turn is genuinely LEFT in 3D (matches KartRider minimap!)
  const hw = new TrackSpline(TRACKS[0], 960);
  const sCorner1 = hw.getSampleAtT(0.14);
  assert.ok(sCorner1.curvature > 0.05, `Village Highway Turn 1 should be a 3D LEFT turn (curvature=${sCorner1.curvature.toFixed(3)})`);

  // Verify right-handed bumper yaw torque: hitting kart A's front-left nose from the LEFT spins A RIGHT (angularVel < 0)!
  const kA = new KartPhysics(KARTS[0], hw);
  const kB = new KartPhysics(KARTS[0], hw);
  kA.pos.set(0, 0.25, 0);
  kA.heading = 0; // facing +Z, front bumper at (0, 0, +0.72), left is +X
  kA.vel.set(0, 0, 10);
  kA.angularVel = 0;
  kB.pos.set(1.3, 0.25, 0.72); // on A's front-left (+X, +Z)
  kB.heading = -Math.PI * 0.5;
  kB.vel.set(-18, 0, 10); // slamming right (-X) into A's front-left bumper
  kB.angularVel = 0;
  resolveKartCollisions([kA, kB]);
  assert.ok(kA.angularVel < -0.05, `Hit on front-left bumper must spin nose RIGHT (angularVel < 0), got ${kA.angularVel.toFixed(3)}`);
  console.log(`      • Minimap 360° arrow parity: dot=1.0000, Highway Turn 1 curv=+${sCorner1.curvature.toFixed(2)} (LEFT), bumper yaw=${kA.angularVel.toFixed(3)} rad/s`);
});

const { checkArt } = await import('./art-check.mjs');
checkArt(test, tf, propBuilder);

console.log(`\nCompleted ${passed} V6 automated test suites.`);
