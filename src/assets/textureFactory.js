import * as THREE from 'three';

/**
 * High-resolution procedural Canvas PBR texture & stylized clearcoat material factory.
 * Guarantees crisp liveries, carbon fiber weave, themed roads, curb strips, boost pads,
 * and unified KartRider: Drift / Mario Kart 8 Fresnel clearcoat shading.
 */
export class TextureFactory {
  constructor() {
    this.cache = new Map();
  }

  _makeCanvas(w, h) {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  _wrapTexture(canvas, { repeatX = 1, repeatY = 1, srgb = true, anisotropy = 8 } = {}) {
    if (!canvas) return null;
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = anisotropy;
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * Unified stylized Clearcoat PBR material with crisp Fresnel rim light
   * so all karts, drivers, and focal landmarks look cohesive and glossy.
   */
  createStylizedClearcoatMaterial({
    color = '#ffffff',
    map = null,
    roughnessMap = null,
    bumpMap = null,
    bumpScale = 0.015,
    emissive = '#000000',
    emissiveMap = null,
    emissiveIntensity = 1.0,
    metalness = 0.34,
    roughness = 0.22,
    clearcoat = 1.0,
    clearcoatRoughness = 0.08,
    rimColor = '#a5f3fc',
    rimStrength = 0.28,
    envMapIntensity = 1.25,
    vertexColors = false,
  } = {}) {
    const mat = new THREE.MeshPhysicalMaterial({
      color,
      map,
      roughnessMap,
      bumpMap,
      bumpScale,
      emissive,
      emissiveMap,
      emissiveIntensity,
      metalness,
      roughness,
      clearcoat,
      clearcoatRoughness,
      envMapIntensity,
      vertexColors,
    });

    const rim = new THREE.Color(rimColor);
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uRimColor = { value: rim };
      shader.uniforms.uRimStrength = { value: rimStrength };
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform vec3 uRimColor;
          uniform float uRimStrength;`
        )
        .replace(
          '#include <dithering_fragment>',
          `float fresnelRim = pow(1.0 - saturate(dot(normalize(vNormal), normalize(vViewPosition))), 3.1);
           gl_FragColor.rgb += uRimColor * fresnelRim * uRimStrength;
           #include <dithering_fragment>`
        );
    };
    mat.customProgramCacheKey = () => `apex_clearcoat_rim_${rimStrength.toFixed(2)}`;
    return mat;
  }

  getCarbonTextures() {
    if (this.cache.has('carbon')) return this.cache.get('carbon');
    const c = this._makeCanvas(256, 256);
    if (!c) return { map: null, bumpMap: null };
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#151923';
    ctx.fillRect(0, 0, 256, 256);
    const cell = 16;
    for (let y = 0; y < 256; y += cell) {
      for (let x = 0; x < 256; x += cell) {
        const shift = ((x / cell + y / cell) % 2 === 0);
        const grad = ctx.createLinearGradient(x, y, x + cell, y + cell);
        if (shift) {
          grad.addColorStop(0, '#2a3244');
          grad.addColorStop(0.5, '#1b202d');
          grad.addColorStop(1, '#10141c');
        } else {
          grad.addColorStop(0, '#10141c');
          grad.addColorStop(0.5, '#252c3c');
          grad.addColorStop(1, '#161b26');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
      }
    }
    const map = this._wrapTexture(c, { repeatX: 6, repeatY: 6, srgb: true });
    const bumpMap = this._wrapTexture(c, { repeatX: 6, repeatY: 6, srgb: false });
    const res = { map, bumpMap };
    this.cache.set('carbon', res);
    return res;
  }

  /**
   * 1024x1024 high-craft Kart UV livery (racing stripes, vent louvers, panel seams, badge number, glowing LED accents).
   * UV layout: u=0 and u=1 = top centerline, u=0.25/0.75 = sidepods, u=0.5 = undertray; v=0 rear -> v=1 nose.
   */
  getKartLivery(kartConfig) {
    const key = `livery_${kartConfig.id}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const W = 1024;
    const H = 1024;
    const c = this._makeCanvas(W, H);
    const em = this._makeCanvas(W, H);
    if (!c || !em) return { map: null, emissiveMap: null };

    const ctx = c.getContext('2d');
    const ectx = em.getContext('2d');
    const p = kartConfig.palette;

    // Base paint with subtle metallic vertical tone shift
    const baseGrad = ctx.createLinearGradient(0, 0, 0, H);
    baseGrad.addColorStop(0, p.secondary);
    baseGrad.addColorStop(0.32, p.primary);
    baseGrad.addColorStop(1, p.primary);
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, W, H);

    ectx.fillStyle = '#000000';
    ectx.fillRect(0, 0, W, H);

    // Underbody dark carbon skirt around u=0.5 (x in 370..654)
    ctx.fillStyle = p.trim;
    ctx.fillRect(W * 0.36, 0, W * 0.28, H);

    // Sidepod dynamic angular racing stripes (mirrored around u=0 / u=1)
    const drawSymmetricStripe = (drawFn) => {
      ctx.save();
      drawFn(ctx, 1);
      ctx.restore();
      ctx.save();
      ctx.translate(W, 0);
      ctx.scale(-1, 1);
      drawFn(ctx, -1);
      ctx.restore();
    };

    drawSymmetricStripe((g) => {
      // Bold secondary diagonal speed slash on flanks
      g.fillStyle = p.secondary;
      g.beginPath();
      g.moveTo(0, H * 0.16);
      g.lineTo(W * 0.26, H * 0.36);
      g.lineTo(W * 0.34, H * 0.82);
      g.lineTo(W * 0.14, H * 0.94);
      g.lineTo(W * 0.06, H * 0.44);
      g.closePath();
      g.fill();

      // Bright accent aero pin-stripe
      g.fillStyle = p.accent;
      g.beginPath();
      g.moveTo(W * 0.04, H * 0.08);
      g.lineTo(W * 0.10, H * 0.08);
      g.lineTo(W * 0.25, H * 0.78);
      g.lineTo(W * 0.21, H * 0.85);
      g.closePath();
      g.fill();

      // Centerline twin hood speed stripe (near u=0 and u=1)
      g.fillStyle = p.secondary;
      g.fillRect(0, H * 0.48, W * 0.045, H * 0.52);
      g.fillStyle = p.accent;
      g.fillRect(W * 0.048, H * 0.54, W * 0.015, H * 0.44);

      // Carbon side intake vents
      g.fillStyle = '#0c111d';
      for (let i = 0; i < 4; i++) {
        const y = H * (0.38 + i * 0.042);
        g.beginPath();
        g.moveTo(W * 0.17, y);
        g.lineTo(W * 0.27, y + 14);
        g.lineTo(W * 0.26, y + 32);
        g.lineTo(W * 0.16, y + 18);
        g.closePath();
        g.fill();
      }

      // Crisp panel shut-lines for automotive realism
      g.strokeStyle = 'rgba(0, 0, 0, 0.28)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(0, H * 0.62);
      g.lineTo(W * 0.35, H * 0.68);
      g.moveTo(0, H * 0.28);
      g.lineTo(W * 0.35, H * 0.32);
      g.stroke();

      // Specular metallic highlight band
      g.strokeStyle = 'rgba(255,255,255,0.22)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(W * 0.11, H * 0.15);
      g.lineTo(W * 0.27, H * 0.76);
      g.stroke();
    });

    // Positive Z points to the bottom of the image when the hood faces the
    // camera. Flip just the badge vertically, keeping the side numbers upright.
    const drawNoseBadge = (cx) => {
      ctx.save();
      ctx.translate(cx, H * 0.288);
      ctx.scale(1, -1);
      ctx.fillStyle = '#090e1c';
      ctx.beginPath();
      ctx.roundRect(-54, -36, 108, 72, 14);
      ctx.fill();
      ctx.strokeStyle = p.accent;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'italic 900 42px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(kartConfig.code.split('-')[1] || '01', 0, 2);
      ctx.restore();
    };
    drawNoseBadge(0);
    drawNoseBadge(W);

    if (kartConfig.id === 'vanguard') {
      // Keep both caps solid and paint the hood without a separate intersecting mesh.
      ctx.fillStyle = p.secondary;
      ctx.fillRect(0, 0, W, 13);
      ctx.fillRect(0, H-13, W, 13);
    }

    // Emissive LED aero accent strips + headlights + brake light bar
    const drawEmissiveSym = (fn) => {
      ectx.save(); fn(ectx); ectx.restore();
      ectx.save(); ectx.translate(W, 0); ectx.scale(-1, 1); fn(ectx); ectx.restore();
    };
    drawEmissiveSym((g) => {
      // Glowing side accent LED blade
      g.fillStyle = p.accent;
      g.beginPath();
      g.moveTo(W * 0.12, H * 0.45);
      g.lineTo(W * 0.26, H * 0.78);
      g.lineTo(W * 0.245, H * 0.80);
      g.lineTo(W * 0.11, H * 0.48);
      g.closePath();
      g.fill();

      // Sharp LED DRL headlights near nose (v=0.88..0.95)
      g.fillStyle = '#e0faff';
      g.beginPath();
      g.moveTo(W * 0.07, H * 0.88);
      g.lineTo(W * 0.18, H * 0.84);
      g.lineTo(W * 0.17, H * 0.89);
      g.lineTo(W * 0.08, H * 0.92);
      g.closePath();
      g.fill();

      // Rear LED tail light bar (v=0.05..0.11)
      g.fillStyle = '#ff2244';
      g.fillRect(W * 0.04, H * 0.05, W * 0.18, H * 0.032);
    });

    const map = this._wrapTexture(c, { srgb: true });
    const emissiveMap = this._wrapTexture(em, { srgb: true });
    const res = { map, emissiveMap };
    this.cache.set(key, res);
    return res;
  }

  getPilotNumber() {
    if (this.cache.has('number01')) return this.cache.get('number01');
    const canvas = this._makeCanvas(384, 288);
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    ctx.beginPath();
    ctx.roundRect(9, 9, 366, 270, 72);
    ctx.fillStyle = '#1550c9';
    ctx.fill();
    ctx.strokeStyle = '#f2fcff';
    ctx.lineWidth = 16;
    ctx.stroke();
    ctx.font = 'italic 900 232px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('01', 184, 161, 313);
    const tex = this._wrapTexture(canvas);
    this.cache.set('number01', tex);
    return tex;
  }

  getTireTexture(accentColor = '#38bdf8') {
    const key = `tire_${accentColor}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const c = this._makeCanvas(512, 256);
    if (!c) return null;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#181c24';
    ctx.fillRect(0, 0, 512, 256);

    // Subtle slick rubber grain + racing grooves
    ctx.strokeStyle = '#0e1117';
    ctx.lineWidth = 4;
    for (let x = 0; x < 512; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 65);
      ctx.lineTo(x + 12, 128);
      ctx.lineTo(x, 190);
      ctx.stroke();
    }
    // Colored racing sidewall stripe
    ctx.fillStyle = accentColor;
    ctx.fillRect(0, 34, 512, 12);
    ctx.fillRect(0, 210, 512, 12);

    const tex = this._wrapTexture(c, { repeatX: 2, repeatY: 1, srgb: true });
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * 1024x1024 high-craft themed track road surface (Albedo + Roughness + Bump).
   * U runs across road width (0=left curb edge .. 1=right curb edge), V repeats along track length.
   */
  getRoadTextures(theme) {
    const key = `road_${theme}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const S = 1024;
    const c = this._makeCanvas(S, S);
    const r = this._makeCanvas(S, S);
    if (!c || !r) return { map: null, roughnessMap: null };

    const ctx = c.getContext('2d');
    const rctx = r.getContext('2d');

    const presets = {
      village:   { base: '#3b4354', shoulder: '#525e75', line: '#f8fafc', dash: '#facc15', rough: 175, wear: 0.14 },
      coast:     { base: '#343c4a', shoulder: '#475264', line: '#f8fafc', dash: '#fde047', rough: 175, wear: 0.14 },
      forest:    { base: '#9e6b43', shoulder: '#6b4423', line: '#fde68a', dash: '#f59e0b', rough: 210, wear: 0.16 },
      mine:      { base: '#8c5535', shoulder: '#5c331e', line: '#fdba74', dash: '#f97316', rough: 215, wear: 0.18 },
      space:     { base: '#1e424a', shoulder: '#0f766e', line: '#2dd4bf', dash: '#facc15', rough: 88,  wear: 0.14 },
      sakura:    { base: '#46414f', shoulder: '#68596d', line: '#ffd6e7', dash: '#ffe6a7', rough: 165, wear: 0.12 },
      neotokyo:  { base: '#192030', shoulder: '#232e46', line: '#22f7ff', dash: '#ff4da6', rough: 82,  wear: 0.20 },
      glacier:   { base: '#7cbbe0', shoulder: '#bfe7ff', line: '#ffffff', dash: '#38f2ff', rough: 55,  wear: 0.10 },
      caldera:   { base: '#2c2529', shoulder: '#473638', line: '#ff7b29', dash: '#ffd24d', rough: 185, wear: 0.16 },
      celestial: { base: '#2c2764', shoulder: '#493c9e', line: '#ffe07a', dash: '#4ef6ff', rough: 75,  wear: 0.15 },
    };
    const cfg = presets[theme] || presets.village;

    // Base fill
    ctx.fillStyle = cfg.base;
    ctx.fillRect(0, 0, S, S);
    rctx.fillStyle = `rgb(${cfg.rough},${cfg.rough},${cfg.rough})`;
    rctx.fillRect(0, 0, S, S);

    // Subtle aggregate texture grain (deterministic PRNG)
    let seed = theme.charCodeAt(0) * 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 6500; i++) {
      const x = rand() * S;
      const y = rand() * S;
      const w = theme === 'village' ? 1.5 + rand() * 3.5 : 2 + rand() * 5;
      const alpha = theme === 'village' ? 0.024 + rand() * 0.047 : 0.04 + rand() * 0.08;
      ctx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha * 1.4})`;
      ctx.fillRect(x, y, w, w * 1.6);
    }

    // Racing rubber tire groove darken streaks along optimal racing lanes
    const grooveGrad = ctx.createLinearGradient(0, 0, S, 0);
    grooveGrad.addColorStop(0.0, 'rgba(0,0,0,0.22)');
    grooveGrad.addColorStop(0.18, 'rgba(0,0,0,0.0)');
    grooveGrad.addColorStop(0.32, `rgba(0,0,0,${cfg.wear})`);
    grooveGrad.addColorStop(0.5, 'rgba(255,255,255,0.04)');
    grooveGrad.addColorStop(0.68, `rgba(0,0,0,${cfg.wear})`);
    grooveGrad.addColorStop(0.82, 'rgba(0,0,0,0.0)');
    grooveGrad.addColorStop(1.0, 'rgba(0,0,0,0.22)');
    ctx.fillStyle = grooveGrad;
    ctx.fillRect(0, 0, S, S);

    // Theme-specific artistic patterns
    if (theme === 'sakura') {
      // Sculpted temple stone joints + drifting pink cherry petals
      ctx.strokeStyle = 'rgba(255,220,235,0.12)';
      ctx.lineWidth = 3;
      for (let y = 0; y < S; y += 128) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y); ctx.stroke();
      }
      for (let i = 0; i < 160; i++) {
        ctx.fillStyle = rand() > 0.4 ? 'rgba(255,168,204,0.68)' : 'rgba(255,214,231,0.65)';
        ctx.beginPath();
        ctx.ellipse(rand() * S, rand() * S, 6 + rand() * 7, 3 + rand() * 4, rand() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (theme === 'neotokyo') {
      // Rain-slick puddles in roughness map (very shiny dark spots!)
      for (let i = 0; i < 28; i++) {
        const px = 120 + rand() * (S - 240);
        const py = rand() * S;
        const rad = 45 + rand() * 90;
        const g = rctx.createRadialGradient(px, py, 5, px, py, rad);
        g.addColorStop(0, 'rgb(18,18,18)');
        g.addColorStop(1, `rgb(${cfg.rough},${cfg.rough},${cfg.rough})`);
        rctx.fillStyle = g;
        rctx.beginPath(); rctx.arc(px, py, rad, 0, Math.PI * 2); rctx.fill();
      }
    } else if (theme === 'glacier') {
      // Crisp crystalline glacier facets & snow drifts along shoulders
      ctx.strokeStyle = 'rgba(255,255,255,0.38)';
      ctx.lineWidth = 2.5;
      for (let i = 0; i < 36; i++) {
        const x = rand() * S, y = rand() * S;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rand() - 0.5) * 140, y + (rand() - 0.5) * 140);
        ctx.stroke();
      }
      const snowL = ctx.createLinearGradient(0, 0, S * 0.16, 0);
      snowL.addColorStop(0, 'rgba(240,250,255,0.85)');
      snowL.addColorStop(1, 'rgba(240,250,255,0)');
      ctx.fillStyle = snowL;
      ctx.fillRect(0, 0, S * 0.16, S);
      const snowR = ctx.createLinearGradient(S, 0, S * 0.84, 0);
      snowR.addColorStop(0, 'rgba(240,250,255,0.85)');
      snowR.addColorStop(1, 'rgba(240,250,255,0)');
      ctx.fillStyle = snowR;
      ctx.fillRect(S * 0.84, 0, S * 0.16, S);
    } else if (theme === 'space') {
      // Metallic sci-fi deck panels + glowing cyan side energy conduits
      ctx.strokeStyle = 'rgba(45, 212, 191, 0.26)';
      ctx.lineWidth = 4;
      for (let y = 0; y < S; y += 128) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(0, 240, 255, 0.22)';
      ctx.fillRect(88, 0, 24, S);
      ctx.fillRect(S - 112, 0, 24, S);
    } else if (theme === 'forest' || theme === 'mine') {
      // Natural warm packed dirt/clay road grooves with wheel ruts & pebble texture
      ctx.strokeStyle = 'rgba(45, 22, 8, 0.16)';
      ctx.lineWidth = 18;
      ctx.beginPath(); ctx.moveTo(S * 0.28, 0); ctx.lineTo(S * 0.28, S); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(S * 0.72, 0); ctx.lineTo(S * 0.72, S); ctx.stroke();
    } else if (theme === 'caldera') {
      // Ancient volcanic basalt tile seams + glowing ember trim
      ctx.strokeStyle = 'rgba(255,115,35,0.22)';
      ctx.lineWidth = 4;
      for (let y = 0; y < S; y += 256) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y); ctx.stroke();
      }
    } else if (theme === 'celestial') {
      // Iridescent rainbow ceramic shimmer lanes + starlight mosaic
      const irid = ctx.createLinearGradient(0, 0, S, 0);
      irid.addColorStop(0.0, 'rgba(255,100,190,0.30)');
      irid.addColorStop(0.25, 'rgba(80,225,255,0.25)');
      irid.addColorStop(0.5, 'rgba(180,120,255,0.24)');
      irid.addColorStop(0.75, 'rgba(80,255,210,0.25)');
      irid.addColorStop(1.0, 'rgba(255,215,90,0.32)');
      ctx.fillStyle = irid;
      ctx.fillRect(0, 0, S, S);
      ctx.strokeStyle = 'rgba(255,255,255,0.20)';
      ctx.lineWidth = 2;
      for (let y = 0; y < S; y += 128) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y); ctx.stroke();
      }
      for (let x = 128; x < S; x += 128) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, S); ctx.stroke();
      }
    }

    // Crisp outer track edge borders
    ctx.fillStyle = cfg.shoulder;
    ctx.fillRect(0, 0, 56, S);
    ctx.fillRect(S - 56, 0, 56, S);

    ctx.fillStyle = cfg.line;
    ctx.fillRect(60, 0, 18, S);
    ctx.fillRect(S - 78, 0, 18, S);

    // Center dashed lane guide
    ctx.fillStyle = cfg.dash;
    for (let y = 24; y < S; y += 128) {
      ctx.fillRect(S * 0.5 - 10, y, 20, 74);
    }

    const map = this._wrapTexture(c, { repeatX: 1, repeatY: 1, srgb: true });
    const roughnessMap = this._wrapTexture(r, { repeatX: 1, repeatY: 1, srgb: false });
    const res = { map, roughnessMap };
    this.cache.set(key, res);
    return res;
  }

  getCurbTexture(colorA = '#ef233c', colorB = '#f8fafc') {
    const key = `curb_${colorA}_${colorB}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const c = this._makeCanvas(128, 512);
    if (!c) return null;
    const ctx = c.getContext('2d');
    const stripeH = 128;
    for (let y = 0; y < 512; y += stripeH) {
      ctx.fillStyle = (y / stripeH) % 2 === 0 ? colorA : colorB;
      ctx.fillRect(0, y, 128, stripeH);
      // Subtle bevel highlight
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(0, y, 20, stripeH);
      ctx.fillStyle = 'rgba(0,0,0,0.20)';
      ctx.fillRect(108, y, 20, stripeH);
    }
    const tex = this._wrapTexture(c, { repeatX: 1, repeatY: 1, srgb: true });
    this.cache.set(key, tex);
    return tex;
  }

  getBoostPadTexture() {
    if (this.cache.has('boostpad')) return this.cache.get('boostpad');
    const c = this._makeCanvas(256, 512);
    if (!c) return null;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#071326';
    ctx.fillRect(0, 0, 256, 512);

    // Side rails
    ctx.fillStyle = '#00f0ff';
    ctx.fillRect(0, 0, 18, 512);
    ctx.fillRect(238, 0, 18, 512);

    // Glowing racing chevrons pointing +V
    for (let i = 0; i < 4; i++) {
      const y = i * 128 + 20;
      const g = ctx.createLinearGradient(0, y, 0, y + 95);
      g.addColorStop(0, '#00f5ff');
      g.addColorStop(0.55, '#ffe600');
      g.addColorStop(1, '#ff5900');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(32, y + 72);
      ctx.lineTo(128, y + 12);
      ctx.lineTo(224, y + 72);
      ctx.lineTo(224, y + 104);
      ctx.lineTo(128, y + 46);
      ctx.lineTo(32, y + 104);
      ctx.closePath();
      ctx.fill();
    }
    const tex = this._wrapTexture(c, { repeatX: 1, repeatY: 1, srgb: true });
    this.cache.set('boostpad', tex);
    return tex;
  }

  getCheckeredBannerTexture(accent = '#25e6ff') {
    const key = `banner_${accent}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const c = this._makeCanvas(1024, 256);
    if (!c) return null;
    const ctx = c.getContext('2d');
    const sq = 32;
    for (let y = 0; y < 256; y += sq) {
      for (let x = 0; x < 1024; x += sq) {
        ctx.fillStyle = ((x / sq + y / sq) % 2 === 0) ? '#f8fafc' : '#0f172a';
        ctx.fillRect(x, y, sq, sq);
      }
    }
    ctx.fillStyle = 'rgba(7, 15, 34, 0.86)';
    ctx.fillRect(192, 40, 640, 176);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 8;
    ctx.strokeRect(196, 44, 632, 168);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'italic 900 84px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('APEX KART', 512, 114);
    ctx.fillStyle = accent;
    ctx.font = '800 32px "Segoe UI", sans-serif';
    ctx.fillText('START / FINISH GRAND PRIX', 512, 176);

    const tex = this._wrapTexture(c, { srgb: true });
    this.cache.set(key, tex);
    return tex;
  }

  getSoftGlowSprite() {
    if (this.cache.has('glowSprite')) return this.cache.get('glowSprite');
    const c = this._makeCanvas(128, 128);
    if (!c) return null;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.28, 'rgba(255,255,255,0.75)');
    g.addColorStop(0.62, 'rgba(255,255,255,0.18)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.cache.set('glowSprite', tex);
    return tex;
  }

  getContactShadowTexture() {
    if (this.cache.has('contactShadow')) return this.cache.get('contactShadow');
    const c = this._makeCanvas(256, 256);
    if (!c) return null;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(128, 128, 18, 128, 128, 118);
    g.addColorStop(0, 'rgba(0,0,0,0.62)');
    g.addColorStop(0.58, 'rgba(0,0,0,0.34)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(c);
    this.cache.set('contactShadow', tex);
    return tex;
  }

  /**
   * Illuminated cyberpunk glass skyscraper window facade texture (albedo + emissive).
   */
  getSkyscraperWindowTexture(accentColor = '#22f7ff') {
    const key = `facade_${accentColor}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const c = this._makeCanvas(512, 512);
    if (!c) return null;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#0c1326';
    ctx.fillRect(0, 0, 512, 512);

    let seed = accentColor.charCodeAt(1) * 7919;
    const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

    for (let row = 0; row < 24; row++) {
      const y = row * 21 + 4;
      if (row % 6 === 0) {
        ctx.fillStyle = accentColor;
        ctx.fillRect(10, y + 3, 492, 6);
        continue;
      }
      for (let col = 0; col < 12; col++) {
        const x = col * 42 + 6;
        const lit = rand();
        if (lit > 0.36) {
          ctx.fillStyle = lit > 0.84 ? accentColor : lit > 0.60 ? '#dbeafe' : '#38bdf8';
          ctx.globalAlpha = 0.38 + rand() * 0.6;
          ctx.fillRect(x, y, 30, 12);
        } else {
          ctx.fillStyle = '#141e38';
          ctx.globalAlpha = 1;
          ctx.fillRect(x, y, 30, 12);
        }
      }
    }
    ctx.globalAlpha = 1;
    const tex = this._wrapTexture(c, { repeatX: 2, repeatY: 2, srgb: true });
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Rich tiled world ground textures (ocean caustic ripples, cyber-city light grid, magma crust, clouds).
   */
  getGroundEnvTexture(groundMode) {
    const key = `ground_${groundMode}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const S = 512;
    const c = this._makeCanvas(S, S);
    if (!c) return null;
    const ctx = c.getContext('2d');
    let seed = groundMode.charCodeAt(0) * 4211;
    const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

    if (groundMode === 'cybercity') {
      ctx.fillStyle = '#070a18';
      ctx.fillRect(0, 0, S, S);
      ctx.strokeStyle = 'rgba(34, 247, 255, 0.28)';
      ctx.lineWidth = 3;
      for (let i = 0; i < S; i += 64) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, S); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(S, i); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255, 46, 147, 0.26)';
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(128, 0); ctx.lineTo(128, S); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, 256); ctx.lineTo(S, 256); ctx.stroke();
      for (let i = 0; i < 180; i++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(56,189,248,0.7)' : rand() > 0.5 ? 'rgba(255,80,170,0.7)' : 'rgba(255,220,120,0.6)';
        ctx.fillRect(rand() * S, rand() * S, 4 + rand() * 5, 4 + rand() * 5);
      }
    } else if (groundMode === 'ocean') {
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 140; i++) {
        const x = rand() * S, y = rand() * S, w = 28 + rand() * 56;
        ctx.fillStyle = `rgba(186, 242, 255, ${0.14 + rand() * 0.24})`;
        ctx.beginPath(); ctx.ellipse(x, y, w, 4 + rand() * 5, 0, 0, Math.PI * 2); ctx.fill();
      }
    } else if (groundMode === 'lava') {
      ctx.fillStyle = '#2d0c09';
      ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 36; i++) {
        const x = rand() * S, y = rand() * S;
        const g = ctx.createRadialGradient(x, y, 4, x, y, 42 + rand() * 50);
        g.addColorStop(0, 'rgba(255, 220, 80, 0.95)');
        g.addColorStop(0.45, 'rgba(255, 80, 10, 0.72)');
        g.addColorStop(1, 'rgba(45, 12, 9, 0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x, y, 90, 0, Math.PI * 2); ctx.fill();
      }
    } else if (groundMode === 'glacier') {
      ctx.fillStyle = '#b8e3fa';
      ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 90; i++) {
        ctx.fillStyle = `rgba(255,255,255,${0.2 + rand() * 0.35})`;
        ctx.beginPath(); ctx.ellipse(rand() * S, rand() * S, 35 + rand() * 60, 14 + rand() * 25, rand() * Math.PI, 0, Math.PI * 2); ctx.fill();
      }
    } else if (groundMode === 'clouds') {
      ctx.fillStyle = '#312e81';
      ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 70; i++) {
        const x = rand() * S, y = rand() * S, r = 45 + rand() * 75;
        const g = ctx.createRadialGradient(x, y, 5, x, y, r);
        g.addColorStop(0, rand() > 0.5 ? 'rgba(244,180,255,0.52)' : 'rgba(130,220,255,0.48)');
        g.addColorStop(1, 'rgba(49,46,129,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      }
    } else if (groundMode === 'meadow' || groundMode === 'forest') {
      // Crisp, fine-grained sunlit stylized grass / forest floor (NO big polka-dot blotches!)
      ctx.fillStyle = groundMode === 'forest' ? '#2c6230' : '#4a9846';
      ctx.fillRect(0, 0, S, S);
      // Soft subtle diagonal sunlit grass bands
      const stripe = ctx.createLinearGradient(0, 0, S, S);
      stripe.addColorStop(0.0, 'rgba(255,255,255,0.05)');
      stripe.addColorStop(0.25, 'rgba(0,0,0,0.05)');
      stripe.addColorStop(0.5, 'rgba(255,255,255,0.05)');
      stripe.addColorStop(0.75, 'rgba(0,0,0,0.05)');
      stripe.addColorStop(1.0, 'rgba(255,255,255,0.05)');
      ctx.fillStyle = stripe;
      ctx.fillRect(0, 0, S, S);
      // 3800 crisp fine grass tuft strokes for natural painterly ground texture
      for (let i = 0; i < 3800; i++) {
        const x = rand() * S, y = rand() * S;
        ctx.fillStyle = rand() > 0.5
          ? (groundMode === 'forest' ? 'rgba(92,168,78,0.28)' : 'rgba(138,218,104,0.28)')
          : 'rgba(18,52,22,0.24)';
        ctx.fillRect(x, y, 2 + rand() * 4, 5 + rand() * 8);
      }
    } else if (groundMode === 'canyon') {
      ctx.fillStyle = '#a45732';
      ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 2400; i++) {
        const x = rand() * S, y = rand() * S;
        ctx.fillStyle = rand() > 0.5 ? 'rgba(222,138,84,0.24)' : 'rgba(84,36,18,0.26)';
        ctx.fillRect(x, y, 8 + rand() * 24, 2 + rand() * 4);
      }
    } else if (groundMode === 'spacegrid') {
      ctx.fillStyle = '#061c22';
      ctx.fillRect(0, 0, S, S);
      ctx.strokeStyle = 'rgba(34, 247, 212, 0.26)';
      ctx.lineWidth = 3;
      for (let i = 0; i < S; i += 64) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, S); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(S, i); ctx.stroke();
      }
      for (let i = 0; i < 120; i++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(45,212,191,0.55)' : 'rgba(250,204,21,0.5)';
        ctx.fillRect(rand() * S, rand() * S, 6, 6);
      }
    } else {
      ctx.fillStyle = '#3b5842';
      ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 120; i++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(95,138,98,0.3)' : 'rgba(40,66,46,0.35)';
        ctx.beginPath(); ctx.ellipse(rand() * S, rand() * S, 30 + rand() * 50, 18 + rand() * 35, rand() * Math.PI, 0, Math.PI * 2); ctx.fill();
      }
    }

    const tex = this._wrapTexture(c, { repeatX: 28, repeatY: 28, srgb: true });
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * High-visibility KartRider/MarioKart glowing directional corner chevron sign (>>> or <<<).
   */
  getChevronSignTexture(turnLeft = true, accentColor = '#ffbe0b') {
    const key = `chevron_${turnLeft ? 'L' : 'R'}_${accentColor}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const c = this._makeCanvas(512, 160);
    if (!c) return null;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 500, 148);

    ctx.fillStyle = accentColor;
    for (let i = 0; i < 4; i++) {
      const cx = 76 + i * 116;
      ctx.beginPath();
      if (turnLeft) {
        // Point LEFT (<)
        ctx.moveTo(cx + 38, 28);
        ctx.lineTo(cx - 26, 80);
        ctx.lineTo(cx + 38, 132);
        ctx.lineTo(cx + 68, 132);
        ctx.lineTo(cx + 4, 80);
        ctx.lineTo(cx + 68, 28);
      } else {
        // Point RIGHT (>)
        ctx.moveTo(cx - 38, 28);
        ctx.lineTo(cx + 26, 80);
        ctx.lineTo(cx - 38, 132);
        ctx.lineTo(cx - 68, 132);
        ctx.lineTo(cx - 4, 80);
        ctx.lineTo(cx - 68, 28);
      }
      ctx.closePath();
      ctx.fill();
    }
    const tex = this._wrapTexture(c, { repeatX: 1, repeatY: 1, srgb: true });
    this.cache.set(key, tex);
    return tex;
  }
}
