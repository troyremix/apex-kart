import * as THREE from 'three';

// Static triangles in the coordinate system of a common parent. Use this only
// inside a single moving part (wheel, steering pivot, wing) or a scenery cell.
export class GeometryBatch {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.colors = [];
    this.uvs = [];
    this.indices = [];
    this.point = new THREE.Vector3();
    this.normalMatrix = new THREE.Matrix3();
  }

  append(geometry, transform, tint = null, uvRect = null) {
    const { position, normal, uv, color } = geometry.attributes;
    const base = this.positions.length / 3;
    const p = this.point;
    this.normalMatrix.getNormalMatrix(transform);
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(transform);
      this.positions.push(p.x, p.y, p.z);
      p.fromBufferAttribute(normal, i).applyNormalMatrix(this.normalMatrix);
      this.normals.push(p.x, p.y, p.z);
      if (tint) {
        if (color) {
          this.colors.push(color.getX(i) * tint.r, color.getY(i) * tint.g, color.getZ(i) * tint.b);
        } else {
          this.colors.push(tint.r, tint.g, tint.b);
        }
      }
      if (uvRect) {
        this.uvs.push(uvRect[0] + (uv ? uv.getX(i) : 0) * uvRect[2], uvRect[1] + (uv ? uv.getY(i) : 0) * uvRect[3]);
      } else {
        this.uvs.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
      }
    }
    const index = geometry.index;
    for (let i = 0; i < (index ? index.count : position.count); i++) {
      this.indices.push(base + (index ? index.getX(i) : i));
    }
  }

  build() {
    const geo = new THREE.BufferGeometry();
    const attr = (name, values, size) => geo.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
    attr('position', this.positions, 3);
    attr('normal', this.normals, 3);
    attr('uv', this.uvs, 2);
    if (this.colors.length) attr('color', this.colors, 3);
    geo.setIndex(this.indices);
    geo.computeBoundingSphere();
    return geo;
  }
}

// Called before uploading the model to the GPU. The original source buffers
// may be shared by two wings, so no individual part owns their disposal here.
export function combineFixedParts(parent) {
  const batches = new Map();
  for (const part of parent.children) {
    if (!part.isMesh || part.name || part.children.length || part.material.transparent ||
        Array.isArray(part.material) || !part.visible) continue;
    if (!batches.has(part.material)) batches.set(part.material, []);
    batches.get(part.material).push(part);
  }
  for (const [material, parts] of batches) {
    if (parts.length < 2) continue;
    const batch = new GeometryBatch();
    for (const part of parts) {
      part.updateMatrix();
      batch.append(part.geometry, part.matrix);
      parent.remove(part);
    }
    const combined = new THREE.Mesh(batch.build(), material);
    combined.castShadow = parts.some(p => p.castShadow);
    combined.receiveShadow = parts.some(p => p.receiveShadow);
    parent.add(combined);
  }
}
