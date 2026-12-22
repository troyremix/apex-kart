import * as THREE from 'three';
import { buildDriver01 } from './driver01.js';
import { combineFixedParts } from './geometryBatch.js';
import { createAirfoilWing, createSweptTube, createTireGeometry, loftAutomotiveHull } from './meshSculptor.js';

/**
 * V6 Bespoke 6-Chassis KartRider Automotive Builder.
 * Every single one of the 6 karts has a COMPLETELY DIFFERENT 3D body silhouette,
 * wheel-arch packaging, headlight styling, rear wing/booster architecture, and deploy animation:
 *  1. vanguard  (尖锋): Trident F1 fighter-jet sharp nose + enclosed angled fenders + V-scissor wing + triple thrusters
 *  2. cloudnine (棉花糖): Smooth bulbous enclosed aero-roadster curves + round twin headlights + continuous curved arch wing
 *  3. titanium  (合金): Heavy armored widebody tank-kart + front metal bullbar + exposed roll-cage + 4 industrial cannons
 *  4. inferno   (New爆烈): Faithful New-Burst full-enclosure widebody + yellow front splitters + angry quad headlights + TWIN TOWERING SHOULDER BOOSTER PODS!
 *  5. phantom   (游侠): Ultra-low wide Le-Mans split-fender catamaran nose + slit cyan headlights + massive central dorsal shark fin
 *  6. solaris   (极光): Futuristic open-channel aero nose + continuous LED lightbar + semi-enclosed wheel shrouds + FLOATING ION HALO RING!
 */

function extrudeBeveled(shape, depth, bevelSize = 0.032, bevelThickness = 0.032, bevelSegments = 3) {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSize,
    bevelThickness,
    bevelSegments,
    curveSegments: 18,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function extrudeSide(pts2D, width, bevel = 0.03) {
  const shape = new THREE.Shape();
  shape.moveTo(pts2D[0][0], pts2D[0][1]);
  for (let i = 1; i < pts2D.length; i++) {
    const p = pts2D[i];
    if (p.length === 4) shape.quadraticCurveTo(p[0], p[1], p[2], p[3]);
    else shape.lineTo(p[0], p[1]);
  }
  shape.closePath();
  const geo = extrudeBeveled(shape, width, bevel, bevel, 3);
  geo.rotateY(-Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function extrudePlan(ptsXZ, height, bevel = 0.028) {
  const shape = new THREE.Shape();
  shape.moveTo(ptsXZ[0][0], ptsXZ[0][1]);
  for (let i = 1; i < ptsXZ.length; i++) {
    const p = ptsXZ[i];
    if (p.length === 4) shape.quadraticCurveTo(p[0], p[1], p[2], p[3]);
    else shape.lineTo(p[0], p[1]);
  }
  shape.closePath();
  const geo = extrudeBeveled(shape, height, bevel, bevel, 3);
  geo.rotateX(Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper to create a crisp side-profile body flank WITH TRUE SEMICIRCULAR WHEEL-WELL ARCH CUTOUTS!
 * Traces exact trigonometric intersections with bottomY so arches curve cleanly over each tire
 * with zero vertical steps, zero self-intersection, and zero tire clipping.
 */
function createArchedFlank(topProfilePts, width, {
  frontWheelZ = 0.82,
  frontWheelY = 0.32,
  frontArchR = 0.36,
  rearWheelZ = -0.84,
  rearWheelY = 0.36,
  rearArchR = 0.40,
  bottomY = 0.16,
  bevel = 0.028,
} = {}) {
  const shape = new THREE.Shape();
  const zBack = topProfilePts[0][0];
  const zFront = topProfilePts[topProfilePts.length - 1][0];

  const fAlpha = Math.asin(THREE.MathUtils.clamp((frontWheelY - bottomY) / frontArchR, -0.88, 0.88));
  const rAlpha = Math.asin(THREE.MathUtils.clamp((rearWheelY - bottomY) / rearArchR, -0.88, 0.88));

  // Start at rear-bottom behind rear wheel
  shape.moveTo(zBack, bottomY + 0.03);
  // Trace top silhouette rear -> front
  for (const pt of topProfilePts) {
    shape.lineTo(pt[0], pt[1]);
  }
  // Drop down front nose to bottom
  shape.lineTo(zFront, bottomY + 0.02);
  // Trace bottom edge front -> rear WITH exact circular wheel-well arch cutouts!
  shape.lineTo(frontWheelZ + frontArchR * Math.cos(fAlpha), bottomY);
  shape.absarc(frontWheelZ, frontWheelY, frontArchR, -fAlpha, Math.PI + fAlpha, false);
  shape.lineTo(rearWheelZ + rearArchR * Math.cos(rAlpha), bottomY);
  shape.absarc(rearWheelZ, rearWheelY, rearArchR, -rAlpha, Math.PI + rAlpha, false);
  shape.lineTo(zBack, bottomY + 0.03);
  shape.closePath();

  const geo = extrudeBeveled(shape, width, bevel, bevel, 3);
  geo.rotateY(-Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Adds a crisp dark motorsport fender-flare brow framing a circular wheel arch.
 */
function addWheelArchLip(parent, mat, x, y, z, archR, tubeR = 0.024) {
  const lip = new THREE.Mesh(new THREE.TorusGeometry(archR + 0.008, tubeR, 10, 26, Math.PI * 1.12), mat);
  lip.rotation.y = Math.PI * 0.5;
  lip.rotation.z = -Math.PI * 0.06;
  lip.position.set(x, y, z);
  parent.add(lip);
}

function makeMaterials(kartConfig, textureFactory) {
  const pal = kartConfig.palette;
  const carbon = textureFactory.getCarbonTextures();

  return {
    livery: kartConfig.id === 'vanguard' ? textureFactory.createStylizedClearcoatMaterial({
      map: textureFactory.getKartLivery(kartConfig).map, roughness: 0.22,
      metalness: 0.20, clearcoat: 1, rimStrength: 0.12,
    }) : null,
    number: kartConfig.id === 'vanguard' ? new THREE.MeshStandardMaterial({
      map: textureFactory.getPilotNumber(), alphaTest: 0.4, roughness: 0.43,
    }) : null,
    primary: textureFactory.createStylizedClearcoatMaterial({
      color: pal.primary,
      metalness: 0.24,
      roughness: 0.16,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      rimColor: '#ffffff',
      rimStrength: 0.14,
      envMapIntensity: 1.35,
    }),
    secondary: textureFactory.createStylizedClearcoatMaterial({
      color: pal.secondary,
      metalness: 0.28,
      roughness: 0.17,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      rimColor: '#ffffff',
      rimStrength: 0.12,
      envMapIntensity: 1.25,
    }),
    accent: textureFactory.createStylizedClearcoatMaterial({
      color: pal.accent,
      metalness: 0.32,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      rimColor: '#ffffff',
      rimStrength: 0.12,
    }),
    carbon: new THREE.MeshStandardMaterial({
      color: '#1b202b',
      map: carbon.map,
      bumpMap: carbon.bumpMap,
      bumpScale: 0.01,
      roughness: 0.44,
      metalness: 0.30,
    }),
    grille: new THREE.MeshStandardMaterial({ color: '#0c0f16', roughness: 0.72, metalness: 0.22 }),
    metal: new THREE.MeshPhysicalMaterial({ color: '#e2eaf4', metalness: 0.92, roughness: 0.14, clearcoat: 0.7 }),
    gunmetal: new THREE.MeshStandardMaterial({ color: '#333c4d', metalness: 0.80, roughness: 0.26 }),
    headlight: new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#e6f9ff', emissiveIntensity: 2.3, roughness: 0.06 }),
    taillight: new THREE.MeshStandardMaterial({ color: '#ff2244', emissive: '#ff1438', emissiveIntensity: 2.4, roughness: 0.08 }),
    ledAccent: new THREE.MeshStandardMaterial({ color: pal.accent, emissive: pal.accent, emissiveIntensity: 1.7, roughness: 0.14 }),
    glass: new THREE.MeshPhysicalMaterial({
      color: '#0c1930',
      metalness: 0.25,
      roughness: 0.05,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.76,
    }),
    flameOuter: new THREE.MeshBasicMaterial({
      color: pal.flameOuter,
      transparent: true,
      opacity: 0.84,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    flameCore: new THREE.MeshBasicMaterial({
      color: pal.flameCore,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  };
}

function makeNozzleGeo(r, len = 0.38) {
  const pts = [
    new THREE.Vector2(r * 0.55, 0.0),
    new THREE.Vector2(r * 1.15, len * 0.16),
    new THREE.Vector2(r * 1.06, len * 0.80),
    new THREE.Vector2(r * 0.90, len),
    new THREE.Vector2(r * 0.76, len * 0.84),
    new THREE.Vector2(r * 0.76, len * 0.16),
  ];
  const g = new THREE.LatheGeometry(pts, 20);
  g.rotateX(-Math.PI * 0.5);
  g.computeVertexNormals();
  return g;
}

function makeFlameGeo(r, len) {
  const pts = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(r * 0.45, len * 0.22),
    new THREE.Vector2(r * 0.88, len * 0.72),
    new THREE.Vector2(r * 0.60, len),
    new THREE.Vector2(0.001, len),
  ];
  const g = new THREE.LatheGeometry(pts, 14);
  g.rotateX(Math.PI * 0.5);
  g.translate(0, 0, -len);
  g.computeVertexNormals();
  return g;
}

function addThrusterPod(parent, mats, x, y, z, r, thrusterPods, flameMeshes) {
  const pod = new THREE.Group();
  pod.position.set(x, y, z);
  pod.userData = { baseX: x, baseY: y, baseZ: z };
  pod.add(new THREE.Mesh(makeNozzleGeo(r), mats.gunmetal));

  const lip = new THREE.Mesh(new THREE.TorusGeometry(r * 0.88, 0.02, 10, 20), mats.metal);
  lip.position.z = -0.34;
  pod.add(lip);

  const core = new THREE.Mesh(new THREE.CircleGeometry(r * 0.66, 16), mats.ledAccent);
  core.position.z = -0.22;
  core.rotation.y = Math.PI;
  pod.add(core);

  const flameGroup = new THREE.Group();
  flameGroup.position.z = -0.34;
  flameGroup.visible = false;
  flameGroup.add(
    new THREE.Mesh(makeFlameGeo(r * 0.92, 1.32), mats.flameOuter),
    new THREE.Mesh(makeFlameGeo(r * 0.50, 0.86), mats.flameCore)
  );
  pod.add(flameGroup);

  parent.add(pod);
  thrusterPods.push(pod);
  flameMeshes.push(flameGroup);
  return pod;
}

function buildDriverAndCockpit(bodyPivot, kartConfig, mats, tf, { seatY = 0.48, seatZ = -0.06, wheelZ = 0.34, windscreenZ = 0.46 } = {}) {
  const pal = kartConfig.palette;

  // Sculpted bucket seat + dark cockpit liner
  const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.10), mats.carbon);
  seatBack.name = 'seat-back';
  seatBack.position.set(0, seatY + 0.16, seatZ - 0.24);
  seatBack.rotation.x = -0.22;
  bodyPivot.add(seatBack);

  const steeringWheelPivot = new THREE.Group();
  steeringWheelPivot.position.set(0, seatY + 0.23, wheelZ);
  steeringWheelPivot.rotation.x = -0.34;
  bodyPivot.add(steeringWheelPivot);

  const steerRim = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.024, 10, 24), mats.carbon);
  steerRim.scale.set(1.18, 0.85, 1.0);
  steerRim.name = 'steering-rim';
  const steerCenter = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.045, 12), mats.gunmetal);
  steerCenter.rotation.x = Math.PI * 0.5;
  steeringWheelPivot.add(steerRim, steerCenter);

  // Tinted aero windscreen
  const screenShape = [[-0.14, 0], [0.18, 0], [0.04, 0.22], [-0.16, 0.18]];
  const windscreen = new THREE.Mesh(extrudeSide(screenShape, 0.56, 0.015), mats.glass);
  windscreen.position.set(0, seatY + 0.16, windscreenZ);
  if (kartConfig.id === 'vanguard') {
    windscreen.scale.set(1.15, 0.68, 0.76);
    windscreen.position.z += 0.072;
    mats.glass.opacity = 0.50;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.036, 0.034), mats.gunmetal);
    steeringWheelPivot.add(spoke);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.20, 12), mats.carbon);
    hub.rotation.x = Math.PI / 2;
    hub.position.z = 0.11;
    steeringWheelPivot.add(hub);
  }
  bodyPivot.add(windscreen);

  if (kartConfig.id === 'vanguard') {
    return buildDriver01(bodyPivot, steeringWheelPivot, seatY, seatZ, mats, mats.number);
  }

  // Driver character
  const driverTorso = new THREE.Group();
  driverTorso.position.set(0, seatY, seatZ);
  bodyPivot.add(driverTorso);

  const suitMat = tf.createStylizedClearcoatMaterial({ color: pal.suit, roughness: 0.42, metalness: 0.08, clearcoat: 0.32 });
  const helmetMat = tf.createStylizedClearcoatMaterial({ color: pal.helmet, roughness: 0.10, metalness: 0.18, clearcoat: 1.0 });
  const stripeMat = tf.createStylizedClearcoatMaterial({ color: pal.helmetStripe || pal.secondary, roughness: 0.14, metalness: 0.24, clearcoat: 1.0 });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: '#0c182e',
    emissive: pal.accent,
    emissiveIntensity: 0.14,
    metalness: 0.92,
    roughness: 0.04,
    clearcoat: 1.0,
    envMapIntensity: 2.0,
  });

  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.22, 0.36, 16), suitMat);
  chest.scale.set(1.15, 1, 0.82);
  chest.position.set(0, 0.19, -0.04);
  chest.castShadow = true;
  driverTorso.add(chest);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.042, 10, 20), mats.primary);
  collar.rotation.x = Math.PI * 0.5;
  collar.position.set(0, 0.37, -0.04);
  driverTorso.add(collar);

  for (const s of [-1, 1]) {
    const sh = new THREE.Mesh(new THREE.SphereGeometry(0.095, 14, 12), mats.primary);
    sh.position.set(s * 0.23, 0.32, -0.03);
    driverTorso.add(sh);
    const armPts = [
      new THREE.Vector3(s * 0.23, 0.31, -0.02),
      new THREE.Vector3(s * 0.24, 0.22, 0.18),
      new THREE.Vector3(s * 0.145, 0.22, wheelZ - seatZ + 0.02),
    ];
    const arm = new THREE.Mesh(createSweptTube(armPts, (t) => 0.058 - 0.01 * t, 10, 10), suitMat);
    arm.castShadow = true;
    driverTorso.add(arm);
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.058, 12, 10), stripeMat);
    glove.position.set(s * 0.145, 0.22, wheelZ - seatZ + 0.04);
    driverTorso.add(glove);
  }

  const driverHead = new THREE.Group();
  driverHead.position.set(0, 0.60, -0.03);
  driverTorso.add(driverHead);

  const helmDome = new THREE.Mesh(new THREE.SphereGeometry(0.265, 32, 24), helmetMat);
  helmDome.scale.set(1.0, 0.96, 1.08);
  helmDome.castShadow = true;
  driverHead.add(helmDome);

  const visorArc = Math.PI * 0.78;
  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(0.273, 32, 16, Math.PI * 0.5 - visorArc * 0.5, visorArc, Math.PI * 0.32, Math.PI * 0.30),
    visorMat
  );
  visor.scale.set(1.0, 0.96, 1.08);
  driverHead.add(visor);

  const visorRim = new THREE.Mesh(
    new THREE.SphereGeometry(0.275, 28, 6, Math.PI * 0.5 - visorArc * 0.52, visorArc * 1.04, Math.PI * 0.30, 0.06),
    mats.gunmetal
  );
  visorRim.scale.set(1.0, 0.96, 1.08);
  driverHead.add(visorRim);

  const crownStripe = new THREE.Mesh(
    new THREE.SphereGeometry(0.271, 24, 16, Math.PI * 1.5 - 0.18, 0.36, 0.04, Math.PI * 0.68),
    stripeMat
  );
  crownStripe.scale.set(1.0, 0.96, 1.08);
  driverHead.add(crownStripe);

  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 16), mats.gunmetal);
    ear.rotation.z = Math.PI * 0.5;
    ear.position.set(s * 0.26, -0.02, -0.01);
    driverHead.add(ear);
  }

  return { driverTorso, driverHead, steeringWheelPivot };
}

function buildWheels(root, kartConfig, mats, wheelSpec, tf) {
  const bp = kartConfig.blueprint;
  const pal = kartConfig.palette;
  const tireMat = new THREE.MeshStandardMaterial({ color: '#181c24', roughness: 0.84, metalness: 0.06 });
  if (kartConfig.id === 'vanguard') {
    tireMat.map = tf.getTireTexture('#7393ac');
    if (tireMat.map) tireMat.color.set('#d0d8e6');
  }
  const rimMat = new THREE.MeshPhysicalMaterial({ color: pal.rim, metalness: 0.88, roughness: 0.15, clearcoat: 0.8 });
  const rotorMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.9, roughness: 0.25 });
  const caliperMat = new THREE.MeshStandardMaterial({ color: pal.caliper, metalness: 0.35, roughness: 0.25 });

  const frontSteerPivots = [];
  const wheelSpinMeshes = [];

  for (const wd of wheelSpec) {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(wd.x, wd.r, wd.z);
    root.add(steerPivot);

    const spinGroup = new THREE.Group();
    steerPivot.add(spinGroup);

    const tire = new THREE.Mesh(createTireGeometry(wd.r, wd.w, 28), tireMat);
    tire.castShadow = true;
    spinGroup.add(tire);

    const signX = Math.sign(wd.x);
    const rimLip = new THREE.Mesh(new THREE.TorusGeometry(wd.r * 0.62, 0.02, 10, 28), rimMat);
    rimLip.rotation.y = Math.PI * 0.5;
    rimLip.position.x = signX * wd.w * 0.44;
    spinGroup.add(rimLip);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(wd.r * 0.60, wd.r * 0.60, wd.w * 0.78, 24), mats.gunmetal);
    barrel.rotation.z = Math.PI * 0.5;
    spinGroup.add(barrel);

    for (let s = 0; s < bp.spokeCount; s++) {
      const ang = (s / bp.spokeCount) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.04, wd.r * 0.54, 0.055), rimMat);
      spoke.position.set(signX * wd.w * 0.36, Math.cos(ang) * wd.r * 0.28, Math.sin(ang) * wd.r * 0.28);
      spoke.rotation.x = ang;
      spinGroup.add(spoke);
    }

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(wd.r * 0.16, wd.r * 0.18, 0.08, 16), mats.accent);
    hub.rotation.z = Math.PI * 0.5;
    hub.position.x = signX * wd.w * 0.38;
    spinGroup.add(hub);

    const rotor = new THREE.Mesh(new THREE.CylinderGeometry(wd.r * 0.44, wd.r * 0.44, 0.035, 20), rotorMat);
    rotor.rotation.z = Math.PI * 0.5;
    rotor.position.x = signX * wd.w * 0.06;
    spinGroup.add(rotor);

    const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.09, wd.r * 0.32, wd.r * 0.26), caliperMat);
    caliper.position.set(signX * wd.w * 0.05, wd.r * 0.18, -wd.r * 0.24);
    steerPivot.add(caliper);

    combineFixedParts(spinGroup);
    if (wd.front) frontSteerPivots.push(steerPivot);
    wheelSpinMeshes.push({ mesh: spinGroup, radius: wd.r });
  }

  return { frontSteerPivots, wheelSpinMeshes };
}

// =============================================================================
// CHASSIS #1: 尖锋 · VANGUARD X — Open-Wheel F1 Fighter-Jet Sharp Saber Kart!
// =============================================================================
function buildVanguardChassis(bodyPivot, mats, wingLeftPivot, wingRightPivot, thrusterPods, flameMeshes) {
  // Sharp trident F1 fighter-jet monocoque (strictly inboard of wheels: halfW <= 0.58!)
  const hullStations = [
    { z: -1.52, yBase: 0.44, halfW: 0.52, topH: 0.34, botH: 0.20, crown: 0.65, chine: 0.52, deckPinch: 0.26, cockpitDip: 0.0 },
    { z: -0.95, yBase: 0.42, halfW: 0.56, topH: 0.44, botH: 0.20, crown: 0.62, chine: 0.52, deckPinch: 0.34, cockpitDip: 0.0 },
    { z: -0.30, yBase: 0.36, halfW: 0.52, topH: 0.34, botH: 0.17, crown: 0.80, chine: 0.58, deckPinch: 0.18, cockpitDip: 0.22 },
    { z:  0.28, yBase: 0.35, halfW: 0.50, topH: 0.32, botH: 0.16, crown: 0.80, chine: 0.58, deckPinch: 0.18, cockpitDip: 0.22 },
    { z:  0.72, yBase: 0.34, halfW: 0.44, topH: 0.32, botH: 0.15, crown: 0.58, chine: 0.50, deckPinch: 0.32, cockpitDip: 0.0 },
    { z:  1.25, yBase: 0.28, halfW: 0.24, topH: 0.18, botH: 0.10, crown: 0.55, chine: 0.48, deckPinch: 0.40, cockpitDip: 0.0 },
    { z:  1.74, yBase: 0.22, halfW: 0.08, topH: 0.06, botH: 0.05, crown: 0.65, chine: 0.55, deckPinch: 0.25, cockpitDip: 0.0 },
  ];
  const mono = new THREE.Mesh(loftAutomotiveHull(hullStations, { longitudinalSegments: 30, radialSegments: 24 }), mats.livery);
  mono.name = 'vanguard-hull';
  mono.castShadow = true;
  bodyPivot.add(mono);

  // Sculpted carbon aero floor: narrow at axles (zero tire rub!), wide between front & rear wheels!
  const floorPlan = [
    [-0.36,  1.58], [ 0.36,  1.58],
    [ 0.56,  0.52], [ 0.94,  0.46],
    [ 0.96, -0.44], [ 0.62, -0.52],
    [ 0.58, -1.50], [-0.58, -1.50],
    [-0.62, -0.52], [-0.96, -0.44],
    [-0.94,  0.46], [-0.56,  0.52],
  ];
  const floor = new THREE.Mesh(extrudePlan(floorPlan, 0.065, 0.018), mats.carbon);
  floor.position.y = 0.15;
  bodyPivot.add(floor);

  // Fighter-jet front wing tusks (ahead of front wheels!), mid-waist sidepods (between wheels!), & F1 double-wishbones!
  for (const s of [-1, 1]) {
    // Forward-jutting saber front wing blade (z = 1.26..1.66, strictly ahead of front wheel!)
    const tuskPlan = [[s * 0.20, 1.56], [s * 0.88, 1.64], [s * 0.98, 1.32], [s * 0.82, 1.26], [s * 0.24, 1.24]];
    if (s < 0) tuskPlan.reverse();
    const tusk = new THREE.Mesh(extrudePlan(tuskPlan, 0.10, 0.02), mats.secondary);
    tusk.position.y = 0.23;
    tusk.castShadow = true;
    bodyPivot.add(tusk);

    // Front wing vertical aero endplate + glowing cyan leading edge
    const vane = [[-0.21, -0.117],[-0.18, 0.161],[-0.055, 0.171],[0.202, 0.032],[0.204, -0.11]];
    const fEndplate = new THREE.Mesh(extrudeSide(vane, 0.052, 0.014), mats.primary);
    fEndplate.position.set(s * 0.995, 0.274, 1.458);
    bodyPivot.add(fEndplate);

    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.038, 0.055), mats.accent);
    edge.position.set(s * 0.58, 0.26, 1.62);
    edge.rotation.y = -s * 0.12;
    bodyPivot.add(edge);

    // Swept F1 fighter-jet mid-waist sidepod (strictly between z = -0.44 and z = +0.48 — ZERO rear wheel clipping!)
    const podPlan = [[s * 0.44, 0.48], [s * 0.96, 0.38], [s * 0.98, -0.34], [s * 0.56, -0.46]];
    if (s < 0) podPlan.reverse();
    const pod = new THREE.Mesh(extrudePlan(podPlan, 0.26, 0.036), mats.primary);
    pod.position.y = 0.38;
    pod.rotation.z = -s * 0.08;
    pod.castShadow = true;
    bodyPivot.add(pod);

    // Number plates sit just outside the angled sidepods.
    const badge = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 0.18), mats.number);
    badge.position.set(s*1.018, 0, -0.09);
    badge.rotation.y = s*Math.PI/2;
    pod.add(badge);

    // Dark carbon radiator intake scoop on front of sidepod
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 0.08), mats.grille);
    intake.position.set(s * 0.72, 0.39, 0.45);
    intake.rotation.y = -s * 0.18;
    bodyPivot.add(intake);

    // Cobalt wing slash atop sidepod
    const blueSlashPlan = [[s * 0.48, 0.36], [s * 0.90, 0.26], [s * 0.90, -0.28], [s * 0.54, -0.38]];
    if (s < 0) blueSlashPlan.reverse();
    const blueSlash = new THREE.Mesh(extrudePlan(blueSlashPlan, 0.08, 0.018), mats.secondary);
    blueSlash.position.y = 0.54;
    blueSlash.rotation.z = -s * 0.10;
    bodyPivot.add(blueSlash);
    for (let i = 0; i < 3; i++) {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(0.255, 0.015, 0.039), mats.grille);
      vent.position.set(s*0.731, 0.53, -0.19 + i*0.089);
      vent.rotation.set(0, -s*0.19, -s*0.10);
      bodyPivot.add(vent);
    }

    // Authentic exposed F1 carbon double-wishbone suspension arms to front & rear hubs!
    for (const [wz, wy, bx] of [[0.88, 0.33, 0.34], [-0.88, 0.38, 0.46]]) {
      for (const [dy, dz] of [[0.09, 0.12], [-0.07, -0.10]]) {
        const arm = createSweptTube(
          [new THREE.Vector3(s * bx, wy + dy * 0.4, wz + dz), new THREE.Vector3(s * 0.78, wy + dy * 0.15, wz)],
          0.022, 6, 8
        );
        bodyPivot.add(new THREE.Mesh(arm, mats.gunmetal));
      }
    }

    // Sharp slanted eagle-eye headlights nestled on the nose shoulders
    const hlBox = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.075, 0.14), mats.grille);
    hlBox.position.set(s * 0.283, 0.346, 1.218);
    hlBox.rotation.set(-0.22, s * 0.44, s * 0.14);
    bodyPivot.add(hlBox);
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.227, 0.045, 0.027), mats.headlight);
    hl.quaternion.copy(hlBox.quaternion);
    hl.position.set(0, 0, 0.073).applyQuaternion(hl.quaternion).add(hlBox.position);
    bodyPivot.add(hl);

    // Individual tail lamp housings frame the three exhausts.
    const cowl = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), mats.secondary);
    cowl.scale.set(0.24, 0.193, 0.215);
    cowl.position.set(s*0.367, 0.566, -1.394);
    bodyPivot.add(cowl);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.275, 0.046, 0.056), mats.taillight);
    tail.position.set(s*0.445, 0.635, -1.568);
    tail.rotation.z = s*0.19;
    bodyPivot.add(tail);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.1, 0.147), mats.gunmetal);
    sill.position.set(s*0.388, 0.259, -1.52);
    sill.rotation.z = s*0.135;
    bodyPivot.add(sill);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.346, 0.024, 0.023), mats.accent);
    lip.position.set(s*0.394, 0.269, -1.597);
    lip.rotation.z = s*0.135;
    bodyPivot.add(lip);
  }
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.129, 0.091), mats.grille);
  diffuser.position.set(0, 0.217, -1.512);
  bodyPivot.add(diffuser);
  for (let i = -2; i <= 2; i++) {
    const vane = new THREE.Mesh(new THREE.BoxGeometry(0.029, 0.126, 0.174), mats.gunmetal);
    vane.position.set(i*0.176, 0.191, -1.56);
    vane.rotation.z = -i*0.12;
    bodyPivot.add(vane);
  }

  // Both pylons, blades and endplates move in their wing's local frame.
  const span = 0.94, sweep = 0.24;
  const bladeGeo = createAirfoilWing({span, chord: 0.32, thickness: 0.05, camber: 0.03, sweep, arch: 0.02});
  const plateGeo = extrudeSide([[-0.2,-0.096],[-0.187,0.104],[-0.095,0.144],[0.19,0.045],[0.2,-0.078]], 0.048, 0.013);
  for (const [pivot,s] of [[wingLeftPivot,-1],[wingRightPivot,1]]) {
    pivot.position.set(s*0.22, 0.78, -1.24);
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.405, 0.19), mats.gunmetal);
    pylon.position.set(s*0.146, -0.061, -0.064);
    pylon.rotation.z = -s*0.315;
    pylon.name = 'pylon';
    pivot.add(pylon);

    const blade = new THREE.Mesh(bladeGeo, mats.secondary);
    blade.position.set(s*0.39,0.118,-0.029);
    blade.rotation.set(0.1,-s*0.05,s*0.124);
    blade.name = 'airfoil';
    blade.castShadow = true;
    pivot.add(blade);

    const end = new THREE.Mesh(plateGeo, mats.primary);
    end.name = 'endplate';
    end.position.set(s*(span/2-0.012),0.01,-sweep);
    blade.add(end);
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.073, 0.046, 0.14), mats.ledAccent);
    led.position.set(0, 0.049, -0.146);
    end.add(led);
    const slash = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.038, 0.287), mats.secondary);
    slash.position.set(s*0.036,0.008,0);
    slash.rotation.x = 0.17;
    end.add(slash);
  }

  // Triple plasma thrusters
  addThrusterPod(bodyPivot, mats, -0.32, 0.46, -1.36, 0.13, thrusterPods, flameMeshes);
  addThrusterPod(bodyPivot, mats,  0.00, 0.56, -1.38, 0.15, thrusterPods, flameMeshes);
  addThrusterPod(bodyPivot, mats,  0.32, 0.46, -1.36, 0.13, thrusterPods, flameMeshes);
  for (const pod of thrusterPods) {
    const r = pod.userData.baseX === 0 ? 0.15 : 0.13;
    const shroud = new THREE.Mesh(new THREE.TorusGeometry(r, 0.022, 7, 20), mats.secondary);
    shroud.position.z = -0.288;
    pod.add(shroud);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(r*0.995, 0.01, 6, 20), mats.accent);
    rim.position.z = -0.326;
    pod.add(rim);
  }
}

// =============================================================================
// CHASSIS #2: 棉花糖 · CLOUD NINE — Smooth Rounded Full-Body Cotton Roadster!
// =============================================================================
function buildCloudNineChassis(bodyPivot, mats, wingLeftPivot, wingRightPivot, thrusterPods, flameMeshes) {
  // Plump, silky, rounded central roadster body (halfW <= 0.68 at axles so inner tires NEVER clip!)
  const cottonStations = [
    { z: -1.44, yBase: 0.42, halfW: 0.64, topH: 0.36, botH: 0.22, crown: 1.05, chine: 0.95, deckPinch: 0.18, cockpitDip: 0.0 },
    { z: -0.84, yBase: 0.44, halfW: 0.68, topH: 0.42, botH: 0.22, crown: 1.00, chine: 0.94, deckPinch: 0.20, cockpitDip: 0.02 },
    { z: -0.25, yBase: 0.40, halfW: 0.72, topH: 0.34, botH: 0.20, crown: 1.05, chine: 0.96, deckPinch: 0.14, cockpitDip: 0.24 },
    { z:  0.35, yBase: 0.39, halfW: 0.72, topH: 0.34, botH: 0.19, crown: 1.02, chine: 0.95, deckPinch: 0.15, cockpitDip: 0.20 },
    { z:  0.84, yBase: 0.38, halfW: 0.66, topH: 0.34, botH: 0.18, crown: 0.95, chine: 0.92, deckPinch: 0.22, cockpitDip: 0.0 },
    { z:  1.34, yBase: 0.32, halfW: 0.62, topH: 0.22, botH: 0.14, crown: 0.92, chine: 0.90, deckPinch: 0.24, cockpitDip: 0.0 },
    { z:  1.56, yBase: 0.27, halfW: 0.40, topH: 0.12, botH: 0.10, crown: 0.95, chine: 0.92, deckPinch: 0.18, cockpitDip: 0.0 },
  ];
  const shell = new THREE.Mesh(loftAutomotiveHull(cottonStations, { longitudinalSegments: 34, radialSegments: 32 }), mats.primary);
  shell.castShadow = true;
  bodyPivot.add(shell);

  // Cute smiling front intake & sky-blue curved chin lip
  const smile = [-1, -0.5, 0, 0.5, 1].map(t =>
    new THREE.Vector3(t*0.232, 0.256 + t*t*0.041, 1.597 - t*t*0.028));
  bodyPivot.add(new THREE.Mesh(createSweptTube(smile, 0.021, 16, 8), mats.grille));

  const frontLip = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.055, 12, 28, Math.PI), mats.secondary);
  frontLip.rotation.x = Math.PI * 0.5;
  frontLip.position.set(0, 0.20, 0.98);
  bodyPivot.add(frontLip);

  for (const s of [-1, 1]) {
    // Lush, softly tapered pearl-white arched side fenders (smoothly curved front tip, ZERO boxy step!)
    const cottonFlankGeo = createArchedFlank(
      [[-1.38, 0.72], [-1.12, 0.84], [-0.84, 0.86], [-0.46, 0.79], [0.00, 0.72], [0.46, 0.74], [0.84, 0.77], [1.14, 0.62], [1.28, 0.36]],
      0.24,
      { frontWheelZ: 0.84, frontWheelY: 0.31, frontArchR: 0.35, rearWheelZ: -0.84, rearWheelY: 0.35, rearArchR: 0.39, bottomY: 0.16, bevel: 0.056 }
    );
    const cottonFlank = new THREE.Mesh(cottonFlankGeo, mats.primary);
    cottonFlank.position.x = s * 0.82;
    cottonFlank.rotation.z = s * 0.055; // Subtle silky roadster tumblehome!
    cottonFlank.castShadow = true;
    bodyPivot.add(cottonFlank);

    // Crisp sky-blue fender arch trim eyebrows sitting cleanly ON the outer arch lips
    addWheelArchLip(bodyPivot, mats.secondary, s * 0.98, 0.31,  0.84, 0.35, 0.022);
    addWheelArchLip(bodyPivot, mats.secondary, s * 0.98, 0.35, -0.84, 0.39, 0.022);

    // Vivid sky-blue & sakura-pink flowing side ribbons gliding cleanly across the outer pearl flank!
    const ribPts = [
      new THREE.Vector3(s * 0.80, 0.64, 1.12),
      new THREE.Vector3(s * 0.99, 0.72, 0.76),
      new THREE.Vector3(s * 1.00, 0.56, 0.00),
      new THREE.Vector3(s * 0.99, 0.78, -0.84),
      new THREE.Vector3(s * 0.88, 0.72, -1.28),
    ];
    bodyPivot.add(new THREE.Mesh(createSweptTube(ribPts, (t) => 0.044 + 0.014 * Math.sin(t * Math.PI), 22, 12), mats.secondary));

    const pinkLine = ribPts.map((p) => new THREE.Vector3(p.x * 1.015, p.y + 0.068, p.z));
    bodyPivot.add(new THREE.Mesh(createSweptTube(pinkLine, 0.026, 20, 8), mats.accent));

    // Cute-cool glossy oval twin headlights mounted cleanly atop the front nose fenders (sparkling from every angle!)
    const bezel = new THREE.Mesh(new THREE.SphereGeometry(0.165, 18, 14), mats.secondary);
    bezel.scale.set(1.10, 0.76, 0.62);
    bezel.position.set(s * 0.56, 0.50, 1.24);
    bezel.rotation.set(0.24, -s * 0.24, 0);
    bodyPivot.add(bezel);

    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.135, 18, 14), mats.headlight);
    lamp.scale.set(1.08, 0.72, 0.56);
    lamp.position.set(s * 0.57, 0.51, 1.29);
    lamp.rotation.set(0.24, -s * 0.24, 0);
    bodyPivot.add(lamp);

    // Rounded cute glowing pink/red tail rings
    const tailRing = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.028, 10, 22), mats.taillight);
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.148, 0.148, 0.145, 24), mats.gunmetal);
    socket.rotation.x = Math.PI/2;
    socket.position.set(s*0.545, 0.56, -1.411);
    bodyPivot.add(socket);
    tailRing.name = 'tail-ring';
    tailRing.position.set(s * 0.545, 0.56, -1.499);
    bodyPivot.add(tailRing);
  }

  // Iconic Cotton Continuous Sweeping Curved Arch Wing!
  const archPts = [
    new THREE.Vector3(-0.88, 0.66, -1.14),
    new THREE.Vector3(-0.72, 1.02, -1.26),
    new THREE.Vector3( 0.00, 1.12, -1.32),
    new THREE.Vector3( 0.72, 1.02, -1.26),
    new THREE.Vector3( 0.88, 0.66, -1.14),
  ];
  const archWing = new THREE.Mesh(createSweptTube(archPts, (t) => 0.085 + 0.03 * Math.sin(t * Math.PI), 28, 14), mats.primary);
  archWing.scale.set(1, 0.85, 1.32);
  archWing.castShadow = true;
  bodyPivot.add(archWing);

  const archGlow = new THREE.Mesh(
    createSweptTube(archPts.map((p) => new THREE.Vector3(p.x * 0.94, p.y - 0.04, p.z - 0.08)), 0.026, 24, 8),
    mats.ledAccent
  );
  bodyPivot.add(archGlow);

  // Deployable smooth aero petal flaps inside the arch
  wingLeftPivot.position.set(-0.36, 0.84, -1.24);
  wingRightPivot.position.set(0.36, 0.84, -1.24);
  for (const [piv, s] of [[wingLeftPivot, -1], [wingRightPivot, 1]]) {
    const petal = new THREE.Mesh(createAirfoilWing({ span: 0.48, chord: 0.22, thickness: 0.04, sweep: 0.06, arch: 0.04 }), mats.secondary);
    petal.position.set(s * 0.14, 0.05, -0.02);
    piv.add(petal);
  }

  addThrusterPod(bodyPivot, mats, -0.28, 0.46, -1.32, 0.15, thrusterPods, flameMeshes);
  addThrusterPod(bodyPivot, mats,  0.28, 0.46, -1.32, 0.15, thrusterPods, flameMeshes);
}

// =============================================================================
// CHASSIS #3: 合金 · TITANIUM MK-IV — Heavy Armored Tank-Kart w/ Bullbar & Roll-Cage!
// =============================================================================
function buildTitaniumChassis(bodyPivot, mats, wingLeftPivot, wingRightPivot, thrusterPods, flameMeshes) {
  // Inner narrower armored core tub (max halfW = 0.70, strictly inside heavy tires!)
  const corePlan = [
    [-0.68,  1.42], [ 0.68,  1.42],
    [ 0.70,  1.05], [ 0.70, -1.20],
    [ 0.66, -1.50], [-0.66, -1.50],
    [-0.70, -1.20], [-0.70,  1.05],
  ];
  const armorCore = new THREE.Mesh(extrudePlan(corePlan, 0.36, 0.036), mats.primary);
  armorCore.position.y = 0.42;
  armorCore.castShadow = true;
  bodyPivot.add(armorCore);

  // Lower dark heavy mechanical chassis frame
  const heavyFrame = new THREE.Mesh(extrudePlan(corePlan, 0.14, 0.02), mats.carbon);
  heavyFrame.scale.set(1.03, 1, 1.02);
  heavyFrame.position.y = 0.22;
  bodyPivot.add(heavyFrame);

  // Sloped armored front hood glacis plate + bold orange center armor hatch
  const hoodSide = [[0.34, 0.76], [1.34, 0.58], [1.44, 0.34], [0.34, 0.34]];
  const hood = new THREE.Mesh(extrudeSide(hoodSide, 0.90, 0.03), mats.primary);
  hood.castShadow = true;
  bodyPivot.add(hood);

  const hatch = new THREE.Mesh(extrudeSide([[0.42, 0.79], [1.24, 0.64], [1.26, 0.56], [0.42, 0.71]], 0.48, 0.015), mats.secondary);
  bodyPivot.add(hatch);

  // SIGNATURE HEAVY STEEL BULLBAR RAMMING BUMPER (Unmistakable Solid/合金 identity!)
  const bullBarPts = [
    new THREE.Vector3(-0.92, 0.28, 1.56),
    new THREE.Vector3(-0.78, 0.60, 1.60),
    new THREE.Vector3( 0.78, 0.60, 1.60),
    new THREE.Vector3( 0.92, 0.28, 1.56),
  ];
  bodyPivot.add(new THREE.Mesh(createSweptTube(bullBarPts, 0.065, 16, 10), mats.gunmetal));
  const lowerBar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.76, 12), mats.secondary);
  lowerBar.rotation.z = Math.PI * 0.5;
  lowerBar.position.set(0, 0.30, 1.62);
  bodyPivot.add(lowerBar);
  for (const sx of [-0.45, 0.45]) {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.36, 10), mats.gunmetal);
    strut.position.set(sx, 0.45, 1.58);
    bodyPivot.add(strut);
  }

  // EXPOSED HEAVY STEEL ROLL-CAGE ARCHES BEHIND COCKPIT!
  const cagePts = [
    new THREE.Vector3(-0.62, 0.60, -0.34),
    new THREE.Vector3(-0.56, 1.24, -0.44),
    new THREE.Vector3( 0.00, 1.30, -0.46),
    new THREE.Vector3( 0.56, 1.24, -0.44),
    new THREE.Vector3( 0.62, 0.60, -0.34),
  ];
  const cage = new THREE.Mesh(createSweptTube(cagePts, 0.056, 20, 10), mats.gunmetal);
  cage.castShadow = true;
  bodyPivot.add(cage);

  // Sculpted armored side fenders WITH TRUE SEMICIRCULAR WHEEL-WELL ARCH CUTOUTS (top strictly >= arch apex + 0.14!)
  for (const s of [-1, 1]) {
    const flankGeo = createArchedFlank(
      [[-1.44, 0.86], [-1.18, 0.94], [-0.88, 0.94], [-0.46, 0.86], [0.42, 0.84], [0.86, 0.85], [1.22, 0.78], [1.42, 0.48]],
      0.28,
      { frontWheelZ: 0.86, frontWheelY: 0.33, frontArchR: 0.37, rearWheelZ: -0.88, rearWheelY: 0.37, rearArchR: 0.41, bottomY: 0.18, bevel: 0.026 }
    );
    const flank = new THREE.Mesh(flankGeo, mats.secondary);
    flank.position.x = s * 0.86;
    flank.castShadow = true;
    bodyPivot.add(flank);

    // Heavy gunmetal armored wheel-arch fender flares
    addWheelArchLip(bodyPivot, mats.gunmetal, s * 1.01, 0.33,  0.86, 0.37, 0.028);
    addWheelArchLip(bodyPivot, mats.gunmetal, s * 1.01, 0.37, -0.88, 0.41, 0.028);

    // Brushed titanium-silver bolted side armor plate + amber tactical marker strip on door flank!
    const doorArmor = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.76), mats.primary);
    doorArmor.position.set(s * 1.01, 0.52, -0.02);
    bodyPivot.add(doorArmor);

    const doorVent = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.14, 0.54), mats.grille);
    doorVent.position.set(s * 1.02, 0.52, -0.02);
    bodyPivot.add(doorVent);

    const sideLed = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.045, 0.48), mats.ledAccent);
    sideLed.position.set(s * 1.025, 0.74, -0.02);
    bodyPivot.add(sideLed);

    // Cage diagonal rear support struts
    const diag = createSweptTube([new THREE.Vector3(s * 0.54, 1.22, -0.44), new THREE.Vector3(s * 0.68, 0.80, -1.24)], 0.045, 8, 8);
    bodyPivot.add(new THREE.Mesh(diag, mats.gunmetal));

    // Tactical twin square armor headlights gleaming boldly above the steel bullbar!
    const lampFrame = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.14), mats.grille);
    lampFrame.position.set(s * 0.64, 0.58, 1.44);
    bodyPivot.add(lampFrame);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.085, 0.06), mats.headlight);
    lamp.position.set(s * 0.64, 0.58, 1.50);
    bodyPivot.add(lamp);

    // Heavy armored tail blocks
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.06), mats.taillight);
    tl.position.set(s * 0.66, 0.66, -1.52);
    bodyPivot.add(tl);
  }

  // Heavy box-section dual armor rear wing flaps
  wingLeftPivot.position.set(-0.34, 0.96, -1.28);
  wingRightPivot.position.set(0.34, 0.96, -1.28);
  for (const [piv, s] of [[wingLeftPivot, -1], [wingRightPivot, 1]]) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.09, 0.42), mats.primary);
    plate.position.set(s * 0.28, 0.10, -0.02);
    plate.castShadow = true;
    piv.add(plate);
    const sidePlate = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.32, 0.48), mats.secondary);
    sidePlate.position.set(s * 0.62, 0.04, -0.02);
    piv.add(sidePlate);
  }

  // FOUR massive industrial pulse cannons!
  addThrusterPod(bodyPivot, mats, -0.46, 0.58, -1.36, 0.135, thrusterPods, flameMeshes);
  addThrusterPod(bodyPivot, mats, -0.18, 0.44, -1.36, 0.135, thrusterPods, flameMeshes);
  addThrusterPod(bodyPivot, mats,  0.18, 0.44, -1.36, 0.135, thrusterPods, flameMeshes);
  addThrusterPod(bodyPivot, mats,  0.46, 0.58, -1.36, 0.135, thrusterPods, flameMeshes);
}

// =============================================================================
// CHASSIS #4: 爆烈 · INFERNO GT — FAITHFUL TO UPLOADED "New 爆烈Red" REFERENCE!!
// Precision semicircular wheel-well widebody (ZERO wheel clipping!) + bold white
// shoulder bands + bright yellow front splitters + angry quad lamps + TWIN
// TOWERING SCULPTED WHITE/RED SHOULDER BOOSTER PODS!
// =============================================================================
function buildInfernoNewBurstChassis(bodyPivot, mats, wingLeftPivot, wingRightPivot, thrusterPods, flameMeshes) {
  // 1. Central lower chassis pan (max halfW = 0.68, strictly inside tires — ZERO rim clipping!)
  const panPlan = [
    [-0.56,  1.48], [ 0.56,  1.48],
    [ 0.68,  1.20], [ 0.68, -1.24],
    [ 0.64, -1.48], [-0.64, -1.48],
    [-0.68, -1.24], [-0.68,  1.20],
  ];
  const blackBase = new THREE.Mesh(extrudePlan(panPlan, 0.10, 0.02), mats.carbon);
  blackBase.position.y = 0.17;
  blackBase.castShadow = true;
  bodyPivot.add(blackBase);

  // Muscular central crimson supercar nose & cockpit spine
  const hoodSide = [
    [-1.40, 0.24],
    [-1.44, 0.66],
    [-0.44, 0.68],
    [-0.24, 0.42],
    [ 0.24, 0.42],
    [ 0.44, 0.72],
    [ 1.20, 0.54],
    [ 1.48, 0.30],
    [ 1.40, 0.18],
  ];
  const centerBody = new THREE.Mesh(extrudeSide(hoodSide, 0.90, 0.038), mats.primary);
  centerBody.castShadow = true;
  bodyPivot.add(centerBody);

  // Crisp flush-molded black hood contour channels separating red spine from white fenders (ZERO poking!)
  for (const s of [-1, 1]) {
    const hoodSeamSide = [
      [0.46, 0.728],
      [1.18, 0.558],
      [1.34, 0.420],
      [1.30, 0.390],
      [1.16, 0.525],
      [0.46, 0.695],
    ];
    const groove = new THREE.Mesh(extrudeSide(hoodSeamSide, 0.048, 0.008), mats.carbon);
    groove.position.x = s * 0.46;
    bodyPivot.add(groove);
  }

  // Bright silver nose shield emblem ("U"-badge style from New爆烈!)
  const noseBadge = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.15, 0.05), mats.metal);
  noseBadge.position.set(0, 0.35, 1.49);
  noseBadge.rotation.x = -0.35;
  bodyPivot.add(noseBadge);

  // Wide black hexagonal center front air dam + crisp continuous white bottom chin outline!
  const grilleMouth = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.21, 0.18), mats.grille);
  grilleMouth.position.set(0, 0.26, 1.38);
  bodyPivot.add(grilleMouth);

  const whiteChin = new THREE.Mesh(
    extrudePlan([
      [-0.58, 1.56], [ 0.58, 1.56], [ 1.02, 1.38], [ 0.98, 1.24],
      [ 0.54, 1.46], [-0.54, 1.46], [-0.98, 1.24], [-1.02, 1.38],
    ], 0.048, 0.01),
    mats.secondary
  );
  whiteChin.position.y = 0.15;
  bodyPivot.add(whiteChin);

  // Left & Right Symmetric New爆烈 Sculpted Arched Fenders + Bold White Stripes + Shoulder Booster Pods!
  for (const s of [-1, 1]) {
    // 2. SIGNATURE BOLD BRIGHT YELLOW FRONT CHIN SPLITTERS!
    const yelPlan = [
      [s * 0.26, 1.54],
      [s * 1.00, 1.37],
      [s * 1.02, 1.18],
      [s * 0.36, 1.28],
    ];
    if (s < 0) yelPlan.reverse();
    const yelLip = new THREE.Mesh(extrudePlan(yelPlan, 0.095, 0.016), mats.accent);
    yelLip.position.y = 0.22;
    yelLip.castShadow = true;
    bodyPivot.add(yelLip);

    // 3. SCULPTED CRIMSON WIDEBODY FLANK WITH EXACT CIRCULAR WHEEL-WELL ARCHES + SPORTS-CAR TUMBLEHOME!
    const flankGeo = createArchedFlank(
      [[-1.44, 0.80], [-1.14, 0.84], [-0.82, 0.84], [-0.42, 0.76], [0.42, 0.76], [0.78, 0.77], [1.14, 0.65], [1.38, 0.36]],
      0.28,
      { frontWheelZ: 0.78, frontWheelY: 0.30, frontArchR: 0.34, rearWheelZ: -0.82, rearWheelY: 0.33, rearArchR: 0.37, bottomY: 0.16, bevel: 0.028 }
    );
    const flank = new THREE.Mesh(flankGeo, mats.primary);
    flank.position.x = s * 0.83;
    flank.rotation.z = s * 0.06; // Sleek inward supercar shoulder tumblehome!
    flank.castShadow = true;
    bodyPivot.add(flank);

    // Crisp carbon fender-well rim lips
    addWheelArchLip(bodyPivot, mats.carbon, s * 0.98, 0.30,  0.78, 0.34, 0.020);
    addWheelArchLip(bodyPivot, mats.carbon, s * 0.98, 0.33, -0.82, 0.37, 0.020);

    // Bold PURE WHITE sculpted racing shoulder band running along the top of the crimson widebody!
    const whiteBandSide = [
      [-0.44, 0.79],
      [ 0.44, 0.79],
      [ 0.80, 0.80],
      [ 1.14, 0.68],
      [ 1.24, 0.58],
      [ 0.78, 0.71],
      [ 0.42, 0.71],
      [-0.44, 0.71],
    ];
    const whiteBand = new THREE.Mesh(extrudeSide(whiteBandSide, 0.24, 0.016), mats.secondary);
    whiteBand.position.x = s * 0.76;
    whiteBand.castShadow = true;
    bodyPivot.add(whiteBand);

    // SIGNATURE UPWARD-SWEEPING DIAGONAL SIDE AIR-INTAKE WEDGE (exact New爆烈Red side graphics!)
    const scoopSide = [
      [-0.42, 0.68],
      [-0.14, 0.68],
      [ 0.36, 0.34],
      [ 0.32, 0.22],
      [-0.36, 0.44],
    ];
    const doorScoop = new THREE.Mesh(extrudeSide(scoopSide, 0.055, 0.01), mats.grille);
    doorScoop.position.x = s * 0.965;
    doorScoop.rotation.z = s * 0.06;
    bodyPivot.add(doorScoop);

    // Sharp silver-white aero intake divider blade bisecting the upward side wedge
    const scoopBlade = new THREE.Mesh(extrudeSide([[-0.34, 0.58], [0.30, 0.29], [0.28, 0.26], [-0.36, 0.54]], 0.068, 0.006), mats.secondary);
    scoopBlade.position.x = s * 0.97;
    scoopBlade.rotation.z = s * 0.06;
    bodyPivot.add(scoopBlade);

    // 4. FIERCE ANGRY QUAD-LENS HEADLIGHTS boldly angled in the front red fenders!
    const hlCavity = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.13, 0.12), mats.grille);
    hlCavity.position.set(s * 0.68, 0.45, 1.34);
    hlCavity.rotation.set(0.22, -s * 0.18, -s * 0.14);
    bodyPivot.add(hlCavity);

    for (const offset of [-0.105, 0.105]) {
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.155, 0.06, 0.048), mats.headlight);
      eye.position.set(s * 0.68 + offset, 0.455, 1.39);
      eye.rotation.set(0.22, -s * 0.18, -s * 0.14);
      bodyPivot.add(eye);
    }

    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, 0.06), mats.accent);
    brow.position.set(s * 0.68, 0.385, 1.36);
    brow.rotation.set(0.22, -s * 0.18, -s * 0.14);
    bodyPivot.add(brow);

    // 5. SLEEK TAPERED "New爆烈Red" TWIN REAR SHOULDER BOOSTER PODS!
    const piv = s < 0 ? wingLeftPivot : wingRightPivot;
    piv.position.set(s * 0.74, 0.74, -0.78);

    const podStations = [
      { z: -0.76, yBase: 0.28, halfW: 0.17, topH: 0.34, botH: 0.20, crown: 0.56, chine: 0.54, deckPinch: 0.36, cockpitDip: 0.0 },
      { z: -0.32, yBase: 0.24, halfW: 0.20, topH: 0.31, botH: 0.20, crown: 0.58, chine: 0.55, deckPinch: 0.32, cockpitDip: 0.0 },
      { z:  0.18, yBase: 0.18, halfW: 0.20, topH: 0.22, botH: 0.18, crown: 0.62, chine: 0.58, deckPinch: 0.28, cockpitDip: 0.0 },
      { z:  0.52, yBase: 0.06, halfW: 0.16, topH: 0.08, botH: 0.10, crown: 0.70, chine: 0.65, deckPinch: 0.22, cockpitDip: 0.0 },
    ];
    const sleekPod = new THREE.Mesh(loftAutomotiveHull(podStations, { longitudinalSegments: 16, radialSegments: 18 }), mats.secondary);
    sleekPod.castShadow = true;
    piv.add(sleekPod);

    // Bold crimson aerodynamic outer crest running along the upper edge of the white shoulder pod!
    const crestStripe = new THREE.Mesh(extrudeSide([[-0.74, 0.58], [0.14, 0.42], [0.42, 0.18], [0.34, 0.12], [-0.70, 0.48]], 0.10, 0.014), mats.primary);
    crestStripe.position.x = s * 0.095;
    piv.add(crestStripe);

    // Yellow intake collar + glowing icy-cyan upper turbine eye (exact New爆烈 shoulder vent detail!)
    const podVent = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.12), mats.grille);
    podVent.position.set(0, 0.32, 0.32);
    podVent.rotation.x = 0.46;
    piv.add(podVent);

    const podCore = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.065, 0.06), mats.headlight);
    podCore.position.set(0, 0.33, 0.37);
    podCore.rotation.x = 0.46;
    piv.add(podCore);

    const podYel = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.038, 0.18), mats.accent);
    podYel.position.set(0, 0.23, 0.33);
    podYel.rotation.x = 0.35;
    piv.add(podYel);

    // Vertical red LED rear taillight blades
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.16, 0.05), mats.taillight);
    tl.position.set(0, 0.38, -0.78);
    piv.add(tl);
  }

  // Massive recessed twin turbo cannons nestled cleanly between the towering shoulder pods!
  addThrusterPod(bodyPivot, mats, -0.34, 0.50, -1.36, 0.18, thrusterPods, flameMeshes);
  addThrusterPod(bodyPivot, mats,  0.34, 0.50, -1.36, 0.18, thrusterPods, flameMeshes);
}

// =============================================================================
// CHASSIS #5: 游侠 · PHANTOM R — Ultra-Low Le-Mans Catamaran Nose + Dorsal Shark Fin!
// =============================================================================
function buildPhantomChassis(bodyPivot, mats, wingLeftPivot, wingRightPivot, thrusterPods, flameMeshes) {
  // Narrow stealth floor strictly inside wheel track (halfW <= 0.66)
  const floor = new THREE.Mesh(
    extrudePlan([[-0.60, 1.50], [0.60, 1.50], [0.66, 0.72], [0.66, -1.34], [0.60, -1.50], [-0.60, -1.50], [-0.66, -1.34], [-0.66, 0.72]], 0.06, 0.015),
    mats.carbon
  );
  floor.position.y = 0.15;
  bodyPivot.add(floor);

  const center = new THREE.Mesh(
    extrudeSide([[-1.44, 0.20], [-1.42, 0.54], [-0.36, 0.66], [-0.22, 0.38], [0.22, 0.38], [0.40, 0.58], [1.14, 0.36], [1.24, 0.22]], 0.68, 0.032),
    mats.primary
  );
  center.castShadow = true;
  bodyPivot.add(center);

  // SIGNATURE CATAMARAN SPLIT-FENDER LONG PONTOONS WITH TRUE LMP1 SCULPTED WHEEL-ARCH CUTOUTS!
  for (const s of [-1, 1]) {
    const pontoonGeo = createArchedFlank(
      [[-1.44, 0.76], [-1.14, 0.82], [-0.86, 0.82], [-0.44, 0.66], [0.00, 0.62], [0.46, 0.68], [0.84, 0.74], [1.22, 0.56], [1.58, 0.28]],
      0.28,
      { frontWheelZ: 0.84, frontWheelY: 0.29, frontArchR: 0.33, rearWheelZ: -0.86, rearWheelY: 0.33, rearArchR: 0.37, bottomY: 0.15, bevel: 0.026 }
    );
    const pontoon = new THREE.Mesh(pontoonGeo, mats.primary);
    pontoon.position.x = s * 0.78;
    pontoon.castShadow = true;
    bodyPivot.add(pontoon);

    // Glowing cyan wheel-arch racing trim lips sitting cleanly on outer pontoon surface
    addWheelArchLip(bodyPivot, mats.ledAccent, s * 0.945, 0.29,  0.84, 0.33, 0.016);
    addWheelArchLip(bodyPivot, mats.ledAccent, s * 0.945, 0.33, -0.86, 0.37, 0.016);

    const cyanBlade = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.04, 0.86), mats.ledAccent);
    cyanBlade.position.set(s * 0.94, 0.52, 0.0);
    bodyPivot.add(cyanBlade);

    const slit = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.038, 0.06), mats.ledAccent);
    slit.position.set(s * 0.78, 0.34, 1.56);
    slit.rotation.z = -s * 0.18;
    bodyPivot.add(slit);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.048, 0.05), mats.taillight);
    tl.position.set(s * 0.76, 0.56, -1.46);
    bodyPivot.add(tl);
  }

  // MASSIVE CENTRAL LE-MANS DORSAL SHARK FIN (unmistakable side & rear silhouette!)
  const sharkSide = [
    [-1.46, 0.52],
    [-1.40, 1.18],
    [-0.48, 1.003],
    [-0.33, 0.62],
  ];
  const sharkFin = new THREE.Mesh(extrudeSide(sharkSide, 0.06, 0.012), mats.secondary);
  sharkFin.name = 'dorsal-fin';
  sharkFin.castShadow = true;
  bodyPivot.add(sharkFin);

  // Glowing cyan laser ridge tracing the exact top spine of the dorsal shark fin!
  const finEdge = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.042, 0.94), mats.ledAccent);
  finEdge.position.set(0, 1.099, -0.94);
  finEdge.rotation.x = 0.19;
  bodyPivot.add(finEdge);

  // Ultra-wide low-slung stealth split rear blades
  wingLeftPivot.position.set(-0.24, 0.76, -1.36);
  wingRightPivot.position.set(0.24, 0.76, -1.36);
  for (const [piv, s] of [[wingLeftPivot, -1], [wingRightPivot, 1]]) {
    const blade = new THREE.Mesh(createAirfoilWing({ span: 0.92, chord: 0.30, thickness: 0.04, sweep: 0.18, arch: -0.02 }), mats.carbon);
    blade.position.set(s * 0.44, 0.06, 0);
    blade.castShadow = true;
    piv.add(blade);
    const ep = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.36), mats.ledAccent);
    ep.position.set(s * 0.90, 0.04, -0.04);
    piv.add(ep);
  }

  addThrusterPod(bodyPivot, mats, -0.26, 0.44, -1.36, 0.14, thrusterPods, flameMeshes);
  addThrusterPod(bodyPivot, mats,  0.26, 0.44, -1.36, 0.14, thrusterPods, flameMeshes);
}

// =============================================================================
// CHASSIS #6: 极光 · SOLARIS ZERO — Futuristic Concept Aero-Shroud + ION HALO RING!
// =============================================================================
function buildSolarisChassis(bodyPivot, mats, wingLeftPivot, wingRightPivot, thrusterPods, flameMeshes) {
  // Sleek tapered futuristic gold-and-obsidian dart monocoque (halfW <= 0.66 at axles -> ZERO inner rub!)
  const dartStations = [
    { z: -1.48, yBase: 0.44, halfW: 0.58, topH: 0.34, botH: 0.18, crown: 0.78, chine: 0.70, deckPinch: 0.30, cockpitDip: 0.0 },
    { z: -0.86, yBase: 0.42, halfW: 0.64, topH: 0.40, botH: 0.18, crown: 0.76, chine: 0.72, deckPinch: 0.34, cockpitDip: 0.0 },
    { z: -0.15, yBase: 0.38, halfW: 0.76, topH: 0.32, botH: 0.17, crown: 0.82, chine: 0.76, deckPinch: 0.20, cockpitDip: 0.22 },
    { z:  0.42, yBase: 0.38, halfW: 0.72, topH: 0.32, botH: 0.16, crown: 0.74, chine: 0.70, deckPinch: 0.26, cockpitDip: 0.16 },
    { z:  0.96, yBase: 0.34, halfW: 0.56, topH: 0.24, botH: 0.12, crown: 0.68, chine: 0.68, deckPinch: 0.32, cockpitDip: 0.0 },
    { z:  1.62, yBase: 0.26, halfW: 0.34, topH: 0.10, botH: 0.06, crown: 0.74, chine: 0.72, deckPinch: 0.20, cockpitDip: 0.0 },
  ];
  const body = new THREE.Mesh(loftAutomotiveHull(dartStations, { longitudinalSegments: 30, radialSegments: 26 }), mats.primary);
  body.castShadow = true;
  bodyPivot.add(body);

  // Sleek curved emerald aurora core crest gliding flush along the golden dart nose (zero poke-through!)
  const crestPts = [
    new THREE.Vector3(0, 0.69, 0.50),
    new THREE.Vector3(0, 0.59, 0.96),
    new THREE.Vector3(0, 0.48, 1.32),
    new THREE.Vector3(0, 0.37, 1.58),
  ];
  bodyPivot.add(new THREE.Mesh(createSweptTube(crestPts, (t) => 0.032 * (1 - t * 0.35), 16, 10), mats.ledAccent));

  // Full-width futuristic glowing aurora LED visor lightbar across the front nose!
  const barPts = [
    new THREE.Vector3(-0.72, 0.34, 1.24),
    new THREE.Vector3(-0.36, 0.32, 1.54),
    new THREE.Vector3( 0.00, 0.31, 1.62),
    new THREE.Vector3( 0.36, 0.32, 1.54),
    new THREE.Vector3( 0.72, 0.34, 1.24),
  ];
  bodyPivot.add(new THREE.Mesh(createSweptTube(barPts, 0.036, 20, 8), mats.ledAccent));

  // Floating mid-waist obsidian aero wings (strictly between wheels!) + floating semi-enclosed wheel shrouds!
  for (const s of [-1, 1]) {
    // Sleek obsidian side aero wing blade strictly between z = -0.44 and z = +0.46 (ZERO wheel clipping!)
    const wingBladePlan = [[s * 0.56, 0.46], [s * 1.04, 0.28], [s * 1.04, -0.32], [s * 0.58, -0.44]];
    if (s < 0) wingBladePlan.reverse();
    const wingBlade = new THREE.Mesh(extrudePlan(wingBladePlan, 0.11, 0.022), mats.secondary);
    wingBlade.position.y = 0.34;
    wingBlade.castShadow = true;
    bodyPivot.add(wingBlade);

    // Glowing emerald side wing tip strip
    const sideGlow = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.58), mats.ledAccent);
    sideGlow.position.set(s * 1.04, 0.36, -0.02);
    bodyPivot.add(sideGlow);

    // Floating futuristic aero wheel canopy arches (hovering cleanly with 4cm clearance above each tire!)
    for (const [wz, wy, sr, bx] of [[0.86, 0.32, 0.41, 0.48], [-0.86, 0.36, 0.45, 0.52]]) {
      const shroud = new THREE.Mesh(
        new THREE.TorusGeometry(sr, 0.048, 12, 26, Math.PI * 1.06),
        mats.secondary
      );
      shroud.rotation.y = Math.PI * 0.5;
      shroud.rotation.z = -0.03;
      shroud.position.set(s * 0.87, wy, wz);
      shroud.castShadow = true;
      bodyPivot.add(shroud);

      const trim = new THREE.Mesh(new THREE.TorusGeometry(sr + 0.014, 0.018, 8, 26, Math.PI * 0.96), mats.ledAccent);
      trim.rotation.y = Math.PI * 0.5;
      trim.position.set(s * 0.90, wy, wz);
      bodyPivot.add(trim);

      // Cantilever strut anchoring the floating shroud to the monocoque cleanly above the wheel hub
      const strut = createSweptTube(
        [new THREE.Vector3(s * bx, wy + 0.24, wz), new THREE.Vector3(s * 0.86, wy + sr - 0.02, wz)],
        0.028, 6, 8
      );
      bodyPivot.add(new THREE.Mesh(strut, mats.gunmetal));
    }
  }

  // SIGNATURE FLOATING GOLDEN + EMERALD ION HALO RING AT REAR!
  const haloGroup = new THREE.Group();
  haloGroup.position.set(0, 0.72, -1.44);
  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.075, 16, 40), mats.primary);
  outerRing.scale.set(1.26, 0.78, 1.0);
  outerRing.castShadow = true;
  const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.032, 12, 36), mats.ledAccent);
  innerRing.scale.set(1.26, 0.78, 1.0);
  haloGroup.add(outerRing, innerRing);
  bodyPivot.add(haloGroup);

  // Deployable side aurora wing fins
  wingLeftPivot.position.set(-0.66, 0.72, -1.40);
  wingRightPivot.position.set(0.66, 0.72, -1.40);
  for (const [piv, s] of [[wingLeftPivot, -1], [wingRightPivot, 1]]) {
    const fin = new THREE.Mesh(createAirfoilWing({ span: 0.44, chord: 0.24, thickness: 0.04, sweep: 0.14 }), mats.primary);
    fin.position.set(s * 0.24, 0.04, 0);
    fin.rotation.z = -s * 0.22;
    piv.add(fin);
  }

  addThrusterPod(bodyPivot, mats, -0.26, 0.66, -1.36, 0.14, thrusterPods, flameMeshes);
  addThrusterPod(bodyPivot, mats,  0.26, 0.66, -1.36, 0.14, thrusterPods, flameMeshes);
}

// =============================================================================
// MAIN UNIFIED BUILDER ENTRYPOINT
// =============================================================================
export function buildKartModel(kartConfig, textureFactory) {
  const root = new THREE.Group();
  root.name = `kart_${kartConfig.id}`;

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'bodyPivot';
  root.add(bodyPivot);

  const bp = kartConfig.blueprint;
  const mats = makeMaterials(kartConfig, textureFactory);

  const wingLeftPivot = new THREE.Group();
  const wingRightPivot = new THREE.Group();
  bodyPivot.add(wingLeftPivot, wingRightPivot);

  const thrusterPods = [];
  const flameMeshes = [];

  // Dispatch to each kart's completely distinct bespoke 3D architecture!
  let wheelLayout;
  let cockpitOpts = {};
  switch (kartConfig.id) {
    case 'vanguard':
      buildVanguardChassis(bodyPivot, mats, wingLeftPivot, wingRightPivot, thrusterPods, flameMeshes);
      wheelLayout = [
        { x: -0.86, z:  0.88, r: 0.33, w: 0.28, front: true },
        { x:  0.86, z:  0.88, r: 0.33, w: 0.28, front: true },
        { x: -0.90, z: -0.88, r: 0.38, w: 0.34, front: false },
        { x:  0.90, z: -0.88, r: 0.38, w: 0.34, front: false },
      ];
      cockpitOpts = { seatY: 0.46, seatZ: -0.06, wheelZ: 0.34, windscreenZ: 0.48 };
      break;

    case 'cloudnine':
      buildCloudNineChassis(bodyPivot, mats, wingLeftPivot, wingRightPivot, thrusterPods, flameMeshes);
      wheelLayout = [
        { x: -0.86, z:  0.84, r: 0.31, w: 0.26, front: true },
        { x:  0.86, z:  0.84, r: 0.31, w: 0.26, front: true },
        { x: -0.88, z: -0.84, r: 0.35, w: 0.32, front: false },
        { x:  0.88, z: -0.84, r: 0.35, w: 0.32, front: false },
      ];
      cockpitOpts = { seatY: 0.48, seatZ: -0.06, wheelZ: 0.34, windscreenZ: 0.50 };
      break;

    case 'titanium':
      buildTitaniumChassis(bodyPivot, mats, wingLeftPivot, wingRightPivot, thrusterPods, flameMeshes);
      wheelLayout = [
        { x: -0.92, z:  0.86, r: 0.33, w: 0.30, front: true },
        { x:  0.92, z:  0.86, r: 0.33, w: 0.30, front: true },
        { x: -0.94, z: -0.88, r: 0.37, w: 0.36, front: false },
        { x:  0.94, z: -0.88, r: 0.37, w: 0.36, front: false },
      ];
      cockpitOpts = { seatY: 0.52, seatZ: -0.08, wheelZ: 0.32, windscreenZ: 0.46 };
      break;

    case 'inferno':
      buildInfernoNewBurstChassis(bodyPivot, mats, wingLeftPivot, wingRightPivot, thrusterPods, flameMeshes);
      // Compact supercar wheels tucked cleanly inside the sculpted semicircular wheel wells!
      wheelLayout = [
        { x: -0.88, z:  0.78, r: 0.30, w: 0.25, front: true },
        { x:  0.88, z:  0.78, r: 0.30, w: 0.25, front: true },
        { x: -0.90, z: -0.82, r: 0.33, w: 0.29, front: false },
        { x:  0.90, z: -0.82, r: 0.33, w: 0.29, front: false },
      ];
      cockpitOpts = { seatY: 0.48, seatZ: -0.08, wheelZ: 0.32, windscreenZ: 0.46 };
      break;

    case 'phantom':
      buildPhantomChassis(bodyPivot, mats, wingLeftPivot, wingRightPivot, thrusterPods, flameMeshes);
      wheelLayout = [
        { x: -0.84, z:  0.84, r: 0.29, w: 0.25, front: true },
        { x:  0.84, z:  0.84, r: 0.29, w: 0.25, front: true },
        { x: -0.86, z: -0.86, r: 0.33, w: 0.30, front: false },
        { x:  0.86, z: -0.86, r: 0.33, w: 0.30, front: false },
      ];
      cockpitOpts = { seatY: 0.44, seatZ: -0.06, wheelZ: 0.34, windscreenZ: 0.46 };
      break;

    default: // solaris
      buildSolarisChassis(bodyPivot, mats, wingLeftPivot, wingRightPivot, thrusterPods, flameMeshes);
      wheelLayout = [
        { x: -0.86, z:  0.86, r: 0.32, w: 0.26, front: true },
        { x:  0.86, z:  0.86, r: 0.32, w: 0.26, front: true },
        { x: -0.88, z: -0.86, r: 0.36, w: 0.32, front: false },
        { x:  0.88, z: -0.86, r: 0.36, w: 0.32, front: false },
      ];
      cockpitOpts = { seatY: 0.47, seatZ: -0.06, wheelZ: 0.34, windscreenZ: 0.48 };
      break;
  }

  const { driverTorso, driverHead, steeringWheelPivot, updateArms } = buildDriverAndCockpit(bodyPivot, kartConfig, mats, textureFactory, cockpitOpts);
  const { frontSteerPivots, wheelSpinMeshes } = buildWheels(root, kartConfig, mats, wheelLayout, textureFactory);
  combineFixedParts(bodyPivot);
  combineFixedParts(steeringWheelPivot);

  // Store baseline wing pivot transforms for clean transform-boost deployment!
  const wlBase = wingLeftPivot.position.clone();
  const wrBase = wingRightPivot.position.clone();

  // Contact AO Shadow (polygonOffset prevents road Z-fighting)
  const contactShadowTex = textureFactory.getContactShadowTexture();
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(bp.width * 1.38, bp.length * 1.24),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    })
  );
  shadowPlane.name = 'contact-shadow';
  shadowPlane.rotation.x = -Math.PI * 0.5;
  shadowPlane.position.y = 0.055;
  root.add(shadowPlane);

  const auraMesh = new THREE.Mesh(
    new THREE.TorusGeometry(1.56, 0.045, 12, 36),
    new THREE.MeshBasicMaterial({
      color: kartConfig.skill.color,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  auraMesh.rotation.x = Math.PI * 0.5;
  auraMesh.position.y = 0.30;
  bodyPivot.add(auraMesh);

  let deployLerp = 0;
  let flameTime = 0;
  const pal = kartConfig.palette;

  return {
    root,
    bodyPivot,
    thrusterPods,
    flameMeshes,
    wingLeftPivot,
    wingRightPivot,
    driverHead,
    driverTorso,
    steeringWheelPivot,
    frontSteerPivots,
    wheelSpinMeshes,
    auraMesh,
    updateVisuals(dt, state) {
      const {
        speed = 0,
        steer = 0,
        slipAngle = 0,
        isDrifting = false,
        boostIntensity = 0,
        boostMode = 'none',
        skillActive = false,
        airborne = false,
      } = state;

      flameTime += dt * 26;

      for (const w of wheelSpinMeshes) {
        w.mesh.rotation.x += (speed * dt) / w.radius;
      }

      const visualSteer = isDrifting
        ? THREE.MathUtils.clamp(steer * 0.36 - slipAngle * 0.5, -0.52, 0.52)
        : steer * 0.42;
      for (const p of frontSteerPivots) {
        p.rotation.y += (visualSteer - p.rotation.y) * Math.min(1, dt * 14);
      }
      steeringWheelPivot.rotation.z = -visualSteer * 1.3;

      const targetRoll = THREE.MathUtils.clamp(-steer * 0.055 - slipAngle * 0.12, -0.16, 0.16);
      const targetPitch = airborne ? -0.07 : THREE.MathUtils.clamp(-boostIntensity * 0.035, -0.06, 0.03);
      bodyPivot.rotation.z += (targetRoll - bodyPivot.rotation.z) * Math.min(1, dt * 10);
      bodyPivot.rotation.x += (targetPitch - bodyPivot.rotation.x) * Math.min(1, dt * 9);
      bodyPivot.position.y = 0;

      const headTargetY = THREE.MathUtils.clamp(steer * 0.35 + slipAngle * 0.32, -0.48, 0.48);
      const torsoLeanZ = THREE.MathUtils.clamp(-steer * 0.14 - slipAngle * 0.18, -0.24, 0.24);
      const torsoPitchX = boostIntensity > 0.2 ? 0.14 : 0.02;
      driverHead.rotation.y += (headTargetY - driverHead.rotation.y) * Math.min(1, dt * 9);
      driverTorso.rotation.z += (torsoLeanZ - driverTorso.rotation.z) * Math.min(1, dt * 9);
      driverTorso.rotation.x += (torsoPitchX - driverTorso.rotation.x) * Math.min(1, dt * 8);

      updateArms?.();

      // Smooth KartRider Nitro wing/pod transformation relative to each chassis's bespoke baseline!
      const targetDeploy = boostIntensity > 0.08 || skillActive ? 1.0 : 0.0;
      deployLerp += (targetDeploy - deployLerp) * Math.min(1, dt * 9.5);

      const isShoulderPod = kartConfig.id === 'inferno';
      wingLeftPivot.position.set(wlBase.x - deployLerp * (isShoulderPod ? 0.16 : 0.12), wlBase.y + deployLerp * 0.06, wlBase.z - deployLerp * (isShoulderPod ? 0.12 : 0.04));
      wingRightPivot.position.set(wrBase.x + deployLerp * (isShoulderPod ? 0.16 : 0.12), wrBase.y + deployLerp * 0.06, wrBase.z - deployLerp * (isShoulderPod ? 0.12 : 0.04));
      wingLeftPivot.rotation.z = deployLerp * (isShoulderPod ? 0.14 : 0.20);
      wingRightPivot.rotation.z = -deployLerp * (isShoulderPod ? 0.14 : 0.20);

      for (const pod of thrusterPods) {
        const u = pod.userData;
        pod.position.z = u.baseZ - deployLerp * 0.22;
        pod.position.x = u.baseX * (1 + deployLerp * 0.12);
        pod.position.y = u.baseY + deployLerp * 0.04;
      }

      if (boostMode === 'mini') {
        mats.flameOuter.color.set('#ff6b1a');
        mats.flameCore.color.set('#fff3c4');
      } else if (boostMode === 'cww' || boostMode === 'super') {
        mats.flameOuter.color.set('#a855f7');
        mats.flameCore.color.set('#d4faff');
      } else if (boostMode === 'skill') {
        mats.flameOuter.color.set(kartConfig.skill.color);
        mats.flameCore.color.set('#ffffff');
      } else {
        mats.flameOuter.color.set(pal.flameOuter);
        mats.flameCore.color.set(pal.flameCore);
      }

      const showFlame = boostIntensity > 0.06;
      const flicker = 0.88 + Math.sin(flameTime * 2.1) * 0.14 + Math.cos(flameTime * 3.7) * 0.08;
      for (const fg of flameMeshes) {
        fg.visible = showFlame;
        if (showFlame) {
          const sLen = (0.55 + boostIntensity * 0.90) * flicker;
          const sRad = 0.78 + boostIntensity * 0.28;
          fg.scale.set(sRad, sRad, sLen);
        }
      }

      if (skillActive) {
        auraMesh.visible = true;
        auraMesh.material.opacity = 0.50 + Math.sin(flameTime * 0.7) * 0.18;
        const sc = 1.0 + Math.sin(flameTime * 0.5) * 0.1;
        auraMesh.scale.set(sc, sc, 1);
      } else {
        auraMesh.visible = false;
      }
    },
  };
}
