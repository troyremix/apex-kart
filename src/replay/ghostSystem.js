import * as THREE from 'three';

const STORAGE_PREFIX = 'apex_kart_records_v2_';

/**
 * Time Trial Ghost Recorder, Replay Interpolator, and Best Record Persistence.
 */
export class GhostSystem {
  constructor() {
    this.recording = [];
    this.sampleAccum = 0;
    this.playbackFrames = null;
    this.ghostMesh = null;
  }

  static loadRecord(trackId) {
    try {
      if (typeof localStorage === 'undefined') return null;
      const raw = localStorage.getItem(STORAGE_PREFIX + trackId);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  static saveRecord(trackId, { totalTime, bestLap, kartId, frames }) {
    try {
      if (typeof localStorage === 'undefined') return false;
      const existing = GhostSystem.loadRecord(trackId);
      const isNewBest = !existing || totalTime < existing.totalTime;
      // Race results have no trajectory. Keep the fastest actual replay,
      // even if an eight-car race has a better overall result.
      const previousReplay = existing?.replayTime ?? existing?.totalTime;
      const hasReplay = existing?.frames?.length > 2;
      const replaceReplay = frames?.length > 2 && (!hasReplay || totalTime < previousReplay);
      const payload = {
        totalTime: isNewBest ? totalTime : existing.totalTime,
        bestLap: existing ? Math.min(existing.bestLap || Infinity, bestLap) : bestLap,
        kartId: isNewBest ? kartId : existing.kartId,
        frames: replaceReplay ? frames : (existing?.frames || []),
        replayTime: replaceReplay ? totalTime : (hasReplay ? previousReplay : null),
        replayKart: replaceReplay ? kartId : (existing?.replayKart ?? existing?.kartId),
        updatedAt: Date.now(),
      };
      localStorage.setItem(STORAGE_PREFIX + trackId, JSON.stringify(payload));
      return isNewBest;
    } catch {
      return false;
    }
  }

  startRun(trackId) {
    this.recording = [];
    this.sampleAccum = 0;
    const rec = GhostSystem.loadRecord(trackId);
    this.playbackKart = rec?.replayKart ?? rec?.kartId;
    this.playbackFrames = rec && Array.isArray(rec.frames) && rec.frames.length > 2 ? rec.frames : null;
  }

  recordTick(dt, clock, kart) {
    this.sampleAccum += dt;
    if (this.sampleAccum >= 0.05) { // 20Hz compact numeric array
      this.sampleAccum -= 0.05;
      this.recording.push([
        Number(clock.toFixed(2)),
        Number(kart.pos.x.toFixed(2)),
        Number(kart.pos.y.toFixed(2)),
        Number(kart.pos.z.toFixed(2)),
        Number(kart.heading.toFixed(3)),
        Number(kart.totalProgress.toFixed(4)),
      ]);
    }
  }

  /**
   * Builds a sleek translucent aurora holographic ghost copy of a kart model.
   */
  attachGhostMesh(kartModelRoot, scene) {
    const ghostMat = new THREE.MeshPhysicalMaterial({
      color: '#38f2ff',
      emissive: '#00c8ff',
      emissiveIntensity: 0.75,
      transparent: true,
      opacity: 0.36,
      roughness: 0.1,
      metalness: 0.2,
      depthWrite: false,
    });
    kartModelRoot.traverse((obj) => {
      if (obj.isMesh) {
        if (obj.name === 'contact-shadow') {
          obj.visible = false;
          return;
        }
        obj.material = ghostMat;
        obj.castShadow = false;
        obj.receiveShadow = false;
      }
    });
    kartModelRoot.visible = !!this.playbackFrames;
    scene.add(kartModelRoot);
    this.ghostMesh = kartModelRoot;
    this.updatePlayback(0, 0);
  }

  /**
   * Updates ghost mesh transform at current raceClock and returns time/progress delta vs player.
   */
  updatePlayback(clock, playerTotalProgress) {
    if (!this.playbackFrames || !this.ghostMesh) return null;
    const frames = this.playbackFrames;
    if (clock >= frames[frames.length - 1][0]) {
      const last = frames[frames.length - 1];
      this.ghostMesh.position.set(last[1], last[2], last[3]);
      this.ghostMesh.rotation.set(0, last[4], 0);
      return null;
    }

    // Binary search current time bracket
    let lo = 0;
    let hi = frames.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (frames[mid][0] <= clock) lo = mid;
      else hi = mid;
    }
    const f0 = frames[lo];
    const f1 = frames[hi];
    const span = Math.max(0.001, f1[0] - f0[0]);
    const alpha = THREE.MathUtils.clamp((clock - f0[0]) / span, 0, 1);

    this.ghostMesh.visible = true;
    this.ghostMesh.position.set(
      THREE.MathUtils.lerp(f0[1], f1[1], alpha),
      THREE.MathUtils.lerp(f0[2], f1[2], alpha),
      THREE.MathUtils.lerp(f0[3], f1[3], alpha)
    );
    // Shortest-angle heading lerp
    let dh = f1[4] - f0[4];
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    this.ghostMesh.rotation.set(0, f0[4] + dh * alpha, 0);

    const ghostProg = THREE.MathUtils.lerp(f0[5], f1[5], alpha);
    // Approximate seconds ahead/behind (negative = player is AHEAD of ghost!)
    const secDelta = (ghostProg - playerTotalProgress) * 42.0;
    return secDelta;
  }
}
