import { formatTime } from './menuController.js';

const ORDINALS = ['ST', 'ND', 'RD', 'TH', 'TH', 'TH', 'TH', 'TH'];
const SURFACE_LABELS = {
  asphalt: '城镇高速柏油',
  forest: '森林林间土道',
  mine: '矿山红岩矿道',
  space: '太空合金跑道',
  sakura: '樱花石道',
  neotokyo: '雨夜高架',
  ice: '❄ 冰川冰面',
  caldera: '黑曜岩道',
  celestial: '✦ 星穹晶瓷',
  offroad: '沙土近道',
  boost: '⚡ 极速近道',
};

export class HUDController {
  constructor({ onToggleCam, onToggleSound, onPause, onResume, onRestart, onQuitMenu, onToggleAssist, onNextTrack }) {
    this.overlay = document.getElementById('hud-overlay');
    this.pauseModal = document.getElementById('pause-modal');
    this.resultsModal = document.getElementById('results-modal');

    this.elPosNum = document.getElementById('hud-pos-num');
    this.elPosSuffix = document.getElementById('hud-pos-suffix');
    this.elPosTotal = document.getElementById('hud-pos-total');
    this.elLap = document.getElementById('hud-lap');
    this.elTime = document.getElementById('hud-time');
    this.elGhostDelta = document.getElementById('hud-ghost-delta');
    this.elTrackBanner = document.getElementById('hud-track-banner');
    this.elWrongWay = document.getElementById('hud-wrong-way');
    this.elStandings = document.getElementById('hud-standings');
    this.elCountdown = document.getElementById('hud-countdown');
    this.elStartHint = document.getElementById('hud-start-hint');
    this.elCallouts = document.getElementById('hud-callout-stack');
    this.elSurface = document.getElementById('hud-surface-tag');

    this.elSkillDock = document.getElementById('hud-skill-dock');
    this.elSkillArc = document.getElementById('hud-skill-arc');
    this.elSkillLabel = document.getElementById('hud-skill-label');
    this.elNitroSlots = [document.getElementById('nitro-slot-0'), document.getElementById('nitro-slot-1')];
    this.elNitroFill = document.getElementById('hud-nitro-fill');
    this.elNitroActive = document.getElementById('hud-nitro-active');
    this.elDraftFill = document.getElementById('hud-draft-fill');

    this.elSpeed = document.getElementById('hud-speed');
    this.elRpm = document.getElementById('hud-rpm-fill');
    this.elBoostState = document.getElementById('hud-boost-state');
    this.elChainBadge = document.getElementById('hud-chain-badge');

    this.minimapCanvas = document.getElementById('minimap-canvas');
    this.minimapCtx = this.minimapCanvas.getContext('2d');
    this.minimapTrackPoints = [];
    this.minimapShortcuts = [];
    this.minimapTransform = null;

    // Bind quick buttons
    document.getElementById('btn-hud-cam').addEventListener('click', () => onToggleCam?.());
    const btnSound = document.getElementById('btn-hud-sound');
    btnSound.addEventListener('click', () => {
      const on = onToggleSound ? onToggleSound() : true;
      btnSound.textContent = on ? '🔊 [M]' : '🔇 [M]';
    });
    document.getElementById('btn-hud-pause').addEventListener('click', () => onPause?.());
    document.getElementById('btn-resume').addEventListener('click', () => onResume?.());
    document.getElementById('btn-restart').addEventListener('click', () => onRestart?.());
    document.getElementById('btn-quit-menu').addEventListener('click', () => onQuitMenu?.());
    document.getElementById('btn-res-retry').addEventListener('click', () => onRestart?.());
    document.getElementById('btn-res-menu').addEventListener('click', () => onQuitMenu?.());
    document.getElementById('btn-res-next').addEventListener('click', () => onNextTrack?.());

    const pauseAssist = document.getElementById('pause-assist-select');
    pauseAssist.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        pauseAssist.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        onToggleAssist?.(btn.dataset.val === 'assist');
      });
    });

    this.callouts = [];
  }

  show() {
    this.overlay.classList.add('active');
    this.pauseModal.classList.add('hidden');
    this.resultsModal.classList.add('hidden');
    this.elCallouts.innerHTML = '';
    this.callouts = [];
  }

  hide() {
    this.overlay.classList.remove('active');
    this.pauseModal.classList.add('hidden');
    this.resultsModal.classList.add('hidden');
  }

  setPauseVisible(show, assistMode = false) {
    this.pauseModal.classList.toggle('hidden', !show);
    const pauseAssist = document.getElementById('pause-assist-select');
    pauseAssist.querySelectorAll('.seg-btn').forEach((b) => {
      b.classList.toggle('active', (b.dataset.val === 'assist') === assistMode);
    });
  }

  setupTrackInfo(trackSpline, kartConfig, totalRacers, modeLabel) {
    this.elTrackBanner.textContent = `${trackSpline.config.name} · ${modeLabel}`;
    this.elPosTotal.textContent = `/${totalRacers}`;
    this.elSkillLabel.textContent = kartConfig.skill.name;

    // Precompute minimap projection
    const pad = 20;
    const W = this.minimapCanvas.width;
    const H = this.minimapCanvas.height;
    const b = trackSpline.bounds;
    const spanX = Math.max(10, b.maxX - b.minX);
    const spanZ = Math.max(10, b.maxZ - b.minZ);
    const scale = Math.min((W - pad * 2) / spanX, (H - pad * 2) / spanZ);
    const offX = (W - spanX * scale) * 0.5 - b.minX * scale;
    const offY = (H - spanZ * scale) * 0.5 - b.minZ * scale;

    // True top-down right-handed projection (+X = right, -Z = up, +Z = down)
    // Guarantees 3D left/right turns match 2D minimap left/right turns 100%!
    this.minimapTransform = (x, z) => [x * scale + offX, z * scale + offY];
    this.minimapTrackPoints = [];
    for (let i = 0; i < trackSpline.samples.length; i += 4) {
      const p = trackSpline.samples[i].pos;
      this.minimapTrackPoints.push(this.minimapTransform(p.x, p.z));
    }
    const s0 = trackSpline.samples[0];
    const [s0x, s0y] = this.minimapTransform(s0.pos.x, s0.pos.z);
    const [s1x, s1y] = this.minimapTransform(s0.pos.x + s0.forward.x, s0.pos.z + s0.forward.z);
    this.minimapStartAngle = Math.atan2(s1y - s0y, s1x - s0x);
    this.minimapShortcuts = trackSpline.shortcuts.map((sc) =>
      sc.samples.filter((_, idx) => idx % 4 === 0).map((s) => this.minimapTransform(s.pos.x, s.pos.z))
    );
  }

  setCountdown(text, isGo = false, showHint = false) {
    if (!text) {
      this.elCountdown.classList.add('hidden');
      this.elStartHint.classList.add('hidden');
      return;
    }
    this.elCountdown.classList.remove('hidden');
    this.elCountdown.classList.toggle('go', isGo);
    this.elCountdown.textContent = text;
    this.elCountdown.style.animation = 'none';
    void this.elCountdown.offsetWidth;
    this.elCountdown.style.animation = '';
    this.elStartHint.classList.toggle('hidden', !showHint);
  }

  pushCallout(text, style = '') {
    if (!text) return;
    const div = document.createElement('div');
    div.className = `callout-item ${style}`;
    div.textContent = text;
    this.elCallouts.prepend(div);
    while (this.elCallouts.children.length > 4) {
      this.elCallouts.lastChild.remove();
    }
    setTimeout(() => {
      div.style.opacity = '0';
      div.style.transition = 'opacity 0.25s';
      setTimeout(() => div.remove(), 260);
    }, 1550);
  }

  update(player, allKarts, raceClock, totalLaps, ghostDeltaSec = null) {
    // Sort standings by finished time or totalProgress
    const sorted = [...allKarts].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
    const playerRank = sorted.indexOf(player) + 1;

    this.elPosNum.textContent = String(playerRank);
    this.elPosSuffix.textContent = ORDINALS[Math.min(7, playerRank - 1)];
    this.elLap.textContent = `${Math.min(totalLaps, player.lap)} / ${totalLaps}`;
    this.elTime.textContent = formatTime(raceClock);
    this.elWrongWay.classList.toggle('hidden', !player.wrongWay);

    // Ghost time delta in Time Trial
    if (ghostDeltaSec !== null) {
      this.elGhostDelta.classList.remove('hidden');
      const ahead = ghostDeltaSec <= 0;
      this.elGhostDelta.className = `ghost-delta ${ahead ? 'ahead' : 'behind'}`;
      this.elGhostDelta.textContent = `幽灵差 ${ahead ? '' : '+'}${ghostDeltaSec.toFixed(2)}s`;
    } else {
      this.elGhostDelta.classList.add('hidden');
    }

    // Mini standings
    this.elStandings.innerHTML = sorted.slice(0, 6).map((k, i) => `
      <div class="standing-row ${k.isPlayer ? 'is-player' : ''}">
        <span>${i + 1}.</span>
        <span class="standing-dot" style="background:${k.config.palette.accent}"></span>
        <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${k.name}</span>
      </div>
    `).join('');

    // Nitro bottles & gauge
    for (let i = 0; i < 2; i++) {
      const filled = i < player.nitroBottles;
      const isSuper = filled && i < player.superNitroBottles;
      this.elNitroSlots[i].classList.toggle('filled', filled);
      this.elNitroSlots[i].classList.toggle('super', isSuper);
      this.elNitroSlots[i].innerHTML = `<span>${isSuper ? 'AURORA' : 'N2O'}</span>`;
    }
    this.elNitroFill.style.width = `${Math.min(100, player.nitroCharge * 100)}%`;
    const activeNitroPct = player.nitroTimer > 0 ? (player.nitroTimer / Math.max(0.1, player.nitroMaxDuration)) * 100 : 0;
    this.elNitroActive.style.width = `${Math.min(100, activeNitroPct)}%`;
    this.elDraftFill.style.width = `${Math.min(100, player.draftCharge * 100)}%`;

    // Skill circular progress ring
    const circum = 170;
    const pct = player.skillSystem.isActive
      ? player.skillSystem.activeTimer / player.config.skill.duration
      : player.skillSystem.energy;
    this.elSkillArc.style.strokeDashoffset = String(circum * (1 - Math.max(0, Math.min(1, pct))));
    this.elSkillDock.classList.toggle('ready', player.skillSystem.isReady);

    // Speedometer & Boost State
    const kmh = player.getKmh();
    this.elSpeed.textContent = String(kmh);
    this.elRpm.style.width = `${Math.min(100, (kmh / 315) * 100)}%`;

    if (player.cwwTimer > 0) {
      this.elBoostState.textContent = 'CWW 极限突破!';
      this.elBoostState.className = 'boost-state cww';
    } else if (player.nitroTimer > 0) {
      this.elBoostState.textContent = player.isSuperNitro ? '超蓝极光氮气' : 'N2O 氮气爆发';
      this.elBoostState.className = 'boost-state nitro';
    } else if (player.isOptimalDrift) {
      this.elBoostState.textContent = '★ 最佳化蓝火漂移';
      this.elBoostState.className = 'boost-state optimal';
    } else if (player.driftState === 'drag') {
      this.elBoostState.textContent = '拖漂 DRAG DRIFT';
      this.elBoostState.className = 'boost-state optimal';
    } else if (player.driftState === 'drifting') {
      this.elBoostState.textContent = '漂移聚气 DRIFT';
      this.elBoostState.className = 'boost-state';
    } else if (player.miniBoostTimer > 0) {
      this.elBoostState.textContent = '小喷 MINI TURBO';
      this.elBoostState.className = 'boost-state nitro';
    } else {
      this.elBoostState.textContent = 'GRIP 抓地竞速';
      this.elBoostState.className = 'boost-state';
    }

    // Chain drift badge
    const showChain = player.chainCount >= 2 && (player.driftState !== 'none' || player.sinceLastDriftEnd < 1.8);
    this.elChainBadge.classList.toggle('hidden', !showChain);
    if (showChain) this.elChainBadge.textContent = `连漂 CHAIN x${player.chainCount}`;

    // Surface tag
    this.elSurface.textContent = SURFACE_LABELS[player.surfaceType] || '赛道公路';

    this._renderMinimap(player, allKarts);
  }

  _renderMinimap(player, allKarts) {
    const ctx = this.minimapCtx;
    const W = this.minimapCanvas.width;
    const H = this.minimapCanvas.height;
    ctx.clearRect(0, 0, W, H);
    if (!this.minimapTrackPoints.length) return;

    // Draw shortcut dashed paths
    ctx.strokeStyle = 'rgba(255, 210, 77, 0.72)';
    ctx.lineWidth = 4;
    ctx.setLineDash([5, 4]);
    for (const scPts of this.minimapShortcuts) {
      ctx.beginPath();
      scPts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Draw main track outline
    ctx.beginPath();
    this.minimapTrackPoints.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 10;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 5;
    ctx.stroke();

    // Crisp Start / Finish perpendicular bar oriented along track direction
    const [sx, sy] = this.minimapTrackPoints[0];
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(this.minimapStartAngle || 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-2.5, -7, 5, 14);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-2.5, -7, 2.5, 4.5);
    ctx.fillRect(0, -2.5, 2.5, 5);
    ctx.fillRect(-2.5, 2.5, 2.5, 4.5);
    ctx.restore();

    // Rival dots
    for (const k of allKarts) {
      if (k.isPlayer) continue;
      const [kx, ky] = this.minimapTransform(k.pos.x, k.pos.z);
      ctx.fillStyle = k.config.palette.accent;
      ctx.beginPath();
      ctx.arc(kx, ky, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Highlighted Player directional arrow: compute screen forward DIRECTLY through minimapTransform
    // so arrow tip is mathematically guaranteed to align 100% with driving direction!
    const [px, py] = this.minimapTransform(player.pos.x, player.pos.z);
    const [fx2, fy2] = this.minimapTransform(
      player.pos.x + Math.sin(player.heading),
      player.pos.z + Math.cos(player.heading)
    );
    const arrowAngle = Math.atan2(fy2 - py, fx2 - px);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(arrowAngle);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#00e5ff';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(9, 0);
    ctx.lineTo(-6, -6);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  showResults({ player, sortedKarts, isNewBest, gpInfo }) {
    this.resultsModal.classList.remove('hidden');
    const rank = sortedKarts.indexOf(player) + 1;
    const title = rank === 1 ? '第 1 名 · 冠军冲线！🏆' : `第 ${rank} 名 · 完赛！`;
    document.getElementById('res-title').textContent = title;
    document.getElementById('res-subtitle').textContent = gpInfo
      ? `GRAND PRIX 第 ${gpInfo.stageIndex + 1} / ${gpInfo.totalStages} 站`
      : 'RACE COMPLETE';
    document.getElementById('res-new-record').classList.toggle('hidden', !isNewBest);

    document.getElementById('res-total-time').textContent = formatTime(player.finishTime);
    document.getElementById('res-best-lap').textContent = formatTime(player.bestLapTime);
    document.getElementById('res-top-speed').textContent = `${player.topSpeedRecorded} KM/H`;
    document.getElementById('res-max-chain').textContent = `x${Math.max(1, player.maxChain)}`;
    document.getElementById('res-nitros').textContent = `${player.nitrosUsed} 次`;

    const ptsTable = [10, 8, 6, 5, 4, 3, 2, 1];
    document.getElementById('res-table').innerHTML = sortedKarts.map((k, idx) => {
      const tStr = k.finished ? formatTime(k.finishTime) : `+${Math.max(0.4, (player.totalProgress - k.totalProgress) * 38).toFixed(2)}s`;
      return `
        <div class="res-row ${k.isPlayer ? 'is-player' : ''}">
          <strong>#${idx + 1}</strong>
          <span>${k.name}</span>
          <span style="color:#9db2d1">${k.config.shortName}</span>
          <span style="font-family:monospace">${tStr}</span>
          <span style="color:#ffd24d;text-align:right">+${ptsTable[idx] || 1}pt</span>
        </div>
      `;
    }).join('');

    const gpBanner = document.getElementById('res-gp-banner');
    const btnNext = document.getElementById('btn-res-next');
    if (gpInfo) {
      gpBanner.classList.remove('hidden');
      const isFinal = gpInfo.stageIndex >= gpInfo.totalStages - 1;
      gpBanner.textContent = isFinal
        ? `🏆 6 站大奖赛全部完赛！你的总积分：${gpInfo.totalPoints} 分！`
        : `大奖赛当前累计积分：${gpInfo.totalPoints} 分 · 下一站：${gpInfo.nextTrackName}`;
      btnNext.classList.toggle('hidden', isFinal);
    } else {
      gpBanner.classList.add('hidden');
      btnNext.classList.add('hidden');
    }
  }
}
