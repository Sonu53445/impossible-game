(function (global) {
  'use strict';

  // Centralized per-level color & atmosphere configuration
  const PALETTES = {
    dawn: {
      skyTop: '#0f1328',
      skyMid: '#24203b',
      skyHorizon: '#4c3245',
      horizonGlow: 'rgba(246, 189, 138, 0.28)',
      bgTop: '#161b2a',
      bgBottom: '#2d2638',
      glow: 'rgba(243, 198, 143, 0.18)',
      fogColor: '#d9c6d8',
      starColor: '#fff5e4',
      firefly: '#ffd89c',
      top: '#ece3d7',
      left: '#b8a9a1',
      right: '#7c6e70',
      bottom: '#766b6b',
      stair: '#ded2c4',
      accent: '#f5d49f',
      cyan: '#7be0e8',
      door: '#f5b864',
      lightSpill: 'rgba(245, 184, 100, 0.34)',
      mirage: '#d88296'
    },
    sage: {
      skyTop: '#0c1a22',
      skyMid: '#18303a',
      skyHorizon: '#2f4b4d',
      horizonGlow: 'rgba(148, 224, 206, 0.24)',
      bgTop: '#111d22',
      bgBottom: '#20353b',
      glow: 'rgba(137, 212, 199, 0.18)',
      fogColor: '#b7dad4',
      starColor: '#e8fffb',
      firefly: '#b6f5df',
      top: '#e3eeea',
      left: '#a2bdb7',
      right: '#648280',
      bottom: '#5f7b7a',
      stair: '#cde0da',
      accent: '#f3d6a4',
      cyan: '#7be0e8',
      door: '#8ee0cb',
      lightSpill: 'rgba(142, 224, 203, 0.32)',
      mirage: '#d88296'
    },
    twilight: {
      skyTop: '#090e22',
      skyMid: '#162044',
      skyHorizon: '#2e335c',
      horizonGlow: 'rgba(123, 218, 236, 0.26)',
      bgTop: '#0d1222',
      bgBottom: '#1c2444',
      glow: 'rgba(123, 224, 232, 0.2)',
      fogColor: '#b8c8f0',
      starColor: '#e9f6ff',
      firefly: '#9ceeff',
      top: '#d9e2f4',
      left: '#8e9ec4',
      right: '#526089',
      bottom: '#7e93c9',
      stair: '#c2cee8',
      accent: '#f3d6a4',
      cyan: '#7be0e8',
      door: '#7be0e8',
      lightSpill: 'rgba(123, 224, 232, 0.32)',
      mirage: '#d88296'
    },
    // Level IV ("The Wrong Door") & dusk chapters: Violet dusk with warm peach horizon & amber doors
    ochre: {
      skyTop: '#100e29',
      skyMid: '#2b183e',
      skyHorizon: '#63344a',
      horizonGlow: 'rgba(255, 184, 134, 0.34)',
      bgTop: '#14112e',
      bgBottom: '#432542',
      glow: 'rgba(255, 186, 132, 0.22)',
      fogColor: '#e4bfd6',
      starColor: '#fff2e6',
      firefly: '#ffc982',
      top: '#eee4f4',
      left: '#b39ec6',
      right: '#6a5582',
      bottom: '#7b6894',
      stair: '#ded1ea',
      accent: '#f8cb86',
      cyan: '#7be0e8',
      door: '#f7b259',
      lightSpill: 'rgba(247, 178, 89, 0.38)',
      mirage: '#e37e95'
    },
    obsidian: {
      skyTop: '#080916',
      skyMid: '#1c1530',
      skyHorizon: '#422541',
      horizonGlow: 'rgba(245, 198, 148, 0.28)',
      bgTop: '#090a12',
      bgBottom: '#1c182c',
      glow: 'rgba(243, 214, 164, 0.22)',
      fogColor: '#d0c2e2',
      starColor: '#fff6e8',
      firefly: '#f6d49c',
      top: '#efeae4',
      left: '#a098ac',
      right: '#565068',
      bottom: '#8a82a6',
      stair: '#d8d2df',
      accent: '#f5d7a5',
      cyan: '#79e8f0',
      door: '#f5b864',
      lightSpill: 'rgba(245, 184, 100, 0.34)',
      mirage: '#e27488'
    }
  };

  function toRoman(num) {
    const pairs = [
      [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'],
      [5, 'V'], [4, 'IV'], [1, 'I']
    ];
    let n = num;
    let out = '';
    for (const [v, sym] of pairs) {
      while (n >= v) {
        out += sym;
        n -= v;
      }
    }
    return out || String(num);
  }

  function block(x, y, z, extra = {}) {
    return Object.assign({ x, y, z, kind: 'block', active: true }, extra);
  }

  function stair(x, y, z, dir, extra = {}) {
    return Object.assign({ x, y, z, kind: 'stair', dir, active: true }, extra);
  }

  // Exact inverse of ImpossibleEngine.getScreenGridCoords for guaranteed perspective alignment
  function perspectiveDelta(rot, grav, dy, du, dv) {
    const s = grav * dy;
    const drx = (2 * s + dv + du) / 2;
    const drz = (2 * s + dv - du) / 2;
    const r = ((rot % 4) + 4) % 4;
    if (r === 0) return { dx: drx, dy, dz: drz };
    if (r === 1) return { dx: drz, dy, dz: -drx };
    if (r === 2) return { dx: -drx, dy, dz: -drz };
    return { dx: -drz, dy, dz: drx };
  }

  function dirVec(dir) {
    if (dir === '+x') return { x: 1, z: 0 };
    if (dir === '-x') return { x: -1, z: 0 };
    if (dir === '+z') return { x: 0, z: 1 };
    return { x: 0, z: -1 };
  }

  function orthoVec(dir) {
    if (dir === '+x' || dir === '-x') return { x: 0, z: 1 };
    return { x: 1, z: 0 };
  }

  function addBlocksUnique(list, items) {
    const seen = new Set(list.map((b) => `${b.x},${b.y},${b.z}`));
    for (const item of items) {
      const k = `${item.x},${item.y},${item.z}`;
      if (!seen.has(k)) {
        seen.add(k);
        list.push(item);
      }
    }
  }

  // ---------- Original Handcrafted Chapters I–V (Preserved Exact) ----------
  const CORE_LEVELS = [
    {
      id: 1,
      roman: 'I',
      name: 'The Beginning',
      subtitle: 'Learn movement and interaction.',
      hint: 'Step onto the glowing Keystone and press Space (or tap ACT) to extend the bridge and open the gate.',
      completionText: 'The sealed archway yields to your first step.',
      palette: PALETTES.dawn,
      start: { x: 0, y: 0, z: 0, face: 1 },
      startRot: 0,
      startGravity: 1,
      blocks: [
        block(0, 0, 0),
        block(1, 0, 0),
        block(2, 0, 0),
        block(2, 0, -1),
        block(2, 0, -2, {
          feature: { type: 'switch', face: 1, id: 'sw1', activated: false, targets: ['bridge1', 'door1'], label: 'Activate Keystone' }
        }),
        block(2, 0, 1),
        block(2, 0, 2),
        block(3, 0, 2, { tag: 'bridge1', active: false, bridge: true }),
        block(4, 0, 2, {
          tag: 'door1',
          feature: { type: 'door', face: 1, open: false, locked: true }
        }),
        block(5, 0, 2, {
          feature: { type: 'exit', face: 1, open: true }
        }),
        block(4, -1, 2, { decorative: true }),
        block(5, -1, 2, { decorative: true }),
        block(0, -1, 0, { decorative: true })
      ]
    },
    {
      id: 2,
      roman: 'II',
      name: 'The Impossible Staircase',
      subtitle: 'Discover a hidden connection.',
      hint: 'Rotate the chamber with Q / E until the upper terrace visually meets the summit of the lower stairs.',
      completionText: 'Where geometry broke apart, perspective wove it whole.',
      palette: PALETTES.sage,
      start: { x: 0, y: 0, z: 2, face: 1 },
      startRot: 0,
      startGravity: 1,
      blocks: [
        block(0, 0, 2),
        block(1, 0, 2),
        stair(2, 1, 2, '+x'),
        stair(3, 2, 2, '+x'),
        block(4, 2, 2),
        block(4, 1, 2, { decorative: true }),
        block(4, 0, 2, { decorative: true }),
        block(0, -1, 2, { decorative: true }),
        block(2, 0, 5),
        stair(2, 1, 6, '+z'),
        stair(2, 2, 7, '+z'),
        block(2, 2, 8),
        block(1, 2, 8, {
          feature: { type: 'exit', face: 1, open: true }
        }),
        block(2, 1, 8, { decorative: true }),
        block(2, 0, 8, { decorative: true }),
        block(2, -1, 5, { decorative: true })
      ]
    },
    {
      id: 3,
      roman: 'III',
      name: 'Upside Down',
      subtitle: 'Use gravity switching.',
      hint: 'Interact with Gravity Monoliths to invert the room and walk along the underside of floating stone.',
      completionText: 'Even the ceiling remembers how to bear your weight.',
      palette: PALETTES.twilight,
      start: { x: 0, y: 0, z: 0, face: 1 },
      startRot: 0,
      startGravity: 1,
      blocks: [
        block(0, 0, 0),
        block(1, 0, 0),
        block(2, 0, 0, {
          feature: { type: 'gravity', face: 1, label: 'Invert Gravity' }
        }),
        block(2, 4, 0),
        block(1, 4, 0),
        block(1, 4, 1),
        block(1, 4, 2, {
          feature: { type: 'gravity', face: -1, label: 'Restore Gravity' }
        }),
        block(1, 0, 2),
        block(2, 0, 2, {
          feature: { type: 'switch', face: 1, id: 'sw3', activated: false, targets: ['bridge3', 'door3'], label: 'Unseal Ceiling Gate' }
        }),
        block(3, 0, 2),
        block(4, 0, 2, {
          feature: { type: 'gravity', face: 1, label: 'Invert Gravity' }
        }),
        block(4, 4, 2),
        block(4, 4, 1, {
          tag: 'bridge3',
          active: false,
          bridge: true,
          feature: { type: 'door', face: -1, open: false, locked: true, tag: 'door3' }
        }),
        block(4, 4, 0, {
          feature: { type: 'exit', face: -1, open: true }
        }),
        block(0, -1, 0, { decorative: true }),
        block(4, 5, 0, { decorative: true })
      ]
    },
    {
      id: 4,
      roman: 'IV',
      name: 'The Wrong Door',
      subtitle: 'Use perspective to reveal the correct exit.',
      hint: 'Not every doorway leads somewhere real. Rotate the chamber to look behind the facade and connect the hidden path.',
      completionText: 'Truth hid just behind the angle you were first given.',
      palette: PALETTES.ochre,
      start: { x: 2, y: 1, z: 2, face: 1 },
      startRot: 0,
      startGravity: 1,
      blocks: [
        block(1, 1, 1),
        block(2, 1, 1),
        block(3, 1, 1, {
          feature: { type: 'wrongDoor', face: 1, label: 'Test Archway' }
        }),
        block(1, 1, 2),
        block(2, 1, 2),
        block(1, 1, 3, {
          feature: { type: 'wrongDoor', face: 1, label: 'Test Archway' }
        }),
        block(0, 1, 3, { decorative: true }),
        block(0, 2, 3, { decorative: true }),
        block(-1, 1, 3, { decorative: true }),
        block(2, 0, 2, { decorative: true }),
        block(3, 0, 1, { decorative: true }),
        block(-1, 0, 2),
        block(-2, 0, 2, {
          feature: { type: 'exit', face: 1, open: true }
        }),
        block(-2, -1, 2, { decorative: true })
      ]
    },
    {
      id: 5,
      roman: 'V',
      name: 'Reality Break',
      subtitle: 'Combine all previous mechanics.',
      hint: 'Unseal the first bridge, invert gravity, rotate to bridge the fractured ceiling, then return below to open the final gate.',
      completionText: 'You have mastered the impossible architecture.',
      palette: PALETTES.obsidian,
      start: { x: 0, y: 1, z: 0, face: 1 },
      startRot: 0,
      startGravity: 1,
      blocks: [
        block(0, 1, 0),
        block(1, 1, 0),
        block(2, 1, 0),
        block(0, 1, -1),
        block(0, 1, -2, {
          feature: { type: 'wrongDoor', face: 1, label: 'Test Archway' }
        }),
        block(2, 1, 1, {
          feature: { type: 'switch', face: 1, id: 'sw5a', activated: false, targets: ['bridge5a'], label: 'Extend Span' }
        }),
        block(3, 1, 0, { tag: 'bridge5a', active: false, bridge: true }),
        block(4, 1, 0, {
          feature: { type: 'gravity', face: 1, label: 'Invert Gravity' }
        }),
        block(4, 3, 0),
        block(4, 3, 1),
        block(7, 5, -1),
        block(7, 5, -2, {
          feature: { type: 'gravity', face: -1, label: 'Restore Gravity' }
        }),
        block(7, 1, -2),
        block(8, 1, -2, {
          feature: { type: 'switch', face: 1, id: 'sw5b', activated: false, targets: ['door5'], label: 'Unlock Sanctuary' }
        }),
        stair(7, 2, -3, '-z'),
        block(7, 2, -4, {
          tag: 'door5',
          feature: { type: 'door', face: 1, open: false, locked: true }
        }),
        block(7, 2, -5, {
          feature: { type: 'exit', face: 1, open: true }
        }),
        block(0, 0, 0, { decorative: true }),
        block(4, 0, 0, { decorative: true }),
        block(7, 0, -2, { decorative: true }),
        block(7, 1, -5, { decorative: true })
      ]
    }
  ];

  // ---------- Architectural Builders for Chapters VI–L ----------

  // Archetype A: Multi-wing Bridge, Staircase & Keystone Sanctuary (Chapters 6–10)
  function buildSwitchStairLevel(cfg) {
    const d = dirVec(cfg.dir);
    const o = orthoVec(cfg.dir);
    const blocks = [];
    const dec = [];

    // Entry terrace
    blocks.push(block(0, 0, 0));
    blocks.push(block(d.x, 0, d.z));
    blocks.push(block(d.x * 2, 0, d.z * 2));
    dec.push(block(0, -1, 0, { decorative: true }));

    // Switch wing A (left/right side)
    const sA = cfg.sideA || 1;
    blocks.push(block(d.x + o.x * sA, 0, d.z + o.z * sA));
    blocks.push(block(d.x + o.x * 2 * sA, 0, d.z + o.z * 2 * sA, {
      feature: {
        type: 'switch',
        face: 1,
        id: `sw${cfg.id}a`,
        activated: false,
        targets: cfg.dual ? [`br${cfg.id}a`] : [`br${cfg.id}a`, `door${cfg.id}`],
        label: 'Awaken Keystone'
      }
    }));

    // Optional decoy mirage door
    if (cfg.mirage) {
      blocks.push(block(d.x * 2 - o.x * sA, 0, d.z * 2 - o.z * sA, {
        feature: { type: 'wrongDoor', face: 1, label: 'Test Archway' }
      }));
    }

    // Bridge 1 -> Mid deck
    blocks.push(block(d.x * 3, 0, d.z * 3, { tag: `br${cfg.id}a`, active: false, bridge: true }));
    blocks.push(block(d.x * 4, 0, d.z * 4));

    let curX = d.x * 4;
    let curZ = d.z * 4;
    let curY = 0;

    // Optional second switch wing on mid deck
    if (cfg.dual) {
      const sB = -sA;
      blocks.push(block(curX + o.x * sB, curY, curZ + o.z * sB));
      blocks.push(block(curX + o.x * 2 * sB, curY, curZ + o.z * 2 * sB, {
        feature: {
          type: 'switch',
          face: 1,
          id: `sw${cfg.id}b`,
          activated: false,
          targets: [`br${cfg.id}b`, `door${cfg.id}`],
          label: 'Unseal Gate'
        }
      }));
      curX += d.x;
      curZ += d.z;
      blocks.push(block(curX, curY, curZ, { tag: `br${cfg.id}b`, active: false, bridge: true }));
      curX += d.x;
      curZ += d.z;
      blocks.push(block(curX, curY, curZ));
    }

    // Stair ascent
    const stairDir = cfg.turnStair ? (sA > 0 ? (o.x ? '+x' : '+z') : (o.x ? '-x' : '-z')) : cfg.dir;
    const sd = dirVec(stairDir);
    const steps = cfg.steps || 2;
    for (let s = 1; s <= steps; s++) {
      curX += sd.x;
      curZ += sd.z;
      curY += 1;
      blocks.push(stair(curX, curY, curZ, stairDir));
    }

    // Summit landing, locked door, exit
    curX += sd.x;
    curZ += sd.z;
    blocks.push(block(curX, curY, curZ));
    dec.push(block(curX, curY - 1, curZ, { decorative: true }));

    curX += sd.x;
    curZ += sd.z;
    blocks.push(block(curX, curY, curZ, {
      tag: `door${cfg.id}`,
      feature: { type: 'door', face: 1, open: false, locked: true }
    }));

    curX += sd.x;
    curZ += sd.z;
    blocks.push(block(curX, curY, curZ, {
      feature: { type: 'exit', face: 1, open: true }
    }));
    dec.push(block(curX, curY - 1, curZ, { decorative: true }));

    addBlocksUnique(blocks, dec);
    return {
      id: cfg.id,
      roman: toRoman(cfg.id),
      name: cfg.name,
      subtitle: cfg.subtitle,
      hint: cfg.hint,
      completionText: cfg.completionText,
      palette: cfg.palette,
      start: { x: 0, y: 0, z: 0, face: 1 },
      startRot: cfg.startRot || 0,
      startGravity: 1,
      blocks
    };
  }

  // Archetype B: Perspective Alignment & Dual-Angle Chambers (Chapters 11–20)
  function buildPerspectiveLevel(cfg) {
    const d = dirVec(cfg.dir);
    const o = orthoVec(cfg.dir);
    const blocks = [];
    const dec = [];

    // Wing 1
    blocks.push(block(0, 0, 0));
    blocks.push(block(d.x, 0, d.z));
    dec.push(block(0, -1, 0, { decorative: true }));

    let ax = d.x;
    let ay = 0;
    let az = d.z;

    if (cfg.stairsBefore) {
      ax += d.x; az += d.z; ay += 1;
      blocks.push(stair(ax, ay, az, cfg.dir));
      ax += d.x; az += d.z; ay += 1;
      blocks.push(stair(ax, ay, az, cfg.dir));
      ax += d.x; az += d.z;
      blocks.push(block(ax, ay, az));
      dec.push(block(ax, ay - 1, az, { decorative: true }));
    } else {
      ay = 2;
      blocks[0].y = 2;
      blocks[1].y = 2;
      ax += d.x; az += d.z;
      blocks.push(block(ax, ay, az));
      dec.push(block(ax, ay - 1, az, { decorative: true }));
    }

    if (cfg.mirage) {
      blocks.push(block(ax - d.x + o.x, ay, az - d.z + o.z, {
        feature: { type: 'wrongDoor', face: 1, label: 'Test Archway' }
      }));
    }

    // Perspective Hop 1: A(ax, ay, az) -> B(bx, by, bz) at rot1
    const delta1 = perspectiveDelta(cfg.rot1, 1, -2, cfg.du1 || -1, cfg.dv1 || -1);
    let bx = ax + delta1.dx;
    let by = ay + delta1.dy;
    let bz = az + delta1.dz;

    blocks.push(block(bx, by, bz));
    dec.push(block(bx, by - 1, bz, { decorative: true }));

    // Optional switch on Wing 2 unlocking gate/bridge (placed perpendicular to dir2)
    const d2 = dirVec(cfg.dir2 || cfg.dir);
    const o2 = orthoVec(cfg.dir2 || cfg.dir);
    const swSide = cfg.swSide || 1;
    if (cfg.withSwitch) {
      blocks.push(block(bx + o2.x * swSide, by, bz + o2.z * swSide, {
        feature: {
          type: 'switch',
          face: 1,
          id: `sw${cfg.id}`,
          activated: false,
          targets: [`br${cfg.id}`, `door${cfg.id}`],
          label: 'Awaken Sight'
        }
      }));
    }

    bx += d2.x; bz += d2.z;
    blocks.push(block(bx, by, bz, cfg.withSwitch ? { tag: `br${cfg.id}`, active: false, bridge: true } : {}));

    if (cfg.rot2 !== undefined) {
      // Second perspective hop at rot2! Elevate via stairs first so dy=-2 stays above y=0
      bx += d2.x; bz += d2.z; by += 1;
      blocks.push(stair(bx, by, bz, cfg.dir2 || cfg.dir));
      bx += d2.x; bz += d2.z; by += 1;
      blocks.push(stair(bx, by, bz, cfg.dir2 || cfg.dir));
      bx += d2.x; bz += d2.z;
      blocks.push(block(bx, by, bz));
      dec.push(block(bx, by - 1, bz, { decorative: true }));

      const delta2 = perspectiveDelta(cfg.rot2, 1, -2, cfg.du2 || 1, cfg.dv2 || -1);
      let cx = bx + delta2.dx;
      let cy = by + delta2.dy;
      let cz = bz + delta2.dz;
      blocks.push(block(cx, cy, cz));
      cx += d2.x; cz += d2.z;
      if (cfg.withSwitch) {
        blocks.push(block(cx, cy, cz, {
          tag: `door${cfg.id}`,
          feature: { type: 'door', face: 1, open: false, locked: true }
        }));
        cx += d2.x; cz += d2.z;
      }
      blocks.push(block(cx, cy, cz, { feature: { type: 'exit', face: 1, open: true } }));
      dec.push(block(cx, cy - 1, cz, { decorative: true }));
    } else {
      // Single perspective hop + optional stairs to exit
      if (cfg.stairsAfter) {
        bx += d2.x; bz += d2.z; by += 1;
        blocks.push(stair(bx, by, bz, cfg.dir2 || cfg.dir));
      }
      bx += d2.x; bz += d2.z;
      if (cfg.withSwitch) {
        blocks.push(block(bx, by, bz, {
          tag: `door${cfg.id}`,
          feature: { type: 'door', face: 1, open: false, locked: true }
        }));
        bx += d2.x; bz += d2.z;
      }
      blocks.push(block(bx, by, bz, { feature: { type: 'exit', face: 1, open: true } }));
      dec.push(block(bx, by - 1, bz, { decorative: true }));
    }

    addBlocksUnique(blocks, dec);
    return {
      id: cfg.id,
      roman: toRoman(cfg.id),
      name: cfg.name,
      subtitle: cfg.subtitle,
      hint: cfg.hint,
      completionText: cfg.completionText,
      palette: cfg.palette,
      start: { x: 0, y: cfg.stairsBefore ? 0 : 2, z: 0, face: 1 },
      startRot: cfg.startRot || 0,
      startGravity: 1,
      blocks
    };
  }

  // Archetype C: Gravity Inversion Chambers (Chapters 21–30)
  function buildGravityLevel(cfg) {
    const d = dirVec(cfg.dir);
    const o = orthoVec(cfg.dir);
    const blocks = [];
    const dec = [];
    const ceilY = cfg.ceilY || 4;

    // Floor Wing 1 -> Monolith 1 (flip to ceiling)
    blocks.push(block(0, 0, 0));
    blocks.push(block(d.x, 0, d.z));
    dec.push(block(0, -1, 0, { decorative: true }));

    let mx = d.x * 2;
    let mz = d.z * 2;
    let fy = 0;
    if (cfg.stairStart) {
      blocks.push(stair(mx, 1, mz, cfg.dir));
      mx += d.x; mz += d.z; fy = 1;
    }
    blocks.push(block(mx, fy, mz, {
      feature: { type: 'gravity', face: 1, label: 'Invert Gravity' }
    }));

    // Ceiling Wing (y = ceilY, face: -1)
    blocks.push(block(mx, ceilY, mz));
    let cx = mx + o.x;
    let cz = mz + o.z;
    blocks.push(block(cx, ceilY, cz));

    if (cfg.ceilSwitch) {
      blocks.push(block(cx - o.x + d.x, ceilY, cz - o.z + d.z, {
        feature: {
          type: 'switch',
          face: -1,
          id: `sw${cfg.id}c`,
          activated: false,
          targets: [`br${cfg.id}`, `door${cfg.id}`],
          label: 'Invert Mechanism'
        }
      }));
    }

    cx += o.x;
    cz += o.z;
    blocks.push(block(cx, ceilY, cz, {
      feature: { type: 'gravity', face: -1, label: 'Restore Gravity' }
    }));

    // Floor Wing 2 (y = 0)
    blocks.push(block(cx, 0, cz));
    if (cfg.mirage) {
      blocks.push(block(cx - d.x, 0, cz - d.z, {
        feature: { type: 'wrongDoor', face: 1, label: 'Test Archway' }
      }));
    }

    let fx = cx + d.x;
    let fz = cz + d.z;
    if (!cfg.ceilSwitch) {
      blocks.push(block(fx, 0, fz, {
        feature: {
          type: 'switch',
          face: 1,
          id: `sw${cfg.id}f`,
          activated: false,
          targets: [`br${cfg.id}`, `door${cfg.id}`],
          label: 'Unseal Vault'
        }
      }));
      fx += o.x; fz += o.z;
      blocks.push(block(fx, 0, fz));
    } else {
      blocks.push(block(fx, 0, fz));
    }

    if (cfg.endOnCeiling) {
      fx += d.x; fz += d.z;
      blocks.push(block(fx, 0, fz, {
        feature: { type: 'gravity', face: 1, label: 'Invert Gravity' }
      }));
      blocks.push(block(fx, ceilY, fz));
      fx += d.x; fz += d.z;
      blocks.push(block(fx, ceilY, fz, { tag: `br${cfg.id}`, active: false, bridge: true }));
      fx += d.x; fz += d.z;
      blocks.push(block(fx, ceilY, fz, {
        tag: `door${cfg.id}`,
        feature: { type: 'door', face: -1, open: false, locked: true }
      }));
      fx += d.x; fz += d.z;
      blocks.push(block(fx, ceilY, fz, { feature: { type: 'exit', face: -1, open: true } }));
      dec.push(block(fx, ceilY + 1, fz, { decorative: true }));
    } else {
      fx += d.x; fz += d.z;
      blocks.push(block(fx, 0, fz, { tag: `br${cfg.id}`, active: false, bridge: true }));
      fx += d.x; fz += d.z;
      blocks.push(block(fx, 0, fz, {
        tag: `door${cfg.id}`,
        feature: { type: 'door', face: 1, open: false, locked: true }
      }));
      fx += d.x; fz += d.z;
      blocks.push(block(fx, 0, fz, { feature: { type: 'exit', face: 1, open: true } }));
      dec.push(block(fx, -1, fz, { decorative: true }));
    }

    addBlocksUnique(blocks, dec);
    return {
      id: cfg.id,
      roman: toRoman(cfg.id),
      name: cfg.name,
      subtitle: cfg.subtitle,
      hint: cfg.hint,
      completionText: cfg.completionText,
      palette: cfg.palette,
      start: { x: 0, y: 0, z: 0, face: 1 },
      startRot: cfg.startRot || 0,
      startGravity: 1,
      blocks
    };
  }

  // Archetype D: Combined Gravity + Perspective Illusions (Chapters 31–40)
  function buildIllusionGravityLevel(cfg) {
    const d = dirVec(cfg.dir);
    const o = orthoVec(cfg.dir);
    const blocks = [];
    const dec = [];

    // Start plateau (y = 1)
    blocks.push(block(0, 1, 0));
    blocks.push(block(d.x, 1, d.z));
    dec.push(block(0, 0, 0, { decorative: true }));

    let px = d.x * 2;
    let py = 1;
    let pz = d.z * 2;
    blocks.push(block(px, py, pz));

    if (cfg.mirage) {
      blocks.push(block(d.x + o.x, 1, d.z + o.z, {
        feature: { type: 'wrongDoor', face: 1, label: 'Test Archway' }
      }));
    }

    if (cfg.normalPerspectiveFirst) {
      const del1 = perspectiveDelta(cfg.rot1, 1, -1, cfg.du1 || -1, cfg.dv1 || -1);
      px += del1.dx; py += del1.dy; pz += del1.dz;
      blocks.push(block(px, py, pz));
      px += d.x; pz += d.z;
    }

    // Gravity Monolith 1 -> Ceiling (y = py + 3)
    blocks.push(block(px, py, pz, {
      feature: { type: 'gravity', face: 1, label: 'Invert Gravity' }
    }));
    const cY = py + 3;
    blocks.push(block(px, cY, pz));
    px += o.x; pz += o.z;
    blocks.push(block(px, cY, pz));

    if (cfg.ceilSwitch) {
      const swS = cfg.swSide || -1;
      blocks.push(block(px + o.x * swS, cY, pz + o.z * swS, {
        feature: {
          type: 'switch',
          face: -1,
          id: `sw${cfg.id}`,
          activated: false,
          targets: [`br${cfg.id}`, `door${cfg.id}`],
          label: 'Align Sanctuary'
        }
      }));
    }

    // Inverted Perspective Hop (grav = -1, dy = +2 so s = -2)!
    const delInv = perspectiveDelta(cfg.rotInv, -1, 2, cfg.duInv || 1, cfg.dvInv || -1);
    let qx = px + delInv.dx;
    let qy = cY + delInv.dy;
    let qz = pz + delInv.dz;
    blocks.push(block(qx, qy, qz));
    qx += d.x; qz += d.z;

    if (cfg.exitOnCeiling) {
      if (cfg.ceilSwitch) {
        blocks.push(block(qx, qy, qz, { tag: `br${cfg.id}`, active: false, bridge: true }));
        qx += d.x; qz += d.z;
        blocks.push(block(qx, qy, qz, {
          tag: `door${cfg.id}`,
          feature: { type: 'door', face: -1, open: false, locked: true }
        }));
        qx += d.x; qz += d.z;
      }
      blocks.push(block(qx, qy, qz, { feature: { type: 'exit', face: -1, open: true } }));
      dec.push(block(qx, qy + 1, qz, { decorative: true }));
    } else {
      // Restore gravity down to lower exit wing
      blocks.push(block(qx, qy, qz, {
        feature: { type: 'gravity', face: -1, label: 'Restore Gravity' }
      }));
      const lowY = qy - 4;
      blocks.push(block(qx, lowY, qz));
      qx += d.x; qz += d.z;
      if (cfg.ceilSwitch) {
        blocks.push(block(qx, lowY, qz, { tag: `br${cfg.id}`, active: false, bridge: true }));
        qx += d.x; qz += d.z;
        blocks.push(block(qx, lowY, qz, {
          tag: `door${cfg.id}`,
          feature: { type: 'door', face: 1, open: false, locked: true }
        }));
        qx += d.x; qz += d.z;
      }
      blocks.push(block(qx, lowY, qz, { feature: { type: 'exit', face: 1, open: true } }));
      dec.push(block(qx, lowY - 1, qz, { decorative: true }));
    }

    addBlocksUnique(blocks, dec);
    return {
      id: cfg.id,
      roman: toRoman(cfg.id),
      name: cfg.name,
      subtitle: cfg.subtitle,
      hint: cfg.hint,
      completionText: cfg.completionText,
      palette: cfg.palette,
      start: { x: 0, y: 1, z: 0, face: 1 },
      startRot: cfg.startRot || 0,
      startGravity: 1,
      blocks
    };
  }

  // Archetype E: Master 3-Act Paradox Citadels (Chapters 41–50)
  function buildParadoxCitadel(cfg) {
    const d = dirVec(cfg.dir);
    const o = orthoVec(cfg.dir);
    const blocks = [];
    const dec = [];

    // Act 1: Courtyard + Switch 1 + Mirage decoy + Bridge 1 + Perspective Hop 1
    blocks.push(block(0, 2, 0));
    blocks.push(block(d.x, 2, d.z));
    dec.push(block(0, 1, 0, { decorative: true }));

    blocks.push(block(d.x - o.x, 2, d.z - o.z, {
      feature: { type: 'wrongDoor', face: 1, label: 'Test Archway' }
    }));

    blocks.push(block(d.x + o.x, 2, d.z + o.z, {
      feature: {
        type: 'switch',
        face: 1,
        id: `sw${cfg.id}a`,
        activated: false,
        targets: [`br${cfg.id}a`],
        label: 'Extend First Span'
      }
    }));

    blocks.push(block(d.x * 2, 2, d.z * 2, { tag: `br${cfg.id}a`, active: false, bridge: true }));
    const ax = d.x * 3;
    const ay = 2;
    const az = d.z * 3;
    blocks.push(block(ax, ay, az));
    dec.push(block(ax, ay - 1, az, { decorative: true }));

    // Perspective Hop 1 (rot1, grav=1, dy=-2)
    const del1 = perspectiveDelta(cfg.rot1, 1, -2, cfg.du1 || -1, cfg.dv1 || -1);
    let bx = ax + del1.dx;
    let by = ay + del1.dy;
    let bz = az + del1.dz;
    blocks.push(block(bx, by, bz));
    bx += d.x; bz += d.z;
    blocks.push(block(bx, by, bz, {
      feature: { type: 'gravity', face: 1, label: 'Invert Gravity' }
    }));

    // Act 2: Ceiling + Inverted Perspective Hop 2 (rot2, grav=-1, dy=+2)
    by += 3;
    blocks.push(block(bx, by, bz));
    bx += o.x; bz += o.z;
    blocks.push(block(bx, by, bz));

    const del2 = perspectiveDelta(cfg.rot2, -1, 2, cfg.du2 || 1, cfg.dv2 || -1);
    let cx = bx + del2.dx;
    let cy = by + del2.dy;
    let cz = bz + del2.dz;
    blocks.push(block(cx, cy, cz));
    cx += d.x; cz += d.z;
    blocks.push(block(cx, cy, cz, {
      feature: { type: 'gravity', face: -1, label: 'Restore Gravity' }
    }));

    // Act 3: Lower deck -> Switch 2 -> Stair -> Locked Door -> Exit
    cy -= 4;
    blocks.push(block(cx, cy, cz));
    blocks.push(block(cx + o.x, cy, cz + o.z, {
      feature: {
        type: 'switch',
        face: 1,
        id: `sw${cfg.id}b`,
        activated: false,
        targets: [`door${cfg.id}`],
        label: 'Unseal Citadel'
      }
    }));
    cx += d.x; cz += d.z; cy += 1;
    blocks.push(stair(cx, cy, cz, cfg.dir));
    cx += d.x; cz += d.z;
    blocks.push(block(cx, cy, cz, {
      tag: `door${cfg.id}`,
      feature: { type: 'door', face: 1, open: false, locked: true }
    }));
    cx += d.x; cz += d.z;
    blocks.push(block(cx, cy, cz, { feature: { type: 'exit', face: 1, open: true } }));
    dec.push(block(cx, cy - 1, cz, { decorative: true }));

    addBlocksUnique(blocks, dec);
    return {
      id: cfg.id,
      roman: toRoman(cfg.id),
      name: cfg.name,
      subtitle: cfg.subtitle,
      hint: cfg.hint,
      completionText: cfg.completionText,
      palette: cfg.palette,
      start: { x: 0, y: 2, z: 0, face: 1 },
      startRot: cfg.startRot || 0,
      startGravity: 1,
      blocks
    };
  }

  // ---------- Chapters VI–L Definitions ----------
  const EXPANSION_LEVELS = [
    // ACT I (6–10): Foundations
    buildSwitchStairLevel({
      id: 6, name: 'Twin Spans', subtitle: 'Awaken dual bridges across the chasm.',
      hint: 'Activate the first Keystone to cross, then seek the second Keystone to raise the gate.',
      completionText: 'Two bridges answer a single resolve.',
      palette: PALETTES.dawn, dir: '+x', sideA: -1, dual: true, steps: 1
    }),
    buildSwitchStairLevel({
      id: 7, name: 'The Spiral Ascent', subtitle: 'Climb the winding limestone tower.',
      hint: 'Awaken the Keystone before ascending the turning stairs.',
      completionText: 'Each riser lifts you above the mist.',
      palette: PALETTES.sage, dir: '+z', sideA: -1, dual: false, turnStair: true, steps: 2
    }),
    buildSwitchStairLevel({
      id: 8, name: 'Crossroads of Dawn', subtitle: 'Discern true mechanism from mirage.',
      hint: 'Ignore the hollow mirage arch and activate the glowing Keystone.',
      completionText: 'Mirages fade before steady footing.',
      palette: PALETTES.ochre, dir: '+x', sideA: 1, dual: false, mirage: true, steps: 2
    }),
    buildSwitchStairLevel({
      id: 9, name: 'The Hanging Viaduct', subtitle: 'Unseal the suspended causeway.',
      hint: 'Traverse both wings to bridge the viaduct and unlock the summit.',
      completionText: 'The viaduct stands whole above the clouds.',
      palette: PALETTES.twilight, dir: '-x', sideA: -1, dual: true, turnStair: true, steps: 2
    }),
    buildSwitchStairLevel({
      id: 10, name: 'First Horizon', subtitle: 'Act I Finale — master switches and stairs.',
      hint: 'Unlock both spans, test the false arch if curious, and ascend three flights to the sanctuary.',
      completionText: 'The first horizon opens onto stranger geometry.',
      palette: PALETTES.obsidian, dir: '+z', sideA: -1, dual: true, mirage: true, turnStair: true, steps: 3
    }),

    // ACT II (11–20): Perspective
    buildPerspectiveLevel({
      id: 11, name: 'Echoes of Angle', subtitle: 'Bridge two disconnected decks with sight.',
      hint: 'Rotate the chamber with Q / E until the terraces align.',
      completionText: 'Distance collapses when seen from the right angle.',
      palette: PALETTES.sage, dir: '+x', rot1: 1, du1: -1, dv1: -1, stairsBefore: true
    }),
    buildPerspectiveLevel({
      id: 12, name: 'Quarter Turn', subtitle: 'Look three-quarters around the void.',
      hint: 'Rotate to 270° to weld the suspended balcony to the lower steps.',
      completionText: 'A quarter turn reshaped the gulf.',
      palette: PALETTES.dawn, dir: '+z', rot1: 3, du1: 1, dv1: -1, stairsBefore: false, stairsAfter: true
    }),
    buildPerspectiveLevel({
      id: 13, name: 'The Twin Terraces', subtitle: 'Chain two perspective alignments.',
      hint: 'Align at 90° to cross the first gap, then rotate to 180° for the final span.',
      completionText: 'Two angles, one unbroken path.',
      palette: PALETTES.ochre, dir: '+x', dir2: '+z', rot1: 1, rot2: 2, du1: -1, dv1: -1, du2: 1, dv2: -1, stairsBefore: true
    }),
    buildPerspectiveLevel({
      id: 14, name: 'Behind the Obelisk', subtitle: 'Seek what the pillar conceals.',
      hint: 'A mirage door guards the plaza; rotate to 180° to reveal the true bridge.',
      completionText: 'What was hidden behind stone stepped into view.',
      palette: PALETTES.ochre, dir: '+z', rot1: 2, du1: -1, dv1: -1, stairsBefore: false, mirage: true
    }),
    buildPerspectiveLevel({
      id: 15, name: 'Keystone Angle', subtitle: 'Cross by illusion to awaken the gate.',
      hint: 'Align the chamber at 90°, step onto the far island, activate the Keystone, and cross the new bridge.',
      completionText: 'Sight unlocked the stone, and stone unlocked the gate.',
      palette: PALETTES.twilight, dir: '+x', dir2: '+x', rot1: 1, du1: -1, dv1: -1, swSide: 1, stairsBefore: true, withSwitch: true
    }),
    buildPerspectiveLevel({
      id: 16, name: 'Staircase Mirage', subtitle: 'Climb above the decoy archway.',
      hint: 'Ascend the stairs and rotate to 270° to step across the chasm.',
      completionText: 'The decoy yielded to higher ground.',
      palette: PALETTES.dawn, dir: '-x', rot1: 3, du1: -1, dv1: -1, stairsBefore: true, mirage: true, stairsAfter: true
    }),
    buildPerspectiveLevel({
      id: 17, name: 'Broken Cloister', subtitle: 'Join the severed stone wings.',
      hint: 'Use 270° rotation to bridge the gap, awaken the Keystone, and climb toward the exit.',
      completionText: 'The cloister remembers its lost symmetry.',
      palette: PALETTES.sage, dir: '+z', dir2: '+x', rot1: 3, du1: 1, dv1: -1, swSide: -1, stairsBefore: false, withSwitch: true, stairsAfter: true
    }),
    buildPerspectiveLevel({
      id: 18, name: 'The Folded Bridge', subtitle: 'Fold space twice across opposing angles.',
      hint: 'First align at 90°, then ascend the far stair and rotate to 270°.',
      completionText: 'Space folded neatly along your footsteps.',
      palette: PALETTES.ochre, dir: '+x', dir2: '+z', rot1: 1, rot2: 3, du1: -1, dv1: -1, du2: 1, dv2: -1, stairsBefore: true
    }),
    buildPerspectiveLevel({
      id: 19, name: 'Threefold Sight', subtitle: 'Three islands linked by light and keystones.',
      hint: 'Bridge at 180°, awaken the Keystone, climb, and bridge again at 90°.',
      completionText: 'Three scattered stones became one sanctuary.',
      palette: PALETTES.twilight, dir: '+z', dir2: '+x', rot1: 2, rot2: 1, du1: 1, dv1: -1, du2: -1, dv2: -1, swSide: -1, stairsBefore: true, withSwitch: true
    }),
    buildPerspectiveLevel({
      id: 20, name: 'Grand Alignment', subtitle: 'Act II Finale — master every perspective angle.',
      hint: 'Ignore the mirage, align at 270° then 90°, and unlock the final archway.',
      completionText: 'Perspective now obeys your eye.',
      palette: PALETTES.obsidian, dir: '+x', dir2: '+z', rot1: 3, rot2: 1, du1: -1, dv1: -1, du2: -1, dv2: -1, swSide: 1, stairsBefore: true, withSwitch: true, mirage: true
    }),

    // ACT III (21–30): Gravity Inversion
    buildGravityLevel({
      id: 21, name: 'Ceiling Walk', subtitle: 'Step into inverted gravity.',
      hint: 'Use the Gravity Monolith to walk the ceiling, then return below to unseal the exit.',
      completionText: 'Up and down traded places without a sound.',
      palette: PALETTES.twilight, dir: '+x', ceilY: 4, ceilSwitch: false, endOnCeiling: false
    }),
    buildGravityLevel({
      id: 22, name: 'The Inverted Gate', subtitle: 'Unlock the floor from the sky above.',
      hint: 'Invert onto the ceiling, activate the upside-down Keystone, then restore gravity to cross.',
      completionText: 'What was sealed below answered from above.',
      palette: PALETTES.sage, dir: '+z', ceilY: 4, ceilSwitch: true, endOnCeiling: false
    }),
    buildGravityLevel({
      id: 23, name: 'Pendulum Shaft', subtitle: 'Oscillate between floor and underside.',
      hint: 'Invert, cross the underside, restore gravity, and invert once more toward the ceiling gate.',
      completionText: 'Gravity swung like a slow pendulum.',
      palette: PALETTES.twilight, dir: '+x', ceilY: 4, ceilSwitch: true, endOnCeiling: true
    }),
    buildGravityLevel({
      id: 24, name: 'Under the Arch', subtitle: 'Bypass the mirage on the lower deck.',
      hint: 'Step past the hollow arch, unseal the gate, and rise to the ceiling sanctuary.',
      completionText: 'Below the stone lay the skyward door.',
      palette: PALETTES.ochre, dir: '+z', ceilY: 4, ceilSwitch: false, endOnCeiling: true, mirage: true
    }),
    buildGravityLevel({
      id: 25, name: 'Twin Monoliths', subtitle: 'Ascend stairs before inverting.',
      hint: 'Climb the stair to the first monolith, flip to the ceiling, and unlock the underside bridge.',
      completionText: 'Every pillar answers a change of weight.',
      palette: PALETTES.dawn, dir: '+x', ceilY: 5, stairStart: true, ceilSwitch: true, endOnCeiling: true
    }),
    buildGravityLevel({
      id: 26, name: 'Skyward Stair', subtitle: 'Step up, then fall upward.',
      hint: 'Climb the steps to reach the monolith, traverse the ceiling, and return to the floor gate.',
      completionText: 'The stairs pointed skyward in more ways than one.',
      palette: PALETTES.sage, dir: '-x', ceilY: 5, stairStart: true, ceilSwitch: false, endOnCeiling: false
    }),
    buildGravityLevel({
      id: 27, name: 'Weightless Return', subtitle: 'Leave the ceiling switch awakened.',
      hint: 'Flip up to trigger the ceiling Keystone, return to ground, then flip once more to exit.',
      completionText: 'Weightlessness left the pathway open.',
      palette: PALETTES.obsidian, dir: '+z', ceilY: 4, ceilSwitch: true, endOnCeiling: true, mirage: true
    }),
    buildGravityLevel({
      id: 28, name: 'Mirrored Vault', subtitle: 'Seek the underside exit behind the decoy.',
      hint: 'Avoid the mirage arch, unlock the vault below, and ascend to the ceiling portal.',
      completionText: 'The mirrored vault stood inverted in calm dusk.',
      palette: PALETTES.ochre, dir: '+x', ceilY: 4, ceilSwitch: false, endOnCeiling: true, mirage: true
    }),
    buildGravityLevel({
      id: 29, name: 'The Suspended Spire', subtitle: 'High ceilings and distant stone.',
      hint: 'Climb the stair, invert into the high spire, awaken its keystone, and descend.',
      completionText: 'Even at dizzying heights, stone held fast.',
      palette: PALETTES.twilight, dir: '-z', ceilY: 5, stairStart: true, ceilSwitch: true, endOnCeiling: false
    }),
    buildGravityLevel({
      id: 30, name: 'Zenith Flip', subtitle: 'Act III Finale — master gravity shifts.',
      hint: 'Ascend, invert, awaken the ceiling keystone, return past the mirage, and soar to the final gate.',
      completionText: 'Gravity bows quietly to your command.',
      palette: PALETTES.obsidian, dir: '+x', ceilY: 5, stairStart: true, ceilSwitch: true, endOnCeiling: true, mirage: true
    }),

    // ACT IV (31–40): Illusions + Gravity
    buildIllusionGravityLevel({
      id: 31, name: 'Inverted Sight', subtitle: 'Align perspective while upside down.',
      hint: 'Invert onto the ceiling first, then rotate to 270° to bridge the upper slabs.',
      completionText: 'Even inverted, perspective weaves the void.',
      palette: PALETTES.twilight, dir: '+x', rotInv: 3, duInv: 1, dvInv: -1, exitOnCeiling: true
    }),
    buildIllusionGravityLevel({
      id: 32, name: 'False Threshold', subtitle: 'Three angles, one hidden underside bridge.',
      hint: 'Pass the hollow archway, invert gravity, and rotate to 90° on the ceiling.',
      completionText: 'Behind the false threshold waited the true sky.',
      palette: PALETTES.ochre, dir: '+z', rotInv: 1, duInv: -1, dvInv: -1, mirage: true, exitOnCeiling: false
    }),
    buildIllusionGravityLevel({
      id: 33, name: 'Split Horizon', subtitle: 'Bridge below, then invert above.',
      hint: 'Rotate to 90° in normal gravity, invert at the monolith, then align at 180° overhead.',
      completionText: 'Both horizons bent to meet your stride.',
      palette: PALETTES.dawn, dir: '+x', normalPerspectiveFirst: true, rot1: 1, rotInv: 2, exitOnCeiling: true
    }),
    buildIllusionGravityLevel({
      id: 34, name: 'Keystone in the Sky', subtitle: 'Unlock the underside span via rotation.',
      hint: 'Invert to the ceiling, awaken the Keystone, then rotate to 270° to reach the ceiling gate.',
      completionText: 'A celestial key opened an impossible arch.',
      palette: PALETTES.sage, dir: '+z', rotInv: 3, duInv: -1, dvInv: -1, swSide: -1, ceilSwitch: true, exitOnCeiling: true
    }),
    buildIllusionGravityLevel({
      id: 35, name: 'The Glass Corridor', subtitle: 'Rotate upside down to descend safely.',
      hint: 'Flip to the ceiling, awaken the mechanism, align at 90°, and restore gravity.',
      completionText: 'Through angled glass, the path grew clear.',
      palette: PALETTES.ochre, dir: '-x', rotInv: 1, ceilSwitch: true, mirage: true, exitOnCeiling: false
    }),
    buildIllusionGravityLevel({
      id: 36, name: 'Double Illusion', subtitle: 'Two perspectives separated by gravity.',
      hint: 'Cross at 270° below, invert, then cross at 90° above.',
      completionText: 'Two illusions interlocked across vertical space.',
      palette: PALETTES.twilight, dir: '+x', normalPerspectiveFirst: true, rot1: 3, du1: -1, dv1: -1, rotInv: 1, duInv: -1, dvInv: -1, exitOnCeiling: false
    }),
    buildIllusionGravityLevel({
      id: 37, name: 'Veil of Amber', subtitle: 'Violet dusk conceals the ceiling link.',
      hint: 'Ignore the mirage door, invert, awaken the keystone, and align at 180°.',
      completionText: 'Amber light spilled across the hidden crossing.',
      palette: PALETTES.ochre, dir: '+z', rotInv: 2, ceilSwitch: true, mirage: true, exitOnCeiling: true
    }),
    buildIllusionGravityLevel({
      id: 38, name: 'Paradox Loop', subtitle: 'Cross, invert, unlock, and return below.',
      hint: 'Bridge at 90° below, invert, trigger the ceiling keystone, align at 270°, then drop down.',
      completionText: 'The paradox closed into a graceful loop.',
      palette: PALETTES.dawn, dir: '-z', normalPerspectiveFirst: true, rot1: 1, du1: 1, dv1: -1, rotInv: 3, duInv: -1, dvInv: -1, swSide: 1, ceilSwitch: true, exitOnCeiling: false
    }),
    buildIllusionGravityLevel({
      id: 39, name: 'Labyrinth of Angles', subtitle: 'Four disconnected wings, one thread.',
      hint: 'Link at 90° below, invert, awaken the sky keystone, and link at 270° above.',
      completionText: 'Every scattered wing found its place.',
      palette: PALETTES.sage, dir: '+x', normalPerspectiveFirst: true, rot1: 1, rotInv: 3, ceilSwitch: true, mirage: true, exitOnCeiling: true
    }),
    buildIllusionGravityLevel({
      id: 40, name: 'Dusk Sanctuary', subtitle: 'Act IV Finale — twilight perspective & inversion.',
      hint: 'Navigate the amber decoys, cross at 270°, invert, awaken the keystone, and align at 90°.',
      completionText: 'The dusk sanctuary opened its deepest hall.',
      palette: PALETTES.ochre, dir: '+z', normalPerspectiveFirst: true, rot1: 3, du1: 1, dv1: -1, rotInv: 1, duInv: -1, dvInv: -1, swSide: 1, ceilSwitch: true, mirage: true, exitOnCeiling: false
    }),

    // ACT V (41–50): Paradox Citadels
    buildParadoxCitadel({
      id: 41, name: 'Obsidian Spire', subtitle: 'Three acts of space and gravity.',
      hint: 'Extend the span, align at 90°, invert, align at 270°, then descend to unlock the citadel.',
      completionText: 'The obsidian spire yielded to your rhythm.',
      palette: PALETTES.obsidian, dir: '+x', rot1: 1, rot2: 3
    }),
    buildParadoxCitadel({
      id: 42, name: 'Shattered Meridian', subtitle: 'Meridians cross only in perspective.',
      hint: 'Bridge the first wing, rotate to 180°, invert, rotate to 90°, and unseal the lower stair.',
      completionText: 'Broken meridians aligned in stillness.',
      palette: PALETTES.twilight, dir: '+z', rot1: 2, rot2: 1
    }),
    buildParadoxCitadel({
      id: 43, name: 'Amber Citadel', subtitle: 'Dusk walls hide an inverted skyway.',
      hint: 'Pass the amber decoy, cross at 270°, invert, align at 180°, then climb the final steps.',
      completionText: 'Amber gates parted at your approach.',
      palette: PALETTES.ochre, dir: '+x', rot1: 3, rot2: 2
    }),
    buildParadoxCitadel({
      id: 44, name: 'The Silent Loom', subtitle: 'Weave floor and ceiling into one cloth.',
      hint: 'Unseal the span, bridge at 90°, flip gravity, bridge at 180°, and unlock the sanctuary.',
      completionText: 'Space wove silently beneath your feet.',
      palette: PALETTES.dawn, dir: '-x', rot1: 1, rot2: 2
    }),
    buildParadoxCitadel({
      id: 45, name: 'Crown of Shadows', subtitle: 'Seek angles hidden beneath the crown.',
      hint: 'Extend the first bridge, align at 270°, invert, align at 90°, then ascend.',
      completionText: 'Shadows parted around the true gate.',
      palette: PALETTES.sage, dir: '-z', rot1: 3, rot2: 1, du1: 1, dv1: -1, du2: -1, dv2: -1
    }),
    buildParadoxCitadel({
      id: 46, name: 'Astral Viaduct', subtitle: 'Cross starlit stone upside down.',
      hint: 'Activate the first keystone, rotate to 180°, invert, rotate to 270°, and restore gravity.',
      completionText: 'Starlight traced the viaduct ahead.',
      palette: PALETTES.obsidian, dir: '+x', rot1: 2, rot2: 3
    }),
    buildParadoxCitadel({
      id: 47, name: 'Dusk Pendulum', subtitle: 'Turn from twilight into warm horizon.',
      hint: 'Bridge at 90°, flip upside down, bridge at 270°, and unlock the summit arch.',
      completionText: 'The pendulum came to rest at the threshold.',
      palette: PALETTES.ochre, dir: '+z', rot1: 1, rot2: 3
    }),
    buildParadoxCitadel({
      id: 48, name: 'Chamber of Echoes', subtitle: 'Every step echoes across three planes.',
      hint: 'Extend the bridge, align at 270°, invert, align at 180°, and climb to the exit.',
      completionText: 'Echoes stilled inside the inner court.',
      palette: PALETTES.twilight, dir: '-x', rot1: 3, rot2: 2
    }),
    buildParadoxCitadel({
      id: 49, name: 'Threshold of Dawn', subtitle: 'One last climb before the infinite.',
      hint: 'Unseal the span, rotate to 180°, flip gravity, rotate to 90°, and unlock the final stair.',
      completionText: 'Only the final horizon remains.',
      palette: PALETTES.dawn, dir: '-z', rot1: 2, rot2: 1
    }),
    buildParadoxCitadel({
      id: 50, name: 'Infinite Horizon', subtitle: 'Grand Finale — master of impossible space.',
      hint: 'Awaken the first span, cross at 90°, invert gravity, bridge at 270°, restore weight, and unseal the final horizon.',
      completionText: 'All fifty chambers stand resolved. Space and gravity are yours.',
      palette: PALETTES.obsidian, dir: '+x', rot1: 1, rot2: 3, startRot: 2
    })
  ];

  const LEVELS = CORE_LEVELS.concat(EXPANSION_LEVELS);
  global.IMPOSSIBLE_LEVELS = LEVELS;
})(window);
