import * as THREE from 'three';

/**
 * High-craft WebGL2 Scene Manager + Custom Zero-Dependency HDR Selective Bloom,
 * Radial Nitro Motion Blur, Peripheral Speedlines, PMREM Skybox Reflections,
 * and 3D Interactive Garage Showcase Stage.
 */
export class SceneManager {
  constructor(canvas, textureFactory) {
    this.canvas = canvas;
    this.tf = textureFactory;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false, // only the scene target needs MSAA, not the final fullscreen quad
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem.compileEquirectangularShader();
    this.texLoader = new THREE.TextureLoader();

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.5, 2200);

    // Core lights
    this.hemiLight = new THREE.HemisphereLight('#c8ebff', '#3a4a63', 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff8eb', 2.2);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 260;
    const d = 58;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimFillLight = new THREE.DirectionalLight('#60d5ff', 0.75);
    this.rimFillLight.position.set(-45, 35, -50);
    this.scene.add(this.rimFillLight);

    // Sky dome mesh
    this.skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(1400, 36, 24),
      new THREE.MeshBasicMaterial({ side: THREE.BackSide, depthWrite: false, fog: false })
    );
    this.scene.add(this.skyDome);

    this.envCache = new Map();
    this.skyLoads = new Map();

    // Build custom WebGL2 HDR Bloom + Speedline PostFX pipeline
    this._initPostFX();
    this.boostFX = 0;
    this.boostColor = new THREE.Color('#00e5ff');
    this.fxClock = 0;

    // World content container
    this.worldRoot = new THREE.Group();
    this.scene.add(this.worldRoot);

    this._onResize = () => this.resize(window.innerWidth, window.innerHeight);
    window.addEventListener('resize', this._onResize);
  }

  _initPostFX() {
    const w = Math.max(2, Math.floor(window.innerWidth * Math.min(window.devicePixelRatio || 1, 2)));
    const h = Math.max(2, Math.floor(window.innerHeight * Math.min(window.devicePixelRatio || 1, 2)));
    const bloomW = Math.max(2, Math.floor(w / 3));
    const bloomH = Math.max(2, Math.floor(h / 3));

    // Keep highlight detail until the final display conversion. Float MSAA is
    // optional even on WebGL2 devices that can render to a float texture.
    const gl = this.renderer.getContext();
    this.hdr = !!gl.getExtension('EXT_color_buffer_float');
    const formats = gl.getInternalformatParameter(gl.RENDERBUFFER,
      this.hdr ? gl.RGBA16F : gl.RGBA8, gl.SAMPLES);
    this.smoothMode = false;
    this.maxSamples = Array.from(formats || []).find(n => n <= 4) || 0;
    this.rtScene = new THREE.WebGLRenderTarget(w, h, {
      type: this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: this.maxSamples,
    });
    const rtOpts = { depthBuffer: false };
    this.rtBloomA = new THREE.WebGLRenderTarget(bloomW, bloomH, rtOpts);
    this.rtBloomB = new THREE.WebGLRenderTarget(bloomW, bloomH, rtOpts);

    this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quadGeo = new THREE.PlaneGeometry(2, 2);

    const baseVert = `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `;

    // A smooth knee avoids isolated white pixels sparkling on a moving chassis.
    this.matBright = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uThreshold: { value: this.hdr ? 1.06 : 0.86 } },
      vertexShader: baseVert,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float uThreshold;
        varying vec2 vUv;
        void main() {
          vec3 col = texture2D(tDiffuse, vUv).rgb;
          float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
          float soft = smoothstep(uThreshold, ${this.hdr ? '1.70' : '1.0'}, lum);
          gl_FragColor = vec4(col * soft, 1.0);
        }
      `,
    });

    // Pass 2 & 3: Separable 9-tap Gaussian Blur
    this.matBlur = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uDirection: { value: new THREE.Vector2(1 / bloomW, 0) },
      },
      vertexShader: baseVert,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec2 uDirection;
        varying vec2 vUv;
        void main() {
          vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.227027;
          sum += texture2D(tDiffuse, vUv + uDirection * 1.384615).rgb * 0.316216;
          sum += texture2D(tDiffuse, vUv - uDirection * 1.384615).rgb * 0.316216;
          sum += texture2D(tDiffuse, vUv + uDirection * 3.230769).rgb * 0.070270;
          sum += texture2D(tDiffuse, vUv - uDirection * 3.230769).rgb * 0.070270;
          gl_FragColor = vec4(sum, 1.0);
        }
      `,
    });

    // Pass 4: Composite Scene + Bloom + Nitro Radial Blur + Peripheral Speedlines + ACES Filmic
    this.matComposite = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: null },
        tBloom: { value: null },
        uBloomStrength: { value: 0.055 },
        uBoost: { value: 0.0 },
        uBoostColor: { value: new THREE.Color('#00e5ff') },
        uTime: { value: 0.0 },
      },
      vertexShader: baseVert,
      fragmentShader: `
        uniform sampler2D tScene;
        uniform sampler2D tBloom;
        uniform float uBloomStrength;
        uniform float uBoost;
        uniform vec3 uBoostColor;
        uniform float uTime;
        varying vec2 vUv;

        void main() {
          vec2 center = vUv - 0.5;
          float dist = length(center);

          // Subtle nitro radial speed zoom blur
          vec3 col = texture2D(tScene, vUv).rgb;
          if (uBoost > 0.05) {
            float blurAmt = uBoost * 0.011 * smoothstep(0.18, 0.72, dist);
            vec3 acc = col * 0.52;
            acc += texture2D(tScene, vUv - center * blurAmt).rgb * 0.28;
            acc += texture2D(tScene, vUv - center * blurAmt * 2.1).rgb * 0.20;
            col = acc;
          }

          vec3 bloom = texture2D(tBloom, vUv).rgb;
          col += bloom * (uBloomStrength + uBoost * 0.16);

          // Crisp anime/KartRider peripheral speedlines on high nitro/CWW!
          if (uBoost > 0.25) {
            float ang = atan(center.y, center.x);
            float streak = sin(ang * 38.0 + uTime * 18.0) * sin(ang * 61.0 - uTime * 11.0);
            float lineMask = smoothstep(0.68, 0.96, streak) * smoothstep(0.38, 0.74, dist) * (uBoost - 0.25);
            col += mix(vec3(1.0), uBoostColor, 0.55) * lineMask * 0.55;
          }

          // Subtle cinematic vignette
          float vig = 1.0 - smoothstep(0.45, 0.95, dist) * (0.16 + uBoost * 0.10);
          col *= vig;

          // The scene target is linear. Map and encode exactly once, here.
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.postSceneBright = new THREE.Scene();
    this.postSceneBright.add(new THREE.Mesh(quadGeo, this.matBright));
    this.postSceneBlur = new THREE.Scene();
    this.postSceneBlur.add(new THREE.Mesh(quadGeo, this.matBlur));
    this.postSceneComposite = new THREE.Scene();
    this.postSceneComposite.add(new THREE.Mesh(quadGeo, this.matComposite));
  }

  setSmoothMode(enabled) {
    if (this.smoothMode === enabled) return;
    this.smoothMode = enabled;
    // Allocate the new attachments only when the user changes quality.
    this.rtScene.dispose();
    this.rtScene.samples = enabled ? 0 : this.maxSamples;
    this.resize(window.innerWidth, window.innerHeight);
  }

  resize(width, height) {
    const dpr = this.smoothMode ? Math.min(window.devicePixelRatio || 1, 1) * 0.75
      : Math.min(window.devicePixelRatio || 1, 2);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height);
    const pw = Math.max(2, Math.floor(width * dpr));
    const ph = Math.max(2, Math.floor(height * dpr));
    const hw = Math.max(2, Math.floor(pw / 3));
    const hh = Math.max(2, Math.floor(ph / 3));
    this.rtScene.setSize(pw, ph);
    this.rtBloomA.setSize(hw, hh);
    this.rtBloomB.setSize(hw, hh);
  }

  clearWorld() {
    // Geometries and materials belong to one world. TextureFactory and
    // environment maps are shared across worlds and have separate lifetimes.
    const geometries = new Set();
    const materials = new Set();
    this.worldRoot.traverse(obj => {
      if (obj.isInstancedMesh) obj.dispose();
      if (obj.geometry) geometries.add(obj.geometry);
      if (Array.isArray(obj.material)) obj.material.forEach(m => materials.add(m));
      else if (obj.material) materials.add(obj.material);
    });
    this.worldRoot.clear();
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    this.updateScenery = null;
  }

  /**
   * Builds a rich procedural equirectangular sky canvas as instant baseline / fallback
   * (especially luminous for celestial cosmic nebula & garage studio HDR lighting!).
   */
  _makeProceduralSkyTexture(theme) {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 512;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 512);

    if (theme === 'garage') {
      g.addColorStop(0.0, '#09142b');
      g.addColorStop(0.45, '#152b54');
      g.addColorStop(0.55, '#1f4478');
      g.addColorStop(1.0, '#070d1c');
    } else if (theme === 'celestial') {
      g.addColorStop(0.0, '#070826');
      g.addColorStop(0.34, '#241868');
      g.addColorStop(0.55, '#4b2d99');
      g.addColorStop(0.75, '#f472b6');
      g.addColorStop(1.0, '#312e81');
    } else if (theme === 'caldera') {
      g.addColorStop(0.0, '#1e0b1a');
      g.addColorStop(0.38, '#7c1d24');
      g.addColorStop(0.60, '#ea580c');
      g.addColorStop(1.0, '#2a0c0a');
    } else if (theme === 'glacier') {
      g.addColorStop(0.0, '#05152b');
      g.addColorStop(0.35, '#0d4e5c');
      g.addColorStop(0.56, '#34d399');
      g.addColorStop(0.72, '#1e3a5f');
      g.addColorStop(1.0, '#0d2238');
    } else if (theme === 'neotokyo') {
      g.addColorStop(0.0, '#07091e');
      g.addColorStop(0.45, '#1d1b4d');
      g.addColorStop(0.65, '#3b1d66');
      g.addColorStop(1.0, '#080c1c');
    } else if (theme === 'sakura') {
      g.addColorStop(0.0, '#4f4685');
      g.addColorStop(0.36, '#d977a4');
      g.addColorStop(0.62, '#ffd1b8');
      g.addColorStop(1.0, '#784862');
    } else {
      g.addColorStop(0.0, '#1d7be0');
      g.addColorStop(0.48, '#66c7ff');
      g.addColorStop(0.64, '#d8f3ff');
      g.addColorStop(1.0, '#0284c7');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 512);

    // Studio softbox highlights for garage or stars/clouds for tracks
    if (theme === 'garage') {
      ctx.fillStyle = 'rgba(220, 245, 255, 0.92)';
      ctx.fillRect(140, 85, 220, 48);
      ctx.fillRect(620, 75, 260, 54);
      ctx.fillStyle = 'rgba(0, 229, 255, 0.55)';
      ctx.fillRect(0, 245, 1024, 18);
    } else if (theme === 'celestial' || theme === 'glacier' || theme === 'neotokyo') {
      // Twinkling starfield + glowing aurora/nebula bands
      for (let i = 0; i < 420; i++) {
        const x = (Math.sin(i * 12.9898) * 43758.5453 % 1 + 1) % 1 * 1024;
        const y = (Math.sin(i * 78.233) * 19341.23 % 1 + 1) % 1 * 280;
        const r = 0.6 + (i % 3) * 0.7;
        ctx.fillStyle = `rgba(255,255,255,${0.4 + (i % 5) * 0.12})`;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      }
      if (theme === 'celestial') {
        const neb = ctx.createRadialGradient(512, 190, 20, 512, 190, 380);
        neb.addColorStop(0, 'rgba(94, 242, 255, 0.55)');
        neb.addColorStop(0.45, 'rgba(232, 121, 249, 0.35)');
        neb.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = neb;
        ctx.fillRect(0, 0, 1024, 420);
      }
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.mapping = THREE.EquirectangularReflectionMapping;
    return tex;
  }

  /**
   * Configures scene sky dome, PMREM environment reflection, fog & lighting for a track or garage.
   */
  applyEnvironment(envCfg) {
    const key = envCfg.id || 'garage';
    this.scene.fog = envCfg.fogDensity > 0
      ? new THREE.FogExp2(envCfg.fogColor, envCfg.fogDensity)
      : null;

    this.sunLight.color.set(envCfg.sunColor || '#fff7e6');
    this.sunLight.intensity = envCfg.sunIntensity ?? 2.2;
    this.hemiLight.color.set(envCfg.hemiSky || '#bce8ff');
    this.hemiLight.groundColor.set(envCfg.hemiGround || '#29354d');
    this.hemiLight.intensity = envCfg.ambientIntensity ?? 0.95;

    const garage = key === 'garage';
    const highway = key === 'highway';
    this.renderer.toneMappingExposure = garage ? 0.72 : highway ? 0.95 : 0.91;
    this.matComposite.uniforms.uBloomStrength.value = garage ? 0.047 : 0.055;
    this.scene.environmentIntensity = highway ? 0.70 : 1;
    this.rimFillLight.intensity = highway ? 0.45 : 0.75;
    // A PMREM also needs a floating-point color attachment. Keep a diffuse
    // fill on devices where only the 8-bit path is supported.
    if (!this.hdr) this.hemiLight.intensity += 0.65;
    this.currentEnvKey = key;

    const bind = (map, photo) => {
      map.colorSpace = THREE.SRGBColorSpace;
      if (photo) {
        map.wrapS = THREE.MirroredRepeatWrapping;
        map.wrapT = THREE.ClampToEdgeWrapping;
        // The coast artwork is a landscape with its horizon near the bottom.
        // Map that line to the equator and close the azimuth with four panels.
        if (highway) {
          map.repeat.set(4, 3.68);
          map.offset.set(0.32, 0.049 - 3.68 / 2);
        } else {
          map.repeat.set(2, 1);
        }
      }
      const prev = this.envCache.get(key);
      const target = this.hdr ? this.pmrem.fromEquirectangular(map) : null;
      this.envCache.set(key, { map, target, photo });
      if (prev) {
        prev.target?.dispose();
        prev.map.dispose();
      }
    };

    const activate = () => {
      const env = this.envCache.get(key);
      this.scene.environment = env.target?.texture ?? null;
      this.skyDome.material.map = env.map;
      this.skyDome.material.needsUpdate = true;
    };
    if (!this.envCache.has(key)) {
      bind(this._makeProceduralSkyTexture(envCfg.theme || key), false);
    }
    activate();
    if (envCfg.skyFile && !this.envCache.get(key).photo && !this.skyLoads.has(key)) {
      this.skyLoads.set(key, true);
      this.texLoader.load(envCfg.skyFile, map => {
        this.skyLoads.delete(key);
        bind(map, true);
        if (this.currentEnvKey === key) activate();
      }, undefined, () => this.skyLoads.delete(key));
    }
  }

  /**
   * Builds the high-craft 3D Interactive Garage Showcase Stage.
   */
  buildGarageStage() {
    this.clearWorld();
    this.applyEnvironment({
      id: 'garage',
      theme: 'garage',
      fogColor: '#0e1a33',
      fogDensity: 0.011,
      sunColor: '#ffffff',
      sunIntensity: 2.8,
      hemiSky: '#d8f0ff',
      hemiGround: '#2a3c5f',
      ambientIntensity: 1.55,
    });
    this.skyDome.position.set(0, 0, 0);
    this.camera.fov = 53;
    this.camera.updateProjectionMatrix();
    this.sunLight.position.set(8, 15, 14);
    this.sunLight.target.position.set(0, 0.6, 0);

    const stage = new THREE.Group();

    // Clean 3-point Motorsport Studio Directional Lights (bright clearcoat highlights WITHOUT floor glare balls!)
    const frontKey = new THREE.DirectionalLight('#fff8eb', 1.65);
    frontKey.position.set(6.5, 6.2, 8.5);
    const sideFill = new THREE.DirectionalLight('#bae6fd', 1.05);
    sideFill.position.set(-8.0, 5.2, 4.5);
    const rearRim = new THREE.DirectionalLight('#7dd3fc', 1.15);
    rearRim.position.set(0, 6.5, -8.5);
    stage.add(frontKey, sideFill, rearRim);

    // Clean Motorsport Showroom Floor (satin brushed dark graphite finish)
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(42, 64),
      new THREE.MeshPhysicalMaterial({
        color: '#111927',
        roughness: 0.44,
        metalness: 0.45,
        clearcoat: 0.16,
        clearcoatRoughness: 0.42,
      })
    );
    floor.rotation.x = -Math.PI * 0.5;
    floor.receiveShadow = true;
    stage.add(floor);

    // Sculpted rotating circular turntable podium
    const podiumGroup = new THREE.Group();
    const pedPts = [
      new THREE.Vector2(3.55, 0),
      new THREE.Vector2(3.40, 0.18),
      new THREE.Vector2(2.95, 0.24),
      new THREE.Vector2(0, 0.24),
    ];
    const ped = new THREE.Mesh(
      new THREE.LatheGeometry(pedPts, 64),
      new THREE.MeshPhysicalMaterial({
        color: '#1b273b',
        metalness: 0.48,
        roughness: 0.40,
        clearcoat: 0.20,
        clearcoatRoughness: 0.36,
      })
    );
    ped.receiveShadow = true;
    podiumGroup.add(ped);

    // Restrained crisp showroom floor rings (clean motorsport paddock vibe)
    const ringMatCyan = new THREE.MeshStandardMaterial({ color: '#38bdf8', emissive: '#0ea5e9', emissiveIntensity: 1.25 });
    const ringMatSteel = new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.85, roughness: 0.22 });
    const r1 = new THREE.Mesh(new THREE.TorusGeometry(3.04, 0.032, 12, 72), ringMatCyan);
    r1.rotation.x = Math.PI * 0.5;
    r1.position.y = 0.24;
    const r2 = new THREE.Mesh(new THREE.TorusGeometry(3.62, 0.04, 12, 72), ringMatSteel);
    r2.rotation.x = Math.PI * 0.5;
    r2.position.y = 0.04;
    const r3 = new THREE.Mesh(new THREE.TorusGeometry(6.8, 0.035, 10, 72), ringMatSteel);
    r3.rotation.x = Math.PI * 0.5;
    r3.position.y = 0.03;
    podiumGroup.add(r1, r2);
    stage.add(podiumGroup, r3);

    // Soft studio overhead softbox backdrop (high up, never cutting through the driver!)
    const lightRing = new THREE.Mesh(
      new THREE.TorusGeometry(7.2, 0.14, 12, 64),
      new THREE.MeshStandardMaterial({ color: '#e2f2ff', emissive: '#bae6fd', emissiveIntensity: 1.3 })
    );
    lightRing.rotation.x = Math.PI * 0.5;
    lightRing.position.y = 7.4;
    stage.add(lightRing);

    this.worldRoot.add(stage);
    return podiumGroup;
  }

  updateShadowFollow(targetPos) {
    // Snap shadow frustum to world texel grid to prevent shadow swimming/flickering on road & props!
    const snap = 2.0;
    const sx = Math.round(targetPos.x / snap) * snap;
    const sy = Math.round(targetPos.y / snap) * snap;
    const sz = Math.round(targetPos.z / snap) * snap;
    this.sunLight.position.set(sx + 48, sy + 72, sz + 36);
    this.sunLight.target.position.set(sx, sy, sz);
    this.sunLight.target.updateMatrixWorld();
    this.skyDome.position.copy(targetPos);
  }

  setBoostFX(intensity, colorHex = '#00e5ff') {
    this.boostFX = intensity;
    this.boostColor.set(colorHex);
  }

  render(dt = 0.016) {
    this.fxClock += dt;
    const hw = this.rtBloomA.width;
    const hh = this.rtBloomA.height;

    this.updateScenery?.(this.camera.position);
    // 1. Render main 3D scene into the linear scene target
    this.renderer.setRenderTarget(this.rtScene);
    this.renderer.render(this.scene, this.camera);

    // 2. Extract bright emissives into rtBloomA
    this.matBright.uniforms.tDiffuse.value = this.rtScene.texture;
    this.renderer.setRenderTarget(this.rtBloomA);
    this.renderer.render(this.postSceneBright, this.postCam);

    // 3. Separable Gaussian Blur (one H/V pair at one-third resolution)
    this.matBlur.uniforms.tDiffuse.value = this.rtBloomA.texture;
    this.matBlur.uniforms.uDirection.value.set(1.45 / hw, 0);
    this.renderer.setRenderTarget(this.rtBloomB);
    this.renderer.render(this.postSceneBlur, this.postCam);

    this.matBlur.uniforms.tDiffuse.value = this.rtBloomB.texture;
    this.matBlur.uniforms.uDirection.value.set(0, 1.45 / hh);
    this.renderer.setRenderTarget(this.rtBloomA);
    this.renderer.render(this.postSceneBlur, this.postCam);

    // 4. Composite final frame to screen with ACES + Bloom + Nitro Speedlines
    this.matComposite.uniforms.tScene.value = this.rtScene.texture;
    this.matComposite.uniforms.tBloom.value = this.rtBloomA.texture;
    this.matComposite.uniforms.uBoost.value = this.boostFX;
    this.matComposite.uniforms.uBoostColor.value.copy(this.boostColor);
    this.matComposite.uniforms.uTime.value = this.fxClock;

    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postSceneComposite, this.postCam);
  }
}
