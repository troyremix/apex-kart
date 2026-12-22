import assert from 'node:assert/strict';
import * as THREE from 'three';
import { KARTS } from '../src/config/karts.js';
import { TRACKS } from '../src/config/tracks.js';
import { buildKartModel } from '../src/assets/kartBuilder.js';
import { addRivalLod } from '../src/assets/kartLod.js';
import { TrackSpline } from '../src/track/trackSpline.js';
import { buildTrackWorld } from '../src/track/trackBuilder.js';
import { GhostSystem } from '../src/replay/ghostSystem.js';

function triangles(mesh) {
  const { attributes: { position }, index } = mesh.geometry;
  const vertex = i => new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(i) : i)
    .applyMatrix4(mesh.matrixWorld);
  const result = [];
  for (let i = 0; i < (index?.count ?? position.count); i += 3) {
    const t = new THREE.Triangle(vertex(i), vertex(i + 1), vertex(i + 2));
    if (t.getArea() > 1e-12) result.push(t);
  }
  return result;
}

// Require a real intersection, since the bounding boxes of detached,
// swept-back wings can overlap even when the meshes are visibly separated.
function intersects(first, second) {
  const ray = new THREE.Ray(), hit = new THREE.Vector3();
  function crosses({a, b, c}, face) {
    function edge(start, end) {
      ray.origin.copy(start);
      ray.direction.subVectors(end, start).normalize();
      return ray.intersectTriangle(face.a, face.b, face.c, false, hit) &&
        hit.distanceToSquared(start) <= end.distanceToSquared(start) + 1e-10;
    }
    return edge(a,b) || edge(b,c) || edge(c,a);
  }
  const left = triangles(first), right = triangles(second);
  const boxes = right.map(t => new THREE.Box3().setFromPoints([t.a, t.b, t.c]));
  const box = new THREE.Box3();
  for (const t of left) {
    box.setFromPoints([t.a, t.b, t.c]);
    if (right.some((u,i) => box.intersectsBox(boxes[i]) && (crosses(t,u) || crosses(u,t)))) return true;
  }
  return false;
}

function helmetClearance(helmet, mesh) {
  const inverse = helmet.matrixWorld.clone().invert();
  const zero = new THREE.Vector3(), point = new THREE.Vector3();
  let min = Infinity;
  for (const tri of triangles(mesh)) {
    for (const v of [tri.a,tri.b,tri.c]) v.applyMatrix4(inverse);
    min = Math.min(min, tri.closestPointToPoint(zero, point).length());
  }
  return min / helmet.geometry.parameters.radius;
}

export function checkArt(test, tf, props) {
  const model = id => buildKartModel(KARTS.find(k => k.id === id), tf);
  const poses = [{}, {steer: 1}, {steer: -1, isDrifting: true, slipAngle: -0.55},
    {steer: 1, isDrifting: true, slipAngle: 0.55}, {boostIntensity: 1, boostMode: 'nitro'}, {}];
  test('01 grips, cockpit clearance, wing joints and exhaust deployment', () => {
    const rig = model('vanguard');
    const get = name => rig.root.getObjectByName(name);
    for (const pose of poses) {
      for (let i = 0; i < 60; i++) rig.updateVisuals(1/60, pose);
      rig.root.updateMatrixWorld(true);
      for (const wing of [rig.wingLeftPivot,rig.wingRightPivot]) {
        const blade = wing.getObjectByName('airfoil');
        const pylon = wing.getObjectByName('pylon');
        assert.ok(intersects(pylon, blade), 'wing separated from support');
        assert.ok(rig.bodyPivot.children.some(m => m.isMesh && m.visible && !m.material.transparent &&
          intersects(pylon, m)), 'wing support detached from chassis');
        assert.ok(intersects(blade, wing.getObjectByName('endplate')), 'detached endplate');
      }
      for (const side of [-1, 1]) {
        const grip = get('grip-' + side);
        const wrist = get('forearm-' + side).localToWorld(new THREE.Vector3(0,0.5,0));
        assert.ok(intersects(grip, get('steering-rim')), 'hand off wheel');
        assert.ok(wrist.distanceTo(grip.getWorldPosition(new THREE.Vector3())) < 1e-5);
      }
      for (const name of ['seat-back', 'vanguard-hull']) {
        const d = helmetClearance(get('pilot01-shell'), get(name));
        assert.ok(d > 1, name + ' touches helmet at ' + d + ' radii');
      }
      assert.equal(rig.thrusterPods.length, 3);
      for (const pod of rig.thrusterPods) {
        assert.equal(pod.position.z < pod.userData.baseZ - 0.2, !!pose.boostIntensity);
      }
    }
  });
  test('Cloud Nine tail lights and Phantom cockpit', () => {
    const cloud = model('cloudnine');
    cloud.root.updateMatrixWorld(true);
    const rings = cloud.bodyPivot.children.filter(m => m.name === 'tail-ring');
    assert.equal(rings.length, 2);
    for (const ring of rings) {
      assert.ok(cloud.bodyPivot.children.some(m => m.isMesh && m !== ring && intersects(m, ring)));
    }
    const phantom = model('phantom');
    for (const pose of poses) {
      for (let i = 0; i < 60; i++) phantom.updateVisuals(1/60, pose);
      phantom.root.updateMatrixWorld(true);
      const d = helmetClearance(phantom.driverHead.children[0], phantom.root.getObjectByName('dorsal-fin'));
      assert.ok(d > 1, 'fin touches helmet at ' + d + ' radii');
    }
  });
  test('Highway scenery keeps the entire road clear, including return bends', () => {
    const path = new TrackSpline(TRACKS.find(t => t.id === 'highway'), 960);
    const {group, updateScenery, footprints, animatedItems} = buildTrackWorld(path, tf, props);
    assert.ok(animatedItems.length >= 5, 'missing animated windmills');
    for (const update of animatedItems) update(1/60, 5);
    assert.ok(footprints.length > 100);
    for (const {x,z,radius} of footprints) {
      for (const s of path.samples) {
        assert.ok(Math.hypot(x-s.pos.x, z-s.pos.z) > s.halfWidth + radius + 1.85);
      }
    }
    const cells = group.children.filter(c => c.name.startsWith('harbour/'));
    let min = Infinity;
    for (const cell of cells) {
      const { position, uv, color } = cell.geometry.attributes;
      assert.equal(uv.count, position.count);
      assert.equal(color.count, position.count);
      const {center,radius} = cell.geometry.boundingSphere;
      const nearby = path.samples.filter(s => s.pos.distanceTo(center) < radius + s.halfWidth + 4);
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
        assert.ok(Number.isFinite(x + y + z));
        if (y < 0.25 || y > 5.5) continue;
        for (const s of nearby) {
          const dx = x - s.pos.x, dz = z - s.pos.z;
          min = Math.min(min, Math.sqrt(dx*dx + dz*dz) - s.halfWidth);
        }
      }
    }
    console.log('      • Checked ' + footprints.length + ' placements, closest roadside vertex ' + min.toFixed(2) + ' m outside road edge');
    assert.ok(min > 0.5);
    for (let i = 0; i < path.samples.length; i += 12) {
      updateScenery(path.samples[i].pos);
      assert.ok(cells.some(c => c.visible) && cells.some(c => !c.visible));
    }
  });
  test('Rivals retain boost and switch detail without oscillating', () => {
    for (const k of KARTS) {
      const rig = model(k.id);
      addRivalLod(rig, k.palette);
      const far = rig.root.getObjectByName('distant-rival');
      for (const [dist, reduced] of [[20,false],[35,false],[42,true],[35,true],[25,false]]) {
        rig.setDistance(dist, {boostIntensity:1});
        assert.equal(far.visible, reduced);
        assert.equal(rig.bodyPivot.parent.visible, !reduced);
        assert.equal(far.children[0].visible, true);
      }
      assert.ok(far.geometry.index.count / 3 < 15000);
    }
  });
  test('Ghost playback omits the shadow plane and follows saved positions', () => {
    const ghost = new GhostSystem();
    const kart = model('vanguard');
    ghost.playbackFrames = [[0,1,0,0,3.1,0], [1,3,0,0,-3.1,0.1], [2,5,0,0,-3,0.2]];
    ghost.attachGhostMesh(kart.root, new THREE.Group());
    assert.equal(kart.root.getObjectByName('contact-shadow').visible, false);
    assert.equal(kart.root.position.x,1);
    ghost.updatePlayback(0.5,0);
    assert.equal(kart.root.position.x,2);
    assert.ok(Math.abs(kart.root.rotation.y - Math.PI) < 1e-5);
  });
}
