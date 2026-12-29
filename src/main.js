/*
 * 钢铁前线 · 页面控制与主循环
 * 负责 DOM 事件、HUD、覆盖层界面、最高分持久化、音效与 requestAnimationFrame 循环。
 */
(function (TG) {
  'use strict';

  const $ = function (id) { return document.getElementById(id); };

  const elements = {
    canvas: $('gameCanvas'),
    overlay: $('overlay'),
    stageBanner: $('stageBanner'),
    bannerKicker: $('bannerKicker'),
    bannerTitle: $('bannerTitle'),
    statusPill: $('statusPill'),
    statusText: $('statusText'),
    soundBtn: $('soundBtn'),
    soundLabel: $('soundLabel'),
    pauseBtn: $('pauseBtn'),
    pauseLabel: $('pauseLabel'),
    restartTopBtn: $('restartTopBtn'),
    feedSector: $('feedSector'),
    feedLevelName: $('feedLevelName'),
    feedDifficulty: $('feedDifficulty'),
    clockLabel: $('clockLabel'),
    levelCounter: $('levelCounter'),
    levelCode: $('levelCode'),
    levelName: $('levelName'),
    levelDesc: $('levelDesc'),
    threatLabel: $('threatLabel'),
    threatBars: $('threatBars'),
    scoreValue: $('scoreValue'),
    bestValue: $('bestValue'),
    livesList: $('livesList'),
    enemyRemaining: $('enemyRemaining'),
    enemyTotal: $('enemyTotal'),
    enemyProgress: $('enemyProgress'),
    enemyProgressBar: $('enemyProgressBar'),
    chipBasic: $('chipBasic'),
    chipFast: $('chipFast'),
    chipHeavy: $('chipHeavy'),
    countBasic: $('countBasic'),
    countFast: $('countFast'),
    countHeavy: $('countHeavy'),
    liveRegion: $('liveRegion'),
  };

  const STATUS_TEXT = {
    menu: '待命',
    playing: '作战中',
    paused: '已暂停',
    'level-clear': '区域肃清',
    victory: '任务完成',
    gameover: '行动失败',
  };

  const ARROW_ICON = '<svg class="btn-arrow" viewBox="0 0 20 20" aria-hidden="true">' +
    '<path d="M4 10h11M11 5.4 15.6 10 11 14.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>';

  const TANK_PIP_SVG = '<svg viewBox="0 0 28 18" aria-hidden="true">' +
    '<rect x="1" y="6" width="5" height="10" rx="2" fill="currentColor"/>' +
    '<rect x="22" y="6" width="5" height="10" rx="2" fill="currentColor"/>' +
    '<rect x="5.2" y="4.6" width="17.6" height="11" rx="3" fill="currentColor"/>' +
    '<rect x="12.4" y="1" width="3.2" height="9" rx="1.2" fill="currentColor"/>' +
    '<circle class="pip-core" cx="14" cy="9.6" r="3.4" fill="#0b141c"/>' +
    '</svg>';

  /* ----------------------------- 本地存储 ----------------------------- */

  function loadBestScore() {
    try {
      const value = parseInt(window.localStorage.getItem(TG.HIGH_SCORE_KEY), 10);
      return Number.isFinite(value) && value > 0 ? value : 0;
    } catch (error) {
      return 0;
    }
  }

  function saveBestScore(score) {
    try { window.localStorage.setItem(TG.HIGH_SCORE_KEY, String(score)); } catch (error) { /* 忽略隐私模式限制 */ }
  }

  function loadMuted() {
    try { return window.localStorage.getItem(TG.MUTED_KEY) === '1'; } catch (error) { return false; }
  }

  function saveMuted(muted) {
    try { window.localStorage.setItem(TG.MUTED_KEY, muted ? '1' : '0'); } catch (error) { /* 忽略隐私模式限制 */ }
  }

  function loadDifficulty() {
    try {
      const stored = window.localStorage.getItem(TG.DIFFICULTY_KEY);
      if (stored && TG.DIFFICULTIES[stored]) return stored;
    } catch (error) { /* 忽略隐私模式限制 */ }
    return TG.DEFAULT_DIFFICULTY;
  }

  function saveDifficulty(id) {
    try { window.localStorage.setItem(TG.DIFFICULTY_KEY, id); } catch (error) { /* 忽略隐私模式限制 */ }
  }

  /* ----------------------------- 工具函数 ----------------------------- */

  function pad(value, length) {
    return String(Math.max(0, Math.floor(value))).padStart(length, '0');
  }

  function formatScore(value) {
    return String(Math.max(0, Math.floor(value))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function formatTime(seconds) {
    const total = Math.max(0, Math.floor(seconds));
    const minutes = Math.floor(total / 60);
    const secs = total % 60;
    return pad(minutes, 2) + ':' + pad(secs, 2);
  }

  function setText(element, value) {
    if (element.textContent !== value) element.textContent = value;
  }

  /* ----------------------------- 初始化依赖 ----------------------------- */

  let bestScore = loadBestScore();
  const audio = new TG.AudioEngine({ muted: loadMuted() });
  let bannerTimer = 0;
  let lastHudAt = 0;
  let livesHtmlCache = '';
  let announceTimer = 0;

  const initialDifficulty = loadDifficulty();

  const game = new TG.Game({
    bestScore: bestScore,
    difficulty: initialDifficulty,
    onEvent: handleGameEvent,
  });

  const renderer = new TG.Renderer(elements.canvas);
  const input = new TG.InputManager({
    root: document,
    onAction: handleAction,
  });

  /* ----------------------------- 覆盖层界面 ----------------------------- */

  function difficultyOptionsHtml() {
    return TG.DIFFICULTY_ORDER.map(function (id) {
      const diff = TG.DIFFICULTIES[id];
      const checked = game.difficultyId === id;
      return '' +
        '<label class="difficulty-option' + (checked ? ' is-selected' : '') + '" data-difficulty="' + id + '">' +
          '<input type="radio" name="difficulty" value="' + id + '" data-difficulty-input' + (checked ? ' checked' : '') + '>' +
          '<span class="difficulty-option-body">' +
            '<span class="difficulty-option-label">' + diff.label + '</span>' +
            '<span class="difficulty-option-tag">' + diff.tag + '</span>' +
          '</span>' +
        '</label>';
    }).join('');
  }

  function difficultyPickerHtml() {
    return '' +
      '<div class="difficulty-picker" data-difficulty="' + game.difficultyId + '">' +
        '<div class="difficulty-row">' +
          '<span class="difficulty-label" id="difficultyLabel">作战难度</span>' +
          '<div class="difficulty-options" role="radiogroup" aria-labelledby="difficultyLabel">' +
            difficultyOptionsHtml() +
          '</div>' +
        '</div>' +
        '<p class="difficulty-summary"><span class="difficulty-summary-dot" aria-hidden="true"></span><span id="difficultySummary">' + game.difficulty.summary + '</span></p>' +
      '</div>';
  }

  function menuTemplate() {
    const totalSectors = game.levels.length;
    const totalEnemies = game.levels.reduce(function (sum, level) { return sum + level.waves.length; }, 0);
    const bestLine = game.bestScore > 0
      ? '<p class="overlay-best">历史最高分 <b>' + formatScore(game.bestScore) + '</b></p>'
      : '';

    return '' +
      '<div class="overlay-panel menu-panel">' +
        '<p class="kicker"><i class="kicker-dot" aria-hidden="true"></i>行动简报 // MISSION BRIEF</p>' +
        '<h1 class="overlay-title" id="overlayTitle">守住最后<br><em>一道防线</em></h1>' +
        '<p class="overlay-lead">敌军装甲纵队正从北侧逼近。驾驶主战坦克穿越废墟与水岸，击溃来犯之敌，守住指挥核心。</p>' +
        difficultyPickerHtml() +
        '<ul class="mission-facts" aria-label="任务概览">' +
          '<li><strong>' + pad(totalSectors, 2) + '</strong><span>作战区域</span></li>' +
          '<li><strong>' + pad(totalEnemies, 2) + '</strong><span>敌方装甲</span></li>' +
          '<li><strong id="factLives">' + pad(game.difficulty.lives, 2) + '</strong><span>初始装甲</span></li>' +
        '</ul>' +
        '<div class="overlay-actions">' +
          '<button class="btn btn-primary btn-xl" type="button" data-overlay-action="start" data-overlay-primary>开始作战' + ARROW_ICON + '</button>' +
        '</div>' +
        '<p class="overlay-hint">' +
          '<span class="hint-desktop"><kbd>Enter</kbd> 开始作战<span class="hint-sep">·</span><kbd>WASD</kbd> / 方向键移动<span class="hint-sep">·</span><kbd>Space</kbd> 开火</span>' +
          '<span class="hint-touch">左侧方向键移动<span class="hint-sep">·</span>按住 <kbd>FIRE</kbd> 开火</span>' +
        '</p>' +
        bestLine +
      '</div>';
  }

  function pauseTemplate() {
    const levelNumber = pad(game.levelIndex + 1, 2) + ' / ' + pad(game.levels.length, 2);
    return '' +
      '<div class="overlay-panel compact-panel">' +
        '<p class="kicker"><i class="kicker-dot" aria-hidden="true"></i>战术暂停 // PAUSED</p>' +
        '<h2 class="overlay-title overlay-title--md" id="overlayTitle">行动暂停</h2>' +
        '<p class="overlay-lead">战场已冻结。调整节奏，继续守住指挥核心。</p>' +
        '<div class="result-grid result-grid--3">' +
          '<div><span>当前战区</span><strong>' + levelNumber + '</strong></div>' +
          '<div><span>当前得分</span><strong>' + formatScore(game.score) + '</strong></div>' +
          '<div><span>累计击毁</span><strong>' + game.runStats.kills + '</strong></div>' +
        '</div>' +
        '<div class="overlay-actions overlay-actions--row">' +
          '<button class="btn btn-primary btn-lg" type="button" data-overlay-action="resume" data-overlay-primary>继续作战' + ARROW_ICON + '</button>' +
          '<button class="btn btn-ghost btn-lg" type="button" data-overlay-action="restart">重新开始</button>' +
        '</div>' +
        '<p class="overlay-hint">' +
          '<span class="hint-desktop"><kbd>P</kbd> 或 <kbd>Esc</kbd> 继续作战</span>' +
          '<span class="hint-touch">点击「继续作战」回到战场</span>' +
        '</p>' +
      '</div>';
  }

  function gameOverTemplate() {
    const reason = game.gameOverReason === 'base' ? 'base' : 'lives';
    const isBase = reason === 'base';
    const title = isBase ? '防线失守' : '装甲耗尽';
    const lead = isBase
      ? '指挥核心被炮火摧毁，敌军突破了最后一道屏障。'
      : '最后一辆主战坦克被击毁，防线暂时陷入沉寂。';

    return '' +
      '<div class="overlay-panel result-panel">' +
        '<p class="kicker kicker--danger"><i class="kicker-dot" aria-hidden="true"></i>行动失败 // MISSION FAILED</p>' +
        '<h2 class="overlay-title overlay-title--md" id="overlayTitle">' + title + '</h2>' +
        '<p class="overlay-lead">' + lead + '</p>' +
        '<div class="scoreboard">' +
          '<span>本次得分 / FINAL SCORE</span>' +
          '<strong>' + formatScore(game.score) + '</strong>' +
        '</div>' +
        '<div class="result-grid result-grid--3">' +
          '<div><span>到达战区</span><strong>' + pad(game.levelIndex + 1, 2) + ' / ' + pad(game.levels.length, 2) + '</strong></div>' +
          '<div><span>击毁敌军</span><strong>' + game.runStats.kills + '</strong></div>' +
          '<div><span>历史最高</span><strong>' + formatScore(game.bestScore) + '</strong></div>' +
        '</div>' +
        '<div class="overlay-actions overlay-actions--row">' +
          '<button class="btn btn-primary btn-lg" type="button" data-overlay-action="restart" data-overlay-primary>重新部署' + ARROW_ICON + '</button>' +
          '<button class="btn btn-ghost btn-lg" type="button" data-overlay-action="menu">返回主菜单</button>' +
        '</div>' +
        '<p class="overlay-hint">' +
          '<span class="hint-desktop"><kbd>Enter</kbd> 重新部署<span class="hint-sep">·</span><kbd>R</kbd> 立即重开</span>' +
          '<span class="hint-touch">点击按钮重新部署，或返回主菜单</span>' +
        '</p>' +
      '</div>';
  }

  function victoryTemplate() {
    return '' +
      '<div class="overlay-panel result-panel victory-panel">' +
        '<p class="kicker kicker--success"><i class="kicker-dot" aria-hidden="true"></i>全线肃清 // AREA SECURED</p>' +
        '<h2 class="overlay-title overlay-title--md" id="overlayTitle">防线守住了</h2>' +
        '<p class="overlay-lead">三个战区全部肃清，敌军装甲纵队已被彻底击退，指挥核心安然无恙。</p>' +
        '<div class="scoreboard scoreboard--gold">' +
          '<span>最终得分 / FINAL SCORE</span>' +
          '<strong>' + formatScore(game.score) + '</strong>' +
        '</div>' +
        '<div class="result-grid result-grid--3">' +
          '<div><span>击毁敌军</span><strong>' + game.runStats.kills + '</strong></div>' +
          '<div><span>剩余装甲</span><strong>' + game.lives + ' / ' + game.maxLives + '</strong></div>' +
          '<div><span>历史最高</span><strong>' + formatScore(game.bestScore) + '</strong></div>' +
        '</div>' +
        '<div class="overlay-actions overlay-actions--row">' +
          '<button class="btn btn-primary btn-lg" type="button" data-overlay-action="restart" data-overlay-primary>再次挑战' + ARROW_ICON + '</button>' +
          '<button class="btn btn-ghost btn-lg" type="button" data-overlay-action="menu">返回主菜单</button>' +
        '</div>' +
        '<p class="overlay-hint">' +
          '<span class="hint-desktop"><kbd>Enter</kbd> 再次挑战<span class="hint-sep">·</span><kbd>R</kbd> 立即重开</span>' +
          '<span class="hint-touch">点击「再次挑战」或「返回主菜单」</span>' +
        '</p>' +
      '</div>';
  }

  function levelClearTemplate() {
    const next = game.levels[game.levelIndex + 1];
    const nextLine = next
      ? '<div class="next-sector"><span>下一战区</span><strong>' + next.code + ' · ' + next.name + '</strong></div>'
      : '';
    const repairLine = game.lastClearRepair
      ? '<div class="clear-repair"><span>战地抢修</span><strong>装甲 +1</strong></div>'
      : '';

    return '' +
      '<div class="overlay-panel clear-panel" style="--clear-duration: ' + TG.LEVEL_CLEAR_DELAY + 's">' +
        '<p class="kicker kicker--success"><i class="kicker-dot" aria-hidden="true"></i>区域肃清 // SECTOR CLEAR</p>' +
        '<h2 class="overlay-title overlay-title--clear" id="overlayTitle">战区肃清</h2>' +
        '<p class="clear-sub">' + game.level.code + ' · ' + game.level.name + ' 已完成</p>' +
        '<div class="clear-bonus"><span>肃清奖励</span><strong>+' + formatScore(game.lastClearBonus) + '</strong></div>' +
        repairLine +
        nextLine +
        '<div class="clear-progress" aria-hidden="true"><i></i></div>' +
        '<p class="overlay-hint">保持警戒，敌军增援正在逼近…</p>' +
      '</div>';
  }

  function renderOverlay() {
    const state = game.state;
    elements.overlay.dataset.state = state;

    if (state === 'playing') {
      elements.overlay.hidden = true;
      elements.overlay.innerHTML = '';
      return;
    }

    let html = '';
    if (state === 'menu') html = menuTemplate();
    else if (state === 'paused') html = pauseTemplate();
    else if (state === 'level-clear') html = levelClearTemplate();
    else if (state === 'victory') html = victoryTemplate();
    else if (state === 'gameover') html = gameOverTemplate();

    elements.overlay.innerHTML = html;
    elements.overlay.hidden = false;

    // 菜单与暂停直接聚焦主按钮；结算类界面聚焦对话框容器，避免长按空格开火后松键误触重开。
    window.requestAnimationFrame(function () {
      if (game.state !== state || elements.overlay.hidden) return;
      focusOverlayTarget(state);
    });
  }

  /* ----------------------------- 难度选择 ----------------------------- */

  function syncDifficultySelection() {
    if (elements.overlay.dataset.state !== 'menu') return;
    const diff = game.difficulty;
    const picker = elements.overlay.querySelector('.difficulty-picker');
    if (!picker) return;

    picker.dataset.difficulty = diff.id;
    picker.querySelectorAll('[data-difficulty-input]').forEach(function (input) {
      const selected = input.value === diff.id;
      input.checked = selected;
      const option = input.closest('.difficulty-option');
      if (option) option.classList.toggle('is-selected', selected);
    });
    const summary = picker.querySelector('#difficultySummary');
    if (summary) summary.textContent = diff.summary;
    const livesFact = picker.parentElement.querySelector('#factLives');
    if (livesFact) livesFact.textContent = pad(diff.lives, 2);
  }

  function selectDifficulty(id) {
    if (!game.setDifficulty(id)) {
      syncDifficultySelection();
      return false;
    }
    saveDifficulty(game.difficultyId);
    syncDifficultySelection();
    updateHud();
    audio.unlock();
    audio.play('click');
    announce('已选择' + game.difficulty.name + '：' + game.difficulty.summary);
    return true;
  }

  /* ----------------------------- 舞台提示与播报 ----------------------------- */

  function showStageBanner(level) {
    window.clearTimeout(bannerTimer);
    elements.bannerKicker.textContent = level.code + ' // 入场';
    elements.bannerTitle.textContent = level.name;
    elements.stageBanner.classList.remove('is-visible');
    // 强制重排以重新触发过渡
    void elements.stageBanner.offsetWidth;
    elements.stageBanner.classList.add('is-visible');
    bannerTimer = window.setTimeout(function () {
      elements.stageBanner.classList.remove('is-visible');
    }, 1750);
  }

  function hideStageBanner() {
    window.clearTimeout(bannerTimer);
    elements.stageBanner.classList.remove('is-visible');
  }

  function announce(message) {
    window.clearTimeout(announceTimer);
    elements.liveRegion.textContent = '';
    announceTimer = window.setTimeout(function () {
      elements.liveRegion.textContent = message;
    }, 40);
  }

  /* ----------------------------- 状态同步 ----------------------------- */

  function focusOverlayTarget(state) {
    const focusTarget = (state === 'menu' || state === 'paused')
      ? elements.overlay.querySelector('[data-overlay-primary]')
      : elements.overlay;
    if (!focusTarget) return;
    try { focusTarget.focus({ preventScroll: true }); } catch (error) { focusTarget.focus(); }
  }

  function restoreOverlayFocus() {
    if (elements.overlay.hidden) return;
    window.requestAnimationFrame(function () {
      if (elements.overlay.hidden) return;
      const active = document.activeElement;
      if (active && active !== document.body && elements.overlay.contains(active)) return;
      focusOverlayTarget(game.state);
    });
  }

  function syncUiForState(previousState) {
    const state = game.state;

    if (state === 'paused' || (state !== 'playing' && state !== 'level-clear')) {
      input.clear();
    }

    renderOverlay();
    updateHud();

    if (state === 'playing') {
      const active = document.activeElement;
      if (active && (active === elements.overlay || elements.overlay.contains(active))) {
        if (typeof active.blur === 'function') active.blur();
      }
      announce(previousState === 'paused' ? '继续作战' : '作战开始，' + game.difficulty.name);
    } else if (state === 'paused') {
      activeAudio('pause');
      announce('行动暂停');
    } else if (state === 'level-clear') {
      const next = game.levels[game.levelIndex + 1];
      hideStageBanner();
      announce(
        '战区肃清。' +
        (game.lastClearRepair ? '战地抢修完成，装甲回复 1 点。' : '') +
        (next ? '下一战区，' + next.name : '')
      );
    } else if (state === 'victory') {
      hideStageBanner();
      announce('全部战区肃清，' + game.difficulty.name + '任务完成。最终得分 ' + formatScore(game.score) + '。');
    } else if (state === 'gameover') {
      hideStageBanner();
      const reason = game.gameOverReason === 'base' ? '指挥核心被摧毁' : '装甲耗尽';
      announce('行动失败，' + reason + '。本次得分 ' + formatScore(game.score) + '。');
    } else if (state === 'menu') {
      hideStageBanner();
      announce(previousState === null
        ? '钢铁前线已就绪，当前' + game.difficulty.name + '，按 Enter 开始作战。'
        : '已返回主菜单，当前' + game.difficulty.name);
    } else if (previousState === null) {
      hideStageBanner();
    }

    if (previousState === 'paused' && state === 'playing') activeAudio('resume');
  }

  function activeAudio(name) {
    audio.play(name);
  }

  function handleGameEvent(event) {
    switch (event.type) {
      case 'statechange':
        syncUiForState(event.previous);
        break;
      case 'difficultyChange':
        syncDifficultySelection();
        updateHud();
        break;
      case 'levelStart':
        showStageBanner(event.level);
        updateHud();
        break;
      case 'shoot':
        audio.play('shoot', { owner: event.owner });
        break;
      case 'hitBrick':
        audio.play('hitBrick');
        break;
      case 'hitSteel':
        audio.play('hitSteel');
        break;
      case 'hitArmor':
        audio.play('hitArmor');
        break;
      case 'shieldBlock':
        audio.play('shieldBlock');
        break;
      case 'bulletClash':
        audio.play('bulletClash');
        break;
      case 'enemyDestroyed':
        audio.play('enemyDestroyed');
        updateHud();
        break;
      case 'playerHit':
        audio.play('playerHit');
        updateHud();
        break;
      case 'baseDestroyed':
        audio.play('baseDestroyed');
        break;
      case 'enemySpawn':
        audio.play('spawn');
        break;
      case 'levelClear':
        audio.play('levelClear');
        break;
      case 'victory':
        audio.play('victory');
        break;
      case 'gameOver':
        audio.play('gameOver');
        break;
      case 'highscore':
        bestScore = event.score;
        saveBestScore(bestScore);
        updateHud();
        break;
      default:
        break;
    }
  }

  /* ----------------------------- HUD 更新 ----------------------------- */

  function buildLivesHtml(lives) {
    const total = game.maxLives;
    let html = '';
    for (let i = 0; i < total; i += 1) {
      html += '<span class="life-pip' + (i < lives ? '' : ' is-lost') + '" aria-hidden="true">' + TANK_PIP_SVG + '</span>';
    }
    return html;
  }

  function updateHud() {
    const state = game.state;
    const level = game.level;

    setText(elements.statusText, STATUS_TEXT[state] || '待命');
    elements.statusPill.dataset.state = state;

    const feedSector = level.code;
    setText(elements.feedSector, feedSector);
    setText(elements.feedLevelName, level.name);

    const difficulty = game.difficulty;
    setText(elements.feedDifficulty, '难度 · ' + difficulty.label);
    elements.feedDifficulty.dataset.difficulty = difficulty.id;
    const difficultyTitle = '当前作战难度：' + difficulty.name + '（' + difficulty.tag + '）';
    if (elements.feedDifficulty.title !== difficultyTitle) elements.feedDifficulty.title = difficultyTitle;

    setText(elements.levelCounter, pad(game.levelIndex + 1, 2) + ' / ' + pad(game.levels.length, 2));
    setText(elements.levelCode, level.code);
    setText(elements.levelName, level.name);
    setText(elements.levelDesc, level.description);
    setText(elements.threatLabel, level.threatLabel);

    const bars = elements.threatBars.children;
    for (let i = 0; i < bars.length; i += 1) {
      bars[i].classList.toggle('is-on', i < level.threat);
    }

    setText(elements.scoreValue, pad(game.score, 6));
    setText(elements.bestValue, pad(game.bestScore, 6));

    const livesHtml = buildLivesHtml(game.lives);
    if (livesHtml !== livesHtmlCache) {
      livesHtmlCache = livesHtml;
      elements.livesList.innerHTML = livesHtml;
    }
    elements.livesList.setAttribute('aria-label', '剩余装甲 ' + game.lives + ' / ' + game.maxLives);

    const total = game.totalEnemies;
    const remaining = game.getRemainingEnemies();
    const cleared = Math.max(0, total - remaining);
    const percent = total > 0 ? Math.round((cleared / total) * 100) : 0;

    setText(elements.enemyRemaining, String(remaining));
    setText(elements.enemyTotal, String(total));
    if (elements.enemyProgressBar.style.width !== percent + '%') {
      elements.enemyProgressBar.style.width = percent + '%';
    }
    elements.enemyProgress.setAttribute('aria-valuenow', String(percent));
    elements.enemyProgress.setAttribute('aria-valuetext', '已清除 ' + cleared + ' / ' + total);

    const breakdown = game.getRemainingByType();
    setText(elements.countBasic, String(breakdown.basic));
    setText(elements.countFast, String(breakdown.fast));
    setText(elements.countHeavy, String(breakdown.heavy));
    elements.chipBasic.classList.toggle('is-empty', breakdown.basic === 0);
    elements.chipFast.classList.toggle('is-empty', breakdown.fast === 0);
    elements.chipHeavy.classList.toggle('is-empty', breakdown.heavy === 0);

    setText(elements.clockLabel, formatTime(game.levelTime));

    const canPause = state === 'playing' || state === 'paused';
    elements.pauseBtn.disabled = !canPause;
    elements.pauseBtn.dataset.mode = state === 'paused' ? 'resume' : 'pause';
    setText(elements.pauseLabel, state === 'paused' ? '继续' : '暂停');
    elements.pauseBtn.title = state === 'paused' ? '继续作战 (P)' : '暂停 (P)';

    elements.restartTopBtn.disabled = state === 'menu';
  }

  function syncSoundUi() {
    elements.soundBtn.classList.toggle('is-muted', audio.muted);
    elements.soundBtn.setAttribute('aria-pressed', String(!audio.muted));
    elements.soundBtn.setAttribute('aria-label', audio.muted ? '音效已静音，点击开启' : '音效已开启，点击静音');
    elements.soundBtn.title = (audio.muted ? '开启音效' : '关闭音效') + ' (M)';
    setText(elements.soundLabel, audio.muted ? '静音' : '音效开');
  }

  /* ----------------------------- 交互动作 ----------------------------- */

  function startNewGame() {
    audio.unlock();
    audio.play('click');
    game.startNewGame();
    // 通过顶部按钮或快捷键重开时，避免焦点停留在按钮上导致空格键变成再次点击按钮。
    const active = document.activeElement;
    if (active && active.tagName === 'BUTTON' && !elements.overlay.contains(active)) {
      active.blur();
    }
  }

  function handleOverlayAction(action) {
    if (action === 'start' || action === 'restart') {
      startNewGame();
    } else if (action === 'resume') {
      audio.unlock();
      audio.play('click');
      game.resume();
    } else if (action === 'menu') {
      audio.unlock();
      audio.play('click');
      game.goToMenu();
    }
  }

  function toggleSound() {
    audio.unlock();
    const nextMuted = !audio.muted;
    audio.setMuted(nextMuted);
    saveMuted(nextMuted);
    syncSoundUi();
    if (!nextMuted) audio.play('click');
  }

  function handleAction(action) {
    audio.unlock();

    if (action === 'confirm') {
      if (game.state === 'menu' || game.state === 'gameover' || game.state === 'victory') {
        game.startNewGame();
      } else if (game.state === 'paused') {
        game.resume();
      }
    } else if (action === 'pause') {
      if (game.state === 'playing' || game.state === 'paused') game.togglePause();
    } else if (action === 'restart') {
      if (game.state !== 'menu') game.restart();
    } else if (action === 'mute') {
      toggleSound();
    }
  }

  function getOverlayFocusable() {
    const nodes = elements.overlay.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
    );
    return Array.prototype.filter.call(nodes, function (node) {
      // 单选组只把当前选中的一项算作 Tab 停靠点，与浏览器原生行为一致。
      if (node.type === 'radio') return node.checked;
      return node.tabIndex !== -1;
    });
  }

  function bindUi() {
    elements.overlay.addEventListener('click', function (event) {
      const button = event.target.closest('[data-overlay-action]');
      if (!button) return;
      handleOverlayAction(button.dataset.overlayAction);
    });

    elements.overlay.addEventListener('change', function (event) {
      const input = event.target && typeof event.target.closest === 'function'
        ? event.target.closest('[data-difficulty-input]')
        : null;
      if (!input) return;
      selectDifficulty(input.value);
    });

    // 焦点停在难度单选按钮上时，按 Enter 直接以当前难度开始作战。
    elements.overlay.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter') return;
      const input = event.target && typeof event.target.closest === 'function'
        ? event.target.closest('[data-difficulty-input]')
        : null;
      if (!input || game.state !== 'menu') return;
      event.preventDefault();
      startNewGame();
    });

    elements.pauseBtn.addEventListener('click', function (event) {
      audio.unlock();
      game.togglePause();
      if (event.detail > 0) {
        elements.pauseBtn.blur();
        restoreOverlayFocus();
      }
    });

    elements.restartTopBtn.addEventListener('click', function () {
      if (game.state === 'menu') return;
      startNewGame();
    });

    elements.soundBtn.addEventListener('click', function (event) {
      toggleSound();
      if (event.detail > 0) {
        // 鼠标点击后释放焦点，避免随后按空格开火时误触音效按钮。
        elements.soundBtn.blur();
        restoreOverlayFocus();
      }
    });

    // 首次任意交互都尝试解锁 Web Audio
    window.addEventListener('pointerdown', function () { audio.unlock(); }, { capture: true, passive: true });
    window.addEventListener('keydown', function () { audio.unlock(); }, { capture: true, passive: true });

    // 页面隐藏时自动暂停，防止玩家在后台被击毁
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && game.state === 'playing') {
        game.pause();
      }
    });

    // 将 Tab 焦点限制在当前对话框内
    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Tab' || elements.overlay.hidden) return;
      const focusable = getOverlayFocusable();
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (active === elements.overlay || !elements.overlay.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    });
  }

  /* ----------------------------- 主循环 ----------------------------- */

  let lastFrameAt = 0;

  function frame(now) {
    if (!lastFrameAt) lastFrameAt = now;
    const dt = Math.min(Math.max((now - lastFrameAt) / 1000, 0), 0.05);
    lastFrameAt = now;

    game.update(dt, input.getState());
    renderer.render(game, game.time);

    if (now - lastHudAt >= 80) {
      lastHudAt = now;
      updateHud();
    }

    window.requestAnimationFrame(frame);
  }

  /* ----------------------------- 启动 ----------------------------- */

  function boot() {
    if (typeof document !== 'undefined') {
      elements.overlay.tabIndex = -1;
    }
    syncSoundUi();
    bindUi();
    syncUiForState(null);
    renderer.render(game, 0);
    window.requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window.TankGame = window.TankGame || {});
