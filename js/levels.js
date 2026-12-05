(function (global) {
  'use strict';

  const PALETTES = {
    dawn: {
      bgTop: '#161b2a',
      bgBottom: '#2d2638',
      glow: 'rgba(243, 198, 143, 0.16)',
      top: '#e7ddd0',
      left: '#b8aa9d',
      right: '#847873',
      bottom: '#766b6b',
      stair: '#d8cbbd',
      accent: '#f3d6a4',
      cyan: '#7be0e8',
      door: '#f0b875',
      mirage: '#d88296'
    },
    sage: {
      bgTop: '#111d22',
      bgBottom: '#20353b',
      glow: 'rgba(137, 212, 199, 0.16)',
      top: '#dfeae6',
      left: '#a4beb8',
      right: '#6f8c89',
      bottom: '#5f7b7a',
      stair: '#c8dcd6',
      accent: '#f3d6a4',
      cyan: '#7be0e8',
      door: '#8ee0cb',
      mirage: '#d88296'
    },
    twilight: {
      bgTop: '#0d1222',
      bgBottom: '#1c2444',
      glow: 'rgba(123, 224, 232, 0.18)',
      top: '#d4ddf0',
      left: '#8f9ec2',
      right: '#59678e',
      bottom: '#7e93c9',
      stair: '#bcc8e4',
      accent: '#f3d6a4',
      cyan: '#7be0e8',
      door: '#7be0e8',
      mirage: '#d88296'
    },
    ochre: {
      bgTop: '#1b1414',
      bgBottom: '#362620',
      glow: 'rgba(237, 174, 114, 0.17)',
      top: '#eddcc7',
      left: '#c2a07e',
      right: '#8b684f',
      bottom: '#725642',
      stair: '#dfc5a8',
      accent: '#f5cb86',
      cyan: '#7be0e8',
      door: '#f5cb86',
      mirage: '#e07a7a'
    },
    obsidian: {
      bgTop: '#090a12',
      bgBottom: '#1c182c',
      glow: 'rgba(243, 214, 164, 0.2)',
      top: '#ece8e1',
      left: '#9e97a8',
      right: '#5a5469',
      bottom: '#8a82a6',
      stair: '#d4cedb',
      accent: '#f3d6a4',
      cyan: '#79e8f0',
      door: '#f3d6a4',
      mirage: '#e27488'
    }
  };

  function block(x, y, z, extra = {}) {
    return Object.assign({ x, y, z, kind: 'block', active: true }, extra);
  }

  function stair(x, y, z, dir, extra = {}) {
    return Object.assign({ x, y, z, kind: 'stair', dir, active: true }, extra);
  }

  const LEVELS = [
    // LEVEL 1: THE BEGINNING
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
        // Switch wing
        block(2, 0, -1),
        block(2, 0, -2, {
          feature: { type: 'switch', face: 1, id: 'sw1', activated: false, targets: ['bridge1', 'door1'], label: 'Activate Keystone' }
        }),
        // Main path toward exit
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
        // Architectural pillars
        block(4, -1, 2, { decorative: true }),
        block(5, -1, 2, { decorative: true }),
        block(0, -1, 0, { decorative: true })
      ]
    },

    // LEVEL 2: THE IMPOSSIBLE STAIRCASE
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
        // Lower terrace & first staircase
        block(0, 0, 2),
        block(1, 0, 2),
        stair(2, 1, 2, '+x'),
        stair(3, 2, 2, '+x'),
        block(4, 2, 2),
        // Supporting pillars
        block(4, 1, 2, { decorative: true }),
        block(4, 0, 2, { decorative: true }),
        block(0, -1, 2, { decorative: true }),

        // Second impossible terrace (aligns with (4,2,2) at rot = 1)
        block(2, 0, 5),
        stair(2, 1, 6, '+z'),
        stair(2, 2, 7, '+z'),
        block(2, 2, 8),
        block(1, 2, 8, {
          feature: { type: 'exit', face: 1, open: true }
        }),
        // Supporting pillars
        block(2, 1, 8, { decorative: true }),
        block(2, 0, 8, { decorative: true }),
        block(2, -1, 5, { decorative: true })
      ]
    },

    // LEVEL 3: UPSIDE DOWN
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
        // Lower Wing A
        block(0, 0, 0),
        block(1, 0, 0),
        block(2, 0, 0, {
          feature: { type: 'gravity', face: 1, label: 'Invert Gravity' }
        }),

        // Upper Ceiling Path (walkable on underside face: -1)
        block(2, 4, 0),
        block(1, 4, 0),
        block(1, 4, 1),
        block(1, 4, 2, {
          feature: { type: 'gravity', face: -1, label: 'Restore Gravity' }
        }),

        // Lower Wing B (disconnected from Wing A)
        block(1, 0, 2),
        block(2, 0, 2, {
          feature: { type: 'switch', face: 1, id: 'sw3', activated: false, targets: ['bridge3', 'door3'], label: 'Unseal Ceiling Gate' }
        }),
        block(3, 0, 2),
        block(4, 0, 2, {
          feature: { type: 'gravity', face: 1, label: 'Invert Gravity' }
        }),

        // Upper Finale Wing (underside)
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

        // Architectural framing
        block(0, -1, 0, { decorative: true }),
        block(4, 5, 0, { decorative: true })
      ]
    },

    // LEVEL 4: THE WRONG DOOR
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
        // Central elevated courtyard (y = 1)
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

        // Decorative archway facade hiding the true path at rot = 0
        block(0, 1, 3, { decorative: true }),
        block(0, 2, 3, { decorative: true }),
        block(-1, 1, 3, { decorative: true }),
        block(2, 0, 2, { decorative: true }),
        block(3, 0, 1, { decorative: true }),

        // Hidden sanctuary (connects from (1,1,1) at rot = 1!)
        block(-1, 0, 2),
        block(-2, 0, 2, {
          feature: { type: 'exit', face: 1, open: true }
        }),
        block(-2, -1, 2, { decorative: true })
      ]
    },

    // LEVEL 5: REALITY BREAK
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
        // Act 1: Lower courtyard
        block(0, 1, 0),
        block(1, 1, 0),
        block(2, 1, 0),
        // Mirage branch
        block(0, 1, -1),
        block(0, 1, -2, {
          feature: { type: 'wrongDoor', face: 1, label: 'Test Archway' }
        }),
        // Switch 1
        block(2, 1, 1, {
          feature: { type: 'switch', face: 1, id: 'sw5a', activated: false, targets: ['bridge5a'], label: 'Extend Span' }
        }),
        // Bridge + Gravity Monolith 1
        block(3, 1, 0, { tag: 'bridge5a', active: false, bridge: true }),
        block(4, 1, 0, {
          feature: { type: 'gravity', face: 1, label: 'Invert Gravity' }
        }),

        // Act 2: Inverted ceiling (y = 3) -> Perspective bridge at rot = 3 to (7, 5, -1)
        block(4, 3, 0),
        block(4, 3, 1),
        block(7, 5, -1),
        block(7, 5, -2, {
          feature: { type: 'gravity', face: -1, label: 'Restore Gravity' }
        }),

        // Act 3: Final lower deck -> Staircase -> Locked Gate -> Exit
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

        // Framing pillars
        block(0, 0, 0, { decorative: true }),
        block(4, 0, 0, { decorative: true }),
        block(7, 0, -2, { decorative: true }),
        block(7, 1, -5, { decorative: true })
      ]
    }
  ];

  global.IMPOSSIBLE_LEVELS = LEVELS;
})(window);
