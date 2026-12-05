(function (global) {
  'use strict';

  const STORAGE_KEY = 'impossible_game_save_v1';
  const SAVE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours limited-time save

  const DEFAULT_SAVE = {
    unlockedLevel: 1,
    completedLevels: [],
    checkpoint: null,
    savedAt: null,
    expiresAt: null,
    settings: {
      muted: false,
      musicVolume: 0.6,
      sfxVolume: 0.8,
      touchMode: 'auto', // 'auto' | 'on' | 'off'
      quality: 'high' // 'high' | 'low'
    }
  };

  function loadSave() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return JSON.parse(JSON.stringify(DEFAULT_SAVE));
      const parsed = JSON.parse(raw);
      const settings = Object.assign({}, DEFAULT_SAVE.settings, parsed.settings || {});
      const now = Date.now();
      const expiresAt = typeof parsed.expiresAt === 'number' ? parsed.expiresAt : null;

      if (expiresAt !== null && now >= expiresAt) {
        const expired = JSON.parse(JSON.stringify(DEFAULT_SAVE));
        expired.settings = settings;
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(expired));
        } catch (err) {
          // Ignore write failures
        }
        return expired;
      }

      const unlocked = Math.max(1, Math.min(global.IMPOSSIBLE_LEVELS.length, parsed.unlockedLevel || 1));
      const completed = Array.isArray(parsed.completedLevels) ? parsed.completedLevels : [];
      const hasProgress = unlocked > 1 || completed.length > 0 || Boolean(parsed.checkpoint);
      const resolvedExpiry = hasProgress ? (expiresAt || now + SAVE_TTL_MS) : null;

      return {
        unlockedLevel: unlocked,
        completedLevels: completed,
        checkpoint: parsed.checkpoint && typeof parsed.checkpoint === 'object' ? parsed.checkpoint : null,
        savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : (hasProgress ? now : null),
        expiresAt: resolvedExpiry,
        settings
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
    hudChapterCount: document.getElementById('hud-chapter-count'),
    hudProgressDots: document.getElementById('hud-progress-dots'),
    hudStatusPill: document.getElementById('hud-status-pill'),
    hudRotDial: document.getElementById('hud-rot-dial'),
    hudDialNeedle: document.getElementById('hud-dial-needle'),
    btnHudHelp: document.getElementById('btn-hud-help'),

    levelIntroCard: document.getElementById('level-intro-card'),
    levelIntroText: document.getElementById('level-intro-text'),
    levelIntroSub: document.getElementById('level-intro-sub'),
    worldInteractPrompt: document.getElementById('world-interact-prompt'),
    worldInteractLabel: document.getElementById('world-interact-label'),
    goalGlow: document.getElementById('goal-glow'),
    irisTransition: document.getElementById('iris-transition'),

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
    menuSaveExpiry: document.getElementById('menu-save-expiry'),
    settingsSaveExpiry: document.getElementById('settings-save-expiry'),

    levelsGrid: document.getElementById('levels-grid'),
    actTabs: document.getElementById('act-tabs'),
    constellationLit: document.getElementById('constellation-lit'),
    btnLevelsBack: document.getElementById('btn-levels-back'),

    btnSettingsBack: document.getElementById('btn-settings-back'),
    toggleMute: document.getElementById('toggle-mute'),
    sliderMusic: document.getElementById('slider-music'),
    valMusic: document.getElementById('val-music'),
    sliderSfx: document.getElementById('slider-sfx'),
    valSfx: document.getElementById('val-sfx'),
    selectQuality: document.getElementById('select-quality'),
    selectTouch: document.getElementById('select-touch'),
    btnResetProgress: document.getElementById('btn-reset-progress'),

    btnPause: document.getElementById('btn-pause'),
    btnHudSave: document.getElementById('btn-hud-save'),
    btnHudSound: document.getElementById('btn-hud-sound'),
    iconSoundOn: document.getElementById('icon-sound-on'),
    iconSoundOff: document.getElementById('icon-sound-off'),
    btnHudRestart: document.getElementById('btn-hud-restart'),
    btnZoomOut: document.getElementById('btn-zoom-out'),
    btnZoomReset: document.getElementById('btn-zoom-reset'),
    btnZoomIn: document.getElementById('btn-zoom-in'),

    pauseLevelTitle: document.getElementById('pause-level-title'),
    pauseLevelHint: document.getElementById('pause-level-hint'),
    btnResume: document.getElementById('btn-resume'),
    btnPauseSave: document.getElementById('btn-pause-save'),
    pauseSaveStatus: document.getElementById('pause-save-status'),
    btnRestart: document.getElementById('btn-restart'),
    btnPauseSound: document.getElementById('btn-pause-sound'),
    btnPauseControls: document.getElementById('btn-pause-controls'),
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
  let selectedActIdx = 0;
  let gameState = 'menu'; // 'menu' | 'levels' | 'settings' | 'playing' | 'paused' | 'complete'
  let settingsBackTarget = 'menu';
  let levelsBackTarget = 'menu';

  const ACT_META = [
    { roman: 'I', label: 'Act I · Foundations' },
    { roman: 'II', label: 'Act II · Perspective' },
    { roman: 'III', label: 'Act III · Inversion' },
    { roman: 'IV', label: 'Act IV · Illusions' },
    { roman: 'V', label: 'Act V · Paradox' }
  ];
  let promptTimer = null;
  let introTimers = [];
  let isReducedMotion = false;

  // Progressive desktop controls state
  const usedControls = { move: false, rotate: false, interact: false };
  let hintsForcedVisible = false;
  let hintsDismissed = false;

  const keycapEls = Array.from(document.querySelectorAll('#desktop-hints .keycap'));
  const hintGroups = Array.from(document.querySelectorAll('#desktop-hints .hint-group'));

  const engine = new global.ImpossibleEngine(canvas, audio, {
    onContextChange: (ctxInfo) => {
      updateStatusPill(ctxInfo);
      if (ctxInfo.canInteract && gameState === 'playing') {
        els.touchInteract.classList.add('can-act');
        if (ctxInfo.interactScreenPos) {
          positionWorldInteractPrompt(ctxInfo.interactScreenPos, ctxInfo.interactLabel);
        }
      } else {
        els.touchInteract.classList.remove('can-act');
        if (els.worldInteractPrompt) els.worldInteractPrompt.classList.add('hidden');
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

  function updateHintsVisibility() {
    const inPlay = gameState === 'playing';
    const showTouch = inPlay && isTouchEnvironment();
    const lvl = levels[currentLevelIdx];
    const isEarlyLevel = lvl ? lvl.id <= 2 : true;
    const shouldShowDesktop =
      inPlay && !showTouch && (hintsForcedVisible || (isEarlyLevel && !hintsDismissed));

    els.desktopHints.classList.toggle('hidden', !shouldShowDesktop);
    if (shouldShowDesktop) {
      els.desktopHints.classList.remove('is-fading-out');
    }
  }

  function updateTouchLayoutVisibility() {
    const inPlay = gameState === 'playing';
    const showTouch = inPlay && isTouchEnvironment();
    els.touchControls.classList.toggle('hidden', !showTouch);
    updateHintsVisibility();
    const compactLandscape = window.innerHeight < 500;
    engine.setTouchReserve(showTouch ? (compactLandscape ? 124 : 168) : 54);
  }

  function positionWorldInteractPrompt(pos, label) {
    if (!els.worldInteractPrompt) return;
    const w = window.innerWidth || 800;
    const h = window.innerHeight || 600;
    const px = Math.max(85, Math.min(w - 85, pos.x));
    const py = Math.max(92, Math.min(h - 70, pos.y - 54));
    els.worldInteractPrompt.style.left = `${px}px`;
    els.worldInteractPrompt.style.top = `${py}px`;
    els.worldInteractLabel.textContent = label || 'Interact';
    els.worldInteractPrompt.classList.remove('hidden');
  }

  function updateStatusPill(ctxInfo) {
    const deg = Math.round((ctxInfo.rot * 90) % 360);
    const gravLabel = ctxInfo.gravity < 0 ? 'Inverted' : 'Normal';
    const linkLabel = ctxInfo.perspectiveCount > 0 ? ' • Illusion Aligned' : '';
    els.hudStatusPill.textContent = `${deg}° • ${gravLabel}${linkLabel}`;

    if (els.hudDialNeedle && typeof ctxInfo.rotAngle === 'number') {
      const angleDeg = (ctxInfo.rotAngle * 180) / Math.PI;
      els.hudDialNeedle.style.transform = `rotate(${angleDeg.toFixed(1)}deg)`;
    }
    if (els.hudRotDial) {
      els.hudRotDial.classList.toggle('is-aligned', ctxInfo.perspectiveCount > 0);
      els.hudRotDial.classList.toggle('is-inverted', ctxInfo.gravity < 0);
    }
    if (els.btnZoomReset && typeof ctxInfo.zoom === 'number') {
      els.btnZoomReset.textContent = `${Math.round(ctxInfo.zoom * 100)}%`;
    }
  }

  function renderHudProgressDots(activeIdx) {
    if (els.hudChapterCount) {
      els.hudChapterCount.textContent = `${activeIdx + 1} / ${levels.length}`;
    }
    if (!els.hudProgressDots) return;
    els.hudProgressDots.innerHTML = '';
    const actSize = 10;
    const actStart = Math.floor(activeIdx / actSize) * actSize;
    const actEnd = Math.min(levels.length, actStart + actSize);
    for (let idx = actStart; idx < actEnd; idx++) {
      const lvl = levels[idx];
      const dot = document.createElement('span');
      const isDone = saveData.completedLevels.includes(lvl.id);
      dot.className = 'progress-dot';
      if (isDone) dot.classList.add('done');
      if (idx === activeIdx) dot.classList.add('current');
      els.hudProgressDots.appendChild(dot);
    }
  }

  function markControlUsed(controlType) {
    if (!controlType || usedControls[controlType]) return;
    usedControls[controlType] = true;
    hintGroups.forEach((grp) => {
      if (grp.dataset.control === controlType) {
        grp.classList.add('is-used');
      }
    });

    if (
      !hintsForcedVisible &&
      !hintsDismissed &&
      usedControls.move &&
      usedControls.rotate &&
      usedControls.interact
    ) {
      hintsDismissed = true;
      els.desktopHints.classList.add('is-fading-out');
      setTimeout(() => {
        if (hintsDismissed && !hintsForcedVisible) {
          els.desktopHints.classList.add('hidden');
        }
      }, 560);
    }
  }

  function setKeycapPressed(key, pressed) {
    const k = key.toLowerCase();
    keycapEls.forEach((el) => {
      if (el.dataset.key === k || el.dataset.alias === k) {
        el.classList.toggle('is-pressed', pressed);
        if (pressed) el.classList.add('is-used');
      }
    });
  }

  function clearIntroTimers() {
    introTimers.forEach((id) => clearTimeout(id));
    introTimers = [];
    if (els.levelIntroCard) {
      els.levelIntroCard.classList.add('hidden');
      els.levelIntroCard.classList.remove('glide-to-hud');
    }
  }

  function playLevelIntro(lvl) {
    clearIntroTimers();
    if (!els.levelIntroCard || !els.levelIntroText) return;

    const titleStr = `${lvl.roman} — ${lvl.name}`;
    els.levelIntroText.innerHTML = '';
    Array.from(titleStr).forEach((ch, idx) => {
      const span = document.createElement('span');
      span.className = 'intro-char';
      span.textContent = ch === ' ' ? '\u00A0' : ch;
      span.style.animationDelay = isReducedMotion ? '0ms' : `${idx * 26}ms`;
      els.levelIntroText.appendChild(span);
    });
    els.levelIntroSub.textContent = lvl.subtitle;
    els.levelIntroCard.classList.remove('hidden', 'glide-to-hud');

    const revealMs = isReducedMotion ? 500 : Math.max(1250, titleStr.length * 26 + 520);
    introTimers.push(
      setTimeout(() => {
        els.levelIntroCard.classList.add('glide-to-hud');
      }, revealMs)
    );
    introTimers.push(
      setTimeout(() => {
        els.levelIntroCard.classList.add('hidden');
        els.levelIntroCard.classList.remove('glide-to-hud');
      }, revealMs + 720)
    );
  }

  function runIrisTransition(onSwitch) {
    if (!els.irisTransition || isReducedMotion) {
      onSwitch();
      return;
    }
    els.irisTransition.classList.add('covered');
    els.irisTransition.classList.remove('closing');
    // Force reflow before closing iris
    void els.irisTransition.offsetWidth;
    els.irisTransition.classList.add('closing');

    setTimeout(() => {
      onSwitch();
      els.irisTransition.classList.remove('closing');
      setTimeout(() => {
        els.irisTransition.classList.remove('covered');
      }, 420);
    }, 340);
  }

  function showPrompt(text, durationMs = 3000) {
    if (promptTimer) {
      clearTimeout(promptTimer);
      promptTimer = null;
    }
    els.promptText.textContent = text;
    els.promptBanner.classList.remove('hidden');
    if (durationMs > 0) {
      promptTimer = setTimeout(() => {
        els.promptBanner.classList.add('hidden');
      }, durationMs);
    }
  }

  function setActiveScreen(name) {
    Object.keys(screens).forEach((k) => {
      screens[k].classList.toggle('active', k === name);
    });
  }

  function setGameState(nextState) {
    gameState = nextState;
    els.hud.classList.toggle('hidden', nextState !== 'playing');
    engine.setMenuMode(nextState === 'menu');

    if (nextState === 'playing') {
      engine.paused = false;
      setActiveScreen(null);
    } else {
      clearAllHeldDirections();
      engine.paused = nextState === 'paused' || (nextState === 'settings' && settingsBackTarget === 'paused');
      const screenKey = nextState === 'paused' ? 'pause' : nextState;
      if (screenKey in screens) {
        setActiveScreen(screenKey);
      }
      if (els.worldInteractPrompt) els.worldInteractPrompt.classList.add('hidden');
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
    els.btnHudSound.classList.toggle('sound-on', soundActive);
    if (els.btnPauseSound) {
      els.btnPauseSound.textContent = soundActive ? 'Sound: On' : 'Sound: Off';
    }

    const mPct = Math.round(saveData.settings.musicVolume * 100);
    const sPct = Math.round(saveData.settings.sfxVolume * 100);
    els.sliderMusic.value = String(mPct);
    els.valMusic.textContent = `${mPct}%`;
    els.sliderSfx.value = String(sPct);
    els.valSfx.textContent = `${sPct}%`;
    els.selectTouch.value = saveData.settings.touchMode;
    if (els.selectQuality) {
      els.selectQuality.value = saveData.settings.quality || 'high';
    }
    engine.setQuality(saveData.settings.quality || 'high');
  }

  function formatRemainingTime(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const hours = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hours >= 1) {
      return `${hours}h ${String(mins).padStart(2, '0')}m`;
    }
    if (mins >= 1) {
      return `${mins}m ${String(secs).padStart(2, '0')}s`;
    }
    return `${secs}s`;
  }

  function refreshSaveCountdownUI() {
    const now = Date.now();
    const hasExpiry = typeof saveData.expiresAt === 'number' && saveData.expiresAt > now;
    const remMs = hasExpiry ? saveData.expiresAt - now : 0;
    const isSoon = hasExpiry && remMs < 60 * 60 * 1000;

    if (els.menuSaveExpiry) {
      if (hasExpiry) {
        const prefix = saveData.checkpoint ? 'Checkpoint expires in' : 'Save expires in';
        els.menuSaveExpiry.textContent = `${prefix} ${formatRemainingTime(remMs)}`;
        els.menuSaveExpiry.classList.remove('hidden', 'is-idle');
        els.menuSaveExpiry.classList.toggle('is-expiring', isSoon);
      } else {
        els.menuSaveExpiry.classList.add('hidden');
        els.menuSaveExpiry.classList.remove('is-expiring');
      }
    }

    if (els.pauseSaveStatus) {
      if (hasExpiry) {
        const label = saveData.checkpoint ? 'Checkpoint active' : 'Progress saved';
        els.pauseSaveStatus.textContent = `${label} · ${formatRemainingTime(remMs)} left`;
        els.pauseSaveStatus.classList.remove('is-idle');
        els.pauseSaveStatus.classList.toggle('is-expiring', isSoon);
      } else {
        els.pauseSaveStatus.textContent = 'Saves expire automatically after 24h';
        els.pauseSaveStatus.classList.add('is-idle');
        els.pauseSaveStatus.classList.remove('is-expiring');
      }
    }

    if (els.settingsSaveExpiry) {
      if (hasExpiry) {
        els.settingsSaveExpiry.textContent = `Timed save: ${formatRemainingTime(remMs)} left`;
      } else {
        els.settingsSaveExpiry.textContent = 'No active timed save (24h limit)';
      }
    }
  }

  function expireProgressIfNeeded() {
    if (typeof saveData.expiresAt !== 'number') return false;
    if (Date.now() < saveData.expiresAt) return false;

    saveData.unlockedLevel = 1;
    saveData.completedLevels = [];
    saveData.checkpoint = null;
    saveData.savedAt = null;
    saveData.expiresAt = null;
    writeSave(saveData);
    refreshMenuUI();
    renderLevelsGrid();
    if (gameState === 'playing') {
      showPrompt('24h save timer expired. Progress reset to Chapter I.', 4000);
    }
    return true;
  }

  function saveCurrentCheckpoint() {
    const cp = engine.exportCheckpoint();
    const now = Date.now();
    if (cp) {
      saveData.checkpoint = cp;
    }
    saveData.savedAt = now;
    saveData.expiresAt = now + SAVE_TTL_MS;
    writeSave(saveData);
    refreshMenuUI();
    if (audio && audio.ctx) {
      audio.playSwitch();
    }

    if (els.btnHudSave) {
      els.btnHudSave.classList.add('is-saved');
      setTimeout(() => {
        els.btnHudSave.classList.remove('is-saved');
      }, 1100);
    }
    if (els.btnPauseSave) {
      els.btnPauseSave.textContent = 'Saved for 24h!';
      setTimeout(() => {
        els.btnPauseSave.textContent = 'Save Progress (24h)';
      }, 1400);
    }
    if (gameState === 'playing') {
      showPrompt('Progress & checkpoint saved for 24h.', 2600);
    }
  }

  function refreshMenuUI() {
    const nextIdx = Math.min(saveData.unlockedLevel - 1, levels.length - 1);
    const targetLevel = levels[nextIdx];
    const completedCount = saveData.completedLevels.length;
    const cpLevel = saveData.checkpoint
      ? levels.find((l) => l.id === saveData.checkpoint.levelId)
      : null;

    if (cpLevel) {
      els.btnPlayLabel.textContent = `Resume Save · Ch. ${cpLevel.roman}`;
      els.menuProgressNote.textContent = `${completedCount} of ${levels.length} chapters resolved`;
    } else if (completedCount >= levels.length) {
      els.btnPlayLabel.textContent = 'Replay Chapter I';
      els.menuProgressNote.textContent = `All ${levels.length} chapters resolved`;
    } else if (saveData.unlockedLevel > 1) {
      els.btnPlayLabel.textContent = `Continue — Ch. ${targetLevel.roman}`;
      els.menuProgressNote.textContent = `${completedCount} of ${levels.length} chapters resolved`;
    } else {
      els.btnPlayLabel.textContent = 'Enter Chapter I';
      els.menuProgressNote.textContent = 'Chapter I unlocked';
    }

    refreshSaveCountdownUI();
  }

  function renderLevelsGrid(actIdx = selectedActIdx) {
    const actCount = Math.ceil(levels.length / 10);
    selectedActIdx = Math.max(0, Math.min(actCount - 1, actIdx));

    if (els.actTabs) {
      els.actTabs.innerHTML = '';
      for (let a = 0; a < actCount; a++) {
        const meta = ACT_META[a] || { roman: String(a + 1), label: `Act ${a + 1}` };
        const actUnlocked = saveData.unlockedLevel >= a * 10 + 1;
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'act-tab';
        if (a === selectedActIdx) tab.classList.add('is-active');
        if (!actUnlocked) tab.classList.add('is-locked');
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(a === selectedActIdx));
        tab.textContent = meta.label;
        tab.addEventListener('click', () => {
          renderLevelsGrid(a);
        });
        els.actTabs.appendChild(tab);
      }
    }

    const startIdx = selectedActIdx * 10;
    const endIdx = Math.min(levels.length, startIdx + 10);
    const slice = levels.slice(startIdx, endIdx);

    els.levelsGrid.innerHTML = '';
    slice.forEach((lvl, offset) => {
      const idx = startIdx + offset;
      const unlocked = lvl.id <= saveData.unlockedLevel;
      const done = saveData.completedLevels.includes(lvl.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'level-node';
      if (done) btn.classList.add('is-done');
      else if (unlocked) btn.classList.add('is-open');
      btn.disabled = !unlocked;
      btn.setAttribute('aria-label', `Chapter ${lvl.roman}: ${lvl.name} (${done ? 'Resolved' : unlocked ? 'Open' : 'Locked'})`);

      const tag = done ? 'Resolved' : unlocked ? 'Open' : 'Locked';
      btn.innerHTML = `
        <span class="node-orb">${lvl.roman}</span>
        <span class="node-title">${lvl.name}</span>
        <span class="node-state">${tag}</span>
      `;

      btn.addEventListener('click', () => {
        audio.init();
        runIrisTransition(() => startLevel(idx));
      });
      els.levelsGrid.appendChild(btn);
    });

    if (els.constellationLit && els.constellationLit.getTotalLength) {
      try {
        const len = els.constellationLit.getTotalLength();
        const unlockedInAct = Math.max(0, Math.min(slice.length - 1, saveData.unlockedLevel - 1 - startIdx));
        const frac = saveData.unlockedLevel <= startIdx ? 0 : unlockedInAct / Math.max(1, slice.length - 1);
        els.constellationLit.style.strokeDasharray = String(len);
        els.constellationLit.style.strokeDashoffset = String(len * (1 - frac));
      } catch (e) {
        // Ignore SVG length errors in headless mocks
      }
    }
  }

  function startLevel(idx, checkpoint = null) {
    currentLevelIdx = Math.max(0, Math.min(levels.length - 1, idx));
    const lvl = levels[currentLevelIdx];

    els.hudLevelNum.textContent = lvl.roman;
    els.hudLevelName.textContent = lvl.name;
    els.pauseLevelTitle.textContent = `Chapter ${lvl.roman}: ${lvl.name}`;
    els.pauseLevelHint.textContent = lvl.hint;
    if (els.goalGlow) els.goalGlow.classList.remove('active');

    hintsForcedVisible = false;
    hintsDismissed = false;
    usedControls.move = false;
    usedControls.rotate = false;
    usedControls.interact = false;
    hintGroups.forEach((g) => g.classList.remove('is-used'));
    keycapEls.forEach((k) => k.classList.remove('is-used', 'is-pressed'));

    renderHudProgressDots(currentLevelIdx);
    engine.loadLevel(lvl);
    const restored = checkpoint ? engine.restoreCheckpoint(checkpoint) : false;
    setGameState('playing');
    playLevelIntro(lvl);
    if (restored && typeof saveData.expiresAt === 'number') {
      showPrompt(`Saved checkpoint restored (${formatRemainingTime(saveData.expiresAt - Date.now())} left).`, 4200);
    } else {
      showPrompt(lvl.hint, 4800);
    }
  }

  function handleLevelComplete(stats) {
    const lvl = levels[currentLevelIdx];
    if (!saveData.completedLevels.includes(lvl.id)) {
      saveData.completedLevels.push(lvl.id);
    }
    if (lvl.id >= saveData.unlockedLevel && lvl.id < levels.length) {
      saveData.unlockedLevel = lvl.id + 1;
    }
    saveData.checkpoint = null;
    saveData.savedAt = Date.now();
    saveData.expiresAt = saveData.savedAt + SAVE_TTL_MS;
    writeSave(saveData);
    refreshMenuUI();
    renderHudProgressDots(currentLevelIdx);

    if (els.goalGlow) els.goalGlow.classList.add('active');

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
      if (els.goalGlow) els.goalGlow.classList.remove('active');
      setGameState('complete');
    }, 650);
  }

  // ---------- Event Wiring ----------
  function ensureAudio() {
    audio.init();
  }

  els.btnPlay.addEventListener('click', () => {
    ensureAudio();
    expireProgressIfNeeded();
    const cp = saveData.checkpoint;
    if (cp && cp.levelId >= 1 && cp.levelId <= levels.length) {
      runIrisTransition(() => startLevel(cp.levelId - 1, cp));
      return;
    }
    const completedAll = saveData.completedLevels.length >= levels.length;
    const idx = completedAll ? 0 : Math.min(saveData.unlockedLevel - 1, levels.length - 1);
    runIrisTransition(() => startLevel(idx));
  });

  els.btnLevels.addEventListener('click', () => {
    ensureAudio();
    levelsBackTarget = 'menu';
    renderLevelsGrid(Math.floor((saveData.unlockedLevel - 1) / 10));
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

  function toggleAudioMute() {
    ensureAudio();
    saveData.settings.muted = !saveData.settings.muted;
    syncAudioSettings();
    writeSave(saveData);
  }

  els.toggleMute.addEventListener('click', toggleAudioMute);
  els.btnHudSound.addEventListener('click', toggleAudioMute);
  if (els.btnPauseSound) {
    els.btnPauseSound.addEventListener('click', toggleAudioMute);
  }

  if (els.btnHudHelp) {
    els.btnHudHelp.addEventListener('click', () => {
      hintsForcedVisible = !hintsForcedVisible;
      if (hintsForcedVisible) hintsDismissed = false;
      updateHintsVisibility();
    });
  }

  if (els.btnPauseControls) {
    els.btnPauseControls.addEventListener('click', () => {
      hintsForcedVisible = true;
      hintsDismissed = false;
      setGameState('playing');
    });
  }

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

  if (els.selectQuality) {
    els.selectQuality.addEventListener('change', (e) => {
      saveData.settings.quality = e.target.value;
      syncAudioSettings();
      writeSave(saveData);
    });
  }

  els.selectTouch.addEventListener('change', (e) => {
    saveData.settings.touchMode = e.target.value;
    writeSave(saveData);
    updateTouchLayoutVisibility();
  });

  els.btnResetProgress.addEventListener('click', () => {
    saveData.unlockedLevel = 1;
    saveData.completedLevels = [];
    saveData.checkpoint = null;
    saveData.savedAt = null;
    saveData.expiresAt = null;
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
    if (gameState === 'playing') {
      expireProgressIfNeeded();
      refreshSaveCountdownUI();
      setGameState('paused');
    }
  });

  if (els.btnHudSave) {
    els.btnHudSave.addEventListener('click', () => {
      ensureAudio();
      saveCurrentCheckpoint();
    });
  }

  if (els.btnPauseSave) {
    els.btnPauseSave.addEventListener('click', () => {
      ensureAudio();
      saveCurrentCheckpoint();
    });
  }

  els.btnHudRestart.addEventListener('click', () => {
    ensureAudio();
    runIrisTransition(() => startLevel(currentLevelIdx));
  });

  els.btnResume.addEventListener('click', () => {
    setGameState('playing');
  });

  els.btnRestart.addEventListener('click', () => {
    ensureAudio();
    runIrisTransition(() => startLevel(currentLevelIdx));
  });

  els.btnPauseSettings.addEventListener('click', () => {
    settingsBackTarget = 'paused';
    setGameState('settings');
  });

  els.btnPauseLevels.addEventListener('click', () => {
    levelsBackTarget = 'paused';
    renderLevelsGrid(Math.floor(currentLevelIdx / 10));
    setGameState('levels');
  });

  els.btnPauseMenu.addEventListener('click', () => {
    clearIntroTimers();
    engine.loadLevel(levels[0]);
    setGameState('menu');
  });

  // Complete actions
  els.btnNextLevel.addEventListener('click', () => {
    ensureAudio();
    if (currentLevelIdx < levels.length - 1) {
      runIrisTransition(() => startLevel(currentLevelIdx + 1));
    }
  });

  els.btnCompleteReplay.addEventListener('click', () => {
    ensureAudio();
    runIrisTransition(() => startLevel(currentLevelIdx));
  });

  els.btnCompleteMenu.addEventListener('click', () => {
    clearIntroTimers();
    engine.loadLevel(levels[0]);
    setGameState('menu');
  });

  // Zoom HUD buttons
  if (els.btnZoomIn) {
    els.btnZoomIn.addEventListener('click', () => {
      ensureAudio();
      engine.adjustZoom(0.2);
    });
  }
  if (els.btnZoomOut) {
    els.btnZoomOut.addEventListener('click', () => {
      ensureAudio();
      engine.adjustZoom(-0.2);
    });
  }
  if (els.btnZoomReset) {
    els.btnZoomReset.addEventListener('click', () => {
      ensureAudio();
      engine.resetZoom();
    });
  }

  // Mouse wheel / trackpad zoom
  canvas.addEventListener('wheel', (e) => {
    if (gameState !== 'playing') return;
    e.preventDefault();
    engine.adjustZoom(-e.deltaY * 0.0014);
  }, { passive: false });

  // Canvas pointer tap-to-move and two-finger pinch-to-zoom
  const activePointers = new Map();
  let pinchState = null;

  function getPinchDistance(p1, p2) {
    return Math.hypot(p2.x - p1.x, p2.y - p1.y);
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (gameState !== 'playing') return;
    e.preventDefault();
    ensureAudio();

    if (e.pointerType === 'mouse') {
      if (e.button === 0) {
        markControlUsed('move');
        engine.handleCanvasTap(e.clientX, e.clientY);
      }
      return;
    }

    activePointers.set(e.pointerId, {
      x: e.clientX,
      y: e.clientY,
      startX: e.clientX,
      startY: e.clientY
    });

    if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      const dist = getPinchDistance(pts[0], pts[1]);
      pinchState = {
        startDist: Math.max(dist, 12),
        startZoom: engine.getZoom()
      };
    } else if (activePointers.size === 1) {
      pinchState = null;
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!activePointers.has(e.pointerId)) return;
    const rec = activePointers.get(e.pointerId);
    rec.x = e.clientX;
    rec.y = e.clientY;
    if (gameState === 'playing' && activePointers.size === 2 && pinchState) {
      e.preventDefault();
      const pts = Array.from(activePointers.values());
      const dist = getPinchDistance(pts[0], pts[1]);
      engine.setZoom(pinchState.startZoom * (dist / pinchState.startDist));
    }
  });

  function handleTouchPointerEnd(e, isCancel) {
    if (!activePointers.has(e.pointerId)) return;
    const rec = activePointers.get(e.pointerId);
    const wasPinch = pinchState !== null || activePointers.size > 1;
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) {
      pinchState = null;
    }
    if (!isCancel && !wasPinch && gameState === 'playing') {
      const drift = Math.hypot(e.clientX - rec.startX, e.clientY - rec.startY);
      if (drift < 12) {
        markControlUsed('move');
        engine.handleCanvasTap(e.clientX, e.clientY);
      }
    }
  }

  canvas.addEventListener('pointerup', (e) => handleTouchPointerEnd(e, false));
  canvas.addEventListener('pointercancel', (e) => handleTouchPointerEnd(e, true));

  // Subtle cursor parallax
  window.addEventListener('pointermove', (e) => {
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    engine.setPointerParallax((e.clientX / w) * 2 - 1, (e.clientY / h) * 2 - 1);
  });

  // Touch D-Pad & Action Buttons (supports hold-to-walk & clean release)
  const dpadButtons = document.querySelectorAll('.dpad-btn');
  const activeDirKeys = [];

  function keyToDir(key) {
    if (key === 'w' || key === 'arrowup') return 'ne';
    if (key === 's' || key === 'arrowdown') return 'sw';
    if (key === 'a' || key === 'arrowleft') return 'nw';
    if (key === 'd' || key === 'arrowright') return 'se';
    return null;
  }

  function clearAllHeldDirections() {
    activeDirKeys.length = 0;
    dpadButtons.forEach((btn) => btn.classList.remove('pressed'));
    keycapEls.forEach((k) => k.classList.remove('is-pressed'));
    engine.clearHeldDirection();
  }

  dpadButtons.forEach((btn) => {
    const dir = btn.dataset.dir;
    btn.addEventListener('pointerdown', (e) => {
      if (gameState !== 'playing') return;
      e.preventDefault();
      ensureAudio();
      btn.classList.add('pressed');
      engine.setHeldDirection(dir);
    });
    const clear = () => {
      btn.classList.remove('pressed');
      engine.clearHeldDirection(dir);
    };
    btn.addEventListener('pointerup', clear);
    btn.addEventListener('pointercancel', clear);
    btn.addEventListener('pointerleave', clear);
  });

  document.getElementById('touch-rot-left').addEventListener('pointerdown', (e) => {
    if (gameState !== 'playing') return;
    e.preventDefault();
    ensureAudio();
    engine.rotate(-1);
  });

  document.getElementById('touch-rot-right').addEventListener('pointerdown', (e) => {
    if (gameState !== 'playing') return;
    e.preventDefault();
    ensureAudio();
    engine.rotate(1);
  });

  els.touchInteract.addEventListener('pointerdown', (e) => {
    if (gameState !== 'playing') return;
    e.preventDefault();
    ensureAudio();
    engine.interact();
  });

  // Keyboard Controls (conflict-free directional stack + 3D keycap feedback)
  window.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();

    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) {
      if (gameState === 'playing') e.preventDefault();
    }

    if (key === 'escape' || key === 'p') {
      if (e.repeat) return;
      if (gameState === 'playing') {
        setGameState('paused');
      } else if (gameState === 'paused') {
        setGameState('playing');
      }
      return;
    }

    if (gameState !== 'playing') return;
    ensureAudio();

    setKeycapPressed(key, true);

    const dir = keyToDir(key);
    if (dir) {
      markControlUsed('move');
      if (!activeDirKeys.some((item) => item.key === key)) {
        activeDirKeys.push({ key, dir });
        engine.setHeldDirection(dir);
      }
      return;
    }

    if (e.repeat) return;

    if (key === 'q') {
      markControlUsed('rotate');
      engine.rotate(-1);
    } else if (key === 'e') {
      markControlUsed('rotate');
      engine.rotate(1);
    } else if (key === ' ' || key === 'enter') {
      markControlUsed('interact');
      engine.interact();
    } else if (key === 'r') {
      clearAllHeldDirections();
      runIrisTransition(() => startLevel(currentLevelIdx));
    } else if (key === '=' || key === '+') {
      engine.adjustZoom(0.2);
    } else if (key === '-' || key === '_') {
      engine.adjustZoom(-0.2);
    } else if (key === '0') {
      engine.resetZoom();
    } else if (key === '?') {
      hintsForcedVisible = !hintsForcedVisible;
      if (hintsForcedVisible) hintsDismissed = false;
      updateHintsVisibility();
    }
  });

  window.addEventListener('keyup', (e) => {
    const key = e.key.toLowerCase();
    setKeycapPressed(key, false);

    const idx = activeDirKeys.findIndex((item) => item.key === key);
    if (idx !== -1) {
      activeDirKeys.splice(idx, 1);
      if (activeDirKeys.length > 0) {
        engine.setHeldDirection(activeDirKeys[activeDirKeys.length - 1].dir);
      } else {
        engine.clearHeldDirection();
      }
    }
  });

  window.addEventListener('blur', clearAllHeldDirections);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearAllHeldDirections();
    } else {
      lastTime = performance.now();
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

  // Reduced motion media query sync
  if (window.matchMedia) {
    const rmQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    isReducedMotion = Boolean(rmQuery.matches);
    engine.setReducedMotion(isReducedMotion);
    if (rmQuery.addEventListener) {
      rmQuery.addEventListener('change', (ev) => {
        isReducedMotion = Boolean(ev.matches);
        engine.setReducedMotion(isReducedMotion);
      });
    }
  }

  // ---------- Boot ----------
  syncAudioSettings();
  refreshMenuUI();
  engine.resize();
  engine.loadLevel(levels[0]);
  setGameState('menu');

  if (typeof setInterval === 'function') {
    setInterval(() => {
      if (!expireProgressIfNeeded()) {
        refreshSaveCountdownUI();
      }
    }, 1000);
  }

  let lastTime = performance.now();
  function frame(now) {
    if (!document.hidden) {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      engine.update(dt);
      engine.render();
    } else {
      lastTime = now;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})(window);
