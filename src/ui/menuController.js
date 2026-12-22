import { KARTS, getKartById } from '../config/karts.js';
import { TRACKS, getTrackById } from '../config/tracks.js';
import { GhostSystem } from '../replay/ghostSystem.js';

export function formatTime(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '--:--.--';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const cs = Math.floor((sec * 100) % 100);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

/**
 * Generates an artistic procedural fallback cover image dataURL if an AI jpg is absent.
 */
function generateFallbackCover(track) {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 400;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 640, 400);
  if (track.theme === 'caldera') {
    g.addColorStop(0, '#2a0a16');
    g.addColorStop(0.5, '#991b1b');
    g.addColorStop(1, '#f97316');
  } else if (track.theme === 'celestial') {
    g.addColorStop(0, '#0c0a3e');
    g.addColorStop(0.45, '#4338ca');
    g.addColorStop(0.8, '#ec4899');
    g.addColorStop(1, '#fbbf24');
  } else {
    g.addColorStop(0, '#0f172a');
    g.addColorStop(1, track.accent);
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 640, 400);

  // Stylized glowing highway curve silhouette
  ctx.strokeStyle = track.accent;
  ctx.lineWidth = 52;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(40, 390);
  ctx.bezierCurveTo(180, 210, 460, 290, 610, 80);
  ctx.stroke();

  ctx.strokeStyle = '#181f38';
  ctx.lineWidth = 40;
  ctx.stroke();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.setLineDash([18, 16]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Stars / Embers sparkle
  for (let i = 0; i < 55; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.25 + (i % 5) * 0.14})`;
    ctx.beginPath();
    ctx.arc((i * 97) % 640, (i * 53) % 240, 1.5 + (i % 3), 0, Math.PI * 2);
    ctx.fill();
  }
  return c.toDataURL('image/png');
}

export class MenuController {
  constructor({ onQualityChange, onSelectKart, onPreviewBoost, onStartRace, onToggleSound }) {
    this.onQualityChange = onQualityChange;
    this.onSelectKart = onSelectKart;
    this.onPreviewBoost = onPreviewBoost;
    this.onStartRace = onStartRace;
    this.onToggleSound = onToggleSound;

    this.selectedKartId = KARTS[0].id;
    this.selectedTrackId = TRACKS[0].id;
    this.settings = {
      mode: 'race',      // 'race' | 'gp' | 'timetrial'
      difficulty: 'pro', // 'rookie' | 'pro' | 'master'
      laps: 3,
      assistMode: false,
    };

    this.overlay = document.getElementById('menu-overlay');
    this.panelGarage = document.getElementById('panel-garage');
    this.panelTracks = document.getElementById('panel-tracks');
    this.tabGarage = document.getElementById('tab-garage');
    this.tabTracks = document.getElementById('tab-tracks');

    this._buildKartList();
    this._buildTrackGrid();
    this._bindControls();
    this.selectKart(this.selectedKartId);
    this.selectTrack(this.selectedTrackId);
  }

  show(tab = 'garage') {
    this.overlay.classList.add('active');
    this.switchTab(tab);
    this._refreshRecordBox();
  }

  hide() {
    this.overlay.classList.remove('active');
  }

  switchTab(tab) {
    const isGarage = tab === 'garage';
    this.panelGarage.classList.toggle('active', isGarage);
    this.panelTracks.classList.toggle('active', !isGarage);
    this.tabGarage.classList.toggle('active', isGarage);
    this.tabTracks.classList.toggle('active', !isGarage);
  }

  _buildKartList() {
    const list = document.getElementById('kart-list');
    list.innerHTML = '';
    for (const k of KARTS) {
      const btn = document.createElement('button');
      btn.className = 'kart-item';
      btn.dataset.kartId = k.id;
      btn.innerHTML = `
        <div class="kart-swatch" style="background:linear-gradient(135deg, ${k.palette.primary}, ${k.palette.secondary} 62%, ${k.palette.accent});"></div>
        <div>
          <div class="kart-item-title">${k.name}</div>
          <div class="kart-item-sub">${k.role}</div>
        </div>
      `;
      btn.addEventListener('click', () => this.selectKart(k.id));
      list.appendChild(btn);
    }
  }

  _buildTrackGrid() {
    const grid = document.getElementById('track-grid');
    grid.innerHTML = '';
    for (const t of TRACKS) {
      const card = document.createElement('div');
      card.className = 'track-card';
      card.dataset.trackId = t.id;
      const img = document.createElement('img');
      img.src = t.thumbFile;
      img.alt = t.name;
      img.onerror = () => {
        img.onerror = null;
        img.src = generateFallbackCover(t);
      };
      const grad = document.createElement('div');
      grad.className = 'track-card-grad';
      grad.innerHTML = `
        <div class="track-stars">${t.stars}</div>
        <div class="track-card-title">${t.name}</div>
        <div class="track-card-tag">${t.tagline}</div>
      `;
      card.appendChild(img);
      card.appendChild(grad);
      card.addEventListener('click', () => this.selectTrack(t.id));
      grid.appendChild(card);
    }
  }

  _bindControls() {
    this.tabGarage.addEventListener('click', () => this.switchTab('garage'));
    this.tabTracks.addEventListener('click', () => this.switchTab('tracks'));
    document.getElementById('btn-next-tracks').addEventListener('click', () => this.switchTab('tracks'));
    document.getElementById('btn-back-garage').addEventListener('click', () => this.switchTab('garage'));
    document.getElementById('btn-preview-boost').addEventListener('click', () => {
      if (this.onPreviewBoost) this.onPreviewBoost();
    });

    const bindSeg = (containerId, onChange) => {
      const el = document.getElementById(containerId);
      el.querySelectorAll('.seg-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          el.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          onChange(btn.dataset.val);
        });
      });
    };

    bindSeg('mode-select', (v) => { this.settings.mode = v; });
    bindSeg('diff-select', (v) => { this.settings.difficulty = v; });
    bindSeg('laps-select', (v) => { this.settings.laps = Number(v); });
    bindSeg('assist-select', (v) => { this.settings.assistMode = v === 'assist'; });

    document.getElementById('btn-start-race').addEventListener('click', () => {
      if (this.onStartRace) {
        this.onStartRace({
          kartId: this.selectedKartId,
          trackId: this.settings.mode === 'gp' ? TRACKS[0].id : this.selectedTrackId,
          ...this.settings,
        });
      }
    });

    const quality = document.getElementById('btn-quality');
    let smooth = false;
    quality.addEventListener('click', () => {
      smooth = !smooth;
      this.onQualityChange(smooth);
      quality.textContent = smooth ? '画质 · 流畅' : '画质 · 精细';
      quality.title = smooth ? '切换至精细模式，恢复高清渲染和抗锯齿' : '切换至流畅模式，降低 3D 渲染分辨率';
    });

    const soundBtn = document.getElementById('btn-sound-menu');
    soundBtn.addEventListener('click', () => {
      const on = this.onToggleSound ? this.onToggleSound() : true;
      soundBtn.textContent = on ? '🔊 音效: 开' : '🔇 音效: 关';
    });

    const helpModal = document.getElementById('help-modal');
    document.getElementById('btn-help').addEventListener('click', () => helpModal.classList.remove('hidden'));
    document.getElementById('btn-close-help').addEventListener('click', () => helpModal.classList.add('hidden'));
  }

  selectKart(kartId) {
    this.selectedKartId = kartId;
    const k = getKartById(kartId);

    document.querySelectorAll('.kart-item').forEach((el) => {
      el.classList.toggle('active', el.dataset.kartId === kartId);
    });

    document.getElementById('spec-tag').textContent = k.role;
    document.getElementById('spec-name').textContent = k.name;
    document.getElementById('spec-code').textContent = k.code;
    document.getElementById('spec-desc').textContent = k.desc;
    document.getElementById('spec-passive-name').textContent = k.passive.name;
    document.getElementById('spec-passive-desc').textContent = k.passive.desc;
    document.getElementById('spec-active-name').textContent = k.skill.name;
    document.getElementById('spec-active-desc').textContent = k.skill.desc;
    document.getElementById('mini-kart-name').textContent = k.name;

    this._renderStats(k);
    if (this.onSelectKart) this.onSelectKart(k);
  }

  _renderStats(k) {
    const labels = [
      ['极速', k.stats.speed],
      ['加速', k.stats.accel],
      ['弯道', k.stats.handling],
      ['漂移', k.stats.drift],
      ['重量', k.stats.weight],
    ];
    const barsEl = document.getElementById('stat-bars');
    barsEl.innerHTML = labels.map(([lbl, val]) => `
      <div class="stat-bar-row">
        <div class="stat-bar-top"><span>${lbl}</span><strong>${val}</strong></div>
        <div class="stat-track"><div class="stat-fill" style="width:${val}%;background:linear-gradient(90deg, ${k.palette.secondary}, ${k.palette.accent});"></div></div>
      </div>
    `).join('');

    // Draw crisp glowing 5-axis radar chart
    const canvas = document.getElementById('radar-canvas');
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.52;
    const maxR = 66;
    ctx.clearRect(0, 0, w, h);

    // Concentric pentagon grid
    for (let ring = 1; ring <= 4; ring++) {
      const r = (maxR * ring) / 4;
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI * 0.5 + (i * Math.PI * 2) / 5;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = 'rgba(155, 200, 255, 0.18)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Axis spokes & labels
    ctx.font = '700 12px "Segoe UI", sans-serif';
    ctx.fillStyle = '#c8dbf5';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI * 0.5 + (i * Math.PI * 2) / 5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * maxR, cy + Math.sin(a) * maxR);
      ctx.strokeStyle = 'rgba(155, 200, 255, 0.2)';
      ctx.stroke();
      ctx.fillText(labels[i][0], cx + Math.cos(a) * (maxR + 18), cy + Math.sin(a) * (maxR + 15));
    }

    // Filled kart stat polygon
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI * 0.5 + (i * Math.PI * 2) / 5;
      const r = (labels[i][1] / 100) * maxR;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(37, 230, 255, 0.28)';
    ctx.fill();
    ctx.strokeStyle = k.palette.accent;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  selectTrack(trackId) {
    this.selectedTrackId = trackId;
    const t = getTrackById(trackId);
    document.querySelectorAll('.track-card').forEach((el) => {
      el.classList.toggle('active', el.dataset.trackId === trackId);
    });

    const img = document.getElementById('track-detail-img');
    img.src = t.previewFile || t.thumbFile;
    img.alt = t.name + ' · 游戏内实景';
    img.onerror = () => {
      img.onerror = null;
      img.src = generateFallbackCover(t);
    };
    document.getElementById('track-detail-diff').textContent = t.stars;
    document.getElementById('track-detail-name').textContent = t.name;
    document.getElementById('track-detail-en').textContent = t.enName;
    document.getElementById('track-detail-desc').textContent = t.desc;
    document.getElementById('track-highlights').innerHTML = t.highlights
      .map((h) => `<span class="highlight-pill">✦ ${h}</span>`)
      .join('');
    this._refreshRecordBox();
  }

  _refreshRecordBox() {
    const rec = GhostSystem.loadRecord(this.selectedTrackId);
    const box = document.getElementById('track-record-box');
    if (rec) {
      const k = getKartById(rec.kartId);
      box.innerHTML = `<span>🏆 个人最佳：<strong>${formatTime(rec.totalTime)}</strong></span><span>单圈 ${formatTime(rec.bestLap)} · ${k.shortName}</span>`;
    } else {
      box.innerHTML = `<span>🏁 尚未创造纪录</span><span>完成计时赛可生成幽灵车</span>`;
    }
  }
}
