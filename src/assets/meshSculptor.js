import * as THREE from 'three';

/**
 * High-craft procedural surface sculpting utilities for APEX KART.
 * Builds smooth multi-station lofted automotive hulls, Catmull-Clark subdivided cages,
 * swept NACA airfoils, sculpted racing wheels, and curved architecture — NO raw primitive boxes!
 */

function catmullRomValue(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    (2 * p1) +
    (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

function sampleStationCurve(stations, key, tNorm) {
  const n = stations.length - 1;
  const scaled = Math.max(0, Math.min(n, tNorm * n));
  const i1 = Math.min(n - 1, Math.floor(scaled));
  const f = scaled - i1;
  const i0 = Math.max(0, i1 - 1);
  const i2 = Math.min(n, i1 + 1);
  const i3 = Math.min(n, i1 + 2);
  return catmullRomValue(stations[i0][key], stations[i1][key], stations[i2][key], stations[i3][key], f);
}

/**
 * Builds a silky multi-station lofted automotive body shell.
 * Cross-section blends flat ground-effect underbody, crisp side-chine character line,
 * muscular rounded fenders, and arched upper hood/canopy with clean arc-length UVs.
 */
export function loftAutomotiveHull(stations, {
  longitudinalSegments = 34,
  radialSegments = 28,
} = {}) {
  const rings = [];
  const zVals = [];

  for (let i = 0; i <= longitudinalSegments; i++) {
    const t = i / longitudinalSegments;
    const z = sampleStationCurve(stations, 'z', t);
    const yBase = sampleStationCurve(stations, 'yBase', t);
    const halfW = Math.max(0.008, sampleStationCurve(stations, 'halfW', t));
    const topH = Math.max(0.008, sampleStationCurve(stations, 'topH', t));
    const botH = Math.max(0.005, sampleStationCurve(stations, 'botH', t));
    const crown = sampleStationCurve(stations, 'crown', t);
    const chine = sampleStationCurve(stations, 'chine', t);
    const deckPinch = sampleStationCurve(stations, 'deckPinch', t);
    const cockpitDip = sampleStationCurve(stations, 'cockpitDip', t);

    const ring = [];
    for (let j = 0; j <= radialSegments; j++) {
      const a = (j / radialSegments) * Math.PI * 2; // 0 = top center, PI/2 = right, PI = bottom
      const s = Math.sin(a);
      const c = Math.cos(a);

      let x = s * halfW;
      let y;
      if (c >= 0) {
        // Upper deck / fenders with sleek automotive pinch and optional cockpit recess
        const powC = Math.pow(c, Math.max(0.45, crown));
        const powS = Math.sign(s) * Math.pow(Math.abs(s), Math.max(0.55, chine));
        x = powS * halfW * (1 - deckPinch * powC * 0.42);
        const dip = cockpitDip * Math.pow(c, 3.2);
        y = yBase + powC * topH - dip;
      } else {
        // Flat aerodynamic undertray with sculpted chamfer
        const ac = -c;
        const powS = Math.sign(s) * Math.pow(Math.abs(s), 0.72);
        x = powS * halfW * (1 - ac * 0.16);
        y = yBase - Math.pow(ac, 0.55) * botH;
      }
      ring.push(new THREE.Vector3(x, y, z));
    }
    rings.push(ring);
    zVals.push(t);
  }

  const positions = [];
  const uvs = [];
  const indices = [];
  const stride = radialSegments + 1;

  for (let i = 0; i < rings.length; i++) {
    const v = zVals[i];
    for (let j = 0; j < stride; j++) {
      const p = rings[i][j];
      positions.push(p.x, p.y, p.z);
      uvs.push(j / radialSegments, v);
    }
  }

  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      // Winding ensures outward normals for +Z front or -Z front; verified via sign below
      indices.push(a, c, b);
      indices.push(a, d, c);
    }
  }

  // Smooth domed nose & rear end caps
  const addCap = (ringIdx, reverse) => {
    const center = new THREE.Vector3();
    const ring = rings[ringIdx];
    for (let j = 0; j < radialSegments; j++) center.add(ring[j]);
    center.divideScalar(radialSegments);
    center.z += reverse ? 0.045 : -0.045;
    const centerIdx = positions.length / 3;
    positions.push(center.x, center.y, center.z);
    uvs.push(0.5, zVals[ringIdx]);
    for (let j = 0; j < radialSegments; j++) {
      const i0 = ringIdx * stride + j;
      const i1 = ringIdx * stride + (j + 1);
      if (reverse) indices.push(centerIdx, i0, i1);
      else indices.push(centerIdx, i1, i0);
    }
  };
  addCap(0, false);
  addCap(rings.length - 1, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  ensureOutwardNormals(geo);
  return geo;
}

/**
 * Ensures closed hull geometry normals point outward from centroid.
 */
export function ensureOutwardNormals(geo) {
  const pos = geo.attributes.position;
  const idx = geo.index;
  if (!pos || !idx) return geo;
  let signedVol = 0;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const cross = new THREE.Vector3();
  for (let i = 0; i < idx.count; i += 3) {
    a.fromBufferAttribute(pos, idx.getX(i));
    b.fromBufferAttribute(pos, idx.getX(i + 1));
    c.fromBufferAttribute(pos, idx.getX(i + 2));
    cross.crossVectors(b, c);
    signedVol += a.dot(cross) / 6;
  }
  if (signedVol < 0) {
    const arr = idx.array;
    for (let i = 0; i < arr.length; i += 3) {
      const tmp = arr[i + 1];
      arr[i + 1] = arr[i + 2];
      arr[i + 2] = tmp;
    }
    idx.needsUpdate = true;
    geo.computeVertexNormals();
  }
  return geo;
}

/**
 * True Catmull-Clark Subdivision Surface on a quad cage (with optional crease edge preservation).
 * Turns coarse control cages into silky organic racing pods, helmets, wheel fenders, and rocks.
 */
export function subdivideCatmullClark(vertsIn, quadsIn, levels = 2, creaseSet = null) {
  let verts = vertsIn.map((v) => v.clone());
  let quads = quadsIn.map((q) => [...q]);
  let creases = creaseSet ? new Set(creaseSet) : new Set();

  const edgeKey = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);

  for (let lv = 0; lv < levels; lv++) {
    const facePoints = [];
    const edgeMap = new Map();
    const vertFaces = Array.from({ length: verts.length }, () => []);
    const vertEdges = Array.from({ length: verts.length }, () => new Set());

    for (let fi = 0; fi < quads.length; fi++) {
      const q = quads[fi];
      const fp = new THREE.Vector3();
      for (const vi of q) {
        fp.add(verts[vi]);
        vertFaces[vi].push(fi);
      }
      fp.divideScalar(q.length);
      facePoints.push(fp);

      for (let k = 0; k < q.length; k++) {
        const a = q[k];
        const b = q[(k + 1) % q.length];
        const key = edgeKey(a, b);
        vertEdges[a].add(key);
        vertEdges[b].add(key);
        if (!edgeMap.has(key)) {
          edgeMap.set(key, { a, b, faces: [fi], isCrease: creases.has(key), newIdx: -1 });
        } else {
          edgeMap.get(key).faces.push(fi);
        }
      }
    }

    const newVerts = [];
    const nextCreases = new Set();

    // Original vertices updated via Catmull-Clark rules
    for (let vi = 0; vi < verts.length; vi++) {
      const P = verts[vi];
      const incEdges = [...vertEdges[vi]].map((k) => edgeMap.get(k));
      const creaseEdges = incEdges.filter((e) => e.isCrease || e.faces.length < 2);

      if (creaseEdges.length >= 2) {
        // Sharp or boundary crease rule
        const avg = new THREE.Vector3();
        for (const e of creaseEdges) {
          const other = e.a === vi ? e.b : e.a;
          avg.add(verts[other]);
        }
        avg.divideScalar(creaseEdges.length);
        newVerts.push(P.clone().multiplyScalar(0.75).addScaledVector(avg, 0.25));
      } else {
        const n = vertFaces[vi].length || 1;
        const F = new THREE.Vector3();
        for (const fi of vertFaces[vi]) F.add(facePoints[fi]);
        F.divideScalar(n);

        const R = new THREE.Vector3();
        for (const e of incEdges) {
          R.add(verts[e.a]).add(verts[e.b]).multiplyScalar(0.5); // accumulated carefully below
        }
        // Recompute R cleanly
        R.set(0, 0, 0);
        for (const e of incEdges) {
          R.addScaledVector(verts[e.a], 0.5).addScaledVector(verts[e.b], 0.5);
        }
        R.divideScalar(incEdges.length || 1);

        const vNew = F.clone()
          .addScaledVector(R, 2)
          .addScaledVector(P, Math.max(0, n - 3))
          .divideScalar(Math.max(1, n));
        newVerts.push(vNew);
      }
    }

    // Add face points
    const faceStartIdx = newVerts.length;
    for (const fp of facePoints) newVerts.push(fp);

    // Add edge points
    for (const e of edgeMap.values()) {
      const ep = new THREE.Vector3().add(verts[e.a]).add(verts[e.b]);
      if (e.isCrease || e.faces.length < 2) {
        ep.multiplyScalar(0.5);
      } else {
        ep.add(facePoints[e.faces[0]]).add(facePoints[e.faces[1]]).multiplyScalar(0.25);
      }
      e.newIdx = newVerts.length;
      newVerts.push(ep);
      if (e.isCrease) {
        nextCreases.add(edgeKey(e.a, e.newIdx));
        nextCreases.add(edgeKey(e.b, e.newIdx));
      }
    }

    // Build refined quads
    const newQuads = [];
    for (let fi = 0; fi < quads.length; fi++) {
      const q = quads[fi];
      const fpIdx = faceStartIdx + fi;
      const m = q.length;
      for (let k = 0; k < m; k++) {
        const prev = q[(k - 1 + m) % m];
        const curr = q[k];
        const next = q[(k + 1) % m];
        const ePrev = edgeMap.get(edgeKey(prev, curr)).newIdx;
        const eNext = edgeMap.get(edgeKey(curr, next)).newIdx;
        newQuads.push([curr, eNext, fpIdx, ePrev]);
      }
    }

    verts = newVerts;
    quads = newQuads;
    creases = nextCreases;
  }

  // Convert subdivided quads into smooth BufferGeometry with spherical/planar UVs
  const positions = [];
  const uvs = [];
  const indices = [];
  for (const v of verts) {
    positions.push(v.x, v.y, v.z);
    const u = Math.atan2(v.x, v.z) / (Math.PI * 2) + 0.5;
    const w = v.y * 0.5 + 0.5;
    uvs.push(u, w);
  }
  for (const q of quads) {
    indices.push(q[0], q[1], q[2]);
    indices.push(q[0], q[2], q[3]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  ensureOutwardNormals(geo);
  return geo;
}

/**
 * Helper to create a subdivided sculpted pod / fairing from a tapered quad cage.
 */
export function createSculptedPod({
  length = 1.0,
  width = 0.5,
  height = 0.4,
  frontTaper = 0.45,
  rearTaper = 0.72,
  topTaper = 0.65,
  levels = 2,
} = {}) {
  const hz = length * 0.5;
  const hx = width * 0.5;
  const hy = height * 0.5;
  const verts = [
    // Front ring (z = +hz)
    new THREE.Vector3(-hx * frontTaper * topTaper, hy * frontTaper, hz),
    new THREE.Vector3(hx * frontTaper * topTaper, hy * frontTaper, hz),
    new THREE.Vector3(hx * frontTaper, -hy * 0.7, hz * 0.92),
    new THREE.Vector3(-hx * frontTaper, -hy * 0.7, hz * 0.92),
    // Mid-front (z = +hz * 0.25)
    new THREE.Vector3(-hx * topTaper, hy, hz * 0.2),
    new THREE.Vector3(hx * topTaper, hy, hz * 0.2),
    new THREE.Vector3(hx, -hy, hz * 0.2),
    new THREE.Vector3(-hx, -hy, hz * 0.2),
    // Rear ring (z = -hz)
    new THREE.Vector3(-hx * rearTaper * topTaper, hy * rearTaper, -hz),
    new THREE.Vector3(hx * rearTaper * topTaper, hy * rearTaper, -hz),
    new THREE.Vector3(hx * rearTaper, -hy * 0.85, -hz),
    new THREE.Vector3(-hx * rearTaper, -hy * 0.85, -hz),
  ];
  const quads = [
    [0, 3, 2, 1], // front
    [4, 0, 1, 5], // top front
    [5, 1, 2, 6], // right front
    [6, 2, 3, 7], // bottom front
    [7, 3, 0, 4], // left front
    [8, 4, 5, 9], // top rear
    [9, 5, 6, 10], // right rear
    [10, 6, 7, 11], // bottom rear
    [11, 7, 4, 8], // left rear
    [8, 9, 10, 11], // back
  ];
  return subdivideCatmullClark(verts, quads, levels);
}

/**
 * Creates a real curved NACA-like swept racing wing airfoil.
 */
export function createAirfoilWing({
  span = 1.45,
  chord = 0.38,
  thickness = 0.065,
  camber = 0.045,
  sweep = 0.14,
  arch = 0.05,
  spanSegments = 16,
  profileSegments = 16,
} = {}) {
  const positions = [];
  const uvs = [];
  const indices = [];

  const pStride = profileSegments + 1;
  for (let i = 0; i <= spanSegments; i++) {
    const sNorm = i / spanSegments; // 0..1 left to right
    const xPos = (sNorm - 0.5) * span;
    const distCenter = Math.abs(sNorm - 0.5) * 2; // 0 at center, 1 at tips
    const localChord = chord * (1 - 0.18 * distCenter * distCenter);
    const zShift = -sweep * distCenter * distCenter;
    const yShift = arch * (1 - distCenter * distCenter);

    for (let j = 0; j <= profileSegments; j++) {
      const a = (j / profileSegments) * Math.PI * 2;
      // Parameterize smooth airfoil: leading edge at +chord/2, trailing edge at -chord/2
      const u = 0.5 * (1 + Math.cos(a)); // 1->0->1
      const zLocal = (u - 0.5) * localChord + zShift;
      const yt = 5 * thickness * (0.2969 * Math.sqrt(Math.max(0, u)) - 0.126 * u - 0.3516 * u * u + 0.2843 * u * u * u - 0.1015 * u * u * u * u);
      const yc = camber * 4 * u * (1 - u);
      const yLocal = yShift + yc + (Math.sin(a) >= 0 ? yt : -yt * 0.65);

      positions.push(xPos, yLocal, zLocal);
      uvs.push(sNorm, j / profileSegments);
    }
  }

  for (let i = 0; i < spanSegments; i++) {
    for (let j = 0; j < profileSegments; j++) {
      const a = i * pStride + j;
      const b = (i + 1) * pStride + j;
      const c = (i + 1) * pStride + (j + 1);
      const d = i * pStride + (j + 1);
      indices.push(a, b, c, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a curved variable-radius tube along a 3D CatmullRomCurve3 (for wishbones, exhausts, trunks, cables, arches).
 */
export function createSweptTube(points, radiusFn, tubularSegments = 20, radialSegments = 10, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points, closed, 'catmullrom', 0.5);
  const frames = curve.computeFrenetFrames(tubularSegments, closed);
  const positions = [];
  const uvs = [];
  const indices = [];
  const stride = radialSegments + 1;

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    const P = curve.getPointAt(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const r = typeof radiusFn === 'function' ? radiusFn(t) : radiusFn;

    for (let j = 0; j <= radialSegments; j++) {
      const a = (j / radialSegments) * Math.PI * 2;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const vx = P.x + r * (cos * N.x + sin * B.x);
      const vy = P.y + r * (cos * N.y + sin * B.y);
      const vz = P.z + r * (cos * N.z + sin * B.z);
      positions.push(vx, vy, vz);
      uvs.push(j / radialSegments, t);
    }
  }

  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, c, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Smooth Lathe tire geometry (slick racing profile with curved shoulders & rim bead).
 * Axis is X (wheel rotates around X).
 */
export function createTireGeometry(radius = 0.37, width = 0.28, segments = 32) {
  const hw = width * 0.5;
  const innerR = radius * 0.58;
  const shoulderR = radius * 0.96;
  const pts = [
    new THREE.Vector2(innerR, -hw * 0.78),
    new THREE.Vector2(radius * 0.80, -hw * 0.98),
    new THREE.Vector2(shoulderR, -hw * 0.92),
    new THREE.Vector2(radius, -hw * 0.62),
    new THREE.Vector2(radius * 1.008, 0),
    new THREE.Vector2(radius, hw * 0.62),
    new THREE.Vector2(shoulderR, hw * 0.92),
    new THREE.Vector2(radius * 0.80, hw * 0.98),
    new THREE.Vector2(innerR, hw * 0.78),
    new THREE.Vector2(innerR, -hw * 0.78),
  ];
  const geo = new THREE.LatheGeometry(pts, segments);
  geo.rotateZ(Math.PI * 0.5); // Align axle with X axis
  geo.computeVertexNormals();
  return geo;
}

/**
 * Adds smooth vertical vertex-color AO gradient for cohesive stylized depth.
 */
export function applyVerticalAO(geo, bottomHex, topHex) {
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const minY = bb.min.y;
  const span = Math.max(0.001, bb.max.y - minY);
  const pos = geo.attributes.position;
  const cBot = new THREE.Color(bottomHex);
  const cTop = new THREE.Color(topHex);
  const tmp = new THREE.Color();
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, Math.min(1, (pos.getY(i) - minY) / span));
    tmp.copy(cBot).lerp(cTop, Math.pow(t, 0.85));
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}
