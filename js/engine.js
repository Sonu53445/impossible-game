(function (global) {
  'use strict';

  const DIRS = {
    '+x': { x: 1, z: 0 },
    '-x': { x: -1, z: 0 },
    '+z': { x: 0, z: 1 },
    '-z': { x: 0, z: -1 }
  };

  const MAX_PARTICLES = 96;
  const MAX_RIPPLES = 18;
  const STEP_DURATION_SINGLE = 0.185;
  const STEP_DURATION_CHAINED = 0.155;
  const GRAVITY_FLIP_DURATION = 0.5;
  const BUFFER_WINDOW_SEC = 0.26;

  function keyOf(x, y, z) {
    return `${x},${y},${z}`;
  }

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function easeOutBack(t) {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

  function seededRandom(seed) {
    let s = (seed * 9301 + 49297) % 233280;
    return function () {
      s = (s * 9301 + 49297) % 233280;
      return s / 233280;
    };
  }

  function makePt() {
    return { sx: 0, sy: 0, rx: 0, ry: 0, rz: 0, depth: 0 };
  }

  class ImpossibleEngine {
    constructor(canvas, audio, callbacks) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.audio = audio;
      this.callbacks = callbacks || {};

      this.level = null;
      this.blocks = [];
      this.blockMap = new Map();

      this.rot = 0; // 0..3
      this.rotAngle = 0; // radians
      this.targetRotAngle = 0;
      this.rotVelocity = 0;

      this.gravity = 1; // 1 normal, -1 inverted
      this.gravAnim = 1;
      this.gravTransition = null;

      this.player = {
        x: 0,
        y: 0,
        z: 0,
        renderX: 0,
        renderY: 0,
        renderZ: 0,
        fromX: 0,
        fromY: 0,
        fromZ: 0,
        toX: 0,
        toY: 0,
        toZ: 0,
        moveT: 1,
        stepDuration: STEP_DURATION_SINGLE,
        moving: false,
        chainedIn: false,
        chainedOut: false,
        facing: 1,
        facingAnim: 1,
        leanX: 0,
        walkPhase: 0,
        bobPhase: 0,
        landingBounce: 0,
        landingVelocity: 0,
        anticipation: 0
      };

      this.moveQueue = [];
      this.heldDirection = null;
      this.bufferedInput = null;
      this.destinationTile = null;

      this.perspectiveEdges = [];
      this.perspectiveEdgeAnims = new Map();
      this.prevPerspectiveCount = 0;

      this.steps = 0;
      this.rotations = 0;
      this.completed = false;
      this.paused = false;
      this.time = 0;
      this.completeAnim = 0;

      this.camShiftX = 0;
      this.camShiftY = 0;
      this.camZoom = 1;
      this.userZoom = 1;
      this.userZoomTarget = 1;
      this.minZoom = 0.65;
      this.maxZoom = 2.0;
      this.pointerNX = 0;
      this.pointerNY = 0;
      this.smoothPointerX = 0;
      this.smoothPointerY = 0;
      this.menuMode = true;
      this.quality = 'high';
      this.reducedMotion = false;

      this.particles = [];
      this.ripples = [];
      this.playerTrail = [];
      this.stars = [];
      this.fireflies = [];
      this.ambientMotes = Array.from({ length: 24 }, () => ({
        x: Math.random(),
        y: Math.random(),
        r: 0.7 + Math.random() * 1.5,
        speed: 0.006 + Math.random() * 0.014,
        drift: (Math.random() - 0.5) * 0.006,
        alpha: 0.09 + Math.random() * 0.2,
        phase: Math.random() * Math.PI * 2,
        layer: Math.random() < 0.5 ? 0.5 : 1.0
      }));

      // Procedural environment layers per level
      this.envStructures = [];
      this.envRelics = [];
      this.envClouds = [];

      // Pre-allocated scratch points to avoid GC churn in render loop
      this._topPts = [makePt(), makePt(), makePt(), makePt()];
      this._botPts = [makePt(), makePt(), makePt(), makePt()];
      this._scratchPtA = makePt();
      this._scratchPtB = makePt();
      this._drawList = [];

      // Cached gradients & procedural textures/sprites
      this._bgCache = {
        key: '',
        bgGrad: null,
        haloGrad: null,
        horizonGrad: null,
        fogGrad: null
      };
      this.stonePattern = null;
      this.shadowSprite = null;
      this.warmGlowSprite = null;
      this.cyanGlowSprite = null;
      this.cloudSprite = null;
      this.initMaterialAssets();

      this.metrics = {
        width: 800,
        height: 600,
        dpr: 1,
        baseTileH: 18,
        tileW: 36,
        tileH: 18,
        tileZ: 36,
        originX: 400,
        originY: 300,
        centerX: 0,
        centerY: 0,
        centerZ: 0,
        minDepth: -4,
        maxDepth: 4
      };

      this.touchReserveBottom = 0;
    }

    setTouchReserve(px) {
      this.touchReserveBottom = px;
      this.computeLayout();
    }

    setQuality(quality) {
      this.quality = quality === 'low' ? 'low' : 'high';
      if (this.quality === 'low') {
        this.particles = [];
        this.playerTrail = [];
      }
    }

    setReducedMotion(flag) {
      this.reducedMotion = Boolean(flag);
      if (this.reducedMotion) {
        this.pointerNX = 0;
        this.pointerNY = 0;
        this.smoothPointerX = 0;
        this.smoothPointerY = 0;
        this.particles = [];
        this.playerTrail = [];
      }
    }

    setMenuMode(active) {
      this.menuMode = Boolean(active);
    }

    setPointerParallax(nx, ny) {
      if (this.reducedMotion) return;
      this.pointerNX = clamp(nx, -1, 1);
      this.pointerNY = clamp(ny, -1, 1);
    }

    setZoom(z) {
      const next = clamp(z, this.minZoom, this.maxZoom);
      if (Math.abs(next - this.userZoomTarget) < 0.001) return this.userZoomTarget;
      this.userZoomTarget = next;
      if (this.reducedMotion) {
        this.userZoom = next;
      }
      this.notifyContext();
      return this.userZoomTarget;
    }

    adjustZoom(delta) {
      return this.setZoom(this.userZoomTarget + delta);
    }

    resetZoom() {
      return this.setZoom(1);
    }

    getZoom() {
      return this.userZoomTarget;
    }

    exportCheckpoint() {
      if (!this.level || !this.player || this.completed) return null;
      return {
        levelId: this.level.id,
        rot: this.rot,
        gravity: this.gravity,
        player: {
          x: this.player.x,
          y: this.player.y,
          z: this.player.z,
          facing: this.player.facing
        },
        steps: this.steps,
        rotations: this.rotations,
        zoom: this.userZoomTarget,
        blockStates: this.blocks.map((b) => ({
          active: Boolean(b.active),
          feature: b.feature
            ? {
                activated: Boolean(b.feature.activated),
                open: Boolean(b.feature.open),
                locked: Boolean(b.feature.locked),
                mirageUsed: Boolean(b.feature.mirageUsed)
              }
            : null
        }))
      };
    }

    restoreCheckpoint(cp) {
      if (!this.level || !cp || cp.levelId !== this.level.id) return false;

      if (Array.isArray(cp.blockStates) && cp.blockStates.length === this.blocks.length) {
        for (let i = 0; i < this.blocks.length; i++) {
          const st = cp.blockStates[i];
          const b = this.blocks[i];
          b.active = Boolean(st.active);
          b.bridgeAnim = b.active ? 1 : 0;
          if (b.feature && st.feature) {
            b.feature.activated = Boolean(st.feature.activated);
            b.feature.open = Boolean(st.feature.open);
            b.feature.locked = Boolean(st.feature.locked);
            b.feature.mirageUsed = Boolean(st.feature.mirageUsed);
            b.feature.anim = b.feature.open || b.feature.activated ? 1 : 0;
          }
        }
      }

      this.rebuildMap();

      const rot = ((Number(cp.rot) || 0) % 4 + 4) % 4;
      this.rot = rot;
      this.rotAngle = (rot * Math.PI) / 2;
      this.targetRotAngle = this.rotAngle;
      this.rotVelocity = 0;

      const grav = cp.gravity === -1 ? -1 : 1;
      this.gravity = grav;
      this.gravAnim = grav;
      this.gravTransition = null;
      if (this.audio) this.audio.setGravityMood(this.gravity);

      if (cp.player) {
        const tile = this.getBlock(cp.player.x, cp.player.y, cp.player.z);
        if (tile && this.isWalkableBlock(tile)) {
          this.player.x = tile.x;
          this.player.y = tile.y;
          this.player.z = tile.z;
          this.player.renderX = tile.x;
          this.player.renderY = tile.y;
          this.player.renderZ = tile.z;
          this.player.fromX = tile.x;
          this.player.fromY = tile.y;
          this.player.fromZ = tile.z;
          this.player.toX = tile.x;
          this.player.toY = tile.y;
          this.player.toZ = tile.z;
          this.player.moveT = 1;
          this.player.moving = false;
          this.player.facing = cp.player.facing === -1 ? -1 : 1;
          this.player.facingAnim = this.player.facing;
        }
      }

      this.moveQueue = [];
      this.heldDirection = null;
      this.bufferedInput = null;
      this.destinationTile = null;
      this.steps = Math.max(0, Number(cp.steps) || 0);
      this.rotations = Math.max(0, Number(cp.rotations) || 0);

      if (typeof cp.zoom === 'number') {
        const clampedZoom = clamp(cp.zoom, this.minZoom, this.maxZoom);
        this.userZoomTarget = clampedZoom;
        this.userZoom = clampedZoom;
      }

      this.recomputeBlockAO();
      this.computeLayout();
      this.refreshPerspectiveEdges(true);
      this.notifyContext();
      return true;
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      this.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      this.metrics.width = rect.width;
      this.metrics.height = rect.height;
      this.metrics.dpr = dpr;
      this._bgCache.key = '';
      this.computeLayout();
    }

    loadLevel(levelDef) {
      this.level = levelDef;
      this.blocks = levelDef.blocks.map((b, i) => {
        const clone = JSON.parse(JSON.stringify(b));
        clone._id = i;
        clone.bridgeAnim = clone.active ? 1 : 0;
        clone.pulseGlow = 0;
        if (clone.feature) {
          clone.feature.anim = clone.feature.open || clone.feature.activated ? 1 : 0;
          clone.feature.mirageUsed = false;
          clone.feature.shake = 0;
        }
        return clone;
      });

      this.rebuildMap();

      this.rot = levelDef.startRot || 0;
      this.rotAngle = (this.rot * Math.PI) / 2;
      this.targetRotAngle = this.rotAngle;
      this.rotVelocity = 0;

      this.gravity = levelDef.startGravity || 1;
      this.gravAnim = this.gravity;
      this.gravTransition = null;
      if (this.audio) this.audio.setGravityMood(this.gravity);

      const s = levelDef.start;
      this.player = {
        x: s.x,
        y: s.y,
        z: s.z,
        renderX: s.x,
        renderY: s.y,
        renderZ: s.z,
        fromX: s.x,
        fromY: s.y,
        fromZ: s.z,
        toX: s.x,
        toY: s.y,
        toZ: s.z,
        moveT: 1,
        stepDuration: STEP_DURATION_SINGLE,
        moving: false,
        chainedIn: false,
        chainedOut: false,
        facing: 1,
        facingAnim: 1,
        leanX: 0,
        walkPhase: 0,
        bobPhase: 0,
        landingBounce: 0,
        landingVelocity: 0,
        anticipation: 0
      };

      this.moveQueue = [];
      this.heldDirection = null;
      this.bufferedInput = null;
      this.destinationTile = null;
      this.steps = 0;
      this.rotations = 0;
      this.completed = false;
      this.completeAnim = 0;
      this.particles = [];
      this.ripples = [];
      this.perspectiveEdgeAnims.clear();
      this.prevPerspectiveCount = 0;
      this.camShiftX = 0;
      this.camShiftY = 0;
      this.camZoom = 1;
      this.userZoom = 1;
      this.userZoomTarget = 1;
      this.minZoom = 0.65;
      this.maxZoom = 2.0;
      this._bgCache.key = '';

      // Compute level bounding center
      let minX = Infinity, maxX = -Infinity;
      let minY = Infinity, maxY = -Infinity;
      let minZ = Infinity, maxZ = -Infinity;
      for (const b of this.blocks) {
        if (b.x < minX) minX = b.x;
        if (b.x > maxX) maxX = b.x;
        if (b.y < minY) minY = b.y;
        if (b.y > maxY) maxY = b.y;
        if (b.z < minZ) minZ = b.z;
        if (b.z > maxZ) maxZ = b.z;
      }
      this.metrics.centerX = (minX + maxX) / 2;
      this.metrics.centerY = (minY + maxY) / 2;
      this.metrics.centerZ = (minZ + maxZ) / 2;

      this.buildEnvironmentBackdrop(levelDef.id || 1);
      this.recomputeBlockAO();
      this.computeLayout();
      this.refreshPerspectiveEdges(true);
      this.notifyContext();
    }

    initMaterialAssets() {
      if (typeof document === 'undefined' || typeof document.createElement !== 'function') return;

      // 1. Subtle silky paper / limestone grain pattern (128x128)
      const texCanvas = document.createElement('canvas');
      texCanvas.width = 128;
      texCanvas.height = 128;
      const tctx = texCanvas.getContext('2d');
      if (tctx) {
        const rand = seededRandom(7331);
        for (let i = 0; i < 420; i++) {
          const x = rand() * 128;
          const y = rand() * 128;
          const w = 1.2 + rand() * 3.0;
          const light = rand() > 0.5;
          tctx.fillStyle = light
            ? `rgba(255, 252, 245, ${(0.015 + rand() * 0.022).toFixed(3)})`
            : `rgba(14, 12, 28, ${(0.018 + rand() * 0.026).toFixed(3)})`;
          tctx.fillRect(x, y, w, 1);
        }
        tctx.lineWidth = 0.7;
        for (let v = 0; v < 8; v++) {
          const y0 = rand() * 128;
          tctx.strokeStyle = v % 2 === 0 ? 'rgba(255,250,240,0.022)' : 'rgba(12,10,24,0.025)';
          tctx.beginPath();
          tctx.moveTo(0, y0);
          tctx.bezierCurveTo(42, y0 + (rand() - 0.5) * 16, 86, y0 + (rand() - 0.5) * 16, 128, y0 + (rand() - 0.5) * 10);
          tctx.stroke();
        }
        this.stonePattern = this.ctx.createPattern(texCanvas, 'repeat');
      }

      // 2. Soft feathered radial shadow sprite (64x64)
      const shCanvas = document.createElement('canvas');
      shCanvas.width = 64;
      shCanvas.height = 64;
      const sctx = shCanvas.getContext('2d');
      if (sctx) {
        const sg = sctx.createRadialGradient(32, 32, 2, 32, 32, 30);
        sg.addColorStop(0, 'rgba(6, 8, 16, 0.42)');
        sg.addColorStop(0.5, 'rgba(6, 8, 16, 0.18)');
        sg.addColorStop(1, 'rgba(6, 8, 16, 0)');
        sctx.fillStyle = sg;
        sctx.fillRect(0, 0, 64, 64);
        this.shadowSprite = shCanvas;
      }

      // 3. Soft feathered cloud/fog puff sprite (256x96) - zero hard ellipse edges
      const clCanvas = document.createElement('canvas');
      clCanvas.width = 256;
      clCanvas.height = 96;
      const cctx = clCanvas.getContext('2d');
      if (cctx) {
        const puffs = [
          { x: 128, y: 50, r: 72, a: 0.24 },
          { x: 82, y: 54, r: 54, a: 0.18 },
          { x: 174, y: 54, r: 54, a: 0.18 },
          { x: 108, y: 42, r: 44, a: 0.16 },
          { x: 152, y: 44, r: 42, a: 0.15 }
        ];
        for (const pf of puffs) {
          const cg = cctx.createRadialGradient(pf.x, pf.y, 2, pf.x, pf.y, pf.r);
          cg.addColorStop(0, `rgba(255, 244, 250, ${pf.a})`);
          cg.addColorStop(0.55, `rgba(244, 224, 240, ${(pf.a * 0.4).toFixed(3)})`);
          cg.addColorStop(1, 'rgba(244, 224, 240, 0)');
          cctx.fillStyle = cg;
          cctx.beginPath();
          cctx.arc(pf.x, pf.y, pf.r, 0, Math.PI * 2);
          cctx.fill();
        }
        this.cloudSprite = clCanvas;
      }

      // 4. Soft warm & cyan radial bloom sprites (96x96)
      const makeGlow = (r, g, b) => {
        const gc = document.createElement('canvas');
        gc.width = 96;
        gc.height = 96;
        const gctx = gc.getContext('2d');
        if (!gctx) return null;
        const grad = gctx.createRadialGradient(48, 48, 2, 48, 48, 46);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.58)`);
        grad.addColorStop(0.42, `rgba(${r}, ${g}, ${b}, 0.2)`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        gctx.fillStyle = grad;
        gctx.fillRect(0, 0, 96, 96);
        return gc;
      };
      this.warmGlowSprite = makeGlow(248, 198, 130);
      this.cyanGlowSprite = makeGlow(123, 224, 232);
    }

    recomputeBlockAO() {
      for (let i = 0; i < this.blocks.length; i++) {
        const b = this.blocks[i];
        // Neighbors one unit higher (+y) cast crease ambient occlusion onto top surface edges
        const nx = this.getBlock(b.x - 1, b.y + 1, b.z);
        const px = this.getBlock(b.x + 1, b.y + 1, b.z);
        const nz = this.getBlock(b.x, b.y + 1, b.z - 1);
        const pz = this.getBlock(b.x, b.y + 1, b.z + 1);
        b.aoTop = {
          nx: Boolean(nx && nx.active),
          px: Boolean(px && px.active),
          nz: Boolean(nz && nz.active),
          pz: Boolean(pz && pz.active)
        };

        // Overhang check for soft cast shadow from floating architecture above
        const a1 = this.getBlock(b.x, b.y + 1, b.z);
        const a2 = !a1 && this.getBlock(b.x, b.y + 2, b.z);
        const a3 = !a1 && !a2 && this.getBlock(b.x, b.y + 3, b.z);
        const a4 = !a1 && !a2 && !a3 && this.getBlock(b.x, b.y + 4, b.z);
        b.overhang = Boolean((a2 && a2.active) || (a3 && a3.active) || (a4 && a4.active));
      }
    }

    buildEnvironmentBackdrop(seedId) {
      const rand = seededRandom(seedId * 37 + 11);

      // Far architectural silhouettes (towers, floating arches, obelisks)
      this.envStructures = [];
      const count = 9;
      for (let i = 0; i < count; i++) {
        const side = i % 2 === 0 ? rand() * 0.34 : 0.66 + rand() * 0.34;
        const kindRand = rand();
        const kind = kindRand < 0.45 ? 'monolith' : kindRand < 0.78 ? 'arch' : 'stepped';
        this.envStructures.push({
          xFrac: side,
          yFrac: 0.24 + rand() * 0.54,
          w: 22 + rand() * 44,
          h: 85 + rand() * 165,
          depthLayer: i < 5 ? 0 : 1,
          alpha: i < 5 ? 0.14 + rand() * 0.08 : 0.2 + rand() * 0.1,
          bobPhase: rand() * Math.PI * 2,
          bobAmp: 2 + rand() * 5,
          kind
        });
      }

      // Floating geometric polyhedral relics
      this.envRelics = [];
      for (let i = 0; i < 8; i++) {
        this.envRelics.push({
          xFrac: 0.08 + rand() * 0.84,
          yFrac: 0.14 + rand() * 0.68,
          size: 8 + rand() * 14,
          speed: 0.25 + rand() * 0.4,
          rotSpeed: (rand() - 0.5) * 0.35,
          phase: rand() * Math.PI * 2,
          alpha: 0.12 + rand() * 0.16,
          layer: rand() < 0.5 ? 0.08 : 0.15
        });
      }

      // Twinkling stars in upper dusk sky
      this.stars = [];
      for (let i = 0; i < 46; i++) {
        this.stars.push({
          xFrac: rand(),
          yFrac: rand() * 0.62,
          r: 0.55 + rand() * 1.1,
          phase: rand() * Math.PI * 2,
          speed: 0.9 + rand() * 1.8,
          alpha: 0.25 + rand() * 0.55
        });
      }

      // 3 layered soft cloud/fog bands drifting at distinct speeds
      this.envClouds = [];
      const cloudLayers = [
        { count: 4, yMin: 0.22, ySpan: 0.22, wMin: 300, speedBase: 0.0025, alpha: 0.24, parallax: 0.05 },
        { count: 4, yMin: 0.44, ySpan: 0.24, wMin: 360, speedBase: 0.005, alpha: 0.3, parallax: 0.1 },
        { count: 3, yMin: 0.64, ySpan: 0.22, wMin: 420, speedBase: 0.0085, alpha: 0.34, parallax: 0.16 }
      ];
      for (const layer of cloudLayers) {
        for (let i = 0; i < layer.count; i++) {
          this.envClouds.push({
            xFrac: (i / layer.count) + rand() * 0.18,
            yFrac: layer.yMin + rand() * layer.ySpan,
            w: layer.wMin + rand() * 180,
            h: 84 + rand() * 54,
            speed: layer.speedBase * (0.85 + rand() * 0.35),
            alpha: layer.alpha,
            parallax: layer.parallax,
            phase: rand() * Math.PI * 2
          });
        }
      }

      // Warm drifting fireflies around the monument
      this.fireflies = [];
      for (let i = 0; i < 16; i++) {
        this.fireflies.push({
          xFrac: 0.15 + rand() * 0.7,
          yFrac: 0.22 + rand() * 0.58,
          vx: (rand() - 0.5) * 0.012,
          vy: (rand() - 0.5) * 0.01,
          phase: rand() * Math.PI * 2,
          r: 1.3 + rand() * 1.4
        });
      }
    }

    rebuildMap() {
      this.blockMap.clear();
      for (const b of this.blocks) {
        this.blockMap.set(keyOf(b.x, b.y, b.z), b);
      }
    }

    getBlock(x, y, z) {
      return this.blockMap.get(keyOf(x, y, z)) || null;
    }

    computeLayout() {
      if (!this.level) return;
      const { width, height } = this.metrics;
      const topPad = 76;
      const bottomPad = Math.max(46, this.touchReserveBottom);
      const availW = Math.max(240, width - 48);
      const availH = Math.max(220, height - topPad - bottomPad);

      let maxSpanU = 4;
      let maxSpanV = 4;
      for (let r = 0; r < 4; r++) {
        let minU = Infinity, maxU = -Infinity;
        let minV = Infinity, maxV = -Infinity;
        for (const b of this.blocks) {
          const p = this.rotatePoint(b.x, b.y, b.z, r);
          const u = p.rx - p.rz;
          const v = p.rx + p.rz - 2 * p.ry;
          const vInv = p.rx + p.rz + 2 * p.ry;
          minU = Math.min(minU, u - 1.25);
          maxU = Math.max(maxU, u + 1.25);
          minV = Math.min(minV, v - 2.7, vInv - 2.7);
          maxV = Math.max(maxV, v + 3.1, vInv + 3.1);
        }
        maxSpanU = Math.max(maxSpanU, maxU - minU);
        maxSpanV = Math.max(maxSpanV, maxV - minV);
      }

      const tileWByW = availW / (maxSpanU + 1.2);
      const tileHByH = availH / (maxSpanV + 1.2);
      const tileH = clamp(Math.min(tileWByW / 2, tileHByH), 11, 26);

      this.metrics.baseTileH = tileH;
      this.metrics.tileH = tileH * this.camZoom;
      this.metrics.tileW = this.metrics.tileH * 2;
      this.metrics.tileZ = this.metrics.tileH * 2;
      this.metrics.originX = width / 2 + this.camShiftX;
      this.metrics.originY = topPad + availH * 0.52 + this.camShiftY;
    }

    rotatePoint(x, y, z, rotOverride = null) {
      const dx = x - this.metrics.centerX;
      const dy = y - this.metrics.centerY;
      const dz = z - this.metrics.centerZ;
      const angle = rotOverride !== null ? (rotOverride * Math.PI) / 2 : this.rotAngle;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      return {
        rx: dx * c - dz * s,
        ry: dy,
        rz: dx * s + dz * c
      };
    }

    projectInto(x, y, z, out) {
      const dx = x - this.metrics.centerX;
      const dy = y - this.metrics.centerY;
      const dz = z - this.metrics.centerZ;
      const c = Math.cos(this.rotAngle);
      const s = Math.sin(this.rotAngle);
      const rx = dx * c - dz * s;
      const ry = dy;
      const rz = dx * s + dz * c;
      const { tileW, tileH, tileZ, originX, originY } = this.metrics;
      out.sx = originX + (rx - rz) * tileW;
      out.sy = originY + (rx + rz) * tileH - this.gravAnim * ry * tileZ;
      out.rx = rx;
      out.ry = ry;
      out.rz = rz;
      out.depth = rx + rz + this.gravAnim * ry;
      return out;
    }

    project(x, y, z) {
      return this.projectInto(x, y, z, makePt());
    }

    isRotationSettled() {
      return Math.abs(this.targetRotAngle - this.rotAngle) < 0.013;
    }

    isRotationBlockingMove() {
      return !this.isRotationSettled();
    }

    isGravitySettled() {
      return !this.gravTransition && Math.abs(this.gravity - this.gravAnim) < 0.02;
    }

    isWalkableBlock(b, grav = this.gravity) {
      if (!b || !b.active || b.decorative) return false;
      if (b.kind === 'stair' && grav !== 1) return false;

      const blocker = this.getBlock(b.x, b.y + grav, b.z);
      if (blocker && blocker.active) {
        return false;
      }

      if (b.feature && b.feature.type === 'door' && b.feature.face === grav && !b.feature.open) {
        return false;
      }

      return true;
    }

    getScreenGridCoords(b, rot = this.rot, grav = this.gravity) {
      const dx = b.x;
      const dz = b.z;
      let rx, rz;
      const r = ((rot % 4) + 4) % 4;
      if (r === 0) {
        rx = dx;
        rz = dz;
      } else if (r === 1) {
        rx = -dz;
        rz = dx;
      } else if (r === 2) {
        rx = -dx;
        rz = -dz;
      } else {
        rx = dz;
        rz = -dx;
      }
      const ry = b.y;
      return {
        u: rx - rz,
        v: rx + rz - 2 * (grav * ry),
        depth: rx + rz + grav * ry,
        rx,
        ry,
        rz
      };
    }

    isFaceOccluded(target, rot = this.rot, grav = this.gravity) {
      const tg = this.getScreenGridCoords(target, rot, grav);
      for (const other of this.blocks) {
        if (other === target || !other.active) continue;
        const og = this.getScreenGridCoords(other, rot, grav);
        if (og.depth <= tg.depth) continue;
        if (og.u === tg.u && (og.v === tg.v || og.v === tg.v - 2)) {
          return true;
        }
      }
      return false;
    }

    edgeKey(a, b) {
      return a._id < b._id ? `${a._id}-${b._id}` : `${b._id}-${a._id}`;
    }

    refreshPerspectiveEdges(silent = false) {
      this.perspectiveEdges = [];
      for (const entry of this.perspectiveEdgeAnims.values()) {
        entry.active = false;
      }

      if (!this.level || !this.isRotationSettled() || !this.isGravitySettled()) return;

      const walkables = this.blocks.filter((b) => this.isWalkableBlock(b));
      const info = new Map();
      for (const b of walkables) {
        info.set(b._id, {
          g: this.getScreenGridCoords(b),
          occluded: this.isFaceOccluded(b)
        });
      }

      for (let i = 0; i < walkables.length; i++) {
        const a = walkables[i];
        const ia = info.get(a._id);
        if (ia.occluded) continue;

        for (let j = i + 1; j < walkables.length; j++) {
          const b = walkables[j];
          const ib = info.get(b._id);
          if (ib.occluded) continue;

          if (this.arePhysicalNeighbors(a, b)) continue;

          const du = Math.abs(ia.g.u - ib.g.u);
          const dv = Math.abs(ia.g.v - ib.g.v);
          if (du !== 1 || dv !== 1) continue;

          if (a.kind === 'stair' || b.kind === 'stair') continue;

          const upper = ia.g.v < ib.g.v ? { b: a, g: ia.g } : { b: b, g: ib.g };
          const lower = ia.g.v < ib.g.v ? { b: b, g: ib.g } : { b: a, g: ia.g };

          if (upper.g.depth < lower.g.depth) {
            this.perspectiveEdges.push([a, b]);
            const ek = this.edgeKey(a, b);
            const existing = this.perspectiveEdgeAnims.get(ek);
            if (existing) {
              existing.active = true;
            } else {
              this.perspectiveEdgeAnims.set(ek, { a, b, anim: silent ? 1 : 0.05, active: true });
            }
          }
        }
      }

      if (!silent && this.perspectiveEdges.length > this.prevPerspectiveCount) {
        if (this.audio) this.audio.playIllusionAlign();
        for (const [a, b] of this.perspectiveEdges) {
          const pa = this.project(a.x, a.y + this.gravity * 0.5, a.z);
          const pb = this.project(b.x, b.y + this.gravity * 0.5, b.z);
          this.spawnSparkles((pa.sx + pb.sx) / 2, (pa.sy + pb.sy) / 2, this.level.palette.accent, 10);
          this.spawnRipple((pa.sx + pb.sx) / 2, (pa.sy + pb.sy) / 2, 30, this.level.palette.accent, 0.55);
        }
      }
      this.prevPerspectiveCount = this.perspectiveEdges.length;
    }

    arePhysicalNeighbors(a, b) {
      if (a.kind === 'block' && b.kind === 'block') {
        return a.y === b.y && Math.abs(a.x - b.x) + Math.abs(a.z - b.z) === 1;
      }
      const checkStairTo = (st, other) => {
        const d = DIRS[st.dir];
        if (other.x === st.x + d.x && other.z === st.z + d.z) {
          if (other.kind === 'block' && other.y === st.y) return true;
          if (other.kind === 'stair' && other.dir === st.dir && other.y === st.y + 1) return true;
        }
        if (other.x === st.x - d.x && other.z === st.z - d.z) {
          if (other.kind === 'block' && other.y === st.y - 1) return true;
          if (other.kind === 'stair' && other.dir === st.dir && other.y === st.y - 1) return true;
        }
        return false;
      };
      if (a.kind === 'stair' && checkStairTo(a, b)) return true;
      if (b.kind === 'stair' && checkStairTo(b, a)) return true;
      return false;
    }

    getNeighbors(tile) {
      const results = [];
      for (const b of this.blocks) {
        if (b === tile || !this.isWalkableBlock(b)) continue;
        if (this.arePhysicalNeighbors(tile, b)) {
          results.push({ tile: b, perspective: false });
        }
      }
      for (const [a, b] of this.perspectiveEdges) {
        if (a === tile) results.push({ tile: b, perspective: true });
        else if (b === tile) results.push({ tile: a, perspective: true });
      }
      return results;
    }

    setHeldDirection(dirKey) {
      this.heldDirection = dirKey;
      if (dirKey && !this.player.moving && !this.completed && !this.paused) {
        this.moveScreenDirection(dirKey);
      }
    }

    clearHeldDirection(dirKey) {
      if (!dirKey || this.heldDirection === dirKey) {
        this.heldDirection = null;
      }
    }

    bufferInput(action) {
      this.bufferedInput = Object.assign({}, action, {
        expiresAt: this.time + BUFFER_WINDOW_SEC
      });
    }

    rotate(delta) {
      if (this.completed || this.paused) return;
      if (!this.isGravitySettled()) return;

      if (this.player.moving) {
        this.moveQueue = [];
        this.destinationTile = null;
        this.bufferInput({ type: 'rotate', delta });
        return;
      }

      this.moveQueue = [];
      this.destinationTile = null;
      this.rot = (((this.rot + delta) % 4) + 4) % 4;
      this.targetRotAngle += (delta * Math.PI) / 2;
      this.rotations++;
      this.refreshPerspectiveEdges(true);
      if (this.audio) this.audio.playRotate(delta);
      this.notifyContext();
    }

    findNeighborInScreenDir(cur, dirKey) {
      const targetDelta = {
        ne: { du: 1, dv: -1 },
        sw: { du: -1, dv: 1 },
        nw: { du: -1, dv: -1 },
        se: { du: 1, dv: 1 }
      }[dirKey];
      if (!targetDelta) return null;

      const curG = this.getScreenGridCoords(cur);
      const neighbors = this.getNeighbors(cur);

      for (const n of neighbors) {
        const ng = this.getScreenGridCoords(n.tile);
        const du = Math.sign(ng.u - curG.u);
        const dv = Math.sign(ng.v - curG.v);
        if (du === targetDelta.du && dv === targetDelta.dv) {
          return n.tile;
        }
      }
      return null;
    }

    moveScreenDirection(dirKey) {
      if (this.completed || this.paused) return;

      // Prevent accidental movement while gravity is changing
      if (!this.isGravitySettled()) return;

      // Prevent movement while camera rotation hasn't settled; buffer near end
      if (this.isRotationBlockingMove()) {
        if (Math.abs(this.targetRotAngle - this.rotAngle) < 0.45) {
          this.bufferInput({ type: 'move', dirKey });
        }
        return;
      }

      if (this.player.moving) {
        // Cancel any multi-tile tap path and queue this directional step cleanly
        this.moveQueue = [];
        this.destinationTile = null;
        if (this.player.moveT > 0.25) {
          this.bufferInput({ type: 'move', dirKey });
        }
        return;
      }

      const cur = this.getBlock(this.player.x, this.player.y, this.player.z);
      if (!cur) return;

      const match = this.findNeighborInScreenDir(cur, dirKey);
      if (match) {
        this.moveQueue = [match];
        this.destinationTile = null;
        this.stepNext(0, false);
      }
    }

    findPath(startTile, goalTile) {
      if (startTile === goalTile) return [];
      const queue = [startTile];
      const cameFrom = new Map();
      cameFrom.set(startTile._id, null);

      while (queue.length > 0) {
        const current = queue.shift();
        if (current === goalTile) break;
        for (const n of this.getNeighbors(current)) {
          if (!cameFrom.has(n.tile._id)) {
            cameFrom.set(n.tile._id, current);
            queue.push(n.tile);
          }
        }
      }

      if (!cameFrom.has(goalTile._id)) return null;
      const path = [];
      let cur = goalTile;
      while (cur && cur !== startTile) {
        path.push(cur);
        cur = cameFrom.get(cur._id);
      }
      path.reverse();
      return path;
    }

    handleCanvasTap(clientX, clientY) {
      if (this.completed || this.paused || !this.level) return;
      if (!this.isGravitySettled() || this.isRotationBlockingMove()) return;

      const rect = this.canvas.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;

      const candidates = [];
      const { tileW, tileH } = this.metrics;
      for (const b of this.blocks) {
        if (!this.isWalkableBlock(b)) continue;
        if (this.isFaceOccluded(b)) continue;
        const p = this.project(b.x, b.y + this.gravity * 0.5, b.z);
        const dx = Math.abs(px - p.sx) / tileW;
        const dy = Math.abs(py - p.sy) / tileH;
        if (dx + dy <= 1.1) {
          candidates.push({ b, depth: p.depth, dist: dx + dy, sx: p.sx, sy: p.sy });
        }
      }

      if (!candidates.length) return;
      candidates.sort((a, b) => b.depth - a.depth || a.dist - b.dist);
      const target = candidates[0].b;

      const cur = this.getBlock(this.player.x, this.player.y, this.player.z);
      if (!cur) return;

      if (target === cur && !this.player.moving) {
        this.interact();
        return;
      }

      // If currently mid-step, pathfind from destination tile of current step
      const startNode = this.player.moving ? this.getBlock(this.player.toX, this.player.toY, this.player.toZ) : cur;
      if (!startNode) return;

      const path = this.findPath(startNode, target);
      if (path && path.length > 0) {
        this.moveQueue = path;
        this.destinationTile = target;
        this.player.chainedOut = true;
        const tp = this.project(target.x, target.y + this.gravity * 0.5, target.z);
        this.spawnRipple(tp.sx, tp.sy, 22, this.level.palette.accent, 0.7);
        if (!this.player.moving) {
          this.stepNext(0, false);
        }
      } else if (path && path.length === 0 && this.player.moving) {
        this.moveQueue = [];
        this.destinationTile = target;
      } else {
        const tp = this.project(target.x, target.y + this.gravity * 0.5, target.z);
        this.spawnRipple(tp.sx, tp.sy, 24, 'rgba(255,255,255,0.8)', 0.55);
        if (this.audio) this.audio.playBlocked();
      }
    }

    willContinueMoving() {
      if (this.moveQueue.length > 0) return true;
      if (this.bufferedInput && this.bufferedInput.expiresAt >= this.time && this.bufferedInput.type === 'move') {
        const cur = this.getBlock(this.player.x, this.player.y, this.player.z);
        if (cur && this.findNeighborInScreenDir(cur, this.bufferedInput.dirKey)) return true;
      }
      if (this.heldDirection) {
        const cur = this.getBlock(this.player.x, this.player.y, this.player.z);
        if (cur && this.findNeighborInScreenDir(cur, this.heldDirection)) return true;
      }
      return false;
    }

    stepNext(carryOverSec = 0, chainedFromPrev = false) {
      if (this.completed || !this.isGravitySettled() || this.isRotationBlockingMove()) {
        this.player.moving = false;
        this.player.chainedIn = false;
        this.player.chainedOut = false;
        return;
      }

      // If queue empty, check buffered move or held directional input for continuous walking
      if (!this.moveQueue.length) {
        if (this.bufferedInput && this.bufferedInput.expiresAt >= this.time) {
          const buf = this.bufferedInput;
          this.bufferedInput = null;
          if (buf.type === 'move') {
            const cur = this.getBlock(this.player.x, this.player.y, this.player.z);
            const nextFromBuf = cur && this.findNeighborInScreenDir(cur, buf.dirKey);
            if (nextFromBuf) {
              this.moveQueue.push(nextFromBuf);
            }
          } else if (buf.type === 'rotate') {
            this.player.moving = false;
            this.onArrived(chainedFromPrev);
            this.rotate(buf.delta);
            return;
          } else if (buf.type === 'interact') {
            this.player.moving = false;
            this.onArrived(chainedFromPrev);
            this.interact();
            return;
          }
        }
      }

      if (!this.moveQueue.length && this.heldDirection) {
        const cur = this.getBlock(this.player.x, this.player.y, this.player.z);
        const heldNext = cur && this.findNeighborInScreenDir(cur, this.heldDirection);
        if (heldNext) {
          // Stop naturally upon reaching an exit or interactable if we just stepped onto it?
          // Only stop on exit; allow continuous walk past other tiles unless player releases!
          this.moveQueue.push(heldNext);
        }
      }

      if (!this.moveQueue.length) {
        this.player.moving = false;
        this.player.chainedIn = false;
        this.player.chainedOut = false;
        this.destinationTile = null;
        this.onArrived(chainedFromPrev);
        return;
      }

      const next = this.moveQueue.shift();
      // Safety check in case a door or bridge state changed
      if (!this.isWalkableBlock(next)) {
        this.moveQueue = [];
        this.destinationTile = null;
        this.player.moving = false;
        this.onArrived(chainedFromPrev);
        return;
      }

      const prevTile = this.getBlock(this.player.x, this.player.y, this.player.z);
      const isPerspectiveHop = prevTile && !this.arePhysicalNeighbors(prevTile, next);

      this.player.fromX = this.player.x;
      this.player.fromY = this.player.y;
      this.player.fromZ = this.player.z;
      this.player.toX = next.x;
      this.player.toY = next.y;
      this.player.toZ = next.z;
      this.player.x = next.x;
      this.player.y = next.y;
      this.player.z = next.z;

      this.player.chainedIn = chainedFromPrev;
      this.player.chainedOut = this.willContinueMoving();
      this.player.stepDuration =
        this.player.chainedIn && this.player.chainedOut ? STEP_DURATION_CHAINED : STEP_DURATION_SINGLE;
      this.player.moveT = clamp(carryOverSec / this.player.stepDuration, 0, 0.85);
      this.player.moving = true;
      this.player.anticipation = chainedFromPrev ? 0 : 1;
      this.steps++;

      const pFrom = this.project(this.player.fromX, this.player.fromY, this.player.fromZ);
      const pTo = this.project(this.player.toX, this.player.toY, this.player.toZ);
      const dxScreen = pTo.sx - pFrom.sx;
      if (Math.abs(dxScreen) > 1) {
        this.player.facing = dxScreen >= 0 ? 1 : -1;
      }

      if (isPerspectiveHop) {
        const midX = (pFrom.sx + pTo.sx) * 0.5;
        const midY = (pFrom.sy + pTo.sy) * 0.5;
        this.spawnSparkles(midX, midY, this.level.palette.accent, 6);
      }

      // Small dust puff on each step
      const stepSurf = next.kind === 'stair' ? 0.15 : this.gravity * 0.5;
      const stepPos = this.project(this.player.fromX, this.player.fromY + stepSurf, this.player.fromZ);
      this.spawnDust(stepPos.sx, stepPos.sy, 'rgba(243, 241, 236, 0.46)', 3);

      if (this.audio) this.audio.playStep(next.kind === 'stair');
      this.notifyContext();
    }

    onArrived(wasMoving = false) {
      const tile = this.getBlock(this.player.x, this.player.y, this.player.z);
      if (!tile) return;

      if (wasMoving) {
        this.player.landingBounce = 1;
        this.player.landingVelocity = 0;
        const surfaceOff = tile.kind === 'stair' ? 0.15 : this.gravity * 0.5;
        const p = this.project(tile.x, tile.y + surfaceOff, tile.z);
        this.spawnDust(p.sx, p.sy, 'rgba(243, 241, 236, 0.55)', 4);
        if (this.audio) this.audio.playLand(0.85);
      }

      if (tile.feature && tile.feature.type === 'exit' && tile.feature.face === this.gravity && tile.feature.open) {
        this.triggerComplete();
        return;
      }

      this.notifyContext();
    }

    getInteractableAtPlayer() {
      const tile = this.getBlock(this.player.x, this.player.y, this.player.z);
      if (!tile) return null;

      if (tile.feature && tile.feature.face === this.gravity) {
        const f = tile.feature;
        if (f.type === 'switch' && !f.activated) return { tile, feature: f };
        if (f.type === 'gravity') return { tile, feature: f };
        if (f.type === 'wrongDoor') return { tile, feature: f };
      }

      for (const n of this.getNeighbors(tile)) {
        const f = n.tile.feature;
        if (f && f.type === 'door' && f.face === this.gravity && !f.open) {
          return { tile: n.tile, feature: f };
        }
      }
      return null;
    }

    interact() {
      if (this.completed || this.paused) return;
      if (!this.isGravitySettled() || this.isRotationBlockingMove()) return;

      if (this.player.moving) {
        this.bufferInput({ type: 'interact' });
        return;
      }

      const target = this.getInteractableAtPlayer();
      if (!target) return;

      const { tile, feature } = target;
      const p = this.project(tile.x, tile.y + this.gravity * 0.5, tile.z);

      if (feature.type === 'switch' && !feature.activated) {
        feature.activated = true;
        this.player.landingBounce = 0.7;
        if (this.audio) this.audio.playSwitch();
        this.spawnSparkles(p.sx, p.sy, this.level.palette.accent, 18);
        this.spawnRipple(p.sx, p.sy, 56, this.level.palette.accent, 0.92);

        let activatedBridge = false;
        let openedDoor = false;

        for (const tTag of feature.targets || []) {
          for (const b of this.blocks) {
            if (b.tag === tTag) {
              if (!b.active) activatedBridge = true;
              b.active = true;
              b.pulseGlow = 1;
              const bp = this.project(b.x, b.y + this.gravity * 0.5, b.z);
              this.spawnEnergyTrail(p.sx, p.sy - 6, bp.sx, bp.sy, this.level.palette.accent);
              this.spawnSparkles(bp.sx, bp.sy, this.level.palette.accent, 10);
            }
            if (b.feature && (b.tag === tTag || b.feature.tag === tTag)) {
              if (b.feature.type === 'door') {
                b.feature.locked = false;
                b.feature.open = true;
                openedDoor = true;
                const dp = this.project(b.x, b.y + this.gravity * 0.5, b.z);
                this.spawnSparkles(dp.sx, dp.sy - 12, this.level.palette.door, 14);
              }
            }
          }
        }

        if (activatedBridge && this.audio) this.audio.playBridgeRise();
        if (openedDoor && this.audio) this.audio.playDoorOpen();

        this.recomputeBlockAO();
        this.refreshPerspectiveEdges(true);
        if (this.callbacks.onMessage) {
          this.callbacks.onMessage('Mechanism awakened.');
        }
        this.notifyContext();
      } else if (feature.type === 'gravity') {
        this.flipGravity(tile);
      } else if (feature.type === 'wrongDoor') {
        feature.mirageUsed = true;
        feature.shake = 1;
        if (this.audio) this.audio.playWrongDoor();
        this.spawnRipple(p.sx, p.sy, 46, this.level.palette.mirage, 0.85);
        this.spawnSparkles(p.sx, p.sy - 10, this.level.palette.mirage, 10);
        if (this.callbacks.onMessage) {
          this.callbacks.onMessage('A hollow mirage. Seek the true exit from another angle.');
        }
        this.notifyContext();
      } else if (feature.type === 'door') {
        if (feature.locked) {
          feature.shake = 0.6;
          if (this.audio) this.audio.playWrongDoor();
          if (this.callbacks.onMessage) this.callbacks.onMessage('Sealed. Find the Keystone first.');
        } else {
          feature.open = true;
          if (this.audio) this.audio.playDoorOpen();
          this.spawnSparkles(p.sx, p.sy - 10, this.level.palette.door, 14);
        }
        this.notifyContext();
      }
    }

    flipGravity(originTile) {
      const prevGrav = this.gravity;
      const nextGrav = -prevGrav;
      const dirY = -nextGrav;
      let landing = null;
      let bestDist = Infinity;

      for (const b of this.blocks) {
        if (!b.active || b.decorative) continue;
        if (b.x !== originTile.x || b.z !== originTile.z) continue;
        const delta = (b.y - originTile.y) * dirY;
        if (delta > 0 && delta < bestDist) {
          bestDist = delta;
          landing = b;
        }
      }

      if (!landing) return;

      this.gravity = nextGrav;
      if (this.audio) this.audio.playGravity(nextGrav);

      const pOrig = this.project(originTile.x, originTile.y + prevGrav * 0.5, originTile.z);
      const pLand = this.project(landing.x, landing.y + nextGrav * 0.5, landing.z);

      this.spawnSparkles(pOrig.sx, pOrig.sy, this.level.palette.cyan, 16);
      this.spawnRipple(pOrig.sx, pOrig.sy, 58, this.level.palette.cyan, 0.9);
      this.spawnEnergyTrail(pOrig.sx, pOrig.sy, pLand.sx, pLand.sy, this.level.palette.cyan);

      // Clear active motion & input buffers so player never moves accidentally mid-flip
      this.moveQueue = [];
      this.heldDirection = null;
      this.bufferedInput = null;
      this.destinationTile = null;

      this.player.x = landing.x;
      this.player.y = landing.y;
      this.player.z = landing.z;
      this.player.fromX = originTile.x;
      this.player.fromY = originTile.y;
      this.player.fromZ = originTile.z;
      this.player.toX = landing.x;
      this.player.toY = landing.y;
      this.player.toZ = landing.z;
      this.player.renderX = originTile.x;
      this.player.renderY = originTile.y;
      this.player.renderZ = originTile.z;
      this.player.moving = false;
      this.player.moveT = 1;

      this.gravTransition = {
        fromGrav: prevGrav,
        toGrav: nextGrav,
        fromY: originTile.y,
        toY: landing.y,
        fromSurface: prevGrav * 0.5,
        toSurface: nextGrav * 0.5,
        t: 0,
        duration: GRAVITY_FLIP_DURATION,
        landingTile: landing
      };

      this.refreshPerspectiveEdges(true);
      this.notifyContext();
    }

    triggerComplete() {
      if (this.completed) return;
      this.completed = true;
      this.heldDirection = null;
      this.moveQueue = [];
      this.destinationTile = null;
      if (this.audio) this.audio.playComplete();

      const p = this.project(this.player.x, this.player.y + this.gravity * 0.5, this.player.z);
      this.spawnSparkles(p.sx, p.sy - 14, this.level.palette.accent, 30);
      this.spawnRipple(p.sx, p.sy, 72, this.level.palette.accent, 0.95);
      if (this.callbacks.onComplete) {
        this.callbacks.onComplete({
          steps: this.steps,
          rotations: this.rotations
        });
      }
    }

    notifyContext() {
      if (!this.callbacks.onContextChange) return;
      const interactable = this.getInteractableAtPlayer();
      let interactScreenPos = null;
      if (interactable) {
        const pt = this.project(
          interactable.tile.x,
          interactable.tile.y + this.gravAnim * 0.5,
          interactable.tile.z
        );
        interactScreenPos = { x: pt.sx, y: pt.sy };
      }
      this.callbacks.onContextChange({
        rot: this.rot,
        rotAngle: this.rotAngle,
        gravity: this.gravity,
        zoom: this.userZoomTarget,
        perspectiveCount: this.perspectiveEdges.length,
        canInteract: Boolean(interactable),
        interactLabel: interactable ? interactable.feature.label || 'Interact' : '',
        interactScreenPos
      });
    }

    spawnSparkles(x, y, color, count = 12) {
      if (this.quality === 'low' || this.reducedMotion) return;
      for (let i = 0; i < count; i++) {
        if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
        const ang = (Math.PI * 2 * i) / count + Math.random() * 0.45;
        const spd = 24 + Math.random() * 62;
        this.particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 14,
          life: 0,
          maxLife: 0.48 + Math.random() * 0.45,
          r: 1.4 + Math.random() * 2.1,
          color,
          drag: 0.95
        });
      }
    }

    spawnDust(x, y, color, count = 4) {
      if (this.quality === 'low' || this.reducedMotion) return;
      for (let i = 0; i < count; i++) {
        if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
        const ang = Math.PI + (Math.random() - 0.5) * Math.PI;
        const spd = 12 + Math.random() * 22;
        this.particles.push({
          x: x + (Math.random() - 0.5) * 8,
          y: y + (Math.random() - 0.5) * 3,
          vx: Math.cos(ang) * spd * (i % 2 === 0 ? 1 : -1),
          vy: -4 - Math.random() * 12,
          life: 0,
          maxLife: 0.28 + Math.random() * 0.18,
          r: 1.2 + Math.random() * 1.4,
          color,
          drag: 0.91
        });
      }
    }

    spawnEnergyTrail(x0, y0, x1, y1, color) {
      const steps = 8;
      for (let i = 1; i <= steps; i++) {
        if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
        const f = i / (steps + 1);
        this.particles.push({
          x: lerp(x0, x1, f) + (Math.random() - 0.5) * 6,
          y: lerp(y0, y1, f) + (Math.random() - 0.5) * 6,
          vx: (x1 - x0) * 0.18,
          vy: (y1 - y0) * 0.18 - 8,
          life: 0,
          maxLife: 0.35 + f * 0.25,
          r: 1.8 + (1 - f) * 1.2,
          color,
          drag: 0.94
        });
      }
    }

    spawnRipple(x, y, maxR, color, alpha = 0.85) {
      if (this.ripples.length >= MAX_RIPPLES) this.ripples.shift();
      this.ripples.push({ x, y, r: 4, maxR, alpha, color });
    }

    update(dt) {
      if (this.paused || !this.level) return;
      this.time += dt;

      // Smooth cursor parallax
      if (!this.reducedMotion) {
        this.smoothPointerX += (this.pointerNX - this.smoothPointerX) * Math.min(1, dt * 4);
        this.smoothPointerY += (this.pointerNY - this.smoothPointerY) * Math.min(1, dt * 4);
      }

      // Smooth camera rotation with subtle spring settle
      const rotDiff = this.targetRotAngle - this.rotAngle;
      if (Math.abs(rotDiff) > 0.0001) {
        const step = rotDiff * Math.min(1, dt * 11.5);
        this.rotAngle += step;
        if (Math.abs(this.targetRotAngle - this.rotAngle) <= 0.012) {
          this.rotAngle = this.targetRotAngle;
          this.refreshPerspectiveEdges(false);
        }
        this.notifyContext();
      }

      // Smooth gravity transition & player vertical flight
      if (this.gravTransition) {
        const gt = this.gravTransition;
        gt.t += dt / gt.duration;
        if (gt.t >= 1) {
          this.gravAnim = this.gravity;
          this.player.renderY = gt.toY;
          this.player.fromX = gt.landingTile.x;
          this.player.fromY = gt.landingTile.y;
          this.player.fromZ = gt.landingTile.z;
          this.gravTransition = null;

          this.player.landingBounce = 1.25;
          const lp = this.project(gt.landingTile.x, gt.landingTile.y + this.gravity * 0.5, gt.landingTile.z);
          this.spawnRipple(lp.sx, lp.sy, 42, this.level.palette.cyan, 0.85);
          this.spawnDust(lp.sx, lp.sy, this.level.palette.cyan, 8);
          if (this.audio) this.audio.playLand(1.25);

          this.refreshPerspectiveEdges(false);
          this.notifyContext();
        } else {
          const ease = easeInOutCubic(gt.t);
          this.gravAnim = lerp(gt.fromGrav, gt.toGrav, ease);
          this.player.renderY = lerp(gt.fromY, gt.toY, ease);

          // Occasional weightless shimmer mote during flight
          if (Math.random() < dt * 26) {
            const pCur = this.project(this.player.renderX, this.player.renderY, this.player.renderZ);
            this.spawnDust(pCur.sx, pCur.sy - 8, this.level.palette.cyan, 1);
          }
        }
      } else {
        const gravDiff = this.gravity - this.gravAnim;
        if (Math.abs(gravDiff) > 0.001) {
          this.gravAnim += gravDiff * Math.min(1, dt * 8);
          if (Math.abs(this.gravity - this.gravAnim) <= 0.003) {
            this.gravAnim = this.gravity;
            this.refreshPerspectiveEdges(false);
            this.notifyContext();
          }
        }
      }

      // Process buffered move/rotate/interact once transitions allow
      if (this.bufferedInput && !this.player.moving && this.isGravitySettled() && !this.isRotationBlockingMove()) {
        if (this.bufferedInput.expiresAt >= this.time) {
          const buf = this.bufferedInput;
          this.bufferedInput = null;
          if (buf.type === 'move') this.moveScreenDirection(buf.dirKey);
          else if (buf.type === 'rotate') this.rotate(buf.delta);
          else if (buf.type === 'interact') this.interact();
        } else {
          this.bufferedInput = null;
        }
      } else if (this.heldDirection && !this.player.moving && this.isGravitySettled() && !this.isRotationBlockingMove()) {
        this.moveScreenDirection(this.heldDirection);
      }

      // Animate perspective edge fade-ins/fade-outs
      for (const [ek, entry] of this.perspectiveEdgeAnims.entries()) {
        const target = entry.active ? 1 : 0;
        const speed = entry.active ? 7 : 10;
        entry.anim += (target - entry.anim) * Math.min(1, dt * speed);
        if (!entry.active && entry.anim < 0.02) {
          this.perspectiveEdgeAnims.delete(ek);
        }
      }

      // Animate bridges, doors, mirage shake
      for (const b of this.blocks) {
        const targetBridge = b.active ? 1 : 0;
        b.bridgeAnim += (targetBridge - b.bridgeAnim) * Math.min(1, dt * 8.5);
        if (b.pulseGlow > 0) {
          b.pulseGlow = Math.max(0, b.pulseGlow - dt * 1.4);
        }
        if (b.feature) {
          const targetOpen = b.feature.open || b.feature.activated ? 1 : 0;
          b.feature.anim += (targetOpen - b.feature.anim) * Math.min(1, dt * 7.5);
          if (b.feature.shake > 0) {
            b.feature.shake = Math.max(0, b.feature.shake - dt * 3);
          }
        }
      }

      // Player movement interpolation with velocity-matched curve & frame-rate independent overshoot
      if (this.player.moving) {
        this.player.moveT += dt / this.player.stepDuration;
        this.player.walkPhase += dt * 16;

        if (this.player.anticipation > 0) {
          this.player.anticipation = Math.max(0, this.player.anticipation - dt * 6);
        }

        if (this.player.moveT >= 1) {
          const overshootSec = (this.player.moveT - 1) * this.player.stepDuration;
          this.player.renderX = this.player.toX;
          this.player.renderY = this.player.toY;
          this.player.renderZ = this.player.toZ;
          this.stepNext(overshootSec, true);
        } else {
          const t = this.player.moveT;
          let curve;
          if (this.player.chainedIn && this.player.chainedOut) {
            curve = t;
          } else if (!this.player.chainedIn && this.player.chainedOut) {
            curve = 0.42 * t * t + 0.58 * t;
          } else if (this.player.chainedIn && !this.player.chainedOut) {
            curve = 1 - Math.pow(1 - t, 2.2);
          } else {
            curve = clamp(t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2, 0, 1);
          }
          this.player.renderX = lerp(this.player.fromX, this.player.toX, curve);
          this.player.renderY = lerp(this.player.fromY, this.player.toY, curve);
          this.player.renderZ = lerp(this.player.fromZ, this.player.toZ, curve);
        }
      } else {
        this.player.bobPhase += dt * 2.8;
        this.player.anticipation = 0;
      }

      // Smooth facing & lean & landing bounce
      this.player.facingAnim += (this.player.facing - this.player.facingAnim) * Math.min(1, dt * 14);
      const targetLean = this.player.moving ? this.player.facing * 0.1 : 0;
      this.player.leanX += (targetLean - this.player.leanX) * Math.min(1, dt * 14);
      if (this.player.landingBounce > 0) {
        this.player.landingBounce = Math.max(0, this.player.landingBounce - dt * 4.6);
      }

      // Smooth user zoom + subtle camera framing follow + micro-zoom breath
      if (this.completed) {
        this.completeAnim = Math.min(1, this.completeAnim + dt * 1.6);
      }
      this.userZoom += (this.userZoomTarget - this.userZoom) * Math.min(1, dt * 12);
      const rotRemain = Math.abs(this.targetRotAngle - this.rotAngle);
      const gravPulse = this.gravTransition ? Math.sin(this.gravTransition.t * Math.PI) : 0;
      const breathZoom =
        1 -
        Math.min(0.032, rotRemain * 0.025) -
        gravPulse * 0.03 +
        this.completeAnim * 0.04;
      const targetZoom = this.userZoom * breathZoom;
      this.camZoom += (targetZoom - this.camZoom) * Math.min(1, dt * 14);

      // Compute subtle player offset (scales up smoothly when user zooms in so player stays framed)
      const c = Math.cos(this.rotAngle);
      const s = Math.sin(this.rotAngle);
      const dx = this.player.renderX - this.metrics.centerX;
      const dy = this.player.renderY - this.metrics.centerY;
      const dz = this.player.renderZ - this.metrics.centerZ;
      const rx = dx * c - dz * s;
      const rz = dx * s + dz * c;
      const zoomExtra = Math.max(0, this.userZoom - 1);
      const followStrength = clamp(0.18 + zoomExtra * 0.65, 0.18, 0.85);
      const tileFollow = this.metrics.baseTileH * this.userZoom;
      const maxShiftX = tileFollow * (2.4 + zoomExtra * 5.0);
      const maxShiftY = tileFollow * (1.8 + zoomExtra * 4.0);
      const targetShiftX = clamp(-(rx - rz) * tileFollow * 2 * followStrength, -maxShiftX, maxShiftX);
      const targetShiftY = clamp(-((rx + rz) * tileFollow - this.gravAnim * dy * tileFollow * 2) * followStrength, -maxShiftY, maxShiftY);
      this.camShiftX += (targetShiftX - this.camShiftX) * Math.min(1, dt * 5.5);
      this.camShiftY += (targetShiftY - this.camShiftY) * Math.min(1, dt * 5.5);
      this.computeLayout();

      // Update particles & ripples (frame-rate independent drag)
      const dragPow = Math.pow(0.08, dt);
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        const dFactor = p.drag ? Math.pow(p.drag, dt * 60) : dragPow;
        p.vx *= dFactor;
        p.vy *= dFactor;
        if (p.life >= p.maxLife) this.particles.splice(i, 1);
      }

      for (let i = this.ripples.length - 1; i >= 0; i--) {
        const rp = this.ripples[i];
        rp.r += (rp.maxR - rp.r) * Math.min(1, dt * 6.5);
        rp.alpha -= dt * 1.35;
        if (rp.alpha <= 0) this.ripples.splice(i, 1);
      }

      // Player movement trail while walking
      if (this.player.moving && this.quality === 'high' && !this.reducedMotion) {
        if (!this._trailTimer) this._trailTimer = 0;
        this._trailTimer += dt;
        if (this._trailTimer >= 0.028) {
          this._trailTimer = 0;
          const curT = this.getBlock(this.player.x, this.player.y, this.player.z);
          const surf = curT && curT.kind === 'stair' ? 0.15 : this.gravAnim * 0.5;
          const pt = this.project(this.player.renderX, this.player.renderY + surf, this.player.renderZ);
          this.playerTrail.push({ x: pt.sx, y: pt.sy - 8, life: 0, maxLife: 0.34 });
          if (this.playerTrail.length > 18) this.playerTrail.shift();
        }
      }
      for (let i = this.playerTrail.length - 1; i >= 0; i--) {
        this.playerTrail[i].life += dt;
        if (this.playerTrail[i].life >= this.playerTrail[i].maxLife) {
          this.playerTrail.splice(i, 1);
        }
      }

      // Ambient motes, clouds, fireflies (disabled under reducedMotion or low quality)
      if (!this.reducedMotion && this.quality === 'high') {
        const gravDir = this.gravAnim >= 0 ? 1 : -1;
        for (const m of this.ambientMotes) {
          m.y -= m.speed * dt * gravDir;
          m.x += m.drift * dt;
          if (m.y < -0.05) m.y = 1.05;
          if (m.y > 1.05) m.y = -0.05;
          if (m.x < -0.05) m.x = 1.05;
          if (m.x > 1.05) m.x = -0.05;
        }

        for (const cl of this.envClouds) {
          cl.xFrac += cl.speed * dt;
          if (cl.xFrac > 1.25) cl.xFrac = -0.25;
        }

        for (const ff of this.fireflies) {
          ff.xFrac += (ff.vx + Math.sin(this.time * 0.8 + ff.phase) * 0.005) * dt;
          ff.yFrac += (ff.vy + Math.cos(this.time * 0.7 + ff.phase) * 0.004) * dt;
          if (ff.xFrac < 0.06 || ff.xFrac > 0.94) ff.vx *= -1;
          if (ff.yFrac < 0.12 || ff.yFrac > 0.88) ff.vy *= -1;
        }
      }
    }

    ensureCachedGradients(ctx, width, height, pal) {
      const gravSign = this.gravAnim < 0 ? -1 : 1;
      const lvlId = this.level ? this.level.id : 0;
      const cacheKey = `${width}x${height}:${lvlId}:${gravSign}`;
      if (this._bgCache.key === cacheKey) return;

      const skyTop = pal.skyTop || pal.bgTop;
      const skyMid = pal.skyMid || pal.bgTop;
      const skyHorizon = pal.skyHorizon || pal.bgBottom;
      const horizonGlow = pal.horizonGlow || pal.glow;

      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      if (gravSign < 0) {
        bgGrad.addColorStop(0, skyHorizon);
        bgGrad.addColorStop(0.5, skyMid);
        bgGrad.addColorStop(1, skyTop);
      } else {
        bgGrad.addColorStop(0, skyTop);
        bgGrad.addColorStop(0.56, skyMid);
        bgGrad.addColorStop(1, skyHorizon);
      }

      const horizonGrad = ctx.createRadialGradient(
        width * 0.5,
        gravSign < 0 ? height * 0.06 : height * 0.96,
        12,
        width * 0.5,
        gravSign < 0 ? height * 0.06 : height * 0.96,
        Math.max(width, height) * 0.72
      );
      horizonGrad.addColorStop(0, horizonGlow);
      horizonGrad.addColorStop(0.55, 'rgba(255, 180, 140, 0.06)');
      horizonGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

      const haloGrad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.46,
        12,
        width * 0.5,
        height * 0.46,
        Math.max(width, height) * 0.58
      );
      haloGrad.addColorStop(0, pal.glow);
      haloGrad.addColorStop(0.65, 'rgba(0,0,0,0)');
      haloGrad.addColorStop(1, 'rgba(0,0,0,0.28)');

      const fogGrad = ctx.createLinearGradient(0, height * 0.65, 0, height);
      fogGrad.addColorStop(0, 'rgba(0,0,0,0)');
      fogGrad.addColorStop(1, gravSign < 0 ? skyTop : skyHorizon);

      this._bgCache.key = cacheKey;
      this._bgCache.bgGrad = bgGrad;
      this._bgCache.horizonGrad = horizonGrad;
      this._bgCache.haloGrad = haloGrad;
      this._bgCache.fogGrad = fogGrad;
    }

    render() {
      const ctx = this.ctx;
      const { width, height, dpr } = this.metrics;
      ctx.save();
      ctx.scale(dpr, dpr);

      const pal = this.level
        ? this.level.palette
        : {
            bgTop: '#131724',
            bgBottom: '#232033',
            glow: 'rgba(243,214,164,0.14)',
            accent: '#f3d6a4',
            cyan: '#7be0e8',
            top: '#e7ddd0',
            left: '#b8aa9d',
            right: '#847873',
            bottom: '#766b6b'
          };

      this.ensureCachedGradients(ctx, width, height, pal);

      // Layer 0: Deep dusk sky gradient + warm horizon glow + subtle ambient pulse
      ctx.fillStyle = this._bgCache.bgGrad;
      ctx.fillRect(0, 0, width, height);

      if (this._bgCache.horizonGrad) {
        ctx.fillStyle = this._bgCache.horizonGrad;
        ctx.fillRect(0, 0, width, height);
      }

      const envPulse = this.reducedMotion ? 0.94 : 0.88 + 0.12 * Math.sin(this.time * 0.7);
      ctx.globalAlpha = envPulse;
      ctx.fillStyle = this._bgCache.haloGrad;
      ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = 1;

      // Layer 1: Twinkling stars, parallax architectural structures, floating relics, soft fog clouds
      const motionMul = this.reducedMotion ? 0 : 1;
      const parallaxX = (this.camShiftX + Math.sin(this.rotAngle) * 18 + this.smoothPointerX * 22) * motionMul;
      const parallaxY = (this.camShiftY + (1 - this.gravAnim) * 10 + this.smoothPointerY * 14) * motionMul;

      if (this.level) {
        this.drawEnvironmentBackdrop(ctx, width, height, pal, parallaxX, parallaxY);
      }

      // Layer 2: Ambient dust motes & warm fireflies (High quality + motion enabled)
      if (this.quality === 'high') {
        for (let i = 0; i < this.ambientMotes.length; i++) {
          const m = this.ambientMotes[i];
          const pulse = this.reducedMotion ? 0.7 : 0.6 + 0.4 * Math.sin(this.time * 1.5 + m.phase);
          const mx = (m.x * width + parallaxX * 0.14 * m.layer + width) % width;
          const my = (m.y * height + parallaxY * 0.14 * m.layer + height) % height;
          ctx.fillStyle = `rgba(255, 245, 225, ${(m.alpha * pulse).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(mx, my, m.r, 0, Math.PI * 2);
          ctx.fill();
        }

        const ffColor = pal.firefly || pal.accent;
        for (let i = 0; i < this.fireflies.length; i++) {
          const ff = this.fireflies[i];
          const glow = this.reducedMotion ? 0.45 : 0.25 + 0.65 * (0.5 + 0.5 * Math.sin(this.time * 2.4 + ff.phase));
          const fx = ff.xFrac * width + parallaxX * 0.22;
          const fy = ff.yFrac * height + parallaxY * 0.18;
          if (this.warmGlowSprite) {
            ctx.globalAlpha = glow * 0.48;
            ctx.drawImage(this.warmGlowSprite, fx - 12, fy - 12, 24, 24);
          }
          ctx.globalAlpha = glow * 0.9;
          ctx.fillStyle = ffColor;
          ctx.beginPath();
          ctx.arc(fx, fy, ff.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      if (!this.level) {
        ctx.restore();
        return;
      }

      // Build renderables sorted back-to-front
      const drawList = this._drawList;
      drawList.length = 0;
      let minDepth = Infinity;
      let maxDepth = -Infinity;

      for (let i = 0; i < this.blocks.length; i++) {
        const b = this.blocks[i];
        if (!b.active && b.bridgeAnim < 0.03) continue;
        this.projectInto(b.x, b.y, b.z, this._scratchPtA);
        const d = this._scratchPtA.depth;
        if (d < minDepth) minDepth = d;
        if (d > maxDepth) maxDepth = d;
        drawList.push({ type: 0, block: b, depth: d });
      }
      this.metrics.minDepth = minDepth;
      this.metrics.maxDepth = Math.max(minDepth + 1, maxDepth);

      // Player depth sorting
      this.projectInto(this.player.fromX, this.player.fromY, this.player.fromZ, this._scratchPtA);
      this.projectInto(this.player.toX, this.player.toY, this.player.toZ, this._scratchPtB);
      let playerDepth;
      if (this.gravTransition) {
        this.projectInto(this.player.renderX, this.player.renderY, this.player.renderZ, this._scratchPtA);
        playerDepth = this._scratchPtA.depth + 0.45;
      } else if (this.player.moving) {
        playerDepth = Math.max(this._scratchPtA.depth, this._scratchPtB.depth) + 0.35;
      } else {
        this.projectInto(this.player.x, this.player.y, this.player.z, this._scratchPtA);
        playerDepth = this._scratchPtA.depth + 0.35;
      }
      drawList.push({ type: 1, block: null, depth: playerDepth });

      drawList.sort((a, b) => a.depth - b.depth);

      for (let i = 0; i < drawList.length; i++) {
        const item = drawList[i];
        if (item.type === 0) {
          this.drawBlock(ctx, item.block, pal, item.depth);
        } else {
          // Fading movement trail behind character
          if (this.playerTrail.length && this.quality === 'high' && !this.reducedMotion) {
            for (let t = 0; t < this.playerTrail.length; t++) {
              const tr = this.playerTrail[t];
              const a = (1 - tr.life / tr.maxLife) * 0.34;
              if (a <= 0) continue;
              ctx.fillStyle = pal.accent;
              ctx.globalAlpha = a;
              ctx.beginPath();
              ctx.arc(tr.x, tr.y, 2.2 + (1 - tr.life / tr.maxLife) * 2.4, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.globalAlpha = 1;
          }
          this.drawPlayer(ctx, pal);
        }
      }

      // Click-to-move subtle path preview & destination ripple marker
      if (this.player.moving && (this.moveQueue.length > 0 || this.destinationTile)) {
        ctx.save();
        ctx.strokeStyle = pal.accent;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([3, 5]);
        ctx.lineDashOffset = -this.time * 22;
        ctx.globalAlpha = 0.55;
        ctx.beginPath();
        const curPos = this.project(
          this.player.renderX,
          this.player.renderY + this.gravAnim * 0.5,
          this.player.renderZ
        );
        ctx.moveTo(curPos.sx, curPos.sy);
        const toPt = this.project(this.player.toX, this.player.toY + this.gravAnim * 0.5, this.player.toZ);
        ctx.lineTo(toPt.sx, toPt.sy);
        for (let i = 0; i < this.moveQueue.length; i++) {
          const qb = this.moveQueue[i];
          const qSurf = qb.kind === 'stair' ? 0.15 : this.gravAnim * 0.5;
          const qp = this.project(qb.x, qb.y + qSurf, qb.z);
          ctx.lineTo(qp.sx, qp.sy);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        if (this.destinationTile) {
          const dSurf = this.destinationTile.kind === 'stair' ? 0.15 : this.gravAnim * 0.5;
          const dp = this.projectInto(
            this.destinationTile.x,
            this.destinationTile.y + dSurf,
            this.destinationTile.z,
            this._scratchPtA
          );
          const pulse = 0.45 + 0.35 * Math.sin(this.time * 6);
          ctx.globalAlpha = pulse;
          ctx.beginPath();
          ctx.ellipse(dp.sx, dp.sy, this.metrics.tileW * 0.28, this.metrics.tileH * 0.28, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Animated luminous perspective connections
      this.drawPerspectiveConnections(ctx, pal);

      // World-space subtle interaction indicator when standing at an interactable
      if (!this.player.moving && !this.gravTransition && !this.isRotationBlockingMove()) {
        const interactable = this.getInteractableAtPlayer();
        if (interactable) {
          this.drawInteractIndicator(ctx, interactable.tile, pal);
        }
      }

      // Ripples (no per-item save/restore)
      for (let i = 0; i < this.ripples.length; i++) {
        const rp = this.ripples[i];
        ctx.strokeStyle = rp.color;
        ctx.globalAlpha = Math.max(0, rp.alpha);
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse(rp.x, rp.y, rp.r, rp.r * 0.5, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Particles (no per-item save/restore)
      for (let i = 0; i < this.particles.length; i++) {
        const pt = this.particles[i];
        const alpha = 1 - pt.life / pt.maxLife;
        if (alpha <= 0) continue;
        ctx.fillStyle = pt.color;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      ctx.restore();
    }

    drawEnvironmentBackdrop(ctx, width, height, pal, parallaxX, parallaxY) {
      // Twinkling stars in upper dusk sky
      const starCol = pal.starColor || '#fff5e4';
      for (let i = 0; i < this.stars.length; i++) {
        const st = this.stars[i];
        const twinkle = this.reducedMotion ? 0.65 : 0.45 + 0.55 * Math.sin(this.time * st.speed + st.phase);
        const sx = (st.xFrac * width + parallaxX * 0.025 + width) % width;
        const sy = (st.yFrac * height + parallaxY * 0.02 + height) % height;
        ctx.globalAlpha = st.alpha * twinkle;
        ctx.fillStyle = starCol;
        ctx.beginPath();
        ctx.arc(sx, sy, st.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Subtle diagonal volumetric light shafts from upper-left sky source
      if (this.quality === 'high') {
        ctx.save();
        for (let r = 0; r < 3; r++) {
          const rx = width * (0.12 + r * 0.24) + parallaxX * 0.04;
          const beamW = width * (0.14 + r * 0.04);
          const beamAlpha = 0.024 + (this.reducedMotion ? 0 : 0.008 * Math.sin(this.time * 0.45 + r * 1.7));
          const rayGrad = ctx.createLinearGradient(rx, 0, rx + beamW * 1.4, height * 0.9);
          rayGrad.addColorStop(0, `rgba(255, 232, 206, ${(beamAlpha * 1.4).toFixed(3)})`);
          rayGrad.addColorStop(0.6, `rgba(255, 224, 198, ${(beamAlpha * 0.5).toFixed(3)})`);
          rayGrad.addColorStop(1, 'rgba(255, 224, 198, 0)');
          ctx.fillStyle = rayGrad;
          ctx.beginPath();
          ctx.moveTo(rx - beamW * 0.4, 0);
          ctx.lineTo(rx + beamW * 0.5, 0);
          ctx.lineTo(rx + beamW * 2.1, height);
          ctx.lineTo(rx + beamW * 0.9, height);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      // 3D-shaded distant architectural structures (lit left face, shadowed right face, misty fade)
      for (let i = 0; i < this.envStructures.length; i++) {
        const st = this.envStructures[i];
        const pFactor = st.depthLayer === 0 ? 0.06 : 0.12;
        const driftY = this.reducedMotion ? 0 : Math.sin(this.time * 0.38 + st.bobPhase) * st.bobAmp;
        const sx = st.xFrac * width + parallaxX * pFactor;
        const sy = st.yFrac * height + parallaxY * pFactor + driftY;

        ctx.globalAlpha = st.alpha;
        const litCol = st.depthLayer === 0 ? pal.left : pal.top;
        const shadeCol = pal.right;

        if (st.kind === 'monolith') {
          // Left sunlit facet
          ctx.fillStyle = litCol;
          ctx.beginPath();
          ctx.moveTo(sx, sy - st.h * 0.5 - st.w * 0.25);
          ctx.lineTo(sx, sy + st.h * 0.5 + st.w * 0.22);
          ctx.lineTo(sx - st.w * 0.5, sy + st.h * 0.5);
          ctx.lineTo(sx - st.w * 0.5, sy - st.h * 0.5);
          ctx.closePath();
          ctx.fill();

          // Right shadowed facet
          ctx.fillStyle = shadeCol;
          ctx.beginPath();
          ctx.moveTo(sx, sy - st.h * 0.5 - st.w * 0.25);
          ctx.lineTo(sx + st.w * 0.5, sy - st.h * 0.5);
          ctx.lineTo(sx + st.w * 0.5, sy + st.h * 0.5);
          ctx.lineTo(sx, sy + st.h * 0.5 + st.w * 0.22);
          ctx.closePath();
          ctx.fill();

          // Ridge specular line
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(sx, sy - st.h * 0.5 - st.w * 0.25);
          ctx.lineTo(sx, sy + st.h * 0.5 + st.w * 0.22);
          ctx.stroke();
        } else if (st.kind === 'arch') {
          const legW = st.w * 0.25;
          // Shadowed right depth extrusion
          ctx.fillStyle = shadeCol;
          ctx.fillRect(sx - st.w * 0.5 + 5, sy - st.h * 0.3, legW, st.h * 0.7);
          ctx.fillRect(sx + st.w * 0.5 - legW + 5, sy - st.h * 0.3, legW, st.h * 0.7);
          ctx.fillRect(sx - st.w * 0.55 + 5, sy - st.h * 0.36, st.w * 1.1, legW * 0.9);
          // Lit front face
          ctx.fillStyle = litCol;
          ctx.fillRect(sx - st.w * 0.5, sy - st.h * 0.3, legW, st.h * 0.7);
          ctx.fillRect(sx + st.w * 0.5 - legW, sy - st.h * 0.3, legW, st.h * 0.7);
          ctx.fillRect(sx - st.w * 0.55, sy - st.h * 0.36, st.w * 1.1, legW * 0.9);
        } else {
          // Stepped 3D floating ziggurat
          for (let step = 0; step < 3; step++) {
            const sw = st.w * (1 - step * 0.22);
            const sh = st.h * 0.18;
            const syStep = sy - step * sh * 0.95;
            ctx.fillStyle = litCol;
            ctx.fillRect(sx - sw * 0.5, syStep, sw * 0.52, sh);
            ctx.fillStyle = shadeCol;
            ctx.fillRect(sx, syStep, sw * 0.5, sh);
          }
        }
      }

      // 3D-faceted floating polyhedral crystals with slow light shimmer
      for (let i = 0; i < this.envRelics.length; i++) {
        const rel = this.envRelics[i];
        const rx = rel.xFrac * width + parallaxX * rel.layer;
        const bob = this.reducedMotion ? 0 : Math.sin(this.time * rel.speed + rel.phase) * 7;
        const ry = rel.yFrac * height + parallaxY * rel.layer + bob;
        const spin = this.reducedMotion ? 0.6 : Math.cos(this.time * 0.35 + rel.phase + this.rotAngle * 0.4);
        const w = Math.abs(spin) * rel.size * 0.8 + rel.size * 0.25;
        const h = rel.size * 1.35;
        const shimmer = this.reducedMotion ? 0.4 : 0.25 + 0.75 * Math.pow(Math.max(0, Math.sin(this.time * 1.15 + rel.phase)), 4);

        ctx.globalAlpha = rel.alpha * (0.72 + shimmer * 0.28);
        ctx.fillStyle = pal.top;
        ctx.beginPath();
        ctx.moveTo(rx, ry - h);
        ctx.lineTo(rx, ry + h);
        ctx.lineTo(rx - w, ry);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = pal.right;
        ctx.beginPath();
        ctx.moveTo(rx, ry - h);
        ctx.lineTo(rx + w, ry);
        ctx.lineTo(rx, ry + h);
        ctx.closePath();
        ctx.fill();

        // Catch-light specular flash on diamond ridge
        if (shimmer > 0.55) {
          ctx.globalAlpha = rel.alpha * shimmer * 0.9;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(rx, ry - h);
          ctx.lineTo(rx, ry + h * 0.55);
          ctx.stroke();
        }

        ctx.globalAlpha = rel.alpha;
        ctx.strokeStyle = pal.accent;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(rx, ry - h);
        ctx.lineTo(rx + w, ry);
        ctx.lineTo(rx, ry + h);
        ctx.lineTo(rx - w, ry);
        ctx.closePath();
        ctx.stroke();
      }

      // Soft multi-layered drifting fog/cloud sprites (High quality)
      if (this.quality === 'high' && this.cloudSprite) {
        for (let i = 0; i < this.envClouds.length; i++) {
          const cl = this.envClouds[i];
          const cx = cl.xFrac * width + parallaxX * (cl.parallax || 0.12);
          const cy = cl.yFrac * height + parallaxY * ((cl.parallax || 0.12) * 0.7);
          ctx.globalAlpha = cl.alpha;
          ctx.drawImage(this.cloudSprite, cx - cl.w * 0.5, cy - cl.h * 0.5, cl.w, cl.h);
        }
      }

      ctx.globalAlpha = 0.36;
      ctx.fillStyle = this._bgCache.fogGrad;
      ctx.fillRect(0, height * 0.65, width, height * 0.35);
      ctx.globalAlpha = 1;
    }

    drawPerspectiveConnections(ctx, pal) {
      if (!this.perspectiveEdgeAnims.size) return;

      const curTile = this.getBlock(this.player.x, this.player.y, this.player.z);

      for (const entry of this.perspectiveEdgeAnims.values()) {
        const anim = entry.anim;
        if (anim <= 0.02) continue;
        const a = entry.a;
        const b = entry.b;

        const pa = this.projectInto(a.x, a.y + this.gravAnim * 0.5, a.z, this._scratchPtA);
        const pb = this.projectInto(b.x, b.y + this.gravAnim * 0.5, b.z, this._scratchPtB);

        const isAdjacent = curTile === a || curTile === b;
        const pulse = 0.55 + 0.35 * Math.sin(this.time * 3.4);
        const alpha = anim * (isAdjacent ? 0.95 : 0.72) * pulse;

        const mx = (pa.sx + pb.sx) * 0.5;
        const my = (pa.sy + pb.sy) * 0.5;

        // Luminous bridge beam linking the two visually aligned centers
        ctx.save();
        ctx.globalAlpha = alpha * 0.55;
        ctx.strokeStyle = pal.accent;
        ctx.lineWidth = isAdjacent ? 2.6 : 1.8;
        ctx.setLineDash([4, 5]);
        ctx.lineDashOffset = -this.time * 18;
        ctx.beginPath();
        ctx.moveTo(pa.sx, pa.sy);
        ctx.lineTo(pb.sx, pb.sy);
        ctx.stroke();
        ctx.setLineDash([]);

        // Center alignment diamond seal
        const r = (4.5 + (isAdjacent ? 1.5 : 0)) * anim;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = pal.accent;
        ctx.beginPath();
        ctx.moveTo(mx, my - r);
        ctx.lineTo(mx + r, my);
        ctx.lineTo(mx, my + r);
        ctx.lineTo(mx - r, my);
        ctx.closePath();
        ctx.fill();

        ctx.globalAlpha = alpha * 0.45;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(mx, my, r * 1.9, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    drawInteractIndicator(ctx, tile, pal) {
      const p = this.projectInto(tile.x, tile.y + this.gravAnim * 0.5, tile.z, this._scratchPtA);
      const bob = Math.sin(this.time * 4.5) * 3;
      const scale = Math.max(0.75, this.metrics.tileH / 18);
      const iy = p.sy - 46 * scale + bob;

      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(p.sx, iy - 6);
      ctx.lineTo(p.sx + 6, iy);
      ctx.lineTo(p.sx, iy + 6);
      ctx.lineTo(p.sx - 6, iy);
      ctx.closePath();
      ctx.stroke();

      ctx.fillStyle = pal.accent;
      ctx.beginPath();
      ctx.arc(p.sx, iy, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    drawBlock(ctx, b, pal, blockDepth = 0) {
      const rawScale = b.bridge ? b.bridgeAnim : 1;
      if (rawScale <= 0.02) return;

      const scale = b.bridge ? clamp(easeOutBack(rawScale), 0, 1.06) : 1;
      const menuBob = this.menuMode && !this.reducedMotion ? Math.sin(this.time * 0.85 + b._id * 0.65) * 0.08 : 0;
      const yOffset = (b.bridge ? (1 - easeOutBack(rawScale)) * -0.75 * this.gravity : 0) + menuBob;

      if (b.kind === 'stair') {
        this.drawStairBlock(ctx, b, pal, yOffset);
        return;
      }

      const h = 0.5;
      const cx = b.x;
      const cy = b.y + yOffset;
      const cz = b.z;

      const capSign = this.gravAnim >= 0 ? 1 : -1;
      const topY = cy + capSign * h;
      const botY = cy - capSign * h;

      const topPts = this._topPts;
      const botPts = this._botPts;

      this.projectInto(cx - h, topY, cz - h, topPts[0]);
      this.projectInto(cx + h, topY, cz - h, topPts[1]);
      this.projectInto(cx + h, topY, cz + h, topPts[2]);
      this.projectInto(cx - h, topY, cz + h, topPts[3]);

      this.projectInto(cx - h, botY, cz - h, botPts[0]);
      this.projectInto(cx + h, botY, cz - h, botPts[1]);
      this.projectInto(cx + h, botY, cz + h, botPts[2]);
      this.projectInto(cx - h, botY, cz + h, botPts[3]);

      let maxDepthIdx = 0;
      let leftIdx = 0;
      let rightIdx = 0;
      for (let i = 1; i < 4; i++) {
        if (topPts[i].rx + topPts[i].rz > topPts[maxDepthIdx].rx + topPts[maxDepthIdx].rz) maxDepthIdx = i;
        if (topPts[i].sx < topPts[leftIdx].sx) leftIdx = i;
        if (topPts[i].sx > topPts[rightIdx].sx) rightIdx = i;
      }

      ctx.save();
      if (b.bridge && rawScale < 0.99) {
        ctx.globalAlpha = clamp(rawScale * 1.15, 0, 1);
      }

      // Left front face (lit side + stone grain + soft lower ambient darkening)
      if (leftIdx !== maxDepthIdx) {
        ctx.fillStyle = pal.left;
        this.fillQuad(ctx, topPts[leftIdx], topPts[maxDepthIdx], botPts[maxDepthIdx], botPts[leftIdx]);
        if (this.quality === 'high' && this.stonePattern) {
          ctx.fillStyle = this.stonePattern;
          this.fillQuad(ctx, topPts[leftIdx], topPts[maxDepthIdx], botPts[maxDepthIdx], botPts[leftIdx]);
        }
        // Subtle ashlar masonry seam on decorative pillars
        if (b.decorative) {
          ctx.strokeStyle = 'rgba(10, 14, 24, 0.14)';
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(lerp(topPts[leftIdx].sx, botPts[leftIdx].sx, 0.5), lerp(topPts[leftIdx].sy, botPts[leftIdx].sy, 0.5));
          ctx.lineTo(lerp(topPts[maxDepthIdx].sx, botPts[maxDepthIdx].sx, 0.5), lerp(topPts[maxDepthIdx].sy, botPts[maxDepthIdx].sy, 0.5));
          ctx.stroke();
        }
      }

      // Right front face (shadowed side + stone grain + vertical occlusion gradient)
      if (rightIdx !== maxDepthIdx) {
        ctx.fillStyle = pal.right;
        this.fillQuad(ctx, topPts[maxDepthIdx], topPts[rightIdx], botPts[rightIdx], botPts[maxDepthIdx]);
        if (this.quality === 'high' && this.stonePattern) {
          ctx.fillStyle = this.stonePattern;
          this.fillQuad(ctx, topPts[maxDepthIdx], topPts[rightIdx], botPts[rightIdx], botPts[maxDepthIdx]);
        }
        ctx.fillStyle = 'rgba(8, 10, 18, 0.1)';
        this.fillQuad(ctx, topPts[maxDepthIdx], topPts[rightIdx], botPts[rightIdx], botPts[maxDepthIdx]);
        if (b.decorative) {
          ctx.strokeStyle = 'rgba(8, 10, 18, 0.18)';
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(lerp(topPts[maxDepthIdx].sx, botPts[maxDepthIdx].sx, 0.5), lerp(topPts[maxDepthIdx].sy, botPts[maxDepthIdx].sy, 0.5));
          ctx.lineTo(lerp(topPts[rightIdx].sx, botPts[rightIdx].sx, 0.5), lerp(topPts[rightIdx].sy, botPts[rightIdx].sy, 0.5));
          ctx.stroke();
        }
      }

      // Cap face + procedural stone grain
      ctx.fillStyle = capSign > 0 ? pal.top : pal.bottom;
      this.fillQuad(ctx, topPts[0], topPts[1], topPts[2], topPts[3]);
      if (this.quality === 'high' && this.stonePattern) {
        ctx.fillStyle = this.stonePattern;
        this.fillQuad(ctx, topPts[0], topPts[1], topPts[2], topPts[3]);
      }

      // Subtle atmospheric depth fog on decorative / far-back blocks to lift playable path contrast
      if (b.decorative) {
        ctx.fillStyle = 'rgba(10, 14, 24, 0.18)';
        this.fillQuad(ctx, topPts[0], topPts[1], topPts[2], topPts[3]);
      } else {
        const depthSpan = this.metrics.maxDepth - this.metrics.minDepth;
        const farFactor = depthSpan > 0 ? 1 - clamp((blockDepth - this.metrics.minDepth) / depthSpan, 0, 1) : 0;
        if (farFactor > 0.2) {
          ctx.fillStyle = `rgba(12, 16, 28, ${(farFactor * 0.08).toFixed(3)})`;
          this.fillQuad(ctx, topPts[0], topPts[1], topPts[2], topPts[3]);
        }
      }

      const centerX = (topPts[0].sx + topPts[2].sx) * 0.5;
      const centerY = (topPts[0].sy + topPts[2].sy) * 0.5;

      // Neighbor-aware crease Ambient Occlusion along raised adjacent blocks
      if (!b.decorative && capSign > 0 && b.aoTop) {
        ctx.fillStyle = 'rgba(8, 10, 18, 0.18)';
        const aoDepth = 0.25;
        if (b.aoTop.nx) {
          this.fillQuadRaw(
            ctx,
            topPts[0].sx, topPts[0].sy,
            topPts[3].sx, topPts[3].sy,
            lerp(topPts[3].sx, centerX, aoDepth), lerp(topPts[3].sy, centerY, aoDepth),
            lerp(topPts[0].sx, centerX, aoDepth), lerp(topPts[0].sy, centerY, aoDepth)
          );
        }
        if (b.aoTop.px) {
          this.fillQuadRaw(
            ctx,
            topPts[1].sx, topPts[1].sy,
            topPts[2].sx, topPts[2].sy,
            lerp(topPts[2].sx, centerX, aoDepth), lerp(topPts[2].sy, centerY, aoDepth),
            lerp(topPts[1].sx, centerX, aoDepth), lerp(topPts[1].sy, centerY, aoDepth)
          );
        }
        if (b.aoTop.nz) {
          this.fillQuadRaw(
            ctx,
            topPts[0].sx, topPts[0].sy,
            topPts[1].sx, topPts[1].sy,
            lerp(topPts[1].sx, centerX, aoDepth), lerp(topPts[1].sy, centerY, aoDepth),
            lerp(topPts[0].sx, centerX, aoDepth), lerp(topPts[0].sy, centerY, aoDepth)
          );
        }
        if (b.aoTop.pz) {
          this.fillQuadRaw(
            ctx,
            topPts[3].sx, topPts[3].sy,
            topPts[2].sx, topPts[2].sy,
            lerp(topPts[2].sx, centerX, aoDepth), lerp(topPts[2].sy, centerY, aoDepth),
            lerp(topPts[3].sx, centerX, aoDepth), lerp(topPts[3].sy, centerY, aoDepth)
          );
        }
      }

      // Inner architectural bevel highlight on playable cap
      if (!b.decorative) {
        ctx.strokeStyle = capSign > 0 ? 'rgba(255, 255, 255, 0.22)' : 'rgba(160, 225, 240, 0.24)';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(lerp(topPts[0].sx, centerX, 0.14), lerp(topPts[0].sy, centerY, 0.14));
        ctx.lineTo(lerp(topPts[1].sx, centerX, 0.14), lerp(topPts[1].sy, centerY, 0.14));
        ctx.lineTo(lerp(topPts[2].sx, centerX, 0.14), lerp(topPts[2].sy, centerY, 0.14));
        ctx.lineTo(lerp(topPts[3].sx, centerX, 0.14), lerp(topPts[3].sy, centerY, 0.14));
        ctx.closePath();
        ctx.stroke();
      }

      // Crisp architectural rim highlight along front edges
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(topPts[leftIdx].sx, topPts[leftIdx].sy);
      ctx.lineTo(topPts[maxDepthIdx].sx, topPts[maxDepthIdx].sy);
      ctx.lineTo(topPts[rightIdx].sx, topPts[rightIdx].sy);
      ctx.stroke();

      // Vertical corner spine highlight + subtle AO darkening near bottom corner
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(topPts[maxDepthIdx].sx, topPts[maxDepthIdx].sy);
      ctx.lineTo(botPts[maxDepthIdx].sx, botPts[maxDepthIdx].sy);
      ctx.stroke();

      // Bridge glowing compass rune & activation flash
      if (b.bridge) {
        const center = this.projectInto(cx, topY, cz, this._scratchPtA);
        const pulseGlow = b.pulseGlow || 0;
        ctx.strokeStyle = pal.accent;
        ctx.globalAlpha = clamp((0.46 + pulseGlow * 0.5) * scale, 0, 1);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.ellipse(center.sx, center.sy, this.metrics.tileW * 0.34, this.metrics.tileH * 0.34, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(center.sx, center.sy, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = pal.accent;
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // Soft feathered overhang shadow if floating architecture sits above
      if (!b.decorative && capSign > 0 && b.overhang) {
        const center = this.projectInto(cx, topY, cz, this._scratchPtA);
        if (this.shadowSprite) {
          const sw = this.metrics.tileW * 1.15;
          const sh = this.metrics.tileH * 1.15;
          ctx.globalAlpha = 0.55;
          ctx.drawImage(this.shadowSprite, center.sx - sw * 0.5, center.sy - sh * 0.5, sw, sh);
          ctx.globalAlpha = 1;
        } else {
          ctx.fillStyle = 'rgba(8, 10, 18, 0.15)';
          ctx.beginPath();
          ctx.ellipse(center.sx, center.sy, this.metrics.tileW * 0.36, this.metrics.tileH * 0.36, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Feature on current visible face
      if (b.feature && b.feature.face === capSign) {
        this.drawFeature(ctx, b, topY, pal);
      }

      ctx.restore();
    }

    drawStairBlock(ctx, b, pal, yOffset) {
      const d = DIRS[b.dir];
      const steps = 4;
      const baseY = b.y - 0.5 + yOffset;

      for (let i = 0; i < steps; i++) {
        const t0 = -0.5 + i / steps;
        const t1 = -0.5 + (i + 1) / steps;
        const stepTopY = baseY + (i + 1) / steps;
        const stepBotY = baseY;

        let x0, x1, z0, z1;
        if (d.x !== 0) {
          const sx0 = b.x + d.x * t0;
          const sx1 = b.x + d.x * t1;
          x0 = Math.min(sx0, sx1);
          x1 = Math.max(sx0, sx1);
          z0 = b.z - 0.5;
          z1 = b.z + 0.5;
        } else {
          x0 = b.x - 0.5;
          x1 = b.x + 0.5;
          const sz0 = b.z + d.z * t0;
          const sz1 = b.z + d.z * t1;
          z0 = Math.min(sz0, sz1);
          z1 = Math.max(sz0, sz1);
        }

        this.drawBox(ctx, x0, x1, stepBotY, stepTopY, z0, z1, pal.stair, pal.left, pal.right);
      }
    }

    drawBox(ctx, x0, x1, y0, y1, z0, z1, topCol, leftCol, rightCol) {
      const capSign = this.gravAnim >= 0 ? 1 : -1;
      const topY = capSign > 0 ? y1 : y0;
      const botY = capSign > 0 ? y0 : y1;

      const topPts = this._topPts;
      const botPts = this._botPts;

      this.projectInto(x0, topY, z0, topPts[0]);
      this.projectInto(x1, topY, z0, topPts[1]);
      this.projectInto(x1, topY, z1, topPts[2]);
      this.projectInto(x0, topY, z1, topPts[3]);

      this.projectInto(x0, botY, z0, botPts[0]);
      this.projectInto(x1, botY, z0, botPts[1]);
      this.projectInto(x1, botY, z1, botPts[2]);
      this.projectInto(x0, botY, z1, botPts[3]);

      let maxDepthIdx = 0;
      let leftIdx = 0;
      let rightIdx = 0;
      for (let i = 1; i < 4; i++) {
        if (topPts[i].rx + topPts[i].rz > topPts[maxDepthIdx].rx + topPts[maxDepthIdx].rz) maxDepthIdx = i;
        if (topPts[i].sx < topPts[leftIdx].sx) leftIdx = i;
        if (topPts[i].sx > topPts[rightIdx].sx) rightIdx = i;
      }

      if (leftIdx !== maxDepthIdx) {
        ctx.fillStyle = leftCol;
        this.fillQuad(ctx, topPts[leftIdx], topPts[maxDepthIdx], botPts[maxDepthIdx], botPts[leftIdx]);
        if (this.quality === 'high' && this.stonePattern) {
          ctx.fillStyle = this.stonePattern;
          this.fillQuad(ctx, topPts[leftIdx], topPts[maxDepthIdx], botPts[maxDepthIdx], botPts[leftIdx]);
        }
      }
      if (rightIdx !== maxDepthIdx) {
        ctx.fillStyle = rightCol;
        this.fillQuad(ctx, topPts[maxDepthIdx], topPts[rightIdx], botPts[rightIdx], botPts[maxDepthIdx]);
        if (this.quality === 'high' && this.stonePattern) {
          ctx.fillStyle = this.stonePattern;
          this.fillQuad(ctx, topPts[maxDepthIdx], topPts[rightIdx], botPts[rightIdx], botPts[maxDepthIdx]);
        }
      }
      ctx.fillStyle = topCol;
      this.fillQuad(ctx, topPts[0], topPts[1], topPts[2], topPts[3]);
      if (this.quality === 'high' && this.stonePattern) {
        ctx.fillStyle = this.stonePattern;
        this.fillQuad(ctx, topPts[0], topPts[1], topPts[2], topPts[3]);
      }

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(topPts[leftIdx].sx, topPts[leftIdx].sy);
      ctx.lineTo(topPts[maxDepthIdx].sx, topPts[maxDepthIdx].sy);
      ctx.lineTo(topPts[rightIdx].sx, topPts[rightIdx].sy);
      ctx.stroke();
    }

    fillQuadRaw(ctx, x0, y0, x1, y1, x2, y2, x3, y3) {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.lineTo(x3, y3);
      ctx.closePath();
      ctx.fill();
    }

    fillQuad(ctx, p0, p1, p2, p3) {
      ctx.beginPath();
      ctx.moveTo(p0.sx, p0.sy);
      ctx.lineTo(p1.sx, p1.sy);
      ctx.lineTo(p2.sx, p2.sy);
      ctx.lineTo(p3.sx, p3.sy);
      ctx.closePath();
      ctx.fill();
    }

    drawFeature(ctx, b, surfaceY, pal) {
      const f = b.feature;
      const center = this.projectInto(b.x, surfaceY, b.z, this._scratchPtA);
      const { tileW, tileH } = this.metrics;

      if (f.type === 'switch') {
        const pulse = 0.74 + 0.26 * Math.sin(this.time * 3);
        const col = f.activated ? pal.cyan : pal.accent;
        const anim = f.anim || 0;
        ctx.save();

        // Soft glowing light pool cast onto stone
        const glowSpr = f.activated ? this.cyanGlowSprite : this.warmGlowSprite;
        if (glowSpr) {
          ctx.globalAlpha = (f.activated ? 0.55 : 0.45 * pulse);
          ctx.drawImage(glowSpr, center.sx - tileW * 0.72, center.sy - tileH * 0.72, tileW * 1.44, tileH * 1.44);
        }

        // Recessed carved plinth ring
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = 'rgba(10, 14, 24, 0.25)';
        ctx.beginPath();
        ctx.ellipse(center.sx, center.sy, tileW * 0.42, tileH * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(center.sx, center.sy, tileW * 0.42, tileH * 0.42, 0, 0, Math.PI * 2);
        ctx.stroke();

        // 3D faceted crystal that descends into stone socket when activated
        const idleFloat = 9 + Math.sin(this.time * 2.8) * 3;
        const floatY = lerp(idleFloat, 1.5, anim);
        const cy = center.sy - floatY;

        // Soft crystal ground shadow
        if (this.shadowSprite && anim < 0.9) {
          ctx.globalAlpha = 0.45 * (1 - anim * 0.6);
          ctx.drawImage(this.shadowSprite, center.sx - 10, center.sy - 5, 20, 10);
        }

        // Left lit crystal facet & right shaded facet
        ctx.globalAlpha = f.activated ? 0.94 : 0.92 * pulse;
        ctx.fillStyle = f.activated ? '#c6f8fc' : '#fff0cf';
        ctx.beginPath();
        ctx.moveTo(center.sx, cy - 11);
        ctx.lineTo(center.sx, cy + 7);
        ctx.lineTo(center.sx - 7, cy);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(center.sx, cy - 11);
        ctx.lineTo(center.sx + 7, cy);
        ctx.lineTo(center.sx, cy + 7);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(center.sx, cy - 11);
        ctx.lineTo(center.sx + 7, cy);
        ctx.lineTo(center.sx, cy + 7);
        ctx.lineTo(center.sx - 7, cy);
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      } else if (f.type === 'gravity') {
        const hover = 14 + Math.sin(this.time * 2.6) * 3;
        const pulse = 0.72 + 0.28 * Math.sin(this.time * 3.4);
        ctx.save();

        if (this.cyanGlowSprite) {
          ctx.globalAlpha = 0.55 * pulse;
          ctx.drawImage(this.cyanGlowSprite, center.sx - tileW * 0.78, center.sy - tileH * 0.78, tileW * 1.56, tileH * 1.56);
        }

        // Recessed stone glyph socket
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = 'rgba(8, 14, 24, 0.28)';
        ctx.beginPath();
        ctx.ellipse(center.sx, center.sy, tileW * 0.45, tileH * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = pal.cyan;
        ctx.lineWidth = 1.8;
        ctx.stroke();

        // Orbiting astrolabe ring
        ctx.globalAlpha = 0.52;
        ctx.beginPath();
        ctx.ellipse(
          center.sx,
          center.sy - hover,
          12,
          4.4,
          Math.sin(this.time * 1.4) * 0.35,
          0,
          Math.PI * 2
        );
        ctx.stroke();

        // 3D faceted floating prism
        const w = Math.abs(Math.cos(this.time * 1.8)) * 8 + 2.4;
        const cy = center.sy - hover;
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = 'rgba(205, 250, 255, 0.65)';
        ctx.beginPath();
        ctx.moveTo(center.sx, cy - 14);
        ctx.lineTo(center.sx, cy + 12);
        ctx.lineTo(center.sx - w, cy);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = 'rgba(72, 185, 200, 0.55)';
        ctx.beginPath();
        ctx.moveTo(center.sx, cy - 14);
        ctx.lineTo(center.sx + w, cy);
        ctx.lineTo(center.sx, cy + 12);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = pal.cyan;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(center.sx, cy - 14);
        ctx.lineTo(center.sx + w, cy);
        ctx.lineTo(center.sx, cy + 12);
        ctx.lineTo(center.sx - w, cy);
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      } else if (f.type === 'door') {
        const openT = f.anim || 0;
        const shakeX = f.shake ? Math.sin(this.time * 48) * f.shake * 3.5 : 0;
        const archH = tileH * 2.05;
        const archW = tileW * 0.48;
        const pulse = this.reducedMotion ? 0.85 : 0.72 + 0.28 * Math.sin(this.time * 2.6);
        ctx.save();
        ctx.translate(shakeX, 0);

        // Amber light spill onto tile & surrounding edges
        if (this.warmGlowSprite) {
          ctx.globalAlpha = (1 - openT * 0.6) * 0.75 * pulse;
          ctx.drawImage(this.warmGlowSprite, center.sx - tileW * 1.1, center.sy - tileH * 1.0, tileW * 2.2, tileH * 2.0);
          ctx.globalAlpha = 1;
        }

        // Soft cast shadow on tile behind arch
        if (this.shadowSprite) {
          ctx.globalAlpha = 0.45;
          ctx.drawImage(this.shadowSprite, center.sx - archW * 1.1, center.sy - 6, archW * 2.2, 14);
          ctx.globalAlpha = 1;
        }

        // Extruded 3D arch depth shadow frame
        ctx.strokeStyle = pal.right;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(center.sx - archW + 2.5, center.sy + 2);
        ctx.lineTo(center.sx - archW + 2.5, center.sy - archH * 0.65);
        ctx.arc(center.sx + 2.5, center.sy - archH * 0.65, archW, Math.PI, 0);
        ctx.lineTo(center.sx + archW + 2.5, center.sy + 2);
        ctx.stroke();

        // Lit stone arch front frame with warm amber rim
        ctx.strokeStyle = openT > 0.5 ? pal.top : pal.door;
        ctx.lineWidth = 4.2;
        ctx.beginPath();
        ctx.moveTo(center.sx - archW, center.sy + 2);
        ctx.lineTo(center.sx - archW, center.sy - archH * 0.65);
        ctx.arc(center.sx, center.sy - archH * 0.65, archW, Math.PI, 0);
        ctx.lineTo(center.sx + archW, center.sy + 2);
        ctx.stroke();

        // Barrier gate slides/dissolves upward
        if (openT < 0.97) {
          ctx.globalAlpha = 1 - openT;
          const lift = openT * archH * 0.5;
          const gateGrad = ctx.createLinearGradient(0, center.sy - archH - lift, 0, center.sy - lift);
          gateGrad.addColorStop(0, 'rgba(255, 212, 142, 0.64)');
          gateGrad.addColorStop(1, 'rgba(225, 140, 62, 0.36)');
          ctx.fillStyle = gateGrad;
          ctx.beginPath();
          ctx.arc(center.sx, center.sy - archH * 0.65 - lift, archW - 2.5, Math.PI, 0);
          ctx.lineTo(center.sx + archW - 2.5, center.sy + 1 - lift);
          ctx.lineTo(center.sx - archW + 2.5, center.sy + 1 - lift);
          ctx.closePath();
          ctx.fill();

          ctx.strokeStyle = pal.door;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(center.sx, center.sy - archH * 0.38 - lift, 4.8, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      } else if (f.type === 'wrongDoor') {
        const shakeX = f.shake ? Math.sin(this.time * 48) * f.shake * 4 : 0;
        const archH = tileH * 1.9;
        const archW = tileW * 0.45;
        const pulse = this.reducedMotion ? 0.85 : 0.72 + 0.28 * Math.sin(this.time * 2.3 + b._id);
        ctx.save();
        ctx.translate(shakeX, 0);

        // Amber light spill onto tile and adjacent edges
        if (!f.mirageUsed && this.warmGlowSprite) {
          ctx.globalAlpha = 0.72 * pulse;
          ctx.drawImage(this.warmGlowSprite, center.sx - tileW * 1.15, center.sy - tileH * 1.05, tileW * 2.3, tileH * 2.1);
        }

        ctx.globalAlpha = f.mirageUsed ? 0.34 : 0.94;

        ctx.strokeStyle = pal.right;
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(center.sx - archW + 2, center.sy + 2);
        ctx.lineTo(center.sx - archW + 2, center.sy - archH * 0.62);
        ctx.arc(center.sx + 2, center.sy - archH * 0.62, archW, Math.PI, 0);
        ctx.lineTo(center.sx + archW + 2, center.sy + 2);
        ctx.stroke();

        ctx.strokeStyle = f.mirageUsed ? pal.mirage : pal.door;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(center.sx - archW, center.sy + 2);
        ctx.lineTo(center.sx - archW, center.sy - archH * 0.62);
        ctx.arc(center.sx, center.sy - archH * 0.62, archW, Math.PI, 0);
        ctx.lineTo(center.sx + archW, center.sy + 2);
        ctx.stroke();

        const grad = ctx.createLinearGradient(0, center.sy - archH, 0, center.sy);
        grad.addColorStop(0, f.mirageUsed ? 'rgba(216,130,150,0.08)' : 'rgba(243,214,164,0.24)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(center.sx, center.sy - archH * 0.62, archW - 2, Math.PI, 0);
        ctx.lineTo(center.sx + archW - 2, center.sy + 1);
        ctx.lineTo(center.sx - archW + 2, center.sy + 1);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else if (f.type === 'exit') {
        const pulse = 0.78 + 0.22 * Math.sin(this.time * 2.5);
        const archH = tileH * 2.25;
        const archW = tileW * 0.5;
        ctx.save();

        // Warm additive-style floor light pool spilling onto nearby tiles
        if (this.warmGlowSprite) {
          ctx.globalAlpha = 0.85 * pulse;
          ctx.drawImage(this.warmGlowSprite, center.sx - tileW * 1.25, center.sy - tileH * 1.1, tileW * 2.5, tileH * 2.2);
          ctx.globalAlpha = 1;
        }

        // Carved stone dais ring
        ctx.fillStyle = `rgba(243, 214, 164, ${(0.25 * pulse).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(center.sx, center.sy, tileW * 0.54, tileH * 0.54, 0, 0, Math.PI * 2);
        ctx.fill();

        // Extruded stone arch shadow
        ctx.strokeStyle = pal.right;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(center.sx - archW + 2.5, center.sy + 2);
        ctx.lineTo(center.sx - archW + 2.5, center.sy - archH * 0.65);
        ctx.arc(center.sx + 2.5, center.sy - archH * 0.65, archW, Math.PI, 0);
        ctx.lineTo(center.sx + archW + 2.5, center.sy + 2);
        ctx.stroke();

        // Volumetric light pillar inside archway
        const beam = ctx.createLinearGradient(0, center.sy - archH * 1.35, 0, center.sy);
        beam.addColorStop(0, 'rgba(255, 240, 200, 0)');
        beam.addColorStop(0.4, `rgba(255, 232, 185, ${(0.42 * pulse).toFixed(3)})`);
        beam.addColorStop(1, `rgba(255, 246, 224, ${(0.84 * pulse).toFixed(3)})`);
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.arc(center.sx, center.sy - archH * 0.65, archW - 2, Math.PI, 0);
        ctx.lineTo(center.sx + archW - 2, center.sy + 1);
        ctx.lineTo(center.sx - archW + 2, center.sy + 1);
        ctx.closePath();
        ctx.fill();

        // Rising inner portal embers
        for (let k = 0; k < 4; k++) {
          const rise = (this.time * 0.55 + k * 0.25) % 1;
          const py = center.sy - rise * archH * 0.98;
          const px = center.sx + Math.sin(this.time * 2 + k * 1.9) * (archW * 0.36);
          ctx.fillStyle = '#fff9ea';
          ctx.globalAlpha = (1 - rise) * 0.72;
          ctx.beginPath();
          ctx.arc(px, py, 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        // Lit stone arch frame
        ctx.strokeStyle = pal.accent;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(center.sx - archW, center.sy + 2);
        ctx.lineTo(center.sx - archW, center.sy - archH * 0.65);
        ctx.arc(center.sx, center.sy - archH * 0.65, archW, Math.PI, 0);
        ctx.lineTo(center.sx + archW, center.sy + 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    drawPlayer(ctx, pal) {
      let surfaceOffset = this.gravAnim * 0.5;
      if (this.gravTransition) {
        const ease = easeInOutCubic(this.gravTransition.t);
        surfaceOffset = lerp(this.gravTransition.fromSurface, this.gravTransition.toSurface, ease);
      } else {
        const curTile = this.getBlock(this.player.x, this.player.y, this.player.z);
        if (curTile && curTile.kind === 'stair' && !this.player.moving) {
          surfaceOffset = 0.15;
        } else if (this.player.moving) {
          const fromTile = this.getBlock(this.player.fromX, this.player.fromY, this.player.fromZ);
          const toTile = this.getBlock(this.player.toX, this.player.toY, this.player.toZ);
          const fOff = fromTile && fromTile.kind === 'stair' ? 0.15 : this.gravity * 0.5;
          const tOff = toTile && toTile.kind === 'stair' ? 0.15 : this.gravity * 0.5;
          surfaceOffset = lerp(fOff, tOff, this.player.moveT);
        }
      }

      const pos = this.projectInto(
        this.player.renderX,
        this.player.renderY + surfaceOffset,
        this.player.renderZ,
        this._scratchPtA
      );

      const scale = Math.max(0.7, this.metrics.tileH / 18);

      const strideBob = this.player.moving
        ? Math.abs(Math.sin(this.player.moveT * Math.PI)) * 4.4 * scale
        : Math.sin(this.player.bobPhase) * 1.3 * scale;

      let squashY = 1;
      let squashX = 1;
      if (this.player.anticipation > 0) {
        const a = Math.sin(this.player.anticipation * Math.PI);
        squashY -= a * 0.08;
        squashX += a * 0.06;
      }
      if (this.player.landingBounce > 0) {
        const b = Math.sin(this.player.landingBounce * Math.PI) * this.player.landingBounce;
        squashY -= b * 0.13;
        squashX += b * 0.1;
      }
      if (this.gravTransition) {
        const stretch = Math.sin(this.gravTransition.t * Math.PI) * 0.18;
        squashY += stretch;
        squashX -= stretch * 0.5;
      }

      const sway = this.player.moving ? Math.sin(this.player.walkPhase) * 1.1 * scale : 0;

      ctx.save();
      ctx.translate(pos.sx, pos.sy);

      // Soft feathered ground contact shadow
      const shadowFade = this.gravTransition
        ? 1 - Math.sin(this.gravTransition.t * Math.PI) * 0.65
        : 1 - (strideBob / (8 * scale)) * 0.25;
      if (this.shadowSprite) {
        const sw = 24 * scale * shadowFade;
        const sh = 12 * scale * shadowFade;
        ctx.globalAlpha = 0.8 * shadowFade;
        ctx.drawImage(this.shadowSprite, -sw * 0.5, -sh * 0.42, sw, sh);
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = `rgba(0, 0, 0, ${(0.3 * shadowFade).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(0, 1, 9 * scale * shadowFade, 4.5 * scale * shadowFade, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.translate(0, -strideBob);
      ctx.rotate(this.player.leanX);
      ctx.scale(squashX, squashY);

      // 3D shaded cloak with directional key light from left
      const cloakGrad = ctx.createLinearGradient(-9.5 * scale, -18 * scale, 9.5 * scale, 0);
      cloakGrad.addColorStop(0, '#ffffff');
      cloakGrad.addColorStop(0.45, '#f2ede4');
      cloakGrad.addColorStop(1, '#b8aea2');
      ctx.fillStyle = cloakGrad;
      ctx.beginPath();
      ctx.moveTo(0, -24 * scale);
      ctx.lineTo(9.5 * scale - sway * 0.4, -2 * scale);
      ctx.quadraticCurveTo(0, 2 * scale, -9.5 * scale - sway * 0.4, -2 * scale);
      ctx.closePath();
      ctx.fill();

      // Subtle shaded back fold & hem accent
      ctx.fillStyle = 'rgba(70, 64, 72, 0.16)';
      ctx.beginPath();
      ctx.moveTo(0, -24 * scale);
      ctx.lineTo(9.5 * scale - sway * 0.4, -2 * scale);
      ctx.quadraticCurveTo(4 * scale, 0.5 * scale, 0.5 * scale, 0);
      ctx.closePath();
      ctx.fill();

      // Soft neck shadow cast by hood onto cloak collar
      ctx.fillStyle = 'rgba(18, 22, 34, 0.22)';
      ctx.beginPath();
      ctx.ellipse(0, -19.5 * scale, 4.2 * scale, 1.5 * scale, 0, 0, Math.PI * 2);
      ctx.fill();

      // Head / velvet hood with subtle rim sheen
      const hoodGrad = ctx.createRadialGradient(-1.5 * scale, -25.5 * scale, 0.5 * scale, 0, -24 * scale, 5.2 * scale);
      hoodGrad.addColorStop(0, '#32384e');
      hoodGrad.addColorStop(1, '#141722');
      ctx.fillStyle = hoodGrad;
      ctx.beginPath();
      ctx.arc(0, -24 * scale, 4.8 * scale, 0, Math.PI * 2);
      ctx.fill();

      // Smoothly turning glowing eye/visor with soft halo
      const eyeX = this.player.facingAnim * 1.9 * scale;
      const eyeY = -24 * scale;
      ctx.fillStyle = pal.accent;
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.arc(eyeX, eyeY, 2.8 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(eyeX, eyeY, 1.55 * scale, 0, Math.PI * 2);
      ctx.fill();

      // 3D two-tone conical crown (lit left facet, shaded right facet)
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, -37.5 * scale);
      ctx.lineTo(0, -26 * scale);
      ctx.lineTo(-5.6 * scale, -26 * scale);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#d4cdc2';
      ctx.beginPath();
      ctx.moveTo(0, -37.5 * scale);
      ctx.lineTo(5.6 * scale, -26 * scale);
      ctx.lineTo(0, -26 * scale);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
    }
  }

  global.ImpossibleEngine = ImpossibleEngine;
})(window);
