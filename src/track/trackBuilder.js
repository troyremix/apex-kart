import * as THREE from 'three';
import { buildHighwayTown } from './highwayTown.js';

/**
 * Builds complete 3D stereoscopic track geometry, 3D beveled curbs, guardrails,
 * elevated bridge piers, shortcuts, animated boost pads, jump ramps, start gantry,
 * terrain/ocean/lava/cloud plane, and high-craft thematic landmarks.
 */
export function buildTrackWorld(trackSpline, textureFactory, propBuilder) {
  const cfg = trackSpline.config;
  const group = new THREE.Group();
  const harbour = cfg.id === 'highway';
  group.name = `track_world_${cfg.id}`;

  const animatedItems = [];

  // -------------------------------------------------------
  // 1. MAIN ROAD RIBBON + UNDERSIDE STRUCTURAL DECK
  // -------------------------------------------------------
  const roadTex = textureFactory.getRoadTextures(cfg.theme);
  const roadMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: roadTex.map,
    roughnessMap: roadTex.roughnessMap,
    roughness: harbour ? 0.97 : cfg.theme === 'neotokyo' || cfg.theme === 'glacier' || cfg.theme === 'celestial' ? 0.35 : 0.78,
    metalness: cfg.theme === 'celestial' ? 0.28 : cfg.theme === 'neotokyo' ? 0.22 : 0.06,
    envMapIntensity: harbour ? 0.46 : cfg.theme === 'neotokyo' || cfg.theme === 'glacier' ? 1.45 : 0.9,
  });

  const deckMat = new THREE.MeshStandardMaterial({
    color: cfg.theme === 'celestial' ? '#312e81' : cfg.theme === 'sakura' ? '#523b42' : '#263042',
    roughness: 0.7,
    metalness: 0.25,
  });

  const mainRoadMesh = buildRibbonGeometry(trackSpline.samples, true, {
    widthScale: 1.0,
    vRepeatMeters: 16,
    deckThickness: 1.35,
  });
  const roadSurface = new THREE.Mesh(mainRoadMesh.topGeo, roadMat);
  roadSurface.receiveShadow = true;
  group.add(roadSurface);

  const roadUnder = new THREE.Mesh(mainRoadMesh.underGeo, deckMat);
  roadUnder.receiveShadow = true;
  group.add(roadUnder);

  // -------------------------------------------------------
  // 2. 3D BEVELED RUMBLE CURBS + CURVED GUARDRAILS
  // -------------------------------------------------------
  const curbTex = textureFactory.getCurbTexture(cfg.curbColors[0], cfg.curbColors[1]);
  const curbMat = new THREE.MeshStandardMaterial({
    map: curbTex,
    roughness: 0.55,
    metalness: 0.1,
  });
  const railMat = harbour ? new THREE.MeshStandardMaterial({color: '#c0ced3', roughness: 0.63}) : textureFactory.createStylizedClearcoatMaterial({
    color: cfg.theme === 'neotokyo' ? '#101829' : cfg.theme === 'caldera' ? '#2c2224' : '#e2e8f0',
    metalness: 0.45,
    roughness: 0.28,
    clearcoat: 0.7,
    rimColor: cfg.accent,
    rimStrength: 0.25,
  });
  const railGlowMat = harbour ? new THREE.MeshStandardMaterial({color: '#195180', roughness: 0.47}) : new THREE.MeshStandardMaterial({
    color: cfg.accent,
    emissive: cfg.accent,
    emissiveIntensity: 1.9,
    roughness: 0.2,
  });

  for (const side of [-1, 1]) {
    const curbGeo = buildSideExtrusion(trackSpline.samples, true, side, [
      { out: 0.0, y: 0.01 },
      { out: 0.22, y: 0.14 },
      { out: 1.05, y: 0.16 },
      { out: 1.25, y: -0.25 },
    ], 10);
    const curbMesh = new THREE.Mesh(curbGeo, curbMat);
    curbMesh.receiveShadow = true;
    curbMesh.castShadow = true;
    group.add(curbMesh);

    // Build guardrails ONLY where sample.hasWalls is true (so no-wall danger zones stay thrillingly open!)
    const railSegments = extractWallRuns(trackSpline.samples);
    for (const run of railSegments) {
      const railGeo = buildSideExtrusion(run, false, side, [
        { out: 1.05, y: 0.12 },
        { out: 1.12, y: 1.18 },
        { out: 1.48, y: 1.24 },
        { out: 1.52, y: 0.05 },
      ], 14);
      const railMesh = new THREE.Mesh(railGeo, railMat);
      railMesh.castShadow = true;
      railMesh.receiveShadow = true;
      group.add(railMesh);

      // Luminous accent light strip embedded along upper guardrail face
      const stripGeo = buildSideExtrusion(run, false, side, [
        { out: 1.02, y: 0.78 },
        { out: 1.02, y: 1.02 },
      ], 14);
      group.add(new THREE.Mesh(stripGeo, railGlowMat));
    }
  }

  // -------------------------------------------------------
  // 3. SHORTCUT BRANCH ROADS
  // -------------------------------------------------------
  for (const sc of trackSpline.shortcuts) {
    const scTex = sc.surface === 'boost'
      ? textureFactory.getBoostPadTexture()
      : sc.surface === 'offroad'
        ? textureFactory.getCurbTexture('#d4a373', '#bc8a5f')
        : roadTex.map;
    const scMat = new THREE.MeshStandardMaterial({
      map: scTex,
      emissive: sc.surface === 'boost' ? cfg.accent : '#000000',
      emissiveIntensity: sc.surface === 'boost' ? 0.55 : 0,
      roughness: sc.surface === 'ice' ? 0.25 : 0.75,
    });
    const scMesh = buildRibbonGeometry(sc.samples, false, {
      widthScale: 1.0,
      vRepeatMeters: 12,
      deckThickness: 1.0,
    });
    const top = new THREE.Mesh(scMesh.topGeo, scMat);
    top.receiveShadow = true;
    group.add(top);
    group.add(new THREE.Mesh(scMesh.underGeo, deckMat));
  }

  // -------------------------------------------------------
  // 4. ELEVATED BRIDGE PIERS + DIRECTIONAL CORNER CHEVRON BOARDS
  // -------------------------------------------------------
  const pierMat = new THREE.MeshStandardMaterial({
    color: cfg.theme === 'celestial' ? '#4338ca' : '#334155',
    roughness: 0.65,
    metalness: 0.25,
  });
  const pierStep = Math.floor(trackSpline.sampleCount / 46);
  for (let i = 0; i < trackSpline.sampleCount; i += pierStep) {
    const s = trackSpline.samples[i];
    const h = s.pos.y - cfg.groundY;
    if (h > 5.5 && cfg.theme !== 'celestial') {
      // CRITICAL: Ensure this bridge pier NEVER lands on top of a lower road deck at an overpass crossing!
      let hitsLowerRoad = false;
      const N = trackSpline.sampleCount;
      for (let j = 0; j < N; j += 4) {
        const idxDiff = Math.min(Math.abs(i - j), N - Math.abs(i - j));
        if (idxDiff < 45) continue;
        const other = trackSpline.samples[j];
        const dx = s.pos.x - other.pos.x;
        const dz = s.pos.z - other.pos.z;
        const safeR = other.halfWidth + 5.5;
        if (dx * dx + dz * dz < safeR * safeR) {
          hitsLowerRoad = true;
          break;
        }
      }
      if (hitsLowerRoad) continue;

      const pierPts = [
        new THREE.Vector2(2.4, 0),
        new THREE.Vector2(1.75, h * 0.18),
        new THREE.Vector2(1.35, h * 0.88),
        new THREE.Vector2(2.3, h - 1.0),
      ];
      const pier = new THREE.Mesh(new THREE.LatheGeometry(pierPts, 12), pierMat);
      pier.position.set(s.pos.x, cfg.groundY, s.pos.z);
      pier.receiveShadow = true;
      group.add(pier);
    }
  }

  // Automatic KartRider Directional Chevron Signs on outside of every sharp corner & hairpin!
  const chevColor = cfg.theme === 'neotokyo' ? '#22f7ff' : cfg.theme === 'sakura' ? '#ff9ec7' : '#ffbe0b';
  const chevLeftTex = textureFactory.getChevronSignTexture(true, chevColor);
  const chevRightTex = textureFactory.getChevronSignTexture(false, chevColor);
  const chevLeftMat = new THREE.MeshStandardMaterial({
    map: chevLeftTex,
    emissive: '#ffffff',
    emissiveMap: chevLeftTex,
    emissiveIntensity: 0.95,
    roughness: 0.3,
  });
  const chevRightMat = new THREE.MeshStandardMaterial({
    map: chevRightTex,
    emissive: '#ffffff',
    emissiveMap: chevRightTex,
    emissiveIntensity: 0.95,
    roughness: 0.3,
  });
  const signPostMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.7, roughness: 0.35 });
  const chevGeo = new THREE.BoxGeometry(5.6, 1.85, 0.22);
  const postGeo = new THREE.CylinderGeometry(0.12, 0.14, 2.8, 8);

  const chevStep = Math.max(10, Math.floor(trackSpline.sampleCount / 72));
  for (let i = 0; i < trackSpline.sampleCount; i += chevStep) {
    const s = trackSpline.samples[i];
    if (Math.abs(s.curvature) > 0.20) {
      const turnLeft = s.curvature > 0;
      // Place sign on OUTSIDE of corner (turnLeft -> outside is right (+1), turnRight -> outside is left (-1))
      const outSide = turnLeft ? 1 : -1;
      const signGroup = new THREE.Group();
      const board = new THREE.Mesh(chevGeo, turnLeft ? chevLeftMat : chevRightMat);
      board.position.y = 2.65;
      signGroup.add(board);
      for (const px of [-1.8, 1.8]) {
        const post = new THREE.Mesh(postGeo, signPostMat);
        post.position.set(px, 1.3, 0);
        signGroup.add(post);
      }
      const m = makeBasisMatrix(s.left, s.up, s.forward);
      signGroup.position.copy(s.pos).addScaledVector(s.right, outSide * (s.halfWidth + 2.1));
      signGroup.quaternion.setFromRotationMatrix(m);
      // Angle slightly INWARD toward oncoming racers for maximum corner visibility!
      signGroup.rotateY(-outSide * 0.42);
      group.add(signGroup);
    }
  }

  // -------------------------------------------------------
  // 5. ANIMATED BOOST PADS & JUMP RAMPS
  // -------------------------------------------------------
  const boostTex = textureFactory.getBoostPadTexture();
  const boostMat = new THREE.MeshStandardMaterial({
    map: boostTex,
    emissive: '#ffffff',
    emissiveMap: boostTex,
    emissiveIntensity: 1.65,
    roughness: 0.2,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  animatedItems.push((dt) => {
    if (boostTex) boostTex.offset.y -= dt * 2.1;
  });

  for (const bp of cfg.boostPads || []) {
    const s = trackSpline.getSampleAtT(bp.t);
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(bp.width, bp.length), boostMat);
    const m = makeBasisMatrix(s.left, s.up, s.forward);
    pad.position.copy(s.pos).addScaledVector(s.right, bp.lateral).addScaledVector(s.up, 0.08);
    pad.quaternion.setFromRotationMatrix(m);
    pad.rotateX(-Math.PI * 0.5);
    group.add(pad);
  }

  const rampMat = textureFactory.createStylizedClearcoatMaterial({
    color: '#ff9f1c',
    emissive: '#ff5400',
    emissiveIntensity: 0.75,
    clearcoat: 0.9,
    roughness: 0.2,
  });
  for (const rp of cfg.ramps || []) {
    const s = trackSpline.getSampleAtT(rp.t);
    // Smooth wedge ramp geometry
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(rp.length, 0);
    shape.lineTo(rp.length, 2.2);
    shape.quadraticCurveTo(rp.length * 0.45, 0.55, 0, 0.08);
    const extrude = new THREE.ExtrudeGeometry(shape, { depth: rp.width, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.12, bevelSegments: 2 });
    extrude.translate(-rp.length * 0.5, 0, -rp.width * 0.5);
    extrude.rotateY(-Math.PI * 0.5); // Align ramp rise with +Z forward
    const rampMesh = new THREE.Mesh(extrude, rampMat);
    const m = makeBasisMatrix(s.left, s.up, s.forward);
    rampMesh.position.copy(s.pos).addScaledVector(s.right, rp.lateral);
    rampMesh.quaternion.setFromRotationMatrix(m);
    rampMesh.castShadow = true;
    rampMesh.receiveShadow = true;
    group.add(rampMesh);
  }

  // -------------------------------------------------------
  // 6. START / FINISH LINE & GRAND GANTRY ARCH
  // -------------------------------------------------------
  const startS = trackSpline.getSampleAtT(0);
  const startM = makeBasisMatrix(startS.left, startS.up, startS.forward);
  const gantry = propBuilder.createStartGantry(startS.halfWidth * 2, cfg.accent);
  gantry.position.copy(startS.pos);
  gantry.quaternion.setFromRotationMatrix(startM);
  group.add(gantry);

  // Checkered tarmac start strip
  const startStripTex = textureFactory.getCurbTexture('#ffffff', '#0f172a');
  if (startStripTex) startStripTex.repeat.set(6, 2);
  const startStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(startS.halfWidth * 1.92, 4.4),
    new THREE.MeshBasicMaterial({ map: startStripTex, polygonOffset: true, polygonOffsetFactor: -3 })
  );
  startStrip.position.copy(startS.pos).addScaledVector(startS.up, 0.06);
  startStrip.quaternion.setFromRotationMatrix(startM);
  startStrip.rotateX(-Math.PI * 0.5);
  group.add(startStrip);

  // -------------------------------------------------------
  // 7. THEMED GROUND / OCEAN / LAVA / CLOUDS + LANDMARKS
  // -------------------------------------------------------
  const town = buildEnvironmentGroundAndLandmarks(group, trackSpline, propBuilder, animatedItems);

  return { group, animatedItems, ...town };
}

function makeBasisMatrix(left, up, forward) {
  return new THREE.Matrix4().makeBasis(left, up, forward);
}

function extractWallRuns(samples) {
  const runs = [];
  let current = [];
  for (let i = 0; i < samples.length; i++) {
    if (samples[i].hasWalls) {
      current.push(samples[i]);
    } else if (current.length > 1) {
      runs.push(current);
      current = [];
    } else {
      current = [];
    }
  }
  if (current.length > 1) {
    // Bridge loop close if start also has walls
    if (samples[0].hasWalls && runs.length === 0) current.push(samples[0]);
    runs.push(current);
  }
  return runs;
}

function buildRibbonGeometry(samples, closed, { widthScale = 1, vRepeatMeters = 16, deckThickness = 1.3 }) {
  const count = samples.length;
  const segs = closed ? count : count - 1;
  const topPos = [];
  const topUvs = [];
  const topIdx = [];
  const underPos = [];
  const underIdx = [];

  let accumDist = 0;
  for (let i = 0; i <= segs; i++) {
    const s = samples[i % count];
    if (i > 0) {
      const prev = samples[(i - 1) % count];
      accumDist += s.pos.distanceTo(prev.pos);
    }
    const hw = s.halfWidth * widthScale;
    const L = s.pos.clone().addScaledVector(s.right, -hw);
    const R = s.pos.clone().addScaledVector(s.right, hw);
    const vCoord = accumDist / vRepeatMeters;

    topPos.push(L.x, L.y, L.z, R.x, R.y, R.z);
    topUvs.push(0, vCoord, 1, vCoord);

    // Underside beveled hull (4 vertices per ring: topL, botL, botR, topR)
    const BL = L.clone().addScaledVector(s.up, -deckThickness).addScaledVector(s.right, hw * 0.22);
    const BR = R.clone().addScaledVector(s.up, -deckThickness).addScaledVector(s.right, -hw * 0.22);
    underPos.push(L.x, L.y - 0.04, L.z, BL.x, BL.y, BL.z, BR.x, BR.y, BR.z, R.x, R.y - 0.04, R.z);
  }

  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    // (b - a) = +right, (c - a) = +forward => right x forward = +up!
    topIdx.push(a, b, c, b, d, c);

    const u0 = i * 4;
    const u1 = (i + 1) * 4;
    // Left wall, bottom face, right wall (outward-facing underside)
    for (let k = 0; k < 3; k++) {
      underIdx.push(u0 + k, u1 + k, u0 + k + 1);
      underIdx.push(u0 + k + 1, u1 + k, u1 + k + 1);
    }
  }

  const topGeo = new THREE.BufferGeometry();
  topGeo.setAttribute('position', new THREE.Float32BufferAttribute(topPos, 3));
  topGeo.setAttribute('uv', new THREE.Float32BufferAttribute(topUvs, 2));
  topGeo.setIndex(topIdx);
  topGeo.computeVertexNormals();

  const underGeo = new THREE.BufferGeometry();
  underGeo.setAttribute('position', new THREE.Float32BufferAttribute(underPos, 3));
  underGeo.setIndex(underIdx);
  underGeo.computeVertexNormals();

  return { topGeo, underGeo };
}

function buildSideExtrusion(samples, closed, side, profile, vRepeatMeters = 12) {
  const count = samples.length;
  const segs = closed ? count : count - 1;
  const pLen = profile.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  let accumDist = 0;
  for (let i = 0; i <= segs; i++) {
    const s = samples[i % count];
    if (i > 0) accumDist += s.pos.distanceTo(samples[(i - 1) % count].pos);
    const vCoord = accumDist / vRepeatMeters;
    for (let j = 0; j < pLen; j++) {
      const pt = profile[j];
      const lat = side * (s.halfWidth + pt.out);
      const p = s.pos.clone().addScaledVector(s.right, lat).addScaledVector(s.up, pt.y);
      positions.push(p.x, p.y, p.z);
      uvs.push(j / Math.max(1, pLen - 1), vCoord);
    }
  }

  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < pLen - 1; j++) {
      const a = i * pLen + j;
      const b = a + 1;
      const c = (i + 1) * pLen + j;
      const d = c + 1;
      if (side > 0) {
        indices.push(a, b, c, b, d, c);
      } else {
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildEnvironmentGroundAndLandmarks(group, trackSpline, propBuilder, animatedItems) {
  const cfg = trackSpline.config;
  const cx = (trackSpline.bounds.minX + trackSpline.bounds.maxX) * 0.5;
  const cz = (trackSpline.bounds.minZ + trackSpline.bounds.maxZ) * 0.5;

  // Stylized Ocean / Valley / Lava / Glacier / Cloud floor plane with rich tiled texture
  const harbour = cfg.id === 'highway';
  const groundGeo = harbour ? new THREE.PlaneGeometry(945, 875) : new THREE.PlaneGeometry(2400, 2400, 1, 1);
  groundGeo.rotateX(-Math.PI * 0.5);
  const groundTex = harbour ? null : propBuilder.tf.getGroundEnvTexture(cfg.groundMode);

  let groundMat;
  if (harbour) {
    groundMat = new THREE.MeshStandardMaterial({ color: '#8ac360', roughness: 0.91 });
  } else if (cfg.groundMode === 'ocean') {
    groundMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      map: groundTex,
      roughness: 0.14,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1,
    });
    animatedItems.push((dt) => { if (groundTex) groundTex.offset.x += dt * 0.03; });
  } else if (cfg.groundMode === 'lava') {
    groundMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: groundTex,
      emissive: '#ff4d00',
      emissiveMap: groundTex,
      emissiveIntensity: 1.45,
      roughness: 0.35,
    });
    animatedItems.push((dt, t) => {
      groundMat.emissiveIntensity = 1.25 + Math.sin(t * 2.2) * 0.3;
      if (groundTex) groundTex.offset.y += dt * 0.025;
    });
  } else if (cfg.groundMode === 'glacier') {
    groundMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: groundTex,
      roughness: 0.28,
      metalness: 0.1,
    });
  } else if (cfg.groundMode === 'cybercity') {
    groundMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: groundTex,
      emissive: '#ffffff',
      emissiveMap: groundTex,
      emissiveIntensity: 0.72,
      roughness: 0.25,
      metalness: 0.55,
    });
  } else if (cfg.groundMode === 'clouds') {
    groundMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: groundTex,
      emissive: '#a78bfa',
      emissiveMap: groundTex,
      emissiveIntensity: 0.52,
      roughness: 0.85,
      transparent: true,
      opacity: 0.78,
    });
    animatedItems.push((dt) => { if (groundTex) groundTex.offset.x += dt * 0.018; });
  } else {
    groundMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: groundTex,
      roughness: 0.9,
    });
  }
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.position.set(cx, cfg.groundY, cz);
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  if (harbour) {
    groundMesh.position.set(284 - 945 / 2, 0, 875 / 2 - 246);
    return buildHighwayTown(group, trackSpline, propBuilder.tf, animatedItems);
  }

  // Span Arches along designated spline T positions
  for (const archT of cfg.archPositions || []) {
    const s = trackSpline.getSampleAtT(archT);
    const m = makeBasisMatrix(s.left, s.up, s.forward);
    let arch = null;
    if (cfg.theme === 'sakura') arch = propBuilder.createToriiGate(s.halfWidth * 2, 10.5);
    else if (cfg.theme === 'neotokyo') arch = propBuilder.createNeonArch(s.halfWidth * 2, archT > 0.5 ? '#ff2e93' : '#22f7ff');
    else if (cfg.theme === 'glacier') arch = propBuilder.createIceCrystalArch(s.halfWidth * 2);
    else if (cfg.theme === 'caldera') arch = propBuilder.createVolcanicArch(s.halfWidth * 2);
    else if (cfg.theme === 'mine') arch = propBuilder.createMineTimberArch(s.halfWidth * 2);
    else if (cfg.theme === 'space') arch = propBuilder.createSpaceStationArch(s.halfWidth * 2);
    else if (cfg.theme === 'forest') arch = propBuilder.createMineTimberArch(s.halfWidth * 2);
    else if (cfg.theme === 'celestial') {
      arch = propBuilder.createStarRingPortal(s.halfWidth + 2.8);
      animatedItems.push((dt) => { arch.children[1].rotation.z += dt * 0.9; });
    } else {
      arch = propBuilder.createNeonArch(s.halfWidth * 2, cfg.accent);
    }
    if (arch) {
      arch.position.copy(s.pos);
      arch.quaternion.setFromRotationMatrix(m);
      group.add(arch);
    }
  }

  // Deterministic trackside scenic dressing (keeping safe lateral margin >= halfWidth + 7m)
  let seed = cfg.id.charCodeAt(0) * 9973;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const scenicCount = 84;
  for (let i = 0; i < scenicCount; i++) {
    const t = (i + 0.5) / scenicCount;
    const s = trackSpline.getSampleAtT(t);
    const side = i % 2 === 0 ? 1 : -1;
    const offset = s.halfWidth + 9.0 + rand() * 16.0;
    const p = s.pos.clone().addScaledVector(s.right, side * offset);

    // Ensure prop doesn't block ANY part of the track (horizontal cylinder clearance check across all decks!)
    let tooClose = false;
    for (let j = 0; j < trackSpline.sampleCount; j += 6) {
      const o = trackSpline.samples[j];
      const dx = p.x - o.pos.x;
      const dz = p.z - o.pos.z;
      const minClear = o.halfWidth + 6.5;
      if (dx * dx + dz * dz < minClear * minClear) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    let prop = null;
    // Scale tall trees slightly larger near elevated bridges so they stay grounded on terrain yet frame the road!
    const roadHeight = Math.max(0, s.pos.y - cfg.groundY);
    const heightBoost = Math.min(1.65, 1.0 + roadHeight * 0.03);
    const sc = (0.9 + rand() * 0.55) * heightBoost;

    if (cfg.theme === 'village' || cfg.theme === 'coast') {
      if (i % 4 === 0 && roadHeight < 10) prop = propBuilder.createCoastalVilla(1.0 + rand() * 0.35);
      else if (i % 4 === 1 || i % 4 === 3) prop = propBuilder.createVillageBanner(i);
      else prop = propBuilder.createRedwoodTree(sc * 0.8);
    } else if (cfg.theme === 'forest') {
      prop = propBuilder.createRedwoodTree(sc * 1.18);
    } else if (cfg.theme === 'mine') {
      prop = propBuilder.createVolcanicSpire(sc * 1.45);
    } else if (cfg.theme === 'space') {
      prop = propBuilder.createCyberTower(24 + rand() * 28, i % 2 === 0 ? '#22f7d4' : '#f97316');
    } else if (cfg.theme === 'sakura') {
      prop = propBuilder.createSakuraTree(sc * 1.15);
    } else if (cfg.theme === 'neotokyo') {
      prop = propBuilder.createCyberTower(30 + rand() * 34, i % 2 === 0 ? '#22f7ff' : '#ff3b9a');
    } else if (cfg.theme === 'glacier') {
      prop = propBuilder.createSnowyPine(sc * 1.3);
    } else if (cfg.theme === 'caldera') {
      prop = propBuilder.createVolcanicSpire(sc * 1.4);
    } else if (cfg.theme === 'celestial') {
      prop = propBuilder.createStarRingPortal(4.2 + rand() * 3.5);
    }

    if (prop) {
      if (cfg.theme === 'celestial') {
        p.y = s.pos.y + (rand() - 0.3) * 12;
      } else if (cfg.theme === 'village' && (i % 4 === 1 || i % 4 === 3)) {
        // Mount village banner poles cleanly on road shoulder deck!
        p.copy(s.pos).addScaledVector(s.right, side * (s.halfWidth + 2.4));
        p.y = s.pos.y - 0.3;
      } else {
        // Anchor ALL ground trees, villas, spires & towers solidly to the ground plane (ZERO floating trees!)
        p.y = cfg.groundY - 0.4;
      }
      prop.position.copy(p);
      prop.rotation.y = rand() * Math.PI * 2;
      group.add(prop);
    }
  }
}
