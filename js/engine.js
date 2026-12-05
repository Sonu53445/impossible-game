(function (global) {
  'use strict';

  const DIRS = {
    '+x': { x: 1, z: 0 },
    '-x': { x: -1, z: 0 },
    '+z': { x: 0, z: 1 },
    '-z': { x: 0, z: -1 }
  };

  function keyOf(x, y, z) {
    return `${x},${y},${z}`;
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

      this.gravity = 1; // 1 normal, -1 inverted
      this.gravAnim = 1;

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
        moving: false,
        facing: 1,
        bobPhase: 0
      };

      this.moveQueue = [];
      this.pendingGoal = null;
      this.perspectiveEdges = [];
      this.prevPerspectiveCount = 0;

      this.steps = 0;
      this.rotations = 0;
      this.completed = false;
      this.paused = false;
      this.time = 0;

      this.particles = [];
      this.ripples = [];
      this.ambientMotes = Array.from({ length: 26 }, () => ({
        x: Math.random(),
        y: Math.random(),
        r: 0.8 + Math.random() * 1.8,
        speed: 0.008 + Math.random() * 0.018,
        alpha: 0.12 + Math.random() * 0.25,
        phase: Math.random() * Math.PI * 2
      }));

      this.metrics = {
        width: 800,
        height: 600,
        dpr: 1,
        tileW: 36,
        tileH: 18,
        tileZ: 36,
        originX: 400,
        originY: 300,
        centerX: 0,
        centerY: 0,
        centerZ: 0
      };

      this.touchReserveBottom = 0;
    }

    setTouchReserve(px) {
      this.touchReserveBottom = px;
      this.computeLayout();
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      this.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      this.metrics.width = rect.width;
      this.metrics.height = rect.height;
      this.metrics.dpr = dpr;
      this.computeLayout();
    }

    loadLevel(levelDef) {
      this.level = levelDef;
      this.blocks = levelDef.blocks.map((b, i) => {
        const clone = JSON.parse(JSON.stringify(b));
        clone._id = i;
        clone.bridgeAnim = clone.active ? 1 : 0;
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

      this.gravity = levelDef.startGravity || 1;
      this.gravAnim = this.gravity;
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
        moving: false,
        facing: 1,
        bobPhase: 0
      };

      this.moveQueue = [];
      this.steps = 0;
      this.rotations = 0;
      this.completed = false;
      this.particles = [];
      this.ripples = [];
      this.prevPerspectiveCount = 0;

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

      this.computeLayout();
      this.refreshPerspectiveEdges(true);
      this.notifyContext();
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

      // Find worst-case isometric span across all 4 rotations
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
          minU = Math.min(minU, u - 1.2);
          maxU = Math.max(maxU, u + 1.2);
          minV = Math.min(minV, v - 2.6, vInv - 2.6);
          maxV = Math.max(maxV, v + 3.0, vInv + 3.0);
        }
        maxSpanU = Math.max(maxSpanU, maxU - minU);
        maxSpanV = Math.max(maxSpanV, maxV - minV);
      }

      const tileWByW = availW / (maxSpanU + 1.2);
      const tileHByH = availH / (maxSpanV + 1.2);
      const tileH = Math.max(11, Math.min(26, Math.min(tileWByW / 2, tileHByH)));

      this.metrics.tileH = tileH;
      this.metrics.tileW = tileH * 2;
      this.metrics.tileZ = tileH * 2;
      this.metrics.originX = width / 2;
      this.metrics.originY = topPad + availH * 0.52;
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

    project(x, y, z) {
      const p = this.rotatePoint(x, y, z);
      const { tileW, tileH, tileZ, originX, originY } = this.metrics;
      return {
        sx: originX + (p.rx - p.rz) * tileW,
        sy: originY + (p.rx + p.rz) * tileH - this.gravAnim * p.ry * tileZ,
        rx: p.rx,
        ry: p.ry,
        rz: p.rz,
        depth: p.rx + p.rz + this.gravAnim * p.ry
      };
    }

    isRotationSettled() {
      return Math.abs(this.targetRotAngle - this.rotAngle) < 0.02;
    }

    isGravitySettled() {
      return Math.abs(this.gravity - this.gravAnim) < 0.02;
    }

    isWalkableBlock(b, grav = this.gravity) {
      if (!b || !b.active || b.decorative) return false;
      if (b.kind === 'stair' && grav !== 1) return false;

      // Check solid block blocking the walkable face
      const blocker = this.getBlock(b.x, b.y + grav, b.z);
      if (blocker && blocker.active) {
        // Exception: a stair sits above the entry block? No, stair is adjacent horizontally.
        return false;
      }

      // Locked closed door blocks walking ONTO that tile
      if (b.feature && b.feature.type === 'door' && b.feature.face === grav && !b.feature.open) {
        return false;
      }

      return true;
    }

    getScreenGridCoords(b, rot = this.rot, grav = this.gravity) {
      // Exact integer relative coords (avoid float rounding issues)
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
        // Same (u, v) covers walkable face directly; (u, v - 2) drops front wall over walkable face
        if (og.u === tg.u && (og.v === tg.v || og.v === tg.v - 2)) {
          return true;
        }
      }
      return false;
    }

    refreshPerspectiveEdges(silent = false) {
      this.perspectiveEdges = [];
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

          // Skip if already normal 3D neighbors
          if (this.arePhysicalNeighbors(a, b)) continue;

          const du = Math.abs(ia.g.u - ib.g.u);
          const dv = Math.abs(ia.g.v - ib.g.v);
          if (du !== 1 || dv !== 1) continue;

          // Check stair axis compatibility if either is a stair
          if (a.kind === 'stair' || b.kind === 'stair') continue;

          const upper = ia.g.v < ib.g.v ? { b: a, g: ia.g } : { b: b, g: ib.g };
          const lower = ia.g.v < ib.g.v ? { b: b, g: ib.g } : { b: a, g: ia.g };

          if (upper.g.depth < lower.g.depth) {
            this.perspectiveEdges.push([a, b]);
          }
        }
      }

      if (!silent && this.perspectiveEdges.length > this.prevPerspectiveCount) {
        if (this.audio) this.audio.playIllusionAlign();
        // Emit subtle sparkle along newly aligned edges
        for (const [a, b] of this.perspectiveEdges) {
          const pa = this.project(a.x, a.y + this.gravity * 0.5, a.z);
          const pb = this.project(b.x, b.y + this.gravity * 0.5, b.z);
          this.spawnSparkles((pa.sx + pb.sx) / 2, (pa.sy + pb.sy) / 2, this.level.palette.accent, 8);
        }
      }
      this.prevPerspectiveCount = this.perspectiveEdges.length;
    }

    arePhysicalNeighbors(a, b) {
      if (a.kind === 'block' && b.kind === 'block') {
        return a.y === b.y && Math.abs(a.x - b.x) + Math.abs(a.z - b.z) === 1;
      }
      // Stair <-> Block or Stair <-> Stair
      const checkStairTo = (st, other) => {
        const d = DIRS[st.dir];
        // High end (+dir, same y)
        if (other.x === st.x + d.x && other.z === st.z + d.z) {
          if (other.kind === 'block' && other.y === st.y) return true;
          if (other.kind === 'stair' && other.dir === st.dir && other.y === st.y + 1) return true;
        }
        // Low end (-dir, y - 1)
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

    rotate(delta) {
      if (this.completed || this.paused) return;
      this.moveQueue = [];
      this.rot = (((this.rot + delta) % 4) + 4) % 4;
      this.targetRotAngle += (delta * Math.PI) / 2;
      this.rotations++;
      if (this.audio) this.audio.playRotate(delta);
      this.notifyContext();
    }

    moveScreenDirection(dirKey) {
      // dirKey: 'ne' (W/Up), 'sw' (S/Down), 'nw' (A/Left), 'se' (D/Right)
      if (this.completed || this.paused || this.player.moving) return;
      const cur = this.getBlock(this.player.x, this.player.y, this.player.z);
      if (!cur) return;

      const targetDelta = {
        ne: { du: 1, dv: -1 },
        sw: { du: -1, dv: 1 },
        nw: { du: -1, dv: -1 },
        se: { du: 1, dv: 1 }
      }[dirKey];
      if (!targetDelta) return;

      const curG = this.getScreenGridCoords(cur);
      const neighbors = this.getNeighbors(cur);

      // Find neighbor matching exact screen (du, dv)
      let match = null;
      for (const n of neighbors) {
        const ng = this.getScreenGridCoords(n.tile);
        const du = Math.sign(ng.u - curG.u);
        const dv = Math.sign(ng.v - curG.v);
        if (du === targetDelta.du && dv === targetDelta.dv) {
          match = n.tile;
          break;
        }
      }

      if (match) {
        this.moveQueue = [match];
        this.stepNext();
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
      const rect = this.canvas.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;

      // Pick the closest front-most walkable tile whose top diamond contains (px, py)
      const candidates = [];
      for (const b of this.blocks) {
        if (!this.isWalkableBlock(b)) continue;
        if (this.isFaceOccluded(b)) continue;
        const p = this.project(b.x, b.y + this.gravity * 0.5, b.z);
        const { tileW, tileH } = this.metrics;
        const dx = Math.abs(px - p.sx) / tileW;
        const dy = Math.abs(py - p.sy) / tileH;
        if (dx + dy <= 1.08) {
          candidates.push({ b, depth: p.depth, dist: dx + dy });
        }
      }

      if (!candidates.length) return;
      candidates.sort((a, b) => b.depth - a.depth || a.dist - b.dist);
      const target = candidates[0].b;

      const cur = this.getBlock(this.player.x, this.player.y, this.player.z);
      if (!cur) return;

      if (target === cur) {
        this.interact();
        return;
      }

      const path = this.findPath(cur, target);
      if (path && path.length > 0) {
        this.moveQueue = path;
        if (!this.player.moving) this.stepNext();
      } else {
        // Gentle ripple feedback that tile isn't reachable yet
        const tp = this.project(target.x, target.y + this.gravity * 0.5, target.z);
        this.ripples.push({ x: tp.sx, y: tp.sy, r: 4, maxR: 26, alpha: 0.7, color: '#ffffff' });
      }
    }

    stepNext() {
      if (!this.moveQueue.length || this.completed) {
        this.player.moving = false;
        this.onArrived();
        return;
      }

      const next = this.moveQueue.shift();
      this.player.fromX = this.player.x;
      this.player.fromY = this.player.y;
      this.player.fromZ = this.player.z;
      this.player.toX = next.x;
      this.player.toY = next.y;
      this.player.toZ = next.z;
      this.player.x = next.x;
      this.player.y = next.y;
      this.player.z = next.z;
      this.player.moveT = 0;
      this.player.moving = true;
      this.steps++;

      const pFrom = this.project(this.player.fromX, this.player.fromY, this.player.fromZ);
      const pTo = this.project(this.player.toX, this.player.toY, this.player.toZ);
      if (Math.abs(pTo.sx - pFrom.sx) > 1) {
        this.player.facing = pTo.sx >= pFrom.sx ? 1 : -1;
      }

      if (this.audio) this.audio.playStep(next.kind === 'stair');
    }

    onArrived() {
      const tile = this.getBlock(this.player.x, this.player.y, this.player.z);
      if (!tile) return;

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

      // Check adjacent locked/unlocked door
      for (const n of this.getNeighbors(tile)) {
        const f = n.tile.feature;
        if (f && f.type === 'door' && f.face === this.gravity && !f.open) {
          return { tile: n.tile, feature: f };
        }
      }
      return null;
    }

    interact() {
      if (this.completed || this.paused || this.player.moving) return;
      const target = this.getInteractableAtPlayer();
      if (!target) return;

      const { tile, feature } = target;
      const p = this.project(tile.x, tile.y + this.gravity * 0.5, tile.z);

      if (feature.type === 'switch' && !feature.activated) {
        feature.activated = true;
        if (this.audio) this.audio.playSwitch();
        this.spawnSparkles(p.sx, p.sy, this.level.palette.accent, 16);
        this.ripples.push({ x: p.sx, y: p.sy, r: 6, maxR: 52, alpha: 0.9, color: this.level.palette.accent });

        // Activate targets
        for (const tTag of feature.targets || []) {
          for (const b of this.blocks) {
            if (b.tag === tTag) {
              b.active = true;
            }
            if (b.feature && (b.tag === tTag || b.feature.tag === tTag)) {
              if (b.feature.type === 'door') {
                b.feature.locked = false;
                b.feature.open = true;
                if (this.audio) this.audio.playDoorOpen();
              }
            }
          }
        }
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
        this.ripples.push({ x: p.sx, y: p.sy, r: 6, maxR: 44, alpha: 0.85, color: this.level.palette.mirage });
        if (this.callbacks.onMessage) {
          this.callbacks.onMessage('A hollow mirage. Seek the true exit from another angle.');
        }
        this.notifyContext();
      } else if (feature.type === 'door') {
        if (feature.locked) {
          if (this.audio) this.audio.playWrongDoor();
          if (this.callbacks.onMessage) this.callbacks.onMessage('Sealed. Find the Keystone first.');
        } else {
          feature.open = true;
          if (this.audio) this.audio.playDoorOpen();
        }
        this.notifyContext();
      }
    }

    flipGravity(originTile) {
      const nextGrav = -this.gravity;
      // Search along nextGrav*... wait: if flipping from +1 to -1, player travels UP (+y) to hit underside of lowest block with y > originTile.y!
      // If flipping from -1 to +1, player travels DOWN (-y) to hit topside of highest block with y < originTile.y!
      const dirY = -nextGrav; // +1 when gravity becomes -1; -1 when gravity becomes +1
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

      const p = this.project(originTile.x, originTile.y, originTile.z);
      this.spawnSparkles(p.sx, p.sy, this.level.palette.cyan, 18);
      this.ripples.push({ x: p.sx, y: p.sy, r: 8, maxR: 60, alpha: 0.9, color: this.level.palette.cyan });

      this.moveQueue = [];
      this.player.x = landing.x;
      this.player.y = landing.y;
      this.player.z = landing.z;
      this.player.fromX = landing.x;
      this.player.fromY = landing.y;
      this.player.fromZ = landing.z;
      this.player.toX = landing.x;
      this.player.toY = landing.y;
      this.player.toZ = landing.z;
      this.player.renderX = landing.x;
      this.player.renderY = landing.y;
      this.player.renderZ = landing.z;
      this.player.moving = false;
      this.player.moveT = 1;

      this.refreshPerspectiveEdges(true);
      this.notifyContext();
    }

    triggerComplete() {
      if (this.completed) return;
      this.completed = true;
      if (this.audio) this.audio.playComplete();
      const p = this.project(this.player.x, this.player.y + this.gravity * 0.5, this.player.z);
      this.spawnSparkles(p.sx, p.sy - 12, this.level.palette.accent, 28);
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
      this.callbacks.onContextChange({
        rot: this.rot,
        gravity: this.gravity,
        perspectiveCount: this.perspectiveEdges.length,
        canInteract: Boolean(interactable),
        interactLabel: interactable ? interactable.feature.label || 'Interact' : ''
      });
    }

    spawnSparkles(x, y, color, count = 12) {
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
        const spd = 25 + Math.random() * 55;
        this.particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 12,
          life: 0,
          maxLife: 0.5 + Math.random() * 0.45,
          r: 1.5 + Math.random() * 2.2,
          color
        });
      }
    }

    update(dt) {
      if (this.paused || !this.level) return;
      this.time += dt;

      // Smooth camera rotation
      const rotDiff = this.targetRotAngle - this.rotAngle;
      if (Math.abs(rotDiff) > 0.001) {
        this.rotAngle += rotDiff * Math.min(1, dt * 11);
        if (Math.abs(this.targetRotAngle - this.rotAngle) <= 0.002) {
          this.rotAngle = this.targetRotAngle;
          this.refreshPerspectiveEdges(false);
          this.notifyContext();
        }
      }

      // Smooth gravity inversion
      const gravDiff = this.gravity - this.gravAnim;
      if (Math.abs(gravDiff) > 0.001) {
        this.gravAnim += gravDiff * Math.min(1, dt * 7.5);
        if (Math.abs(this.gravity - this.gravAnim) <= 0.003) {
          this.gravAnim = this.gravity;
          this.refreshPerspectiveEdges(false);
          this.notifyContext();
        }
      }

      // Animate bridges, doors, mirage shake
      for (const b of this.blocks) {
        const targetBridge = b.active ? 1 : 0;
        b.bridgeAnim += (targetBridge - b.bridgeAnim) * Math.min(1, dt * 9);
        if (b.feature) {
          const targetOpen = b.feature.open || b.feature.activated ? 1 : 0;
          b.feature.anim += (targetOpen - b.feature.anim) * Math.min(1, dt * 8);
          if (b.feature.shake > 0) {
            b.feature.shake = Math.max(0, b.feature.shake - dt * 3);
          }
        }
      }

      // Player movement interpolation
      if (this.player.moving) {
        this.player.moveT += dt * 5.2;
        if (this.player.moveT >= 1) {
          this.player.renderX = this.player.toX;
          this.player.renderY = this.player.toY;
          this.player.renderZ = this.player.toZ;
          this.stepNext();
        } else {
          const t = this.player.moveT;
          const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
          this.player.renderX = this.player.fromX + (this.player.toX - this.player.fromX) * ease;
          this.player.renderY = this.player.fromY + (this.player.toY - this.player.fromY) * ease;
          this.player.renderZ = this.player.fromZ + (this.player.toZ - this.player.fromZ) * ease;
        }
      } else {
        this.player.bobPhase += dt * 3;
      }

      // Update particles & ripples
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.96;
        p.vy *= 0.96;
        if (p.life >= p.maxLife) this.particles.splice(i, 1);
      }

      for (let i = this.ripples.length - 1; i >= 0; i--) {
        const rp = this.ripples[i];
        rp.r += (rp.maxR - rp.r) * Math.min(1, dt * 6);
        rp.alpha -= dt * 1.4;
        if (rp.alpha <= 0) this.ripples.splice(i, 1);
      }

      // Ambient motes
      for (const m of this.ambientMotes) {
        m.y -= m.speed * dt * this.gravity;
        if (m.y < -0.05) m.y = 1.05;
        if (m.y > 1.05) m.y = -0.05;
      }
    }

    render() {
      const ctx = this.ctx;
      const { width, height, dpr } = this.metrics;
      ctx.save();
      ctx.scale(dpr, dpr);

      const pal = this.level ? this.level.palette : {
        bgTop: '#131724',
        bgBottom: '#232033',
        glow: 'rgba(243,214,164,0.14)'
      };

      // Background atmospheric gradient
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      if (this.gravAnim < 0) {
        bgGrad.addColorStop(0, pal.bgBottom);
        bgGrad.addColorStop(1, pal.bgTop);
      } else {
        bgGrad.addColorStop(0, pal.bgTop);
        bgGrad.addColorStop(1, pal.bgBottom);
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Soft ambient architectural halo
      const halo = ctx.createRadialGradient(
        width * 0.5,
        height * 0.48,
        10,
        width * 0.5,
        height * 0.48,
        Math.max(width, height) * 0.55
      );
      halo.addColorStop(0, pal.glow);
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, width, height);

      // Ambient dust motes
      for (const m of this.ambientMotes) {
        const pulse = 0.65 + 0.35 * Math.sin(this.time * 1.6 + m.phase);
        ctx.fillStyle = `rgba(255, 245, 225, ${m.alpha * pulse})`;
        ctx.beginPath();
        ctx.arc(m.x * width, m.y * height, m.r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!this.level) {
        ctx.restore();
        return;
      }

      // Build renderables sorted back-to-front
      const drawList = [];
      for (const b of this.blocks) {
        if (!b.active && b.bridgeAnim < 0.03) continue;
        const p = this.project(b.x, b.y, b.z);
        drawList.push({ type: 'block', block: b, depth: p.depth });
      }

      // Player render depth: sort cleanly ahead of active/transition tiles
      const pFrom = this.project(this.player.fromX, this.player.fromY, this.player.fromZ);
      const pTo = this.project(this.player.toX, this.player.toY, this.player.toZ);
      const playerDepth = Math.max(pFrom.depth, pTo.depth) + 0.35;
      drawList.push({ type: 'player', depth: playerDepth });

      drawList.sort((a, b) => a.depth - b.depth);

      for (const item of drawList) {
        if (item.type === 'block') {
          this.drawBlock(ctx, item.block, pal);
        } else {
          this.drawPlayer(ctx, pal);
        }
      }

      // Subtle glowing perspective connection seams when aligned
      if (this.perspectiveEdges.length && this.isRotationSettled() && this.isGravitySettled()) {
        const pulse = 0.35 + 0.25 * Math.sin(this.time * 3.2);
        for (const [a, b] of this.perspectiveEdges) {
          const pa = this.project(a.x, a.y + this.gravity * 0.5, a.z);
          const pb = this.project(b.x, b.y + this.gravity * 0.5, b.z);
          const mx = (pa.sx + pb.sx) / 2;
          const my = (pa.sy + pb.sy) / 2;
          ctx.save();
          ctx.strokeStyle = `rgba(243, 214, 164, ${pulse})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(mx, my, 4.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Ripples & particles
      for (const rp of this.ripples) {
        ctx.save();
        ctx.strokeStyle = rp.color;
        ctx.globalAlpha = Math.max(0, rp.alpha);
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse(rp.x, rp.y, rp.r, rp.r * 0.5, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      for (const pt of this.particles) {
        const alpha = 1 - pt.life / pt.maxLife;
        ctx.save();
        ctx.fillStyle = pt.color;
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.restore();
    }

    drawBlock(ctx, b, pal) {
      const scale = b.bridge ? b.bridgeAnim : 1;
      if (scale <= 0.02) return;

      const yOffset = b.bridge ? (1 - scale) * -0.7 * this.gravity : 0;

      if (b.kind === 'stair') {
        this.drawStairBlock(ctx, b, pal, yOffset);
        return;
      }

      // Project the 8 corners of the unit cube centered at (b.x, b.y + yOffset, b.z)
      const h = 0.5;
      const cx = b.x;
      const cy = b.y + yOffset;
      const cz = b.z;

      // Determine visible top/bottom cap depending on gravAnim
      const capSign = this.gravAnim >= 0 ? 1 : -1;
      const topY = cy + capSign * h;
      const botY = cy - capSign * h;

      // Find the two visible front vertical edges based on current rotAngle
      // Corners of horizontal square in world (x, z)
      const corners = [
        { x: cx - h, z: cz - h },
        { x: cx + h, z: cz - h },
        { x: cx + h, z: cz + h },
        { x: cx - h, z: cz + h }
      ];

      const topPts = corners.map((c) => this.project(c.x, topY, c.z));
      const botPts = corners.map((c) => this.project(c.x, botY, c.z));

      // Identify front-most, left-most, right-most, back-most corner by rotated coords
      let maxDepthIdx = 0;
      let minDepthIdx = 0;
      let leftIdx = 0;
      let rightIdx = 0;
      for (let i = 1; i < 4; i++) {
        if (topPts[i].rx + topPts[i].rz > topPts[maxDepthIdx].rx + topPts[maxDepthIdx].rz) maxDepthIdx = i;
        if (topPts[i].rx + topPts[i].rz < topPts[minDepthIdx].rx + topPts[minDepthIdx].rz) minDepthIdx = i;
        if (topPts[i].sx < topPts[leftIdx].sx) leftIdx = i;
        if (topPts[i].sx > topPts[rightIdx].sx) rightIdx = i;
      }

      ctx.save();
      if (b.bridge && scale < 0.99) {
        ctx.globalAlpha = scale;
      }

      // Draw left front face: quad(topPts[leftIdx], topPts[maxDepthIdx], botPts[maxDepthIdx], botPts[leftIdx])
      if (leftIdx !== maxDepthIdx) {
        ctx.fillStyle = pal.left;
        this.fillQuad(ctx, topPts[leftIdx], topPts[maxDepthIdx], botPts[maxDepthIdx], botPts[leftIdx]);
      }

      // Draw right front face: quad(topPts[maxDepthIdx], topPts[rightIdx], botPts[rightIdx], botPts[maxDepthIdx])
      if (rightIdx !== maxDepthIdx) {
        ctx.fillStyle = pal.right;
        this.fillQuad(ctx, topPts[maxDepthIdx], topPts[rightIdx], botPts[rightIdx], botPts[maxDepthIdx]);
      }

      // Draw cap face (top in normal gravity, bottom in inverted gravity)
      ctx.fillStyle = capSign > 0 ? pal.top : pal.bottom;
      this.fillQuad(ctx, topPts[0], topPts[1], topPts[2], topPts[3]);

      // Subtle architectural edge highlights
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(topPts[leftIdx].sx, topPts[leftIdx].sy);
      ctx.lineTo(topPts[maxDepthIdx].sx, topPts[maxDepthIdx].sy);
      ctx.lineTo(topPts[rightIdx].sx, topPts[rightIdx].sy);
      ctx.stroke();

      // Bridge emblem
      if (b.bridge) {
        const center = this.project(cx, topY, cz);
        ctx.strokeStyle = pal.accent;
        ctx.globalAlpha = 0.35 * scale;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(center.sx, center.sy, this.metrics.tileW * 0.35, this.metrics.tileH * 0.35, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Draw block feature if on current visible face
      if (b.feature && b.feature.face === capSign) {
        this.drawFeature(ctx, b, topY, pal);
      }

      ctx.restore();
    }

    drawStairBlock(ctx, b, pal, yOffset) {
      const d = DIRS[b.dir];
      const steps = 4;
      const baseY = b.y - 0.5 + yOffset;

      // Draw steps from low end (-dir) to high end (+dir)
      for (let i = 0; i < steps; i++) {
        const t0 = -0.5 + i / steps;
        const t1 = -0.5 + (i + 1) / steps;
        const stepTopY = baseY + ((i + 1) / steps);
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

      const corners = [
        { x: x0, z: z0 },
        { x: x1, z: z0 },
        { x: x1, z: z1 },
        { x: x0, z: z1 }
      ];
      const topPts = corners.map((c) => this.project(c.x, topY, c.z));
      const botPts = corners.map((c) => this.project(c.x, botY, c.z));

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
      }
      if (rightIdx !== maxDepthIdx) {
        ctx.fillStyle = rightCol;
        this.fillQuad(ctx, topPts[maxDepthIdx], topPts[rightIdx], botPts[rightIdx], botPts[maxDepthIdx]);
      }
      ctx.fillStyle = topCol;
      this.fillQuad(ctx, topPts[0], topPts[1], topPts[2], topPts[3]);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(topPts[leftIdx].sx, topPts[leftIdx].sy);
      ctx.lineTo(topPts[maxDepthIdx].sx, topPts[maxDepthIdx].sy);
      ctx.lineTo(topPts[rightIdx].sx, topPts[rightIdx].sy);
      ctx.stroke();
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
      const center = this.project(b.x, surfaceY, b.z);
      const { tileW, tileH } = this.metrics;

      if (f.type === 'switch') {
        const pulse = 0.7 + 0.3 * Math.sin(this.time * 3);
        const col = f.activated ? pal.cyan : pal.accent;
        ctx.save();
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(center.sx, center.sy, tileW * 0.42, tileH * 0.42, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Glowing central diamond / crystal
        const floatY = f.activated ? 2 : 7 + Math.sin(this.time * 2.8) * 3;
        ctx.fillStyle = col;
        ctx.globalAlpha = f.activated ? 0.9 : 0.85 * pulse;
        ctx.beginPath();
        ctx.moveTo(center.sx, center.sy - floatY - 10);
        ctx.lineTo(center.sx + 7, center.sy - floatY);
        ctx.lineTo(center.sx, center.sy - floatY + 6);
        ctx.lineTo(center.sx - 7, center.sy - floatY);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else if (f.type === 'gravity') {
        const hover = 12 + Math.sin(this.time * 2.6) * 3;
        ctx.save();
        ctx.strokeStyle = pal.cyan;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse(center.sx, center.sy, tileW * 0.46, tileH * 0.46, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Dual spinning crystal rings
        const w = Math.abs(Math.cos(this.time * 1.8)) * 8 + 2;
        ctx.fillStyle = 'rgba(123, 224, 232, 0.28)';
        ctx.strokeStyle = pal.cyan;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(center.sx, center.sy - hover - 14);
        ctx.lineTo(center.sx + w, center.sy - hover);
        ctx.lineTo(center.sx, center.sy - hover + 12);
        ctx.lineTo(center.sx - w, center.sy - hover);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else if (f.type === 'door') {
        const openT = f.anim || 0;
        const archH = tileH * 1.9;
        const archW = tileW * 0.48;
        ctx.save();
        // Arch pillars
        ctx.strokeStyle = pal.top;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(center.sx - archW, center.sy + 2);
        ctx.lineTo(center.sx - archW, center.sy - archH * 0.65);
        ctx.arc(center.sx, center.sy - archH * 0.65, archW, Math.PI, 0);
        ctx.lineTo(center.sx + archW, center.sy + 2);
        ctx.stroke();

        // Barrier gate
        if (openT < 0.95) {
          ctx.globalAlpha = 1 - openT;
          ctx.fillStyle = 'rgba(240, 184, 117, 0.35)';
          ctx.beginPath();
          ctx.arc(center.sx, center.sy - archH * 0.65, archW - 3, Math.PI, 0);
          ctx.lineTo(center.sx + archW - 3, center.sy + 1);
          ctx.lineTo(center.sx - archW + 3, center.sy + 1);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      } else if (f.type === 'wrongDoor') {
        const shakeX = f.shake ? Math.sin(this.time * 48) * f.shake * 4 : 0;
        const archH = tileH * 1.85;
        const archW = tileW * 0.45;
        ctx.save();
        ctx.translate(shakeX, 0);
        ctx.globalAlpha = f.mirageUsed ? 0.35 : 0.92;
        ctx.strokeStyle = f.mirageUsed ? pal.mirage : pal.door;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(center.sx - archW, center.sy + 2);
        ctx.lineTo(center.sx - archW, center.sy - archH * 0.62);
        ctx.arc(center.sx, center.sy - archH * 0.62, archW, Math.PI, 0);
        ctx.lineTo(center.sx + archW, center.sy + 2);
        ctx.stroke();

        // Subtle inner shimmer
        const grad = ctx.createLinearGradient(0, center.sy - archH, 0, center.sy);
        grad.addColorStop(0, f.mirageUsed ? 'rgba(216,130,150,0.08)' : 'rgba(243,214,164,0.22)');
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
        const pulse = 0.75 + 0.25 * Math.sin(this.time * 2.5);
        const archH = tileH * 2.15;
        const archW = tileW * 0.5;
        ctx.save();
        // Base pad glow
        ctx.fillStyle = `rgba(243, 214, 164, ${0.22 * pulse})`;
        ctx.beginPath();
        ctx.ellipse(center.sx, center.sy, tileW * 0.56, tileH * 0.56, 0, 0, Math.PI * 2);
        ctx.fill();

        // Light pillar inside archway
        const beam = ctx.createLinearGradient(0, center.sy - archH * 1.25, 0, center.sy);
        beam.addColorStop(0, 'rgba(243, 214, 164, 0)');
        beam.addColorStop(0.45, `rgba(243, 214, 164, ${0.34 * pulse})`);
        beam.addColorStop(1, `rgba(243, 214, 164, ${0.72 * pulse})`);
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.arc(center.sx, center.sy - archH * 0.65, archW - 2, Math.PI, 0);
        ctx.lineTo(center.sx + archW - 2, center.sy + 1);
        ctx.lineTo(center.sx - archW + 2, center.sy + 1);
        ctx.closePath();
        ctx.fill();

        // Stone Arch Frame
        ctx.strokeStyle = pal.accent;
        ctx.lineWidth = 3;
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
      const curTile = this.getBlock(this.player.x, this.player.y, this.player.z);
      let surfaceOffset = this.gravity * 0.5;
      if (curTile && curTile.kind === 'stair' && !this.player.moving) {
        surfaceOffset = 0.15;
      } else if (this.player.moving) {
        const fromTile = this.getBlock(this.player.fromX, this.player.fromY, this.player.fromZ);
        const toTile = this.getBlock(this.player.toX, this.player.toY, this.player.toZ);
        const fOff = fromTile && fromTile.kind === 'stair' ? 0.15 : this.gravity * 0.5;
        const tOff = toTile && toTile.kind === 'stair' ? 0.15 : this.gravity * 0.5;
        surfaceOffset = fOff + (tOff - fOff) * this.player.moveT;
      }

      const pos = this.project(
        this.player.renderX,
        this.player.renderY + surfaceOffset,
        this.player.renderZ
      );

      const scale = Math.max(0.7, this.metrics.tileH / 18);
      const bob = this.player.moving
        ? Math.abs(Math.sin(this.player.moveT * Math.PI)) * 4
        : Math.sin(this.player.bobPhase) * 1.4;

      ctx.save();
      ctx.translate(pos.sx, pos.sy);

      // Soft ground shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.beginPath();
      ctx.ellipse(0, 1, 9 * scale, 4.5 * scale, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(0, -bob);

      // Minimalist geometric cloak/robe silhouette
      ctx.fillStyle = '#f8f5ef';
      ctx.beginPath();
      ctx.moveTo(0, -24 * scale);
      ctx.lineTo(9.5 * scale, -2 * scale);
      ctx.quadraticCurveTo(0, 2 * scale, -9.5 * scale, -2 * scale);
      ctx.closePath();
      ctx.fill();

      // Shaded right fold for depth
      ctx.fillStyle = '#cfc7bc';
      ctx.beginPath();
      ctx.moveTo(0, -24 * scale);
      ctx.lineTo(9.5 * scale, -2 * scale);
      ctx.quadraticCurveTo(4 * scale, 0.5 * scale, 0, 0);
      ctx.closePath();
      ctx.fill();

      // Head / geometric hood
      ctx.fillStyle = '#1b1e2b';
      ctx.beginPath();
      ctx.arc(0, -24 * scale, 4.8 * scale, 0, Math.PI * 2);
      ctx.fill();

      // Subtle glowing core eye/visor
      ctx.fillStyle = pal.accent;
      ctx.beginPath();
      ctx.arc(this.player.facing * 1.8 * scale, -24 * scale, 1.5 * scale, 0, Math.PI * 2);
      ctx.fill();

      // Conical minimalist crown
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, -37 * scale);
      ctx.lineTo(5.6 * scale, -26 * scale);
      ctx.lineTo(-5.6 * scale, -26 * scale);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
    }
  }

  global.ImpossibleEngine = ImpossibleEngine;
})(window);
