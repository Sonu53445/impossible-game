(function (global) {
  'use strict';

  const STORAGE_KEY = 'impossible_game_save_v1';

  const DEFAULT_SAVE = {
    unlockedLevel: 1,
    completedLevels: [],
    settings: {
      muted: false,
      musicVolume: 0.6,
      sfxVolume: 0.8,
      touchMode: 'auto' // 'auto' | 'on' | 'off'
    }
  };

  function loadSave() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return JSON.parse(JSON.stringify(DEFAULT_SAVE));
      const parsed = JSON.parse(raw);
      return {
        unlockedLevel: Math.max(1, Math.min(global.IMPOSSIBLE_LEVELS.length, parsed.unlockedLevel || 1)),
        completedLevels: Array.isArray(parsed.completedLevels) ? parsed.completedLevels : [],
        settings: Object.assign({}, DEFAULT_SAVE.settings, parsed.settings || {})
      };
    } catch (e) {
      return JSON.parse(JSON.stringify(DEFAULT_SAVE));
    }
  }

  function writeSave(data) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      // Ignore storage quota / private mode errors gracefully
    }
  }

  const audio = global.ImpossibleAudio;
  const levels = global.IMPOSSIBLE_LEVELS;
  const canvas = document.getElementById('game-canvas');

  const screens = {
    menu: document.getElementById('screen-menu'),
    levels: document.getElementById('screen-levels'),
    settings: document.getElementById('screen-settings'),
    pause: document.getElementById('screen-pause'),
    complete: document.getElementById('screen-complete')
  };

  const els = {
    hud: document.getElementById('hud'),
    hudLevelNum: document.getElementById('hud-level-num'),
    hudLevelName: document.getElementById('hud-level-name'),
    hudStatusPill: document.getElementById('hud-status-pill'),
    promptBanner: document.getElementById('prompt-banner'),
    promptText: document.getElementById('prompt-text'),
    desktopHints: document.getElementById('desktop-hints'),
    touchControls: document.getElementById('touch-controls'),
    touchInteract: document.getElementById('touch-interact'),

    btnPlay: document.getElementById('btn-play'),
    btnPlayLabel: document.getElementById('btn-play-label'),
    btnLevels: document.getElementById('btn-levels'),
    btnSettings: document.getElementById('btn-settings'),
    menuProgressNote: document.getElementById('menu-progress-note'),

    levelsGrid: document.getElementById('levels-grid'),
    btnLevelsBack: document.getElementById('btn-levels-back'),

    btnSettingsBack: document.getElementById('btn-settings-back'),
    toggleMute: document.getElementById('toggle-mute'),
    sliderMusic: document.getElementById('slider-music'),
    valMusic: document.getElementById('val-music'),
    sliderSfx: document.getElementById('slider-sfx'),
    valSfx: document.getElementById('val-sfx'),
    selectTouch: document.getElementById('select-touch'),
    btnResetProgress: document.getElementById('btn-reset-progress'),

    btnPause: document.getElementById('btn-pause'),
    btnHudSound: document.getElementById('btn-hud-sound'),
    iconSoundOn: document.getElementById('icon-sound-on'),
    iconSoundOff: document.getElementById('icon-sound-off'),
    btnHudRestart: document.getElementById('btn-hud-restart'),

    pauseLevelTitle: document.getElementById('pause-level-title'),
    pauseLevelHint: document.getElementById('pause-level-hint'),
    btnResume: document.getElementById('btn-resume'),
    btnRestart: document.getElementById('btn-restart'),
    btnPauseSettings: document.getElementById('btn-pause-settings'),
    btnPauseLevels: document.getElementById('btn-pause-levels'),
    btnPauseMenu: document.getElementById('btn-pause-menu'),

    completeTitle: document.getElementById('complete-title'),
    completeSubtitle: document.getElementById('complete-subtitle'),
    completeStats: document.getElementById('complete-stats'),
    btnNextLevel: document.getElementById('btn-next-level'),
    btnCompleteReplay: document.getElementById('btn-complete-replay'),
    btnCompleteMenu: document.getElementById('btn-complete-menu')
  };

  let saveData = loadSave();
  let currentLevelIdx = 0;
  let gameState = 'menu'; // 'menu' | 'levels' | 'settings' | 'playing' | 'paused' | 'complete'
  let settingsBackTarget = 'menu';
  let levelsBackTarget = 'menu';
  let promptTimer = null;

  const engine = new global.ImpossibleEngine(canvas, audio, {
    onContextChange: (ctxInfo) => {
      updateStatusPill(ctxInfo);
      if (ctxInfo.canInteract) {
        els.touchInteract.classList.add('can-act');
        showPrompt(`${ctxInfo.interactLabel} — Press Space or tap ACT`, 0);
      } else {
        els.touchInteract.classList.remove('can-act');
        clearStickyPrompt();
      }
    },
    onMessage: (msg) => {
      showPrompt(msg, 3200);
    },
    onComplete: (stats) => {
      handleLevelComplete(stats);
    }
  });

  function isTouchEnvironment() {
    if (saveData.settings.touchMode === 'on') return true;
    if (saveData.settings.touchMode === 'off') return false;
    return (
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0 ||
      window.matchMedia('(pointer: coarse)').matches
    );
  }

  function updateTouchLayoutVisibility() {
    const inPlay = gameState === 'playing';
    const showTouch = inPlay && isTouchEnvironment();
    els.touchControls.classList.toggle('hidden', !showTouch);
    els.desktopHints.classList.toggle('hidden', !inPlay || showTouch);
    engine.setTouchReserve(showTouch ? 168 : 54);
  }

  function updateStatusPill(ctxInfo) {
    const deg = ctxInfo.rot * 90;
    const gravLabel = ctxInfo.gravity < 0 ? 'Inverted' : 'Normal';
    const linkLabel = ctxInfo.perspectiveCount > 0 ? ' • Illusion Aligned' : '';
    els.hudStatusPill.textContent = `${deg}° • ${gravLabel}${linkLabel}`;
  }

  let stickyPrompt = false;
  function showPrompt(text, durationMs = 3000) {
    if (promptTimer) {
      clearTimeout(promptTimer);
      promptTimer = null;
    }
    stickyPrompt = durationMs === 0;
    els.promptText.textContent = text;
    els.promptBanner.classList.remove('hidden');
    if (durationMs > 0) {
      promptTimer = setTimeout(() => {
        els.promptBanner.classList.add('hidden');
        stickyPrompt = false;
      }, durationMs);
    }
  }

  function clearStickyPrompt() {
    if (stickyPrompt) {
      els.promptBanner.classList.add('hidden');
      stickyPrompt = false;
    }
  }

  function setActiveScreen(name) {
    Object.keys(screens).forEach((k) => {
      screens[k].classList.toggle('active', k === name);
    });
  }

  function setGameState(nextState) {
    gameState = nextState;
    const isPlayingOrPaused = nextState === 'playing' || nextState === 'paused' || nextState === 'complete';
    els.hud.classList.toggle('hidden', nextState !== 'playing');

    if (nextState === 'playing') {
      engine.paused = false;
      setActiveScreen(null);
    } else {
      engine.paused = nextState === 'paused' || (nextState === 'settings' && settingsBackTarget === 'pause');
      if (isPlayingOrPaused && nextState === 'complete') {
        setActiveScreen('complete');
      } else if (nextState in screens) {
        setActiveScreen(nextState);
      }
    }

    if (nextState !== 'playing') {
      els.promptBanner.classList.add('hidden');
    }

    updateTouchLayoutVisibility();
  }

  function syncAudioSettings() {
    audio.setMuted(saveData.settings.muted);
    audio.setMusicVolume(saveData.settings.musicVolume);
    audio.setSfxVolume(saveData.settings.sfxVolume);

    const soundActive = !saveData.settings.muted;
    els.toggleMute.setAttribute('aria-checked', String(soundActive));
    els.iconSoundOn.classList.toggle('hidden', !soundActive);
    els.iconSoundOff.classList.toggle('hidden', soundActive);

    const mPct = Math.round(saveData.settings.musicVolume * 100);
    const sPct = Math.round(saveData.settings.sfxVolume * 100);
    els.sliderMusic.value = String(mPct);
    els.valMusic.textContent = `${mPct}%`;
    els.sliderSfx.value = String(sPct);
    els.valSfx.textContent = `${sPct}%`;
    els.selectTouch.value = saveData.settings.touchMode;
  }

  function refreshMenuUI() {
    const nextIdx = Math.min(saveData.unlockedLevel - 1, levels.length - 1);
    const targetLevel = levels[nextIdx];
    const completedCount = saveData.completedLevels.length;

    if (completedCount >= levels.length) {
      els.btnPlayLabel.textContent = 'Replay Chapter I';
      els.menuProgressNote.textContent = `All ${levels.length} chapters resolved`;
    } else if (saveData.unlockedLevel > 1) {
      els.btnPlayLabel.textContent = `Continue — Chapter ${targetLevel.roman}`;
      els.menuProgressNote.textContent = `${completedCount} of ${levels.length} chapters resolved`;
    } else {
      els.btnPlayLabel.textContent = 'Enter Chapter I';
      els.menuProgressNote.textContent = 'Chapter I unlocked';
    }
  }

  function renderLevelsGrid() {
    els.levelsGrid.innerHTML = '';
    levels.forEach((lvl, idx) => {
      const unlocked = lvl.id <= saveData.unlockedLevel;
      const done = saveData.completedLevels.includes(lvl.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'level-card';
      btn.disabled = !unlocked;

      const tag = done ? 'Resolved' : unlocked ? 'Open' : 'Locked';
      btn.innerHTML = `
        <div class="level-card-left">
          <span class="level-roman">${lvl.roman}</span>
          <div>
            <div class="level-card-title">${lvl.name}</div>
            <div class="level-card-desc">${lvl.subtitle}</div>
          </div>
        </div>
        <span class="level-card-tag">${tag}</span>
      `;

      btn.addEventListener('click', () => {
        audio.init();
        startLevel(idx);
      });
      els.levelsGrid.appendChild(btn);
    });
  }

  function startLevel(idx) {
    currentLevelIdx = Math.max(0, Math.min(levels.length - 1, idx));
    const lvl = levels[currentLevelIdx];

    els.hudLevelNum.textContent = lvl.roman;
    els.hudLevelName.textContent = lvl.name;
    els.pauseLevelTitle.textContent = `Chapter ${lvl.roman}: ${lvl.name}`;
    els.pauseLevelHint.textContent = lvl.hint;

    engine.loadLevel(lvl);
    setGameState('playing');
    showPrompt(lvl.hint, 4800);
  }

  function handleLevelComplete(stats) {
    const lvl = levels[currentLevelIdx];
    if (!saveData.completedLevels.includes(lvl.id)) {
      saveData.completedLevels.push(lvl.id);
    }
    if (lvl.id >= saveData.unlockedLevel && lvl.id < levels.length) {
      saveData.unlockedLevel = lvl.id + 1;
    }
    writeSave(saveData);
    refreshMenuUI();

    els.completeTitle.textContent = `Chapter ${lvl.roman} Complete`;
    els.completeSubtitle.textContent = lvl.completionText;
    els.completeStats.innerHTML = `
      <div class="stat-item">
        <span class="stat-val">${stats.steps}</span>
        <span class="stat-lbl">Steps</span>
      </div>
      <div class="stat-item">
        <span class="stat-val">${stats.rotations}</span>
        <span class="stat-lbl">Rotations</span>
      </div>
    `;

    const hasNext = currentLevelIdx < levels.length - 1;
    els.btnNextLevel.classList.toggle('hidden', !hasNext);

    setTimeout(() => {
      setGameState('complete');
    }, 550);
  }

  // ---------- Event Wiring ----------
  function ensureAudio() {
    audio.init();
  }

  els.btnPlay.addEventListener('click', () => {
    ensureAudio();
    const completedAll = saveData.completedLevels.length >= levels.length;
    const idx = completedAll ? 0 : Math.min(saveData.unlockedLevel - 1, levels.length - 1);
    startLevel(idx);
  });

  els.btnLevels.addEventListener('click', () => {
    ensureAudio();
    levelsBackTarget = 'menu';
    renderLevelsGrid();
    setGameState('levels');
  });

  els.btnLevelsBack.addEventListener('click', () => {
    setGameState(levelsBackTarget);
  });

  els.btnSettings.addEventListener('click', () => {
    ensureAudio();
    settingsBackTarget = 'menu';
    setGameState('settings');
  });

  els.btnSettingsBack.addEventListener('click', () => {
    setGameState(settingsBackTarget);
  });

  els.toggleMute.addEventListener('click', () => {
    ensureAudio();
    saveData.settings.muted = !saveData.settings.muted;
    syncAudioSettings();
    writeSave(saveData);
  });

  els.btnHudSound.addEventListener('click', () => {
    ensureAudio();
    saveData.settings.muted = !saveData.settings.muted;
    syncAudioSettings();
    writeSave(saveData);
  });

  els.sliderMusic.addEventListener('input', (e) => {
    ensureAudio();
    saveData.settings.musicVolume = Number(e.target.value) / 100;
    syncAudioSettings();
    writeSave(saveData);
  });

  els.sliderSfx.addEventListener('input', (e) => {
    ensureAudio();
    saveData.settings.sfxVolume = Number(e.target.value) / 100;
    syncAudioSettings();
    writeSave(saveData);
  });

  els.selectTouch.addEventListener('change', (e) => {
    saveData.settings.touchMode = e.target.value;
    writeSave(saveData);
    updateTouchLayoutVisibility();
  });

  els.btnResetProgress.addEventListener('click', () => {
    saveData.unlockedLevel = 1;
    saveData.completedLevels = [];
    writeSave(saveData);
    refreshMenuUI();
    renderLevelsGrid();
    els.btnResetProgress.textContent = 'Reset Done';
    setTimeout(() => {
      els.btnResetProgress.textContent = 'Reset';
    }, 1400);
  });

  // Pause & HUD actions
  els.btnPause.addEventListener('click', () => {
    if (gameState === 'playing') setGameState('paused');
  });

  els.btnHudRestart.addEventListener('click', () => {
    ensureAudio();
    startLevel(currentLevelIdx);
  });

  els.btnResume.addEventListener('click', () => {
    setGameState('playing');
  });

  els.btnRestart.addEventListener('click', () => {
    ensureAudio();
    startLevel(currentLevelIdx);
  });

  els.btnPauseSettings.addEventListener('click', () => {
    settingsBackTarget = 'pause';
    setGameState('settings');
  });

  els.btnPauseLevels.addEventListener('click', () => {
    levelsBackTarget = 'pause';
    renderLevelsGrid();
    setGameState('levels');
  });

  els.btnPauseMenu.addEventListener('click', () => {
    engine.loadLevel(levels[0]);
    setGameState('menu');
  });

  // Complete actions
  els.btnNextLevel.addEventListener('click', () => {
    ensureAudio();
    if (currentLevelIdx < levels.length - 1) {
      startLevel(currentLevelIdx + 1);
    }
  });

  els.btnCompleteReplay.addEventListener('click', () => {
    ensureAudio();
    startLevel(currentLevelIdx);
  });

  els.btnCompleteMenu.addEventListener('click', () => {
    engine.loadLevel(levels[0]);
    setGameState('menu');
  });

  // Canvas pointer tap-to-move
  canvas.addEventListener('pointerdown', (e) => {
    if (gameState !== 'playing') return;
    e.preventDefault();
    ensureAudio();
    engine.handleCanvasTap(e.clientX, e.clientY);
  });

  // Touch D-Pad & Action Buttons
  const dpadButtons = document.querySelectorAll('.dpad-btn');
  dpadButtons.forEach((btn) => {
    const dir = btn.dataset.dir;
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      ensureAudio();
      btn.classList.add('pressed');
      engine.moveScreenDirection(dir);
    });
    const clear = () => btn.classList.remove('pressed');
    btn.addEventListener('pointerup', clear);
    btn.addEventListener('pointercancel', clear);
    btn.addEventListener('pointerleave', clear);
  });

  document.getElementById('touch-rot-left').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    ensureAudio();
    engine.rotate(-1);
  });

  document.getElementById('touch-rot-right').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    ensureAudio();
    engine.rotate(1);
  });

  els.touchInteract.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    ensureAudio();
    engine.interact();
  });

  // Keyboard Controls
  window.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();

    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) {
      if (gameState === 'playing') e.preventDefault();
    }

    if (key === 'escape' || key === 'p') {
      if (gameState === 'playing') {
        setGameState('paused');
      } else if (gameState === 'paused') {
        setGameState('playing');
      }
      return;
    }

    if (gameState !== 'playing') return;
    ensureAudio();

    if (key === 'w' || key === 'arrowup') {
      engine.moveScreenDirection('ne');
    } else if (key === 's' || key === 'arrowdown') {
      engine.moveScreenDirection('sw');
    } else if (key === 'a' || key === 'arrowleft') {
      engine.moveScreenDirection('nw');
    } else if (key === 'd' || key === 'arrowright') {
      engine.moveScreenDirection('se');
    } else if (key === 'q') {
      engine.rotate(-1);
    } else if (key === 'e') {
      engine.rotate(1);
    } else if (key === ' ' || key === 'enter') {
      engine.interact();
    } else if (key === 'r') {
      startLevel(currentLevelIdx);
    }
  });

  // Prevent accidental page scrolling / pinch zoom during gameplay
  document.addEventListener(
    'touchmove',
    (e) => {
      if (gameState === 'playing') e.preventDefault();
    },
    { passive: false }
  );

  window.addEventListener('resize', () => {
    engine.resize();
    updateTouchLayoutVisibility();
  });

  // ---------- Boot ----------
  syncAudioSettings();
  refreshMenuUI();
  engine.resize();
  engine.loadLevel(levels[0]);
  setGameState('menu');

  let lastTime = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    engine.update(dt);
    engine.render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})(window);
