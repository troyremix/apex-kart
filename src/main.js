import * as THREE from 'three';
import { KARTS, getKartById } from './config/karts.js';
import { TRACKS, getTrackById } from './config/tracks.js';
import { TextureFactory } from './assets/textureFactory.js';
import { buildKartModel } from './assets/kartBuilder.js';
import { addRivalLod } from './assets/kartLod.js';
import { PropBuilder } from './assets/propBuilder.js';
import { TrackSpline } from './track/trackSpline.js';
import { buildTrackWorld } from './track/trackBuilder.js';
import { KartPhysics, resolveKartCollisions } from './physics/kartPhysics.js';
import { AIDriver, AI_ROSTER_NAMES } from './ai/aiDriver.js';
import { GhostSystem } from './replay/ghostSystem.js';
import { SceneManager } from './rendering/sceneManager.js';
import { VFXSystem } from './rendering/vfxSystem.js';
import { CameraRig } from './rendering/cameraRig.js';
import { SoundEngine } from './audio/soundEngine.js';
import { MenuController } from './ui/menuController.js';
import { HUDController } from './ui/hudController.js';

const FIXED_DT = 1 / 60;

class ApexKartGame {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.tf = new TextureFactory();
    this.propBuilder = new PropBuilder(this.tf);
    this.sceneMgr = new SceneManager(this.canvas, this.tf);
    this.vfx = new VFXSystem(this.sceneMgr.scene, this.tf);
    this.camRig = new CameraRig(this.sceneMgr.camera);
    this.sound = new SoundEngine();
    this.ghost = new GhostSystem();

    this.state = 'menu'; // 'menu' | 'countdown' | 'racing' | 'paused' | 'finished'
    this.elapsed = 0;
    this.accum = 0;
    this.lastFrameTime = performance.now();

    // Garage state
    this.garagePodium = null;
    this.garageModels = new Map();
    this.garageFrame = null;
    this.garageKartRig = null;
    this.garageOrbitYaw = 0.62;
    this.garageOrbitPitch = 0.22;
    this.garageOrbitDist = 4.9;
    this.garageBoostPreviewTimer = 0;
    this.isDraggingGarage = false;
    this.dragLastX = 0;
    this.dragLastY = 0;

    // Active race state
    this.raceConfig = null;
    this.gpState = null;
    this.trackSpline = null;
    this.trackAnimated = [];
    this.karts = [];      // KartPhysics[]
    this.kartRigs = [];   // Kart visual rigs
    this.aiDrivers = [];
    this.playerKart = null;
    this.countdownTimer = 0;
    this.countdownLastInt = 4;
    this.goFlashTimer = 0;
    this.superStartConsumed = false;
    this.raceClock = 0;

    // Keyboard state
    this.keys = new Set();
    this._bindInputs();

    this.menu = new MenuController({
      onQualityChange: smooth => this.sceneMgr.setSmoothMode(smooth),
      onSelectKart: (kartCfg) => this._showGarageKart(kartCfg),
      onPreviewBoost: () => {
        this.sound.unlock();
        this.garageBoostPreviewTimer = 2.6;
        this.sound.playEvent({ type: 'NITRO_USE' });
      },
      onStartRace: (cfg) => this.startRace(cfg),
      onToggleSound: () => this.sound.toggle(),
    });

    this.hud = new HUDController({
      onToggleCam: () => {
        const name = this.camRig.cyclePreset();
        this.hud.pushCallout(`镜头：${name}`);
      },
      onToggleSound: () => this.sound.toggle(),
      onPause: () => this.setPaused(true),
      onResume: () => this.setPaused(false),
      onRestart: () => {
        if (this.raceConfig) this.startRace({ ...this.raceConfig }, !!this.gpState);
      },
      onQuitMenu: () => this.enterGarage('garage'),
      onToggleAssist: (on) => {
        if (this.playerKart) this.playerKart.assistMode = on;
        if (this.raceConfig) this.raceConfig.assistMode = on;
      },
      onNextTrack: () => this._advanceGrandPrix(),
    });

    this.garageControls = document.querySelector('.garage-center-controls');
    window.addEventListener('resize', () => { this.garageFrame = null; });
    this.enterGarage('garage');
    this._exposeDebugHook();
    requestAnimationFrame((t) => this._loop(t));
  }

  _bindInputs() {
    window.addEventListener('keydown', (e) => {
      this.sound.unlock();
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      this.keys.add(e.code);

      if (e.code === 'Escape' && (this.state === 'racing' || this.state === 'paused')) {
        this.setPaused(this.state === 'racing');
      } else if (e.code === 'KeyC' && (this.state === 'racing' || this.state === 'countdown')) {
        const name = this.camRig.cyclePreset();
        this.hud.pushCallout(`镜头：${name}`);
      } else if (e.code === 'KeyM') {
        this.sound.toggle();
      } else if (e.code === 'KeyR' && this.state === 'racing' && this.playerKart) {
        this.playerKart.triggerManualReset();
      }

      // Check Super Start right on GO! golden window
      if ((e.code === 'KeyW' || e.code === 'ArrowUp') && !this.superStartConsumed) {
        if (this.state === 'racing' && this.raceClock <= 0.28 && this.playerKart) {
          this.superStartConsumed = true;
          this.playerKart.triggerSuperStart();
          this.camRig.addShake(0.35, 0.35);
          this.sound.playEvent({ type: 'SUPER_START' });
          this.hud.pushCallout('⚡ 超级起步 PERFECT START!', 'gold');
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    // Garage 3D orbit mouse drag + wheel zoom
    this.canvas.addEventListener('pointerdown', (e) => {
      this.sound.unlock();
      if (this.state === 'menu') {
        this.isDraggingGarage = true;
        this.dragLastX = e.clientX;
        this.dragLastY = e.clientY;
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.isDraggingGarage || this.state !== 'menu') return;
      const dx = e.clientX - this.dragLastX;
      const dy = e.clientY - this.dragLastY;
      this.dragLastX = e.clientX;
      this.dragLastY = e.clientY;
      this.garageOrbitYaw -= dx * 0.0085;
      this.garageOrbitPitch = THREE.MathUtils.clamp(this.garageOrbitPitch + dy * 0.005, 0.08, 0.72);
    });
    window.addEventListener('pointerup', () => { this.isDraggingGarage = false; });
    this.canvas.addEventListener('wheel', (e) => {
      if (this.state !== 'menu') return;
      this.garageOrbitDist = THREE.MathUtils.clamp(this.garageOrbitDist + e.deltaY * 0.004, 3.6, 8.2);
    }, { passive: true });
  }

  enterGarage(tab = 'garage') {
    this.state = 'menu';
    this.sound.stopRaceAudio();
    this.hud.hide();
    this.menu.show(tab);
    this.vfx.configureTheme('none');
    this.sceneMgr.setBoostFX(0);

    this.trackAnimated = [];
    this.trackSpline = null;
    this.kartRigs = [];
    this.aiDrivers = [];
    this.karts = [];
    this.playerKart = null;
    this.ghost.ghostMesh = null;
    this.garageModels.clear();
    this.garageKartRig = null;
    this.garageFrame = null;
    this.garagePodium = this.sceneMgr.buildGarageStage();
    this._showGarageKart(getKartById(this.menu.selectedKartId));
  }

  _showGarageKart(kartConfig) {
    if (!this.garagePodium) return;
    if (this.garageKartRig) this.garageKartRig.root.visible = false;
    // Keep at most one rig per model. Hidden rigs still belong to the
    // podium so that SceneManager.clearWorld disposes all of them together.
    let rig = this.garageModels.get(kartConfig.id);
    if (!rig) {
      rig = buildKartModel(kartConfig, this.tf);
      rig.root.position.y = 0.24;
      this.garageModels.set(kartConfig.id, rig);
      this.garagePodium.add(rig.root);
    }
    rig.root.visible = true;
    this.garageKartRig = rig;
    this.garageBoostPreviewTimer = 0.85; // Brief welcome flare when switching karts
  }

  setPaused(paused) {
    if (paused && this.state === 'racing') {
      this.state = 'paused';
      this.hud.setPauseVisible(true, this.playerKart?.assistMode);
    } else if (!paused && this.state === 'paused') {
      this.state = 'racing';
      this.hud.setPauseVisible(false);
      this.lastFrameTime = performance.now();
    }
  }

  startRace(cfg, preserveGp = false) {
    const loader = document.getElementById('loading-overlay');
    loader.classList.remove('hidden');

    if (cfg.mode === 'gp' && !preserveGp) {
      this.gpState = { stageIndex: 0, totalStages: TRACKS.length, totalPoints: 0 };
    } else if (cfg.mode !== 'gp') {
      this.gpState = null;
    }
    this.raceConfig = { ...cfg };

    setTimeout(() => {
      this._buildRaceScene(this.raceConfig);
      loader.classList.add('hidden');
    }, 30);
  }

  _advanceGrandPrix() {
    if (!this.gpState) return;
    this.gpState.stageIndex += 1;
    if (this.gpState.stageIndex >= TRACKS.length) {
      this.enterGarage('tracks');
      return;
    }
    this.raceConfig.trackId = TRACKS[this.gpState.stageIndex].id;
    this.startRace(this.raceConfig, true);
  }

  _buildRaceScene(cfg) {
    this.menu.hide();
    this.hud.show();
    this.sceneMgr.clearWorld();
    this.sceneMgr.camera.clearViewOffset();
    this.sceneMgr.setBoostFX(0);
    this.garageModels.clear();
    this.ghost.ghostMesh = null;
    this.garagePodium = null;
    this.garageKartRig = null;

    const trackCfg = getTrackById(cfg.trackId);
    const playerKartCfg = getKartById(cfg.kartId);

    this.sceneMgr.applyEnvironment(trackCfg);
    this.trackSpline = new TrackSpline(trackCfg, 960);
    const builtTrack = buildTrackWorld(this.trackSpline, this.tf, this.propBuilder);
    this.sceneMgr.worldRoot.add(builtTrack.group);
    this.trackAnimated = builtTrack.animatedItems;
    this.sceneMgr.updateScenery = builtTrack.updateScenery;
    this.vfx.configureTheme(trackCfg.particleKind);

    // Spawn player & AI opponents (or solo + Ghost in Time Trial)
    this.karts = [];
    this.kartRigs = [];
    this.aiDrivers = [];

    const isTimeTrial = cfg.mode === 'timetrial';
    const totalRacers = isTimeTrial ? 1 : 8;

    const playerPhys = new KartPhysics(playerKartCfg, this.trackSpline, {
      id: 'player',
      name: '你 · PLAYER',
      isPlayer: true,
      assistMode: cfg.assistMode,
    });
    const playerRig = buildKartModel(playerKartCfg, this.tf);
    this.sceneMgr.worldRoot.add(playerRig.root);
    this.playerKart = playerPhys;

    const gridOrder = [];
    if (!isTimeTrial) {
      // Spawn 7 diverse AI rivals ahead on grid, player starts P6 (classic thrilling KartRider climb!)
      const otherKarts = KARTS.filter((k) => k.id !== playerKartCfg.id);
      for (let i = 0; i < 7; i++) {
        const aiCfg = otherKarts[i % otherKarts.length];
        const aiPhys = new KartPhysics(aiCfg, this.trackSpline, {
          id: `ai_${i}`,
          name: AI_ROSTER_NAMES[i],
          isPlayer: false,
          assistMode: true,
        });
        const aiRig = buildKartModel(aiCfg, this.tf);
        addRivalLod(aiRig, aiCfg.palette);
        this.sceneMgr.worldRoot.add(aiRig.root);
        const laneBias = ((i % 3) - 1) * 0.42;
        const aiCtrl = new AIDriver(aiPhys, this.trackSpline, cfg.difficulty, laneBias);
        this.karts.push(aiPhys);
        this.kartRigs.push(aiRig);
        this.aiDrivers.push(aiCtrl);
        gridOrder.push(aiPhys);
      }
      gridOrder.splice(5, 0, playerPhys);
    } else {
      gridOrder.push(playerPhys);
    }

    this.karts.push(playerPhys);
    this.kartRigs.push(playerRig);

    gridOrder.forEach((k, idx) => k.placeOnGrid(idx, gridOrder.length));
    this._syncKartMeshes(0.016);

    // Ghost replay setup for Time Trial
    this.ghost.startRun(trackCfg.id);
    if (isTimeTrial && this.ghost.playbackFrames) {
      const ghostRig = buildKartModel(getKartById(this.ghost.playbackKart || playerKartCfg.id), this.tf);
      ghostRig.updateVisuals(0, {});
      this.ghost.attachGhostMesh(ghostRig.root, this.sceneMgr.worldRoot);
    }

    // HUD & Camera setup
    const modeLabel = cfg.mode === 'gp'
      ? `大奖赛 ${this.gpState.stageIndex + 1}/6`
      : isTimeTrial ? '计时幽灵赛' : '8车竞速赛';
    this.hud.setupTrackInfo(this.trackSpline, playerKartCfg, totalRacers, modeLabel);
    this.camRig.snapToKart(this.playerKart);

    // Begin 3-2-1-GO countdown
    this.state = 'countdown';
    this.countdownTimer = 3.1;
    this.countdownLastInt = 4;
    this.goFlashTimer = 0;
    this.superStartConsumed = false;
    this.raceClock = 0;
    this.accum = 0;
    this.sound.startRaceAudio(playerKartCfg);
    this.hud.setCountdown('3', false, true);
  }

  _readPlayerInput() {
    const accel = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    const brake = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    const drift = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const nitro = this.keys.has('Space') || this.keys.has('ControlLeft') || this.keys.has('ControlRight');
    const skill = this.keys.has('KeyE') || this.keys.has('KeyQ');
    return {
      accel,
      brake,
      steer: (left ? 1 : 0) - (right ? 1 : 0),
      drift,
      nitro,
      skill,
    };
  }

  _syncKartMeshes(dt, alpha = 1.0) {
    const upDefault = new THREE.Vector3(0, 1, 0);
    const qYaw = new THREE.Quaternion();
    const qTilt = new THREE.Quaternion();
    const interpPos = new THREE.Vector3();
    const interpUp = new THREE.Vector3();

    for (let i = 0; i < this.karts.length; i++) {
      const k = this.karts[i];
      const rig = this.kartRigs[i];

      // Silky fixed-timestep render interpolation eliminates all 60Hz/144Hz kart micro-stutter & flicker!
      interpPos.copy(k.prevPos).lerp(k.pos, alpha);
      interpUp.copy(k.prevUp).lerp(k.up, alpha).normalize();
      let dh = k.heading - k.prevHeading;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      const interpHeading = k.prevHeading + dh * alpha;

      rig.root.position.copy(interpPos);
      qTilt.setFromUnitVectors(upDefault, interpUp);
      qYaw.setFromAxisAngle(upDefault, interpHeading);
      rig.root.quaternion.copy(qTilt).multiply(qYaw);

      const visual = k.getVisualState();
      rig.updateVisuals(dt, visual);
      rig.setDistance?.(interpPos.distanceTo(this.playerKart.pos), visual);
    }
  }

  _handlePlayerEvents() {
    for (const evt of this.playerKart.events) {
      this.sound.playEvent(evt);
      switch (evt.type) {
        case 'OPTIMAL_DRIFT':
          this.hud.pushCallout('★ 最佳化漂移 OPTIMAL!', '');
          break;
        case 'MINI_BOOST':
          this.hud.pushCallout('小喷 MINI TURBO!', 'fire');
          this.camRig.addShake(0.14, 0.14);
          break;
        case 'DOUBLE_BOOST':
          this.hud.pushCallout('⚡ 断位双喷 DOUBLE BOOST!', 'gold');
          this.camRig.addShake(0.24, 0.22);
          break;
        case 'CUT_DRIFT_ARMED':
          this.hud.pushCallout('断位切漂 · 连按油门双喷!', '');
          break;
        case 'CHAIN_DRIFT':
          if (evt.count >= 2) this.hud.pushCallout(`🔥 连漂 CHAIN x${evt.count}!`, 'fire');
          break;
        case 'CWW_BOOST':
          this.hud.pushCallout('🚀 CWW 氮气延续极速突破!', 'skill');
          this.camRig.addShake(0.32, 0.30);
          break;
        case 'NITRO_USE':
          this.hud.pushCallout(evt.label, 'gold');
          this.camRig.addShake(0.26, 0.28);
          break;
        case 'SKILL_USE':
          this.hud.pushCallout(`✨ ${evt.label}`, 'skill');
          this.camRig.addShake(0.30, 0.32);
          break;
        case 'DRAFT_BOOST':
          this.hud.pushCallout('💨 尾流加速 SLIPSTREAM!', '');
          break;
        case 'PAD_BOOST':
          this.camRig.addShake(0.18, 0.18);
          break;
        case 'LANDING_BOOST':
          this.hud.pushCallout('落地喷 LANDING BOOST!', 'fire');
          break;
        case 'WALL_HIT':
          this.camRig.addShake(0.24 * (evt.intensity || 0.7), 0.20);
          break;
        case 'KART_BUMP':
          this.camRig.addShake(0.18 * (evt.intensity || 0.5), 0.14);
          break;
        case 'NEW_LAP':
          this.hud.pushCallout(
            evt.lap === evt.totalLaps ? '🏁 FINAL LAP 最后一圈！' : `LAP ${evt.lap} / ${evt.totalLaps}`,
            'gold'
          );
          break;
        case 'FINISH':
          this._onRaceFinished();
          break;
      }
    }
  }

  _onRaceFinished() {
    this.state = 'finished';
    const sorted = [...this.karts].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
    const rank = sorted.indexOf(this.playerKart) + 1;
    const ptsTable = [10, 8, 6, 5, 4, 3, 2, 1];

    // Save personal record & ghost trajectory
    const isNewBest = GhostSystem.saveRecord(this.raceConfig.trackId, {
      totalTime: this.playerKart.finishTime,
      bestLap: this.playerKart.bestLapTime < Infinity ? this.playerKart.bestLapTime : this.playerKart.finishTime,
      kartId: this.raceConfig.kartId,
      frames: this.ghost.recording,
    });

    let gpInfo = null;
    if (this.gpState) {
      this.gpState.totalPoints += ptsTable[rank - 1] || 1;
      const nextTrack = TRACKS[this.gpState.stageIndex + 1];
      gpInfo = {
        ...this.gpState,
        nextTrackName: nextTrack ? nextTrack.name : '',
      };
    }

    setTimeout(() => {
      this.hud.showResults({
        player: this.playerKart,
        sortedKarts: sorted,
        isNewBest,
        gpInfo,
      });
    }, 950);
  }

  _loop(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;
    this.elapsed += dt;

    if (this.state === 'menu') {
      this._updateGarage(dt);
    } else if (this.state === 'countdown') {
      this._updateCountdown(dt);
    } else if (this.state === 'racing') {
      this._updateRace(dt);
    } else if (this.state === 'finished') {
      this._updateFinished(dt);
    }

    this.sceneMgr.render(dt);
    requestAnimationFrame((t) => this._loop(t));
  }

  _updateGarage(dt) {
    if (!this.isDraggingGarage) {
      this.garageOrbitYaw += dt * 0.28;
    }
    const camera = this.sceneMgr.camera;
    if (!this.garageFrame && this.menu.panelGarage.classList.contains('active')) {
      const rect = this.garageControls.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        if (innerWidth <= 900) {
          // Stacked narrow showroom: center kart cleanly in the wide open upper stage above controls!
          const stageCenterY = rect.top + Math.max(90, rect.height - 82) * 0.5;
          const offsetY = innerHeight / 2 - stageCenterY;
          camera.setViewOffset(innerWidth, innerHeight, 0, offsetY, innerWidth, innerHeight);
          this.garageFrame = THREE.MathUtils.clamp(580 / Math.max(innerWidth, 420), 1.0, 1.38);
        } else {
          // Wide/medium desktop: center horizontally between side panels with bounded zoom so kart stays bold!
          const centerX = rect.x + rect.width / 2;
          camera.setViewOffset(innerWidth, innerHeight, innerWidth / 2 - centerX, 0, innerWidth, innerHeight);
          this.garageFrame = THREE.MathUtils.clamp((innerHeight * 0.68) / Math.max(rect.width, 300), 1.0, 1.55);
        }
      }
    }
    const r = this.garageOrbitDist * (this.garageFrame || 1);
    const camX = Math.sin(this.garageOrbitYaw) * Math.cos(this.garageOrbitPitch) * r;
    const camY = 0.9 + Math.sin(this.garageOrbitPitch) * r;
    const camZ = Math.cos(this.garageOrbitYaw) * Math.cos(this.garageOrbitPitch) * r;
    this.sceneMgr.camera.position.set(camX, camY, camZ);
    camera.lookAt(0, 0.89, 0);

    if (this.garageBoostPreviewTimer > 0) {
      this.garageBoostPreviewTimer = Math.max(0, this.garageBoostPreviewTimer - dt);
    }
    if (this.garageKartRig) {
      const previewing = this.garageBoostPreviewTimer > 0;
      this.garageKartRig.updateVisuals(dt, {
        speed: previewing ? 42 : 4,
        steer: Math.sin(this.elapsed * 0.9) * 0.25,
        slipAngle: 0,
        isDrifting: false,
        boostIntensity: previewing ? 1.15 : 0,
        boostMode: previewing ? 'nitro' : 'none',
        skillActive: false,
      });
      this.sceneMgr.setBoostFX(previewing ? 0.22 : 0);
    }
  }

  _updateCountdown(dt) {
    this.countdownTimer -= dt;
    const secLeft = Math.ceil(this.countdownTimer);
    if (secLeft !== this.countdownLastInt && secLeft >= 1 && secLeft <= 3) {
      this.countdownLastInt = secLeft;
      this.hud.setCountdown(String(secLeft), false, true);
      this.sound.playCountdown(false);
    }
    if (this.countdownTimer <= 0) {
      this.state = 'racing';
      this.goFlashTimer = 0.85;
      this.hud.setCountdown('GO!', true, false);
      this.sound.playCountdown(true);
    }

    for (const fn of this.trackAnimated) fn(dt, this.elapsed);
    this.vfx.update(dt, this.playerKart.pos, this.elapsed);
    this.camRig.update(dt, this.playerKart, { lookBack: false });
    this.sceneMgr.updateShadowFollow(this.playerKart.pos);
    this.hud.update(this.playerKart, this.karts, 0, this.raceConfig.laps);
  }

  _updateRace(dt) {
    if (this.goFlashTimer > 0) {
      this.goFlashTimer -= dt;
      if (this.goFlashTimer <= 0) this.hud.setCountdown(null);
    }

    this.accum += dt;
    while (this.accum >= FIXED_DT) {
      this.accum -= FIXED_DT;
      this.raceClock += FIXED_DT;

      const playerIn = this._readPlayerInput();
      this.playerKart.step(FIXED_DT, playerIn, this.raceClock, this.raceConfig.laps, this.karts);

      for (const ai of this.aiDrivers) {
        const aiIn = ai.computeInput(FIXED_DT, this.playerKart, this.karts);
        ai.kart.step(FIXED_DT, aiIn, this.raceClock, this.raceConfig.laps, this.karts);
      }

      resolveKartCollisions(this.karts);
      this._handlePlayerEvents();

      if (this.raceConfig.mode === 'timetrial') {
        this.ghost.recordTick(FIXED_DT, this.raceClock, this.playerKart);
      }
      for (const k of this.karts) {
        this.vfx.emitKartVFX(k, FIXED_DT);
      }
    }

    // Silky interpolated visual & camera sync (eliminates fixed-step visual stutter/flicker!)
    const renderAlpha = THREE.MathUtils.clamp(this.accum / FIXED_DT, 0, 1);
    this._syncKartMeshes(dt, renderAlpha);
    for (const fn of this.trackAnimated) fn(dt, this.elapsed);

    const playerVisualPos = this.kartRigs[this.karts.indexOf(this.playerKart)]?.root.position || this.playerKart.pos;
    this.vfx.update(dt, playerVisualPos, this.elapsed);
    this.sound.updateContinuous(this.playerKart);

    const lookBack = this.keys.has('KeyB');
    const camTarget = { ...this.playerKart, pos: playerVisualPos };
    this.camRig.update(dt, camTarget, { lookBack });
    this.sceneMgr.updateShadowFollow(playerVisualPos);

    // Dynamic PostFX Boost glow & speedlines
    const boostAmt = this.playerKart.cwwTimer > 0 ? 1.0 :
      this.playerKart.nitroTimer > 0 ? 0.78 :
      this.playerKart.superStartTimer > 0 ? 0.75 :
      this.playerKart.skillSystem.isActive ? 0.52 :
      this.playerKart.miniBoostTimer > 0 || this.playerKart.padBoostTimer > 0 ? 0.35 : 0;
    const fxCol = this.playerKart.cwwTimer > 0 ? '#d946ef' :
      this.playerKart.skillSystem.isActive ? this.playerKart.config.skill.color :
      this.playerKart.config.palette.flameOuter;
    this.sceneMgr.setBoostFX(boostAmt, fxCol);

    const ghostDelta = this.raceConfig.mode === 'timetrial'
      ? this.ghost.updatePlayback(this.raceClock, this.playerKart.totalProgress)
      : null;

    this.hud.update(this.playerKart, this.karts, this.raceClock, this.raceConfig.laps, ghostDelta);
  }

  _updateFinished(dt) {
    // Auto-cruise player kart after finish while camera celebrates
    const autoAI = new AIDriver(this.playerKart, this.trackSpline, 'pro', 0);
    const inp = autoAI.computeInput(dt, null, this.karts);
    this.playerKart.step(dt, { ...inp, nitro: false, skill: false }, this.raceClock, this.raceConfig.laps, this.karts);
    for (const ai of this.aiDrivers) {
      const aiIn = ai.computeInput(dt, null, this.karts);
      ai.kart.step(dt, aiIn, this.raceClock, this.raceConfig.laps, this.karts);
    }
    this._syncKartMeshes(dt);
    for (const fn of this.trackAnimated) fn(dt, this.elapsed);
    this.vfx.update(dt, this.playerKart.pos, this.elapsed);
    this.camRig.update(dt, this.playerKart, { celebrate: true });
    this.sceneMgr.updateShadowFollow(this.playerKart.pos);
    this.sceneMgr.setBoostFX(0);
  }

  _exposeDebugHook() {
    window.__APEX_GAME__ = this;
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new ApexKartGame();
});
