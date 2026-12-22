import * as THREE from 'three';
import { combineFixedParts } from './geometryBatch.js';

// A seated driver with the same head and torso pivots as the other karts.
// The gloves belong to the wheel. Sleeves bridge those grips to the moving
// shoulders, so the driver can lean without taking a hand off the wheel.
export function buildDriver01(body, steering, seatY, seatZ, mats, numberMat) {
  const torso = new THREE.Group();
  torso.position.set(0, seatY, seatZ);
  body.add(torso);
  const head = new THREE.Group();
  head.position.set(0, 0.685, -0.045);
  torso.add(head);

  const yellow = new THREE.MeshStandardMaterial({ color: '#ffb211', roughness: 0.3 });
  const suit = new THREE.MeshStandardMaterial({ color: '#143da3', roughness: 0.58 });
  const dark = new THREE.MeshStandardMaterial({ color: '#142443', roughness: 0.38 });
  const glass = new THREE.MeshPhysicalMaterial({
    color: '#071733', metalness: 0.42, roughness: 0.15, clearcoat: 0.9,
  });
  const eyes = new THREE.MeshStandardMaterial({ color: '#eeffff', emissive: '#63ecff', emissiveIntensity: 1.5 });
  const ball = new THREE.SphereGeometry(1, 12, 8);
  function mesh(parent, geometry, material, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }
  function oval(parent, material, x, y, z, w, h, d) {
    const m = mesh(parent, ball, material, x, y, z);
    m.scale.set(w, h, d);
    return m;
  }

  oval(torso, suit, 0, 0.184, -0.027, 0.246, 0.257, 0.191).castShadow = true;
  mesh(torso, new THREE.TorusGeometry(0.166, 0.043, 8, 20), yellow, 0, 0.397, -0.045).rotation.x = Math.PI / 2;
  const dome = mesh(head, new THREE.SphereGeometry(1, 28, 18), mats.primary);
  dome.name = 'pilot01-shell';
  dome.scale.set(0.335, 0.31, 0.34);
  dome.castShadow = true;

  // The UV patch follows the shell without mirroring the racing number.
  function patch(material, phi, arc, start, length, size, sections) {
    const geom = new THREE.SphereGeometry(1, sections, 7, phi - arc/2, arc, start, length);
    mesh(head, geom, material).scale.copy(dome.scale).multiplyScalar(size);
  }
  const rear = Math.PI * 1.5;
  patch(mats.secondary, rear, 2*Math.PI, 1.49, 0.70, 1.009, 32);
  patch(mats.accent, rear, 2*Math.PI, 2.16, 0.11, 1.014, 32);
  for (const center of [Math.PI/2, rear]) {
    patch(mats.secondary, center, 0.54, 0, 1.48, 1.016, 8);
    patch(mats.accent, center, 0.13, 0, 1.48, 1.021, 4);
  }
  patch(numberMat, rear, 1.19, 1.066, 0.93, 1.035, 14);

  // A single revolved face plate avoids coplanar edges between glass and trim.
  const profile = [[0.84,0.048],[1,0.155],[1.005,0.19],[0.96,0.235],
    [0.91,0.27],[0.81,0.317],[0.68,0.357],[0.45,0.391],[0.22,0.407],[0,0.411]];
  const plate = new THREE.LatheGeometry(profile.map(([x,y]) => new THREE.Vector2(x,y)), 32);
  plate.rotateX(Math.PI/2);
  const indices = [];
  for (const [a,b] of [[0,3],[3,9]]) {
    const start = indices.length;
    for (let i = 0; i < 32; i++) {
      indices.push(...plate.index.array.slice((9*i+a)*6, (9*i+b)*6));
    }
    plate.addGroup(start, indices.length - start, a === 0 ? 0 : 1);
  }
  plate.setIndex(indices);
  mesh(head, plate, [mats.secondary, glass], 0, 0.009, 0).scale.set(0.351, 0.231, 1);
  const fin = new THREE.Shape();
  fin.moveTo(-0.085, -0.055);
  fin.quadraticCurveTo(-0.155, -0.01, -0.172, 0.153);
  fin.quadraticCurveTo(-0.172, 0.206, -0.123, 0.175);
  fin.lineTo(0.056, 0.032);
  fin.lineTo(0.046, -0.066);
  const crest = new THREE.ExtrudeGeometry(fin, {
    depth: 0.059, bevelSize: 0.014, bevelThickness: 0.014, bevelSegments: 2, curveSegments: 4,
  });
  crest.translate(0, 0, -0.0295);
  crest.rotateY(-Math.PI/2);

  const arms = [];
  const sleeve = new THREE.CylinderGeometry(0.055, 0.068, 1, 9);
  for (const s of [-1, 1]) {
    const ear = mesh(head, crest, yellow, s*0.129, 0.18, -0.065);
    ear.rotation.z = -s*0.36;
    ear.castShadow = true;
    oval(head, dark, s*0.31, -0.033, -0.029, 0.076, 0.11, 0.107);
    oval(head, mats.secondary, s*0.338, -0.033, -0.03, 0.064, 0.096, 0.095);
    oval(head, mats.primary, s*0.365, -0.033, -0.029, 0.046, 0.068, 0.068);
    oval(head, yellow, s*0.40, -0.033, -0.029, 0.015, 0.041, 0.041);
    oval(head, eyes, s*0.127, 0.022, 0.395, 0.026, 0.062, 0.017).rotation.y = s*0.3;
    oval(head, yellow, s*0.211, -0.036, 0.367, 0.033, 0.009, 0.012).rotation.y = s*0.42;

    const shoulder = new THREE.Vector3(s*0.219, 0.312, -0.04);
    oval(torso, mats.secondary, shoulder.x, shoulder.y, shoulder.z, 0.107, 0.112, 0.112);
    oval(torso, yellow, s*0.265, 0.32, -0.063, 0.081, 0.07, 0.087);
    const glove = oval(steering, mats.primary, s*0.168, 0, 0, 0.076, 0.077, 0.071);
    glove.name = 'grip-' + s;
    oval(steering, yellow, s*0.178, 0.011, 0.051, 0.054, 0.042, 0.024);
    const upper = mesh(torso, sleeve, suit);
    const lower = mesh(torso, sleeve, mats.secondary);
    lower.name = 'forearm-' + s;
    const elbow = oval(torso, dark, s*0.26, 0.19, 0.16, 0.068, 0.068, 0.068);
    arms.push({ s, shoulder, glove, upper, lower, elbow });
  }
  combineFixedParts(head);
  const hand = new THREE.Vector3(), axis = new THREE.Vector3(0,1,0);
  const inverse = new THREE.Matrix4(), delta = new THREE.Vector3();
  function fit(m, a, b) {
    delta.subVectors(b,a);
    m.scale.y = delta.length();
    m.position.lerpVectors(a,b,0.5);
    m.quaternion.setFromUnitVectors(axis, delta.normalize());
  }
  function updateArms() {
    torso.updateMatrix();
    steering.updateMatrix();
    inverse.copy(torso.matrix).invert().multiply(steering.matrix);
    for (const { s, shoulder, glove, upper, lower, elbow } of arms) {
      hand.copy(glove.position).applyMatrix4(inverse);
      elbow.position.lerpVectors(shoulder, hand, 0.5);
      elbow.position.x += s*0.065;
      elbow.position.y -= 0.081;
      fit(upper, shoulder, elbow.position);
      fit(lower, elbow.position, hand);
    }
  }
  updateArms();
  return { driverHead: head, driverTorso: torso, steeringWheelPivot: steering, updateArms };
}
