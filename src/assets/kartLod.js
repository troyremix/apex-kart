import * as THREE from 'three';
import { GeometryBatch } from './geometryBatch.js';

// Collapse vertices closer than a pixel at the switch distance (720p).
// Keep paint boundaries separate, then discard triangles with coincident ends.
function simplify(batch) {
  const reduced = new GeometryBatch();
  const cells = new Map();
  const ids = [];
  const quantize = x => Math.round(x * 14);
  for (let i = 0; i < batch.positions.length; i += 3) {
    const p = batch.positions, c = batch.colors;
    const key = [quantize(p[i]),quantize(p[i+1]),quantize(p[i+2]),c[i],c[i+1],c[i+2]].join(',');
    let id = cells.get(key);
    if (id === undefined) {
      id = cells.size;
      cells.set(key,id);
      reduced.positions.push(p[i],p[i+1],p[i+2]);
      reduced.colors.push(c[i],c[i+1],c[i+2]);
      reduced.normals.push(0,0,0);
      reduced.uvs.push(0,0);
    }
    ids.push(id);
  }
  for (let i = 0; i < batch.indices.length; i += 3) {
    const a = ids[batch.indices[i]], b = ids[batch.indices[i+1]], c = ids[batch.indices[i+2]];
    if (a !== b && a !== c && b !== c) reduced.indices.push(a,b,c);
  }
  const geometry = reduced.build();
  geometry.computeVertexNormals();
  return geometry;
}

// Bake the actual silhouette once, before the rig is placed on the grid.
// Distant rivals keep their paint, head, contact shadow and exhaust flashes.
// Fine wheel, suspension and cockpit animation stays on the near model.
export function addRivalLod(rig, palette) {
  const { root, bodyPivot, driverTorso, steeringWheelPivot } = rig;
  root.updateMatrixWorld(true);
  const batch = new GeometryBatch();
  const matrix = new THREE.Matrix4();
  const paint = new THREE.Color();
  function bake(part) {
    if (part === driverTorso || part === steeringWheelPivot || !part.visible) return;
    if (part.isMesh && !part.material.transparent && !Array.isArray(part.material)) {
      const m = part.material;
      paint.copy(m.color);
      if (m.emissive) paint.add(m.emissive);
      batch.append(part.geometry, part.matrixWorld, paint);
    }
    part.children.forEach(bake);
  }
  bake(bodyPivot);

  const wheel = new THREE.CylinderGeometry(1, 1, 1, 12).rotateZ(Math.PI / 2);
  for (const {mesh, radius} of rig.wheelSpinMeshes) {
    matrix.makeScale(radius * 0.98, radius, radius).setPosition(mesh.parent.position);
    batch.append(wheel, matrix, paint.set('#181c24'));
  }
  const head = new THREE.SphereGeometry(1, 12, 8);
  const center = new THREE.Vector3().setFromMatrixPosition(rig.driverHead.matrixWorld);
  matrix.makeScale(0.31, 0.32, 0.32).setPosition(center);
  batch.append(head, matrix, paint.set(palette.helmet));
  center.z += 0.18;
  matrix.makeScale(0.306, 0.174, 0.21).setPosition(center);
  batch.append(head, matrix, paint.set('#102043'));
  center.z -= 0.18;
  center.y -= 0.36;
  matrix.makeScale(0.277, 0.29, 0.203).setPosition(center);
  batch.append(head, matrix, paint.set(palette.suit));

  const near = new THREE.Group();
  for (const part of [...root.children]) {
    if (part.isGroup) near.add(part); // leave the shadow plane on the root
  }
  const far = new THREE.Mesh(simplify(batch), new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.42, metalness: 0.1,
  }));
  far.name = 'distant-rival';
  far.visible = false;
  const jets = new GeometryBatch();
  for (const flame of rig.flameMeshes) {
    jets.append(flame.children[0].geometry, flame.matrixWorld);
  }
  const glow = new THREE.Mesh(jets.build(), new THREE.MeshBasicMaterial({color: palette.flameCore}));
  far.add(glow);
  root.add(near, far);

  // Hysteresis prevents flicker when two cars follow each other at ~35 m.
  rig.setDistance = (distance, state) => {
    far.visible = distance > (far.visible ? 31 : 39);
    near.visible = !far.visible;
    glow.visible = state.boostIntensity > 0.06;
    if (glow.visible) glow.material.color.copy(rig.flameMeshes[0].children[1].material.color);
  };
}
