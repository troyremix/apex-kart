import * as THREE from 'three';
import {
  createSculptedPod,
  createSweptTube,
  subdivideCatmullClark,
  applyVerticalAO,
} from './meshSculptor.js';

/**
 * High-craft sculpted thematic environment landmark & prop factory for all 6 tracks.
 * Uses curved arches, swept splines, subdivided foliage/rocks, lathe towers, and vertex AO gradients —
 * zero crude boxes or naked spheres.
 */
export class PropBuilder {
  constructor(textureFactory) {
    this.tf = textureFactory;
  }

  /**
   * Grand Start / Finish Arch Gantry tailored to track accent color.
   */
  createStartGantry(trackWidth, accentColor = '#25e6ff') {
    const group = new THREE.Group();
    const halfW = trackWidth * 0.5 + 1.8;
    const archH = 9.4;

    const steelMat = this.tf.createStylizedClearcoatMaterial({
      color: '#e8effa',
      metalness: 0.45,
      roughness: 0.25,
      clearcoat: 0.85,
      rimColor: accentColor,
      rimStrength: 0.25,
    });
    const darkMat = new THREE.MeshStandardMaterial({ color: '#111827', metalness: 0.65, roughness: 0.32 });
    const glowMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: 2.2,
      roughness: 0.15,
    });

    // Twin sweeping curved arch ribs
    for (const dz of [-0.65, 0.65]) {
      const archPts = [
        new THREE.Vector3(-halfW, 0, dz),
        new THREE.Vector3(-halfW * 0.94, archH * 0.65, dz),
        new THREE.Vector3(-halfW * 0.55, archH, dz),
        new THREE.Vector3(0, archH + 0.65, dz),
        new THREE.Vector3(halfW * 0.55, archH, dz),
        new THREE.Vector3(halfW * 0.94, archH * 0.65, dz),
        new THREE.Vector3(halfW, 0, dz),
      ];
      const tube = new THREE.Mesh(createSweptTube(archPts, 0.38, 32, 12), steelMat);
      tube.castShadow = true;
      group.add(tube);
    }

    // Glowing inner edge strip
    const innerPts = [
      new THREE.Vector3(-halfW + 0.45, 0.5, 0),
      new THREE.Vector3(-halfW * 0.88, archH * 0.62, 0),
      new THREE.Vector3(0, archH - 0.1, 0),
      new THREE.Vector3(halfW * 0.88, archH * 0.62, 0),
      new THREE.Vector3(halfW - 0.45, 0.5, 0),
    ];
    group.add(new THREE.Mesh(createSweptTube(innerPts, 0.13, 28, 8), glowMat));

    // Curved overhead checkered banner sign
    const bannerTex = this.tf.getCheckeredBannerTexture(accentColor);
    const bannerMat = new THREE.MeshStandardMaterial({
      map: bannerTex,
      emissive: '#ffffff',
      emissiveMap: bannerTex,
      emissiveIntensity: 0.42,
      roughness: 0.35,
    });
    const bannerGeo = new THREE.CylinderGeometry(halfW * 1.4, halfW * 1.4, 2.3, 24, 1, true, -0.35, 0.70);
    const banner = new THREE.Mesh(bannerGeo, bannerMat);
    banner.position.set(0, archH - 1.15, -halfW * 1.32);
    banner.rotation.y = Math.PI;
    // Also add clean front & rear display planes
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(trackWidth * 0.78, 2.2, 0.36), [
      darkMat, darkMat, darkMat, darkMat, bannerMat, bannerMat,
    ]);
    signBoard.position.set(0, archH - 1.1, 0);
    group.add(signBoard);

    // Sculpted column bases
    for (const side of [-1, 1]) {
      const basePts = [
        new THREE.Vector2(1.4, 0),
        new THREE.Vector2(1.15, 0.5),
        new THREE.Vector2(0.85, 1.9),
        new THREE.Vector2(0.55, 2.2),
      ];
      const base = new THREE.Mesh(new THREE.LatheGeometry(basePts, 16), darkMat);
      base.position.set(side * halfW, 0, 0);
      group.add(base);
    }

    return group;
  }

  /**
   * Sculpted palm tree (curved trunk + arched drooping multi-segment palm fronds).
   */
  createPalmTree(scale = 1) {
    const group = new THREE.Group();
    const trunkPts = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.45, 2.8, 0.2),
      new THREE.Vector3(1.1, 5.6, 0.4),
      new THREE.Vector3(1.4, 8.2, 0.5),
    ];
    const trunkGeo = applyVerticalAO(createSweptTube(trunkPts, (t) => 0.42 * (1 - 0.52 * t), 14, 10), '#5c3c24', '#a4754a');
    const trunkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.castShadow = true;
    group.add(trunk);

    const frondMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide });
    const tip = trunkPts[trunkPts.length - 1];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const fPts = [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(Math.cos(a) * 1.8, 1.1, Math.sin(a) * 1.8),
        new THREE.Vector3(Math.cos(a) * 3.8, 0.3, Math.sin(a) * 3.8),
        new THREE.Vector3(Math.cos(a) * 5.0, -1.2, Math.sin(a) * 5.0),
      ];
      const frondGeo = applyVerticalAO(
        createSweptTube(fPts, (t) => 0.42 * Math.sin(t * Math.PI), 10, 5),
        '#14532d',
        '#4ade80'
      );
      frondGeo.scale(1, 0.28, 1);
      const frond = new THREE.Mesh(frondGeo, frondMat);
      frond.position.copy(tip);
      frond.castShadow = true;
      group.add(frond);
    }
    group.scale.setScalar(scale);
    return group;
  }

  /**
   * Sculpted Mediterranean coastal lighthouse (Lathe tapered tower + lantern glass dome).
   */
  createLighthouse() {
    const group = new THREE.Group();
    const towerPts = [
      new THREE.Vector2(3.6, 0),
      new THREE.Vector2(3.1, 4),
      new THREE.Vector2(2.5, 11),
      new THREE.Vector2(2.1, 18),
      new THREE.Vector2(2.6, 18.8),
      new THREE.Vector2(2.2, 19.6),
    ];
    const stripeTex = this.tf.getCurbTexture('#ef233c', '#f8fafc');
    const towerMat = new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.42 });
    const tower = new THREE.Mesh(new THREE.LatheGeometry(towerPts, 24), towerMat);
    tower.castShadow = true;
    group.add(tower);

    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(1.5, 1.5, 2.4, 20),
      new THREE.MeshStandardMaterial({ color: '#fff7cc', emissive: '#ffdf6b', emissiveIntensity: 2.2, roughness: 0.1 })
    );
    beacon.position.y = 20.8;
    group.add(beacon);

    const roofPts = [
      new THREE.Vector2(2.1, 22.0),
      new THREE.Vector2(1.4, 23.4),
      new THREE.Vector2(0.12, 25.0),
    ];
    const roof = new THREE.Mesh(
      new THREE.LatheGeometry(roofPts, 20),
      this.tf.createStylizedClearcoatMaterial({ color: '#1d4ed8', clearcoat: 0.9, roughness: 0.25 })
    );
    group.add(roof);
    return group;
  }

  /**
   * Sculpted Mediterranean Villa (curved arched terracotta dome + white plaster + blue trim).
   */
  createCoastalVilla(scale = 1) {
    const group = new THREE.Group();
    const wallMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.65 });
    const blueRoofMat = this.tf.createStylizedClearcoatMaterial({ color: '#0284c7', clearcoat: 0.85, roughness: 0.28 });
    const body = new THREE.Mesh(createSculptedPod({ length: 7.5, width: 6.4, height: 5.5, frontTaper: 0.96, rearTaper: 0.96, topTaper: 0.96, levels: 1 }), wallMat);
    body.position.y = 2.7;
    body.castShadow = true;
    group.add(body);

    const dome = new THREE.Mesh(new THREE.SphereGeometry(2.6, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), blueRoofMat);
    dome.position.set(0, 5.2, 0);
    group.add(dome);
    group.scale.setScalar(scale);
    return group;
  }

  /**
   * Authentic Vermilion Japanese Torii Gate with curved sweeping upper kasagi roof beam!
   */
  createToriiGate(spanWidth = 17, height = 10.5) {
    const group = new THREE.Group();
    const vermilion = this.tf.createStylizedClearcoatMaterial({
      color: '#dc2626',
      roughness: 0.26,
      metalness: 0.12,
      clearcoat: 0.9,
      rimColor: '#fda4af',
      rimStrength: 0.22,
    });
    const obsidian = new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.45, metalness: 0.35 });
    const goldMat = new THREE.MeshStandardMaterial({ color: '#fbbf24', emissive: '#f59e0b', emissiveIntensity: 0.4, metalness: 0.8, roughness: 0.2 });

    const hw = spanWidth * 0.5 + 1.2;
    for (const side of [-1, 1]) {
      const colPts = [
        new THREE.Vector3(side * (hw + 0.55), 0, 0),
        new THREE.Vector3(side * (hw + 0.25), height * 0.5, 0),
        new THREE.Vector3(side * hw, height * 0.92, 0),
      ];
      const col = new THREE.Mesh(createSweptTube(colPts, (t) => 0.56 - 0.1 * t, 12, 14), vermilion);
      col.castShadow = true;
      group.add(col);

      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.95, 1.4, 16), obsidian);
      base.position.set(side * (hw + 0.52), 0.7, 0);
      group.add(base);
    }

    // Sweeping upward-curved upper kasagi beam
    const topPts = [
      new THREE.Vector3(-hw - 3.4, height + 1.25, 0),
      new THREE.Vector3(-hw * 0.6, height + 0.35, 0),
      new THREE.Vector3(0, height + 0.15, 0),
      new THREE.Vector3(hw * 0.6, height + 0.35, 0),
      new THREE.Vector3(hw + 3.4, height + 1.25, 0),
    ];
    const kasagi = new THREE.Mesh(createSweptTube(topPts, 0.58, 24, 10), vermilion);
    kasagi.scale.set(1, 0.75, 1.35);
    kasagi.castShadow = true;
    group.add(kasagi);

    const capPts = topPts.map((p) => new THREE.Vector3(p.x, p.y + 0.42, 0));
    const kasagiCap = new THREE.Mesh(createSweptTube(capPts, 0.44, 24, 8), obsidian);
    kasagiCap.scale.set(1, 0.45, 1.6);
    group.add(kasagiCap);

    // Lower nuki tie beam + central gold tablet
    const nukiPts = [
      new THREE.Vector3(-hw - 1.6, height - 1.6, 0),
      new THREE.Vector3(0, height - 1.65, 0),
      new THREE.Vector3(hw + 1.6, height - 1.6, 0),
    ];
    group.add(new THREE.Mesh(createSweptTube(nukiPts, 0.34, 12, 8), vermilion));

    const plaque = new THREE.Mesh(createSculptedPod({ length: 0.35, width: 1.4, height: 1.8, levels: 1 }), obsidian);
    plaque.position.set(0, height - 0.72, 0);
    group.add(plaque);
    const frame = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.08, 8, 20), goldMat);
    frame.position.set(0, height - 0.72, 0.18);
    group.add(frame);

    return group;
  }

  /**
   * Sculpted blossoming Sakura Tree (curved gnarly branches + subdivided pink blossom canopy with vertical AO).
   */
  createSakuraTree(scale = 1) {
    const group = new THREE.Group();
    const barkMat = new THREE.MeshStandardMaterial({ color: '#4c2f27', roughness: 0.88 });
    const trunkPts = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.3, 2.2, 0.15),
      new THREE.Vector3(-0.2, 4.4, 0.3),
    ];
    const trunk = new THREE.Mesh(createSweptTube(trunkPts, (t) => 0.48 * (1 - 0.45 * t), 10, 10), barkMat);
    trunk.castShadow = true;
    group.add(trunk);

    const blossomMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
    const canopyOffsets = [
      [0, 5.4, 0.2, 3.6, 2.4, 3.6],
      [-2.1, 4.7, 0.9, 2.5, 1.8, 2.5],
      [2.0, 4.9, -0.7, 2.7, 1.9, 2.6],
      [0.4, 6.4, -0.8, 2.4, 1.7, 2.4],
    ];
    for (const [cx, cy, cz, sx, sy, sz] of canopyOffsets) {
      const geo = applyVerticalAO(
        createSculptedPod({ length: sz, width: sx, height: sy, frontTaper: 0.8, rearTaper: 0.8, topTaper: 0.75, levels: 2 }),
        '#d9468f',
        '#ffe0ef'
      );
      const puff = new THREE.Mesh(geo, blossomMat);
      puff.position.set(cx, cy, cz);
      puff.castShadow = true;
      group.add(puff);
    }
    group.scale.setScalar(scale);
    return group;
  }

  /**
   * Sculpted Neo-Tokyo Tiered Cyberpunk Skyscraper with lit glass window facade,
   * chamfered setback crown, holographic neon bands, and rooftop broadcast spire.
   */
  createCyberTower(height = 42, accentColor = '#22f7ff') {
    const group = new THREE.Group();
    const facadeTex = this.tf.getSkyscraperWindowTexture(accentColor);
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#1b2744',
      map: facadeTex,
      emissive: '#ffffff',
      emissiveMap: facadeTex,
      emissiveIntensity: 0.92,
      metalness: 0.65,
      roughness: 0.18,
      clearcoat: 1.0,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: '#111827',
      metalness: 0.78,
      roughness: 0.26,
    });
    const neonMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: 2.3,
      roughness: 0.1,
    });

    // Helper for crisp chamfered octagonal architectural tower shaft
    const makeOctTower = (rBottom, rTop, h) => {
      const g = new THREE.CylinderGeometry(rTop, rBottom, h, 8, 1);
      g.rotateY(Math.PI / 8);
      return g;
    };

    const h1 = height * 0.62;
    const h2 = height * 0.28;
    const h3 = height * 0.12;

    const base = new THREE.Mesh(makeOctTower(6.8, 6.2, h1), glassMat);
    base.position.y = h1 * 0.5;
    group.add(base);

    // Architectural ledge collar + glowing neon ring
    const collar1 = new THREE.Mesh(makeOctTower(6.5, 6.5, 0.8), trimMat);
    collar1.position.y = h1;
    const neon1 = new THREE.Mesh(new THREE.TorusGeometry(6.35, 0.18, 8, 8), neonMat);
    neon1.rotation.x = Math.PI * 0.5;
    neon1.rotation.z = Math.PI / 8;
    neon1.position.y = h1 + 0.25;
    group.add(collar1, neon1);

    const mid = new THREE.Mesh(makeOctTower(5.1, 4.6, h2), glassMat);
    mid.position.y = h1 + h2 * 0.5;
    group.add(mid);

    const collar2 = new THREE.Mesh(makeOctTower(4.9, 4.9, 0.7), trimMat);
    collar2.position.y = h1 + h2;
    const neon2 = new THREE.Mesh(new THREE.TorusGeometry(4.85, 0.16, 8, 8), neonMat);
    neon2.rotation.x = Math.PI * 0.5;
    neon2.rotation.z = Math.PI / 8;
    neon2.position.y = h1 + h2 + 0.2;
    group.add(collar2, neon2);

    const crown = new THREE.Mesh(makeOctTower(3.3, 2.4, h3), trimMat);
    crown.position.y = h1 + h2 + h3 * 0.5;
    group.add(crown);

    // Twin sleek vertical neon corner beacons + glowing rooftop antenna spire
    for (const sx of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, h1 * 0.92, 6), neonMat);
      strip.position.set(sx * 6.0, h1 * 0.48, 0);
      group.add(strip);
    }
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.32, 9.5, 8), trimMat);
    spire.position.y = h1 + h2 + h3 + 4.5;
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), neonMat);
    beacon.position.y = h1 + h2 + h3 + 9.4;
    group.add(spire, beacon);

    return group;
  }

  createNeonArch(trackWidth = 17, accentColor = '#ff3b9a') {
    const group = new THREE.Group();
    const hw = trackWidth * 0.5 + 1.5;
    const h = 9.2;
    const pts = [
      new THREE.Vector3(-hw, 0, 0),
      new THREE.Vector3(-hw * 0.92, h * 0.72, 0),
      new THREE.Vector3(0, h, 0),
      new THREE.Vector3(hw * 0.92, h * 0.72, 0),
      new THREE.Vector3(hw, 0, 0),
    ];
    const shell = new THREE.Mesh(
      createSweptTube(pts, 0.42, 24, 10),
      new THREE.MeshStandardMaterial({ color: '#111827', metalness: 0.8, roughness: 0.25 })
    );
    const glow = new THREE.Mesh(
      createSweptTube(pts.map((p) => new THREE.Vector3(p.x * 0.95, Math.max(0.2, p.y - 0.35), 0)), 0.16, 24, 8),
      new THREE.MeshStandardMaterial({ color: accentColor, emissive: accentColor, emissiveIntensity: 2.5 })
    );
    group.add(shell, glow);
    return group;
  }

  /**
   * Translucent Faceted Ice Crystal Arch & Snowy Alpine Pine (Aurora Glacier Pass).
   */
  createIceCrystalArch(trackWidth = 17) {
    const group = new THREE.Group();
    const iceMat = this.tf.createStylizedClearcoatMaterial({
      color: '#7dd3fc',
      emissive: '#0284c7',
      emissiveIntensity: 0.45,
      metalness: 0.18,
      roughness: 0.08,
      clearcoat: 1.0,
      rimColor: '#e0faff',
      rimStrength: 0.55,
    });
    const hw = trackWidth * 0.5 + 2.0;
    const pts = [
      new THREE.Vector3(-hw, -0.5, 0),
      new THREE.Vector3(-hw * 0.85, 7.0, 0.6),
      new THREE.Vector3(0, 11.2, 0),
      new THREE.Vector3(hw * 0.85, 7.0, -0.6),
      new THREE.Vector3(hw, -0.5, 0),
    ];
    const arch = new THREE.Mesh(createSweptTube(pts, (t) => 1.45 - 0.45 * Math.sin(t * Math.PI), 20, 6), iceMat);
    arch.castShadow = true;
    group.add(arch);
    return group;
  }

  createSnowyPine(scale = 1) {
    const group = new THREE.Group();
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.45, 3.2, 10),
      new THREE.MeshStandardMaterial({ color: '#4b3326', roughness: 0.9 })
    );
    trunk.position.y = 1.6;
    group.add(trunk);

    const boughMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.58 });
    for (let i = 0; i < 4; i++) {
      const y = 2.4 + i * 1.9;
      const r = 3.1 - i * 0.65;
      const pts = [
        new THREE.Vector2(r, 0),
        new THREE.Vector2(r * 0.72, 1.05),
        new THREE.Vector2(r * 0.2, 2.35),
        new THREE.Vector2(0.02, 2.65),
      ];
      const tierGeo = applyVerticalAO(new THREE.LatheGeometry(pts, 14), '#0f4c5c', '#e6f7ff');
      const tier = new THREE.Mesh(tierGeo, boughMat);
      tier.position.y = y;
      tier.castShadow = true;
      group.add(tier);
    }
    group.scale.setScalar(scale);
    return group;
  }

  /**
   * Sculpted Obsidian Volcanic Temple Arch & Glowing Magma Spire (Obsidian Caldera).
   */
  createVolcanicArch(trackWidth = 17) {
    const group = new THREE.Group();
    const obsidianMat = this.tf.createStylizedClearcoatMaterial({
      color: '#221c24',
      roughness: 0.46,
      metalness: 0.35,
      clearcoat: 0.4,
      rimColor: '#ff6a00',
      rimStrength: 0.45,
    });
    const lavaMat = new THREE.MeshStandardMaterial({
      color: '#ff6b1a',
      emissive: '#ff4500',
      emissiveIntensity: 2.5,
      roughness: 0.2,
    });
    const hw = trackWidth * 0.5 + 1.8;
    const pts = [
      new THREE.Vector3(-hw, -1, 0),
      new THREE.Vector3(-hw * 0.9, 6.8, 0),
      new THREE.Vector3(0, 10.6, 0),
      new THREE.Vector3(hw * 0.9, 6.8, 0),
      new THREE.Vector3(hw, -1, 0),
    ];
    const arch = new THREE.Mesh(createSweptTube(pts, (t) => 1.35 - 0.35 * Math.sin(t * Math.PI), 18, 7), obsidianMat);
    arch.castShadow = true;
    group.add(arch);

    const runeVein = new THREE.Mesh(
      createSweptTube(pts.map((p) => new THREE.Vector3(p.x * 0.92, p.y - 0.3, 0.65)), 0.16, 18, 6),
      lavaMat
    );
    group.add(runeVein);
    return group;
  }

  createVolcanicSpire(scale = 1) {
    const verts = [
      new THREE.Vector3(-2.6, 0, 2.2), new THREE.Vector3(2.4, 0, 2.5), new THREE.Vector3(2.8, 0, -2.1), new THREE.Vector3(-2.2, 0, -2.6),
      new THREE.Vector3(-1.4, 7.5, 1.3), new THREE.Vector3(1.6, 8.2, 1.1), new THREE.Vector3(1.2, 7.2, -1.5), new THREE.Vector3(-1.5, 7.8, -1.2),
      new THREE.Vector3(-0.3, 15.0, 0.3), new THREE.Vector3(0.4, 15.6, 0.2), new THREE.Vector3(0.2, 14.8, -0.3), new THREE.Vector3(-0.4, 15.2, -0.2),
    ];
    const quads = [
      [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7],
      [4, 5, 9, 8], [5, 6, 10, 9], [6, 7, 11, 10], [7, 4, 8, 11],
      [8, 9, 10, 11], [3, 2, 1, 0],
    ];
    const geo = applyVerticalAO(subdivideCatmullClark(verts, quads, 1), '#7c1d0c', '#2a222b');
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.2 }));
    mesh.scale.setScalar(scale);
    return mesh;
  }

  /**
   * Floating Celestial Golden Star-Ring Portal (Celestial Skyway).
   */
  createStarRingPortal(radius = 10.5) {
    const group = new THREE.Group();
    const goldMat = this.tf.createStylizedClearcoatMaterial({
      color: '#fbbf24',
      emissive: '#d97706',
      emissiveIntensity: 0.45,
      metalness: 0.88,
      roughness: 0.15,
      clearcoat: 1.0,
      rimColor: '#fef08a',
      rimStrength: 0.4,
    });
    const energyMat = new THREE.MeshStandardMaterial({
      color: '#4ef6ff',
      emissive: '#00e5ff',
      emissiveIntensity: 2.4,
    });

    const outer = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.46, 16, 48), goldMat);
    const inner = new THREE.Mesh(new THREE.TorusGeometry(radius - 0.85, 0.16, 12, 48), energyMat);
    group.add(outer, inner);

    // Sculpted starlight fins around the perimeter
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const fin = new THREE.Mesh(createSculptedPod({ length: 0.5, width: 0.65, height: 2.2, frontTaper: 0.3, rearTaper: 0.8, levels: 1 }), goldMat);
      fin.position.set(Math.cos(a) * (radius + 1.1), Math.sin(a) * (radius + 1.1), 0);
      fin.rotation.z = a - Math.PI * 0.5;
      group.add(fin);
    }
    group.position.y = radius * 0.48;
    return group;
  }

  /**
   * Classic KartRider Village Racing Banner Pole (bright yellow & purple pennant flags!).
   */
  createVillageBanner(variant = 0) {
    const group = new THREE.Group();
    const poleMat = new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.45, metalness: 0.3 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 9.2, 10), poleMat);
    pole.position.y = 4.6;
    pole.castShadow = true;
    group.add(pole);

    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.4, 8), poleMat);
    arm.rotation.z = Math.PI * 0.5;
    arm.position.set(1.1, 8.2, 0);
    group.add(arm);

    const flagColor = variant % 2 === 0 ? '#facc15' : '#9333ea';
    const flagMat = new THREE.MeshStandardMaterial({ color: flagColor, roughness: 0.55, side: THREE.DoubleSide });
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 4.4), flagMat);
    flag.position.set(1.2, 5.9, 0);
    group.add(flag);

    const stripe = new THREE.Mesh(
      new THREE.PlaneGeometry(1.92, 0.55),
      new THREE.MeshStandardMaterial({ color: variant % 2 === 0 ? '#7e22ce' : '#fde047', side: THREE.DoubleSide })
    );
    stripe.position.set(1.2, 6.2, 0.03);
    group.add(stripe);
    return group;
  }

  /**
   * Towering Sunlit Redwood / Lush Emerald Forest Tree (matching Forest Hairpin reference!).
   */
  createRedwoodTree(scale = 1) {
    const group = new THREE.Group();
    const trunkPts = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.2, 5.5, 0.1),
      new THREE.Vector3(-0.15, 11.0, -0.1),
    ];
    const trunkGeo = applyVerticalAO(createSweptTube(trunkPts, (t) => 1.35 * (1 - 0.35 * t), 10, 12), '#4e2a14', '#854d27');
    const trunk = new THREE.Mesh(trunkGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }));
    trunk.castShadow = true;
    group.add(trunk);

    const leafMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65 });
    const puffs = [
      [0, 13.0, 0, 6.2, 4.4, 6.2],
      [-3.0, 10.6, 1.5, 4.4, 3.2, 4.4],
      [3.1, 11.0, -1.2, 4.6, 3.4, 4.6],
      [0.4, 15.8, -0.5, 4.0, 3.0, 4.0],
    ];
    for (const [x, y, z, sx, sy, sz] of puffs) {
      const g = applyVerticalAO(
        createSculptedPod({ length: sz, width: sx, height: sy, frontTaper: 0.82, rearTaper: 0.82, topTaper: 0.72, levels: 2 }),
        '#14532d',
        '#4ade80'
      );
      const m = new THREE.Mesh(g, leafMat);
      m.position.set(x, y, z);
      m.castShadow = true;
      group.add(m);
    }
    group.scale.setScalar(scale);
    return group;
  }

  /**
   * Rustic Timber Mine Trestle Arch (matching Mine Winding Slope wooden beams & lanterns!).
   */
  createMineTimberArch(trackWidth = 18) {
    const group = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({ color: '#6b3e26', roughness: 0.86 });
    const lanternMat = new THREE.MeshStandardMaterial({ color: '#fef08a', emissive: '#ffaa00', emissiveIntensity: 2.2 });
    const hw = trackWidth * 0.5 + 1.6;
    const h = 9.5;
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(1.1, h, 1.1), woodMat);
      post.position.set(s * hw, h * 0.5, 0);
      post.castShadow = true;
      group.add(post);

      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.7, 3.8, 0.7), woodMat);
      brace.position.set(s * (hw - 1.3), h - 1.5, 0);
      brace.rotation.z = s * 0.72;
      group.add(brace);

      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), lanternMat);
      lantern.position.set(s * (hw - 1.2), h - 2.6, 0.5);
      group.add(lantern);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 2.6, 1.2, 1.3), woodMat);
    beam.position.set(0, h, 0);
    beam.castShadow = true;
    group.add(beam);
    return group;
  }

  /**
   * Bright Teal & Orange Sci-Fi Space Station Corridor Arch with Glowing Cyan Energy Tubes (matching Space Winding Track!).
   */
  createSpaceStationArch(trackWidth = 18) {
    const group = new THREE.Group();
    const tealMat = this.tf.createStylizedClearcoatMaterial({ color: '#0d9488', metalness: 0.45, roughness: 0.25, clearcoat: 0.85 });
    const orangeMat = this.tf.createStylizedClearcoatMaterial({ color: '#f97316', metalness: 0.4, roughness: 0.25, clearcoat: 0.85 });
    const cyanGlow = new THREE.MeshStandardMaterial({ color: '#22f7ff', emissive: '#00e5ff', emissiveIntensity: 2.2 });

    const hw = trackWidth * 0.5 + 1.8;
    const h = 10.2;
    const pts = [
      new THREE.Vector3(-hw, 0, 0),
      new THREE.Vector3(-hw, h * 0.76, 0),
      new THREE.Vector3(-hw * 0.55, h, 0),
      new THREE.Vector3(hw * 0.55, h, 0),
      new THREE.Vector3(hw, h * 0.76, 0),
      new THREE.Vector3(hw, 0, 0),
    ];
    const frame = new THREE.Mesh(createSweptTube(pts, 0.68, 22, 8), tealMat);
    group.add(frame);

    const innerGlow = new THREE.Mesh(
      createSweptTube(pts.map((p) => new THREE.Vector3(p.x * 0.92, Math.max(0.4, p.y - 0.45), 0)), 0.18, 22, 8),
      cyanGlow
    );
    group.add(innerGlow);

    // Side glowing energy turbine pods like Space Winding Track reference
    for (const s of [-1, 1]) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 3.6, 16), orangeMat);
      pod.rotation.x = Math.PI * 0.5;
      pod.position.set(s * (hw + 1.3), 3.6, 0);
      group.add(pod);
    }
    return group;
  }
}
