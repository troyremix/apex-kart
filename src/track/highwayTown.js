import * as THREE from 'three';
import { GeometryBatch } from '../assets/geometryBatch.js';
import { townAtlas, townTile } from './townAtlas.js';

const cream = '#fff1cd', ivory = '#fffcf2', navy = '#154673', azure = '#1785be';
const red = '#ea5333', gold = '#ffb612', green = '#218967', shadow = '#753b2c';
const quarter = Math.PI / 2;

// Static buildings are grouped by position, not by the player's progress.
// A different section of the course can be visible across a hairpin.
export function buildHighwayTown(group, spline, tf, animatedItems) {
  const material = new THREE.MeshStandardMaterial({
    map: townAtlas(tf), vertexColors: true, roughness: 0.87, envMapIntensity: 0.55,
  });
  const cells = new Map();
  const cube = new THREE.BoxGeometry(1, 1, 1);
  const globe = new THREE.SphereGeometry(1, 9, 6);
  const foliage = new THREE.SphereGeometry(1, 7, 4);
  const tube = new THREE.CylinderGeometry(1, 1, 1, 10);
  const spire = new THREE.CylinderGeometry(0.06, 1, 1, 10);
  const steeple = new THREE.CylinderGeometry(0.13, 1, 1, 4);
  const pennant = new THREE.BufferGeometry();
  pennant.setAttribute('position', new THREE.Float32BufferAttribute(
    [-0.5,0,0, 0,-1,0, 0.5,0,0, 0.5,0,0, 0,-1,0, -0.5,0,0], 3));
  pennant.computeVertexNormals();

  // Give each crown a lighter sunlit top even outside the live shadow map.
  const verts = foliage.attributes.position;
  const colors = [];
  for (let i = 0; i < verts.count; i++) {
    const k = (verts.getY(i) + 1) / 2;
    colors.push(0.40 + 0.85 * k, 0.54 + 0.63 * k, 0.69 + 0.23 * k);
  }
  foliage.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

  let seed = 77;
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const frame = (x, z, yaw = 0, y = 0) => new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
  const at = t => spline.getSampleAtT(t);
  const along = (t, lateral, rotation = 0) => {
    const s = at(t);
    const p = s.pos.addScaledVector(s.right, lateral);
    return frame(p.x, p.z, Math.atan2(s.forward.x, s.forward.z) + rotation);
  };
  const matrix = new THREE.Matrix4();
  const orientation = new THREE.Euler();
  const scale = new THREE.Vector3();
  const tint = new THREE.Color();
  const whiteTile = townTile();
  const tiles = Array.from({length: 15}, (_, i) => townTile(i));
  let detail = false;
  function put(parent, shape, paint, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0, tile) {
    matrix.makeRotationFromEuler(orientation.set(rx, ry, rz));
    matrix.scale(scale.set(w, h, d)).setPosition(x, y, z).premultiply(parent);
    const ix = Math.floor(matrix.elements[12] / 64), iz = Math.floor(matrix.elements[14] / 64);
    const key = ix + '/' + iz + (detail ? '/detail' : '');
    let cell = cells.get(key);
    if (!cell) {
      cell = { batch: new GeometryBatch(), detail };
      cells.set(key, cell);
    }
    cell.batch.append(shape, matrix, tint.set(paint), tiles[tile] || whiteTile);
  }
  const box = (p, ...args) => put(p, cube, ...args);
  const pole = (p, color, x, y, z, r, h) => put(p, tube, color, x, y, z, r, h, r);
  const crown = (p, color, x, y, z, w, h, d) => put(p, foliage, color, x, y, z, w, h, d);
  const world = frame(0, 0);

  // Test the full footprint against every road segment, including the other
  // side of the return bends. Keep an extra margin beyond the outer rail.
  const footprints = [];
  const buildings = [];
  function fits(p, radius, building = false) {
    const x = p.elements[12], z = p.elements[14];
    if (x + radius > 284 || z - radius < -246) return false;
    for (const s of spline.samples) {
      const dx = x - s.pos.x, dz = z - s.pos.z;
      if (dx * dx + dz * dz < (s.halfWidth + radius + 1.9) ** 2) return false;
    }
    for (const other of buildings) {
      if ((x - other.x) ** 2 + (z - other.z) ** 2 < (radius + other.radius) ** 2) return false;
    }
    const entry = { x, z, radius };
    if (building) buildings.push(entry);
    footprints.push(entry);
    return true;
  }

  function villa(p, w, d, floors, style, market) {
    const h = 3.5 * floors + 0.4;
    const terracotta = [red, '#c8492c', '#f5723e', '#d44b30'][style % 4];
    box(p, '#ffffff', 0, h / 2, 0, w, h, d, 0, 0, 0, style + (floors === 2 ? 6 : 0));
    box(p, cream, 0, h - 0.18, 0, w + 0.49, 0.33, d + 0.52);
    // A triangular prism closes the gable at each end.
    put(p, gable, cream, 0, h, 0, w, 0.235 * d, d);
    for (const s of [-1, 1]) {
      box(p, terracotta, 0, h + 0.117 * d, s * d * 0.25, w + 0.84,
        0.32, d * 0.553 + 0.9, s * 0.438);
    }
    detail = true;
    box(p, shadow, 0, h - 0.22, d / 2 + 0.33, w + 0.63, 0.19, 0.25);
    box(p, terracotta, 0, h + 0.234 * d + 0.12, 0, w + 0.78, 0.24, 0.3);
    box(p, ivory, w * 0.3, h + 1.45, -d * 0.17, 0.75, 2.7, 0.81);
    box(p, terracotta, w * 0.3, h + 2.81, -d * 0.17, 1, 0.31, 1.06);
    if (market) {
      const stripe = ['#fff6ec','#e0ffe4','#ffefb5'][style % 3];
      box(p, stripe, 0, 3.16, d / 2 + 0.65, w - 0.3, 0.17, 1.57, 0.36, 0, 0, 14);
      box(p, stripe, 0, 2.77, d / 2 + 1.36, w - 0.3, 0.31, 0.12, 0, 0, 0, 14);
    } else {
      box(p, cream, 0, 3.78, d / 2 + 0.22, w, 0.24, 0.53);
    }
    detail = false;
  }
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, 0);
  shape.lineTo(0, 1);
  shape.lineTo(0.5, 0);
  shape.closePath();
  const gable = new THREE.ExtrudeGeometry(shape, {depth: 1, bevelEnabled: false});
  gable.translate(0, 0, -0.5);
  gable.rotateY(quarter);

  function clock(p) {
    box(p, cream, 0, 10, 0, 6.8, 20, 6.8);
    for (const x of [-3.22,3.22]) for (const z of [-3.22,3.22]) {
      box(p, '#df8846', x, 10, z, 0.56, 20, 0.56);
    }
    for (const h of [2, 11.6, 19.8]) {
      box(p, '#d17937', 0, h - 0.25, 0, 7.35, 0.32, 7.35);
      box(p, ivory, 0, h, 0, 7.67, 0.36, 7.67);
    }
    for (let i = 0; i < 4; i++) {
      const side = p.clone().multiply(frame(0, 0, i * quarter));
      for (const h of [5.1, 8.4]) box(side, navy, 0, h, 3.43, 1.39, 2.38, 0.18);
      box(side, '#ffffff', 0, 15.95, 3.45, 5.55, 5.55, 0.24, 0, 0, 0, 12);
      box(side, navy, 0, 21.9, 2.72, 4.74, 3.66, 0.21);
      for (const x of [-2.55,0,2.55]) box(side, ivory, x, 21.9, 2.93, 0.47, 3.74, 0.61);
    }
    box(p, ivory, 0, 23.7, 0, 7.45, 0.64, 7.45);
    box(p, azure, 0, 24.15, 0, 8, 0.33, 8);
    put(p, steeple, '#087fa9', 0, 26.94, 0, 5.65, 5.56, 5.65, 0, quarter / 2);
    put(p, globe, gold, 0, 30.15, 0, 0.77, 0.77, 0.77);
    pole(p, navy, 0, 31.5, 0, 0.084, 2.55);
    box(p, red, 1.37, 32.29, 0, 2.7, 1.46, 0.11);
  }

  function tree(p, k, cypress) {
    if (!fits(p, (cypress ? 1.16 : 2.34) * k)) return;
    box(p, shadow, 0, k * 1.81, 0, k * 0.43, k * 3.6, k * 0.43);
    if (cypress) {
      crown(p, '#169365', 0, 3.85*k, 0, k, 3.53*k, k);
    } else {
      const hue = ['#66b74c','#77bf45','#37aa66'][Math.floor(rand() * 3)];
      crown(p, '#218452', 0, 3.6*k, 0, 1.78*k, 1.68*k, 1.79*k);
      crown(p, hue, 0.36*k, 4.81*k, 0.22*k, 1.58*k, 1.82*k, 1.63*k);
      detail = true;
      crown(p, hue, -0.86*k, 4.07*k, -0.37*k, 1.23*k, 1.24*k, 1.3*k);
      detail = false;
    }
  }

  function lamp(p, side, index) {
    box(p, navy, 0, 3.42, 0, 0.17, 6.84, 0.17);
    box(p, navy, side*0.52, 6.82, 0, 1.63, 0.17, 0.18, 0, 0, side*0.16);
    box(p, navy, side*1.32, 6.96, 0, 1.15, 0.23, 0.48);
    box(p, ivory, side*1.32, 6.81, 0, 1, 0.11, 0.4);
    detail = true;
    const color = [azure, '#f37a39', '#15a891', '#2557b3'][index % 4];
    box(p, color, -side*0.73, 5.03, 0, 1.28, 3.3, 0.075);
    box(p, gold, 0, 6.54, 0, 0.32, 0.19, 0.31);
    box(p, ivory, -side*0.73, 3.85, 0, 1.3, 0.18, 0.1);
    for (const s of [-1,1]) box(p, ivory, -side*0.73 + s*0.18, 5.66, 0, 0.18, 0.82, 0.11, 0, 0, s*0.51);
    detail = false;
  }

  function flags(t) {
    const p = along(t, 0);
    const width = at(t).halfWidth + 2.15;
    for (const s of [-1,1]) box(p, navy, s*width, 5.54, 0, 0.18, 11.08, 0.18);
    for (let j = -12; j <= 12; j++) {
      const x = j * width / 12.5, y = 8.42 + 0.017*x*x;
      box(p, navy, x, y, 0, width/12, 0.045, 0.04, 0, 0, x * 0.034);
      put(p, pennant, [gold,red,ivory,azure,ivory][(j+15)%5], x, y,
        0, 0.84, 1.22, 1, 0.2, 0, 0.034*x);
    }
  }

  function lighthouse(p) {
    pole(p, navy, 0, 1, 0, 5, 2.5);
    for (let j = 0; j < 6; j++) pole(p, j % 2 ? red : ivory, 0, 3.7 + j*3.6, 0, 4.2 - j*0.29, 3.65);
    pole(p, navy, 0, 23.72, 0, 3.93, 0.83);
    pole(p, '#ffd975', 0, 26.22, 0, 2.54, 4.31);
    for (let j = 0; j < 8; j++) {
      const a = j * Math.PI / 4;
      pole(p, navy, 2.54*Math.cos(a), 26.23, 2.54*Math.sin(a), 0.13, 4.36);
    }
    put(p, spire, red, 0, 30.33, 0, 3.86, 4.29, 3.86);
    pole(p, gold, 0, 32.69, 0, 0.26, 1.56);
  }

  function sailboat(p, color) {
    put(p, globe, navy, 0, -0.75, 0, 7.51, 2.25, 2.22);
    box(p, cream, 0, 1.08, 0, 11.7, 0.96, 3.54);
    pole(p, navy, 0, 9, 0, 0.13, 16);
    put(p, pennant, ivory, -3.42, 2.27, 0, 6.12, 14, 1, 0, 0, Math.PI - 0.19);
    put(p, pennant, color, 2.64, 2.27, 0, 4.89, 10, 1, 0, 0, Math.PI + 0.19);
  }

  // Share a single rotor mesh between mills. Trees and buildings remain static.
  const rotor = new GeometryBatch();
  for (let j = 0; j < 4; j++) {
    const a = quarter * j;
    const blade = (color, r, z, width, h, depth) => {
      matrix.makeRotationZ(a).scale(scale.set(width,h,depth));
      matrix.setPosition(-Math.sin(a) * r, Math.cos(a) * r, z);
      rotor.append(cube, matrix, tint.set(color), whiteTile);
    };
    blade(shadow, 4.67, 0.11, 0.34, 9.34, 0.48);
    blade(ivory, 6.31, 0, 1.88, 5.74, 0.21);
    blade(red, 8.28, 0.01, 1.93, 0.5, 0.24);
  }
  const rotorGeo = rotor.build();
  function windmill(p) {
    pole(p, cream, 0, 6, 0, 3.75, 12);
    put(p, spire, red, 0, 14.12, 0, 4.82, 5.29, 4.82);
    pole(p, azure, 0, 3, 0, 3.82, 0.81);
    const sails = new THREE.Mesh(rotorGeo, material);
    sails.position.set(0, 11, 4.4).applyMatrix4(p);
    const base = new THREE.Quaternion().setFromRotationMatrix(p);
    const axis = new THREE.Vector3(0,0,1);
    const spin = (_, t) => sails.quaternion.setFromAxisAngle(axis, 0.62 - t * 0.41).premultiply(base);
    spin(0,0);
    animatedItems.push(spin);
    group.add(sails);
    put(p, globe, gold, 0, 11, 4.67, 0.76, 0.76, 0.93);
  }

  function pitStand(p) {
    box(p, navy, 0, 3.4, 0, 33, 6.8, 8);
    box(p, ivory, 0, 7.4, 1, 34, 0.66, 11);
    box(p, azure, 0, 7.64, 6.54, 34, 0.72, 0.34);
    box(p, '#ffffff', 0, 4.15, 4.1, 13, 4.76, 0.34, 0, 0, 0, 13);
    for (const side of [-1,1]) {
      for (let i = 0; i < 4; i++) {
        box(p, '#4c94af', side * (7.85 + i*2.36), 4.34, 4.05, 2.1, 3.4, 0.22);
        box(p, ivory, side * (6.76 + i*2.36), 3.64, 4.62, 0.22, 7.24, 0.45);
      }
      box(p, red, side*11.6, 1.89, 4.33, 9.8, 0.51, 0.3);
      pole(p, navy, side*14.8, 9.32, 2, 0.113, 4.21);
      box(p, side > 0 ? red : gold, side*14.8 + 1.55, 10.95, 2, 3.12, 1.68, 0.13);
    }
  }

  // The island ends beyond the two outer straights. Neither water nor the
  // retaining wall overlaps the driving surface.
  const water = new THREE.Mesh(new THREE.PlaneGeometry(2150, 2150),
    new THREE.MeshStandardMaterial({ color: '#159ac2', roughness: 0.44, metalness: 0.08 }));
  water.rotation.x = -quarter;
  water.position.y = -1.05;
  group.add(water);
  box(world, cream, 284, -0.52, 0, 1.22, 1.66, 492);
  box(world, cream, 0, -0.52, -246, 568, 1.66, 1.22);
  for (const [x,z] of [[293,-54],[-212,-265]]) {
    pole(world, '#bba38a', x, -1.1, z, 11.9, 2.87);
    lighthouse(frame(x,z));
  }
  for (let i = 0; i < 8; i++) {
    sailboat(frame(317 + rand()*68, 230 - i*55, 0.8 + rand()), i%2 ? red : gold);
    sailboat(frame(180 - i*61, -275 - rand()*52, rand()), i%2 ? azure : red);
  }
  for (let i = 0; i < 65; i++) {
    const a = i * 2 * Math.PI / 65;
    const r = 450 + rand()*70;
    put(world, globe, i % 3 ? '#4eab90' : '#5799ab', Math.cos(a)*r, -8, Math.sin(a)*r,
      47 + rand()*41, 19 + rand()*27, 51 + rand()*44);
  }

  const tower = along(0.172, 43.8, -0.56*Math.PI);
  if (fits(tower, 5.8, true)) clock(tower);
  for (const [t,side] of [[0.004,-1],[0.025,-1],[0.996,1],[0.018,1]]) {
    const stand = along(t, side*34, side*quarter);
    if (fits(stand, 17.8, true)) pitStand(stand);
  }
  for (const [t,offset] of [[0.428,-32],[0.581,-42],[0.765,39],[0.838,-33],[0.91,39]]) {
    const mill = along(t, offset, Math.sign(offset)*quarter + 0.39);
    if (fits(mill, 11, true)) windmill(mill);
  }

  function row(start, end, side, offset) {
    for (let t = start; t < end; t += 14.4 / spline.totalLength) {
      const w = 8 + rand()*2.55, d = 6.4 + rand()*1.13;
      const p = along(t, side * (offset + rand()*1.4), side*quarter);
      if (!fits(p, Math.hypot(w/2 + 0.48, d/2 + 1.45), true)) continue;
      villa(p, w, d, rand() > 0.55 ? 2 : 3, Math.floor(rand()*6), rand() > 0.32);
    }
  }
  // Start promenade, clock square, marina, orchard bends, seafront, old town.
  for (const side of [-1,1]) {
    row(0.044, 0.151, side, 20);
    row(0.942, 0.981, side, 21);
  }
  row(0.159, 0.26, -1, 22);
  row(0.291, 0.398, 1, 23);
  row(0.443, 0.48, -1, 23);
  row(0.516, 0.567, 1, 26);
  row(0.608, 0.69, -1, 23);
  row(0.70, 0.75, 1, 21);
  row(0.80, 0.86, 1, 25);
  row(0.85, 0.95, -1, 22);

  for (const t of [0.061, 0.151, 0.193, 0.352, 0.482, 0.644, 0.739, 0.884, 0.968]) flags(t);
  for (let i = 0; i < 144; i++) {
    for (const side of [-1,1]) {
      const t = i/144 + (side > 0 ? 0.0009 : 0);
      const s = at(t);
      const quay = side === 1 && ((t > 0.2 && t < 0.294) || (t > 0.58 && t < 0.701));
      const park = (t > 0.37 && t < 0.59) || (t > 0.74 && t < 0.943);
      if (!quay && (side < 0 || t < 0.149 || t > 0.18)) {
        const k = park ? 1.38 + rand()*0.48 : 0.81 + rand()*0.48;
        tree(along(t, side*(park ? 17 : 14.87)), k, i%3 === 0);
      }
      if (park) tree(along(t + 0.003, side*(26 + rand()*19)), 1.4 + rand()*1.25, i%4 === 1);
      if (!(i%2) && Math.abs(s.curvature) < 0.21 && t > 0.009 && t < 0.99) {
        lamp(along(t, side*(s.halfWidth + 2.9)), side, i/2 + (side > 0 ? 1 : 0));
      }
      if (!quay && Math.abs(s.curvature) < 0.4) {
        for (let j = 0; j < 2; j++) {
          const u = t + j/288;
          const p = along(u, side*(at(u).halfWidth + 4.21));
          box(p, '#549940', 0, 0.91, 0, 2.35, 1.82, 7.12);
          detail = true;
          for (const z of [-2.2, 0, 2.2]) {
            crown(p, '#81bf44', 0, 1.68, z, 1.25, 0.55 + rand()*0.47, 1.72);
          }
          if (i%2 === j) crown(p, side > 0 ? red : gold, side*0.82, 1.98, 0, 0.61, 0.36, 1.06);
          detail = false;
        }
      }
    }
  }

  // Reflectors give the player a speed cue at the edge of the frame.
  detail = true;
  for (let i = 0; i < 240; i++) {
    const t = i / 240, s = at(t);
    for (const side of [-1, 1]) {
      const p = along(t, side * (s.halfWidth + 1.21));
      box(p, '#8298a9', 0, 0.7, 0, 0.45, 1.1, 0.27);
      box(p, gold, side * 0.237, 0.91, 0, 0.049, 0.18, 0.21);
    }
  }
  detail = false;

  // Low hills in the infield and behind the return leg break up the horizon.
  for (let i = 0; i < 90; i++) {
    const x = rand()*590 - 365, z = rand()*446 - 218;
    const p = frame(x,z);
    const radius = 19 + rand()*38;
    if (fits(p, radius)) put(p, globe, i%2 ? '#80bd58' : '#58ab70', 0,-2,0, radius, 8 + rand()*18, radius);
  }

  const chunks = [];
  for (const [name, cell] of cells) {
    const geo = cell.batch.build();
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = 'harbour/' + name;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    chunks.push({ mesh, detail: cell.detail, sphere: geo.boundingSphere });
  }
  function updateScenery(cameraPosition) {
    for (const {mesh, detail, sphere} of chunks) {
      const distance = cameraPosition.distanceTo(sphere.center) - sphere.radius;
      mesh.visible = distance < (detail ? 106 : 420);
      mesh.castShadow = !detail && distance < 80;
    }
  }
  return { updateScenery, footprints };
}
