'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTankGame, seededRandom, advance } = require('./helpers.js');

const TG = loadTankGame();
const TILE = TG.TILE;
const WORLD = TG.WORLD;

function center(col, row) {
  return { x: col * TILE + TILE / 2, y: row * TILE + TILE / 2 };
}

function makeGame(events, extra) {
  const list = events || [];
  const game = new TG.Game(Object.assign({
    random: seededRandom(20261229),
    onEvent: function (event) { list.push(event); },
  }, extra || {}));
  return game;
}

function freshGame(events, extra) {
  const game = makeGame(events, extra);
  game.startNewGame();
  // 默认关闭自然刷怪，测试自己控制敌人与时间线。
  game.spawnTimer = 9999;
  return game;
}

function bulletAt(x, y, owner, direction, speed) {
  const dir = TG.DIRECTIONS[direction];
  const velocity = speed || 300;
  return {
    id: Math.floor(Math.random() * 1e9),
    x: x,
    y: y,
    dir: direction,
    vx: dir.x * velocity,
    vy: dir.y * velocity,
    speed: velocity,
    owner: owner,
    tankId: owner === 'player' ? 1 : 999,
    alive: true,
  };
}

/* --------------------------------- 关卡 --------------------------------- */

test('关卡数据：三张地图合法且敌军总数为 42', function () {
  assert.equal(TG.LEVELS.length, 3);
  let total = 0;
  for (const level of TG.LEVELS) {
    const errors = TG.validateLevel(level);
    assert.equal(errors.length, 0, '关卡 ' + level.id + ' 应通过校验：' + errors.join('；'));
    assert.equal(Array.from(level.map).length, 13);
    total += level.waves.length;
  }
  assert.equal(total, 42);
  assert.equal(TG.LEVELS.map(function (level) { return level.waves.length; }).join(','), '10,14,18');
});

test('关卡数据：校验函数能识别错误地图', function () {
  const broken = {
    map: Array(13).fill('.............'),
    waves: ['basic'],
  };
  const errors = TG.validateLevel(broken);
  assert.ok(errors.some(function (message) { return message.includes('指挥核心'); }));

  const badRow = JSON.parse(JSON.stringify(TG.LEVELS[0]));
  badRow.map[0] = '...';
  assert.ok(TG.validateLevel(badRow).length > 0);
});

test('关卡数据：出生点与玩家站位为空地，且可迈出第一步', function () {
  for (const level of TG.LEVELS) {
    const game = makeGame();
    game.loadLevel(TG.LEVELS.indexOf(level), true);
    for (const point of TG.SPAWN_POINTS) {
      const probe = { id: -5, side: 'enemy', size: TG.ENEMY_SIZE };
      const pos = center(point.col, point.row);
      assert.equal(game.map[point.row][point.col], '.');
      assert.equal(game.canTankOccupy(probe, pos.x, pos.y), true);
      assert.equal(game.canTankAdvance(probe, 'down', 8), true, level.name + ' 敌军出生点应能向下移动');
    }
    const player = game.player;
    assert.equal(game.map[12][4], '.');
    assert.equal(game.canTankAdvance(player, 'up', 8), true, level.name + ' 玩家出生点应能向上移动');
  }
});

/* ------------------------------- 状态流转 ------------------------------- */

test('状态机：菜单 → 开始 → 暂停 → 继续 → 返回菜单', function () {
  const events = [];
  const game = makeGame(events);
  assert.equal(game.state, 'menu');
  assert.equal(game.levelIndex, 0);
  assert.equal(game.getRemainingEnemies(), 10);

  game.startNewGame();
  assert.equal(game.state, 'playing');
  assert.equal(game.score, 0);
  assert.equal(game.lives, 3);
  assert.equal(game.player.alive, true);
  assert.ok(game.player.shield > 0);

  game.pause();
  assert.equal(game.state, 'paused');
  const snapshot = { x: game.player.x, y: game.player.y, enemies: game.enemies.length, time: game.levelTime };
  advance(game, 2.5, { dir: 'up', fire: true });
  assert.equal(game.player.x, snapshot.x);
  assert.equal(game.player.y, snapshot.y);
  assert.equal(game.enemies.length, snapshot.enemies);
  assert.equal(game.levelTime, snapshot.time);
  assert.ok(game.bullets.length === 0);

  game.resume();
  assert.equal(game.state, 'playing');
  advance(game, 0.2, { dir: 'up', fire: false });
  assert.ok(game.player.y < snapshot.y, '恢复后应能继续移动');

  game.goToMenu();
  assert.equal(game.state, 'menu');
  assert.equal(game.score, 0);
  assert.equal(game.enemies.length, 0);
  assert.ok(events.some(function (event) { return event.type === 'statechange' && event.state === 'paused'; }));
});

test('暂停状态不会推进关卡或刷怪', function () {
  const events = [];
  const game = freshGame(events);
  game.startNewGame();
  game.pause();
  const before = { queue: game.enemyQueue.length, spawned: game.spawnedCount, score: game.score };
  advance(game, 10, { dir: 'right', fire: true });
  assert.equal(game.enemyQueue.length, before.queue);
  assert.equal(game.spawnedCount, before.spawned);
  assert.equal(game.score, before.score);
  assert.equal(game.state, 'paused');
});

/* ------------------------------- 移动碰撞 ------------------------------- */

test('玩家移动：速度、方向与边界限制', function () {
  const game = freshGame();
  const startY = game.player.y;
  advance(game, 1, { dir: 'up', fire: false });
  assert.ok(Math.abs((startY - game.player.y) - TG.PLAYER.speed) < 4, '一秒内应移动约 150px');
  assert.ok(Math.abs(game.player.x - 216) < 0.001, '垂直移动不应改变车道横坐标');
  assert.equal(game.player.direction, 'up');

  // 把玩家放到左上角测试上边界
  const pos = center(0, 1);
  game.player.x = pos.x;
  game.player.y = pos.y;
  game.player.direction = 'up';
  advance(game, 2, { dir: 'up', fire: false });
  // 逐帧移动会在边界前最后一次合法位置停下，允许最多一帧的移动距离误差。
  const minCenter = TG.PLAYER.size / 2;
  assert.ok(game.player.y >= minCenter, '坦克不应越过战场上边界');
  assert.ok(game.player.y < minCenter + TG.PLAYER.speed / 60 + 0.5, '坦克应贴近上边界，实际 y=' + game.player.y);
  assert.equal(game.player.moving, false);
});

test('碰撞检测：砖墙、钢板、水域阻挡坦克，树林可通行', function () {
  const game = freshGame();
  const player = game.player;
  const fake = { id: 9999, side: 'player', size: TG.ENEMY_SIZE };

  // 出生点右侧紧邻基地护墙（col 5, row 12 为砖墙）
  player.direction = 'right';
  advance(game, 1.2, { dir: 'right', fire: false });
  assert.ok(player.x <= 222.05, '玩家不能穿过护墙砖块，实际 x=' + player.x);
  assert.ok(player.x > 220, '玩家应贴住砖墙而不是原地不动，实际 x=' + player.x);
  assert.equal(game.map[12][5], 'B');

  // 钢板（第 1 关 row 6, col 4）
  const steel = center(4, 6);
  assert.equal(game.map[6][4], 'S');
  assert.equal(game.canTankOccupy(fake, steel.x, steel.y), false);

  // 水域（第 2 关 row 3, col 4）
  game.loadLevel(1, true);
  const water = center(4, 3);
  assert.equal(game.map[3][4], 'W');
  assert.equal(game.canTankOccupy(fake, water.x, water.y), false);

  // 树木不阻挡坦克
  game.map[5][6] = 'T';
  const tree = center(6, 5);
  assert.equal(game.canTankOccupy(fake, tree.x, tree.y), true);
});

test('碰撞检测：坦克之间不会重叠', function () {
  const game = freshGame();
  game.player.x = 216;
  game.player.y = 600;
  const enemy = game.spawnEnemy('basic', 216, 552);
  enemy.spawnTimer = 0;
  enemy.aiTimer = 999;
  enemy.fireTimer = 999;
  game.enemyQueue = ['basic'];

  advance(game, 0.8, { dir: null, fire: false });
  const gap = Math.abs(game.player.y - enemy.y);
  assert.ok(gap >= TG.PLAYER.size - 0.1, '玩家与敌军坦克不能重叠，间距=' + gap);
  assert.ok(enemy.y < game.player.y, '敌军从上方向下逼近时应被玩家顶住');
  assert.equal(game.player.y, 600, '玩家未输入移动时应保持原位');
});

/* ------------------------------- 射击规则 ------------------------------- */

test('射击：按住开火受双发上限与冷却限制', function () {
  const events = [];
  const game = freshGame(events);
  // 0.3 秒：第 1 发在 t=0 射出，第 2 发在冷却 0.24 秒结束后射出，此时两发都还在飞行。
  advance(game, 0.3, { dir: null, fire: true });
  const playerBullets = game.bullets.filter(function (bullet) { return bullet.alive && bullet.owner === 'player'; });
  assert.equal(playerBullets.length, 2, '同时存活的己方炮弹不超过 2 发');
  assert.equal(game.runStats.shots, 2, '受双发上限限制，第三发不会射出');

  advance(game, 0.6, { dir: null, fire: true });
  const remaining = game.bullets.filter(function (bullet) { return bullet.alive; }).length;
  assert.ok(remaining <= 2, '任意时刻己方存活炮弹都不超过 2 发');
  assert.equal(game.runStats.shots, 4, '炮弹命中钢板腾出名额后，应能在 0.9 秒内补射至第 4 发');

  advance(game, 0.7, { dir: null, fire: false });
  assert.equal(game.bullets.filter(function (bullet) { return bullet.alive; }).length, 0, '停止开火后炮弹应全部命中钢板并消失');
  const shotsBefore = game.runStats.shots;
  advance(game, 0.1, { dir: null, fire: true });
  assert.equal(game.runStats.shots, shotsBefore + 1, '炮弹清空后应能再次开火');
});

test('射击：炮弹可摧毁砖墙，但无法击穿钢板', function () {
  const game = freshGame();
  game.player.x = 312;
  game.player.y = 264;
  game.player.direction = 'up';
  assert.equal(game.map[4][6], 'B');

  advance(game, 1 / 60, { dir: null, fire: true });
  assert.equal(game.map[4][6], '.', '砖墙应被炮弹摧毁');
  assert.equal(game.bullets.length, 0, '命中砖墙后炮弹消失');

  // 第 3 关上方有钢板，检查钢板不可摧毁
  game.loadLevel(2, true);
  game.spawnTimer = 9999;
  game.player.x = 24;
  game.player.y = 300;
  game.player.direction = 'up';
  // row 5 col 0 与 row 5 col 1 是钢板；把玩家放到 row 7 col 5 下方对准钢板更直观
  const steelCol = 5;
  const steelRow = 6;
  assert.equal(game.map[steelRow][steelCol], 'S');
  game.player.x = steelCol * TILE + TILE / 2;
  game.player.y = 8 * TILE + TILE / 2;
  game.player.direction = 'up';
  game.bullets = [];
  advance(game, 0.2, { dir: null, fire: true });
  assert.equal(game.map[steelRow][steelCol], 'S', '钢板不会被摧毁');
  assert.equal(game.bullets.length, 0, '炮弹被钢板挡下');
});

test('射击：水域与树林不阻挡炮弹', function () {
  const game = freshGame();
  const water = center(4, 3);
  game.bullets = [bulletAt(water.x, water.y + 70, 'player', 'up', 300)];
  advance(game, 0.35, { dir: null, fire: false });
  const alive = game.bullets.find(function (bullet) { return bullet.alive; });
  assert.ok(alive, '炮弹应能越过水域');
  assert.ok(alive.y < water.y, '炮弹应继续向上飞行并越过水域中心，实际 y=' + (alive && alive.y));

  game.map[1][4] = 'T';
  const tree = center(4, 1);
  game.bullets = [bulletAt(tree.x, tree.y + 30, 'player', 'up', 300)];
  advance(game, 0.06, { dir: null, fire: false });
  assert.ok(game.bullets.some(function (bullet) { return bullet.alive; }), '炮弹应能穿过树林');
});

test('射击：敌我炮弹相撞会互相抵消', function () {
  const events = [];
  const game = freshGame(events);
  // 清空底行左侧的砖墙，构造一段无遮挡的弹道
  for (let col = 0; col <= 5; col += 1) game.map[12][col] = '.';
  game.bullets = [
    bulletAt(80, 600, 'player', 'right', 480),
    bulletAt(140, 600, 'enemy', 'left', 300),
  ];
  advance(game, 0.1, { dir: null, fire: false });
  assert.equal(game.bullets.length, 0, '相撞的两发炮弹都应消失');
  assert.ok(events.some(function (event) { return event.type === 'bulletClash'; }));
});

/* --------------------------- 敌军、伤害与基地 --------------------------- */

test('敌军 AI：按间隔生成且不超过同时在场上限', function () {
  const game = freshGame();
  game.spawnTimer = 0.1;
  advance(game, 8, { dir: null, fire: false });
  assert.ok(game.spawnedCount >= 3, '8 秒内应生成多辆敌军坦克，实际 ' + game.spawnedCount);
  assert.ok(game.enemies.length <= game.getActiveEnemyLimit(), '在场敌军不应超过上限');
  assert.ok(game.enemies.every(function (enemy) { return enemy.spawnTimer <= 0.9; }));
  assert.ok(game.enemies.some(function (enemy) { return enemy.y > 24; }), '敌军应离开出生点开始行动');
});

test('重装敌军：三发炮弹击毁，期间正确扣血并计分', function () {
  const events = [];
  const game = freshGame(events);
  game.enemyQueue = ['basic']; // 保留一只未刷出的敌人，避免清场判定
  const enemy = game.spawnEnemy('heavy', 216, 480);
  enemy.spawnTimer = 0;
  enemy.aiTimer = 999;
  enemy.fireTimer = 999;

  const hpEvents = [];
  events.length = 0;
  for (let i = 0; i < 150; i += 1) {
    game.update(1 / 60, { dir: null, fire: true });
    for (const event of events) {
      if (event.type === 'hitArmor') hpEvents.push(event.hp);
    }
    if (game.runStats.kills === 1) break;
    events.length = 0;
  }

  assert.deepEqual(hpEvents, [2, 1], '重装坦克应承受三次命中：先扣至 2，再扣至 1');
  assert.equal(game.runStats.kills, 1);
  assert.equal(game.score, 400);
  assert.equal(game.enemies.length, 0);
  assert.equal(game.state, 'playing', '仍有后续敌军时不应过关');
  assert.ok(events.some(function (event) { return event.type === 'enemyDestroyed'; }));
});

test('玩家受伤：护盾抵挡一次，破盾后扣装甲并重生', function () {
  const events = [];
  const game = freshGame(events);
  game.enemyQueue = ['basic'];
  game.bullets = [bulletAt(game.player.x, 540, 'enemy', 'down', 300)];
  advance(game, 0.25, { dir: null, fire: false });
  assert.equal(game.player.alive, true);
  assert.equal(game.lives, 3, '护盾存在时不应扣装甲');
  assert.ok(events.some(function (event) { return event.type === 'shieldBlock'; }));

  game.player.shield = 0;
  game.bullets = [bulletAt(game.player.x, 540, 'enemy', 'down', 300)];
  advance(game, 0.25, { dir: null, fire: false });
  assert.equal(game.player.alive, false);
  assert.equal(game.lives, 2);
  assert.equal(game.state, 'playing');
  assert.ok(game.player.respawnTimer > 0);
  assert.ok(events.some(function (event) { return event.type === 'playerHit'; }));

  advance(game, 1.4, { dir: null, fire: false });
  assert.equal(game.player.alive, true, '1.1 秒后应重生');
  assert.equal(game.player.x, 216);
  assert.equal(game.player.y, 600);
  assert.ok(game.player.shield > 0, '重生后应重新获得护盾');
});

test('玩家受伤：最后一辆坦克被击毁则游戏结束', function () {
  const game = freshGame();
  game.enemyQueue = ['basic'];
  game.lives = 1;
  game.player.shield = 0;
  game.bullets = [bulletAt(game.player.x, 540, 'enemy', 'down', 300)];
  advance(game, 0.25, { dir: null, fire: false });
  assert.equal(game.lives, 0);
  assert.equal(game.state, 'gameover');
  assert.equal(game.gameOverReason, 'lives');
});

test('基地：敌方炮弹摧毁核心即失败，己方炮弹不会误伤', function () {
  const game = freshGame();
  game.enemyQueue = ['basic'];
  game.map[11][6] = '.'; // 移除基地正上方砖墙，直接测试核心
  game.bullets = [bulletAt(312, 555, 'player', 'down', 300)];
  advance(game, 0.15, { dir: null, fire: false });
  assert.equal(game.base.alive, true, '己方炮弹不应摧毁指挥核心');
  assert.equal(game.state, 'playing');
  assert.ok(game.bullets.every(function (bullet) { return !bullet.alive; }));

  game.bullets = [bulletAt(312, 555, 'enemy', 'down', 300)];
  advance(game, 0.15, { dir: null, fire: false });
  assert.equal(game.base.alive, false);
  assert.equal(game.map[12][6], '.');
  assert.equal(game.state, 'gameover');
  assert.equal(game.gameOverReason, 'base');
});

/* --------------------------- 关卡推进与胜负判定 --------------------------- */

test('关卡推进：清场后进入过关界面，倒计时结束进入下一关', function () {
  const events = [];
  const game = freshGame(events);
  game.score = 500;
  game.lives = 2;
  game.enemyQueue = [];
  game.enemies = [];

  game.checkLevelState();
  assert.equal(game.state, 'level-clear');
  assert.equal(game.lastClearBonus, 300);
  assert.equal(game.score, 800);
  const clearEvent = events.find(function (event) { return event.type === 'levelClear'; });
  assert.ok(clearEvent);
  assert.equal(clearEvent.repaired, true, '装甲未满时应触发战地抢修');
  assert.equal(clearEvent.lives, 3, '过关抢修应回复 1 点装甲');
  assert.equal(game.lives, 3);
  assert.equal(game.lastClearRepair, true);

  advance(game, TG.LEVEL_CLEAR_DELAY + 0.1, { dir: null, fire: false });
  assert.equal(game.state, 'playing');
  assert.equal(game.levelIndex, 1);
  assert.equal(game.level.name, '水岸迷阵');
  assert.equal(game.score, 800, '进入下一关时分数应保留');
  assert.equal(game.lives, 3, '进入下一关时装甲应保留');
  assert.equal(game.lastClearRepair, false, '进入新关卡后应清除抢修标记');
  assert.equal(game.getRemainingEnemies(), 14);
  assert.equal(game.player.alive, true);
  assert.equal(game.base.alive, true);
});

test('过关抢修：装甲已满时不恢复，且装甲数不会超过上限', function () {
  const events = [];
  const game = freshGame(events);
  game.lives = 3;
  game.enemyQueue = [];
  game.enemies = [];

  game.checkLevelState();
  const clearEvent = events.find(function (event) { return event.type === 'levelClear'; });
  assert.equal(clearEvent.repaired, false);
  assert.equal(clearEvent.lives, 3);
  assert.equal(game.lives, 3, '装甲已满时不应超过上限');
  assert.equal(game.lastClearRepair, false);

  advance(game, TG.LEVEL_CLEAR_DELAY + 0.1, { dir: null, fire: false });
  assert.equal(game.lives, 3);
});

test('通关：第三关清场后触发胜利并累加全部通关奖励', function () {
  const events = [];
  const game = freshGame(events);
  game.lives = 1;
  game.score = 0;

  for (let index = 0; index < TG.LEVELS.length; index += 1) {
    assert.equal(game.levelIndex, index);
    assert.equal(game.state, 'playing');
    game.enemyQueue = [];
    game.enemies = [];
    game.checkLevelState();
    if (index < TG.LEVELS.length - 1) {
      assert.equal(game.state, 'level-clear');
      advance(game, TG.LEVEL_CLEAR_DELAY + 0.1, { dir: null, fire: false });
    }
  }

  assert.equal(game.state, 'victory');
  assert.equal(game.score, 300 + 600 + 900);
  assert.equal(game.bestScore, 1800);
  assert.equal(game.lives, 3, '每次过关回复 1 点装甲，且不超过上限');
  assert.ok(events.some(function (event) { return event.type === 'victory'; }));
  assert.ok(events.some(function (event) { return event.type === 'statechange' && event.state === 'victory'; }));
});

test('重开与最高分：最高分跨局保留，重开后局内数据归零', function () {
  const events = [];
  const game = makeGame(events, { bestScore: 250 });
  game.startNewGame();
  game.score = 1200;
  game.updateBestScore();
  game.lives = 1;
  game.levelIndex = 2;
  game.player.shield = 0;
  game.enemyQueue = ['basic'];
  game.enemies = [];

  game.startNewGame();
  assert.equal(game.state, 'playing');
  assert.equal(game.levelIndex, 0);
  assert.equal(game.score, 0);
  assert.equal(game.lives, 3);
  assert.equal(game.runStats.kills, 0);
  assert.equal(game.bestScore, 1200, '历史最高分应保留');
  assert.equal(game.getRemainingEnemies(), 10);
  assert.ok(game.base.alive);
});

test('长时间运行稳定性：多次重开与随机输入不会抛出异常', function () {
  const game = makeGame([], { random: seededRandom(7) });
  const directions = ['up', 'right', 'down', 'left', null];
  let restarts = 0;
  for (let run = 0; run < 3; run += 1) {
    game.startNewGame();
    for (let frame = 0; frame < 60 * 20; frame += 1) {
      const input = {
        dir: directions[Math.floor(game.random() * directions.length)],
        fire: game.random() < 0.35,
      };
      game.update(1 / 60, input);
      if (game.state === 'gameover') {
        restarts += 1;
        break;
      }
      if (game.state === 'victory') break;
    }
  }
  assert.ok(restarts >= 0);
  assert.ok(game.time > 0);
  assert.ok(Number.isFinite(game.score));
  assert.ok(game.lives >= 0 && game.lives <= 3);
  for (const enemy of game.enemies) {
    assert.ok(Number.isFinite(enemy.x) && Number.isFinite(enemy.y));
    assert.ok(enemy.x >= 0 && enemy.x <= WORLD && enemy.y >= 0 && enemy.y <= WORLD);
  }
});

/* --------------------------------- 难度 --------------------------------- */

test('难度配置：提供三档难度、默认标准档且挑战梯度清晰', function () {
  assert.equal(TG.DIFFICULTY_ORDER.join(','), 'easy,normal,hard');
  assert.equal(TG.DEFAULT_DIFFICULTY, 'normal');
  const easy = TG.DIFFICULTIES.easy;
  const normal = TG.DIFFICULTIES.normal;
  const hard = TG.DIFFICULTIES.hard;

  for (const id of TG.DIFFICULTY_ORDER) {
    const diff = TG.DIFFICULTIES[id];
    assert.equal(diff.id, id);
    assert.ok(diff.label && diff.name && diff.summary);
  }

  // 默认「老兵」档必须与基础数值完全一致，保证不改变原有标准玩法。
  assert.equal(normal.lives, TG.PLAYER.lives);
  assert.equal(normal.respawnShield, TG.PLAYER.respawnShield);
  assert.equal(normal.enemySpeed, 1);
  assert.equal(normal.enemyBulletSpeed, 1);
  assert.equal(normal.enemyReload, 1);
  assert.equal(normal.spawnInterval, 1);
  assert.equal(normal.maxActiveEnemies, TG.MAX_ACTIVE_ENEMIES);

  // 新兵更宽松，精英更严苛：每一维都形成明确梯度。
  assert.ok(easy.lives > normal.lives && normal.lives > hard.lives);
  assert.ok(easy.enemySpeed < normal.enemySpeed && normal.enemySpeed < hard.enemySpeed);
  assert.ok(easy.enemyBulletSpeed < normal.enemyBulletSpeed && normal.enemyBulletSpeed < hard.enemyBulletSpeed);
  assert.ok(easy.enemyReload > normal.enemyReload && normal.enemyReload > hard.enemyReload);
  assert.ok(easy.spawnInterval > normal.spawnInterval && normal.spawnInterval > hard.spawnInterval);
  assert.ok(easy.maxActiveEnemies < normal.maxActiveEnemies && normal.maxActiveEnemies < hard.maxActiveEnemies);
  assert.ok(easy.respawnShield > normal.respawnShield && normal.respawnShield > hard.respawnShield);
});

test('难度切换：菜单内自由选择并带入开局，游戏中锁定，返回菜单后保留选择', function () {
  const events = [];
  const game = makeGame(events);
  assert.equal(game.state, 'menu');
  assert.equal(game.difficultyId, 'normal');
  assert.equal(game.lives, 3);
  assert.equal(game.maxLives, 3);

  assert.equal(game.setDifficulty('ghost'), false, '未知难度应被拒绝');
  assert.equal(game.difficultyId, 'normal');

  assert.equal(game.setDifficulty('hard'), true);
  assert.equal(game.difficultyId, 'hard');
  assert.equal(game.difficulty, TG.DIFFICULTIES.hard);
  assert.equal(game.lives, 2, '菜单预览的初始装甲应随难度更新');
  assert.equal(game.maxLives, 2);
  const changeEvent = events.find(function (event) { return event.type === 'difficultyChange'; });
  assert.ok(changeEvent && changeEvent.id === 'hard');

  game.startNewGame();
  assert.equal(game.state, 'playing');
  assert.equal(game.difficultyId, 'hard');
  assert.equal(game.lives, 2, '开局装甲应采用精英档的 2 格');
  assert.equal(game.player.shield, TG.DIFFICULTIES.hard.respawnShield);

  assert.equal(game.setDifficulty('easy'), false, '作战中不允许切换难度');
  assert.equal(game.difficultyId, 'hard');
  assert.equal(game.lives, 2);

  game.goToMenu();
  assert.equal(game.state, 'menu');
  assert.equal(game.difficultyId, 'hard', '返回菜单应保留当前选择');
  assert.equal(game.lives, 2);

  assert.equal(game.setDifficulty('easy'), true);
  assert.equal(game.lives, 5);
  game.startNewGame();
  assert.equal(game.lives, 5);
  assert.equal(game.player.shield, TG.DIFFICULTIES.easy.respawnShield);

  const easyGame = makeGame([], { difficulty: 'easy' });
  assert.equal(easyGame.difficultyId, 'easy');
  assert.equal(easyGame.lives, 5);
  const fallbackGame = makeGame([], { difficulty: 'unknown' });
  assert.equal(fallbackGame.difficultyId, 'normal', '无效的初始难度应回退到默认档');
  assert.equal(fallbackGame.lives, 3);
});

test('难度生效：敌军属性、实际移动速度、同屏上限与刷新节奏随难度变化', function () {
  const spec = TG.ENEMY_TYPES.basic;

  function measure(id) {
    const game = freshGame([], { difficulty: id });
    game.enemyQueue = ['basic'];
    game.spawnTimer = 9999;
    const startX = 6 * TILE + TILE / 2;
    const enemy = game.spawnEnemy('basic', startX, TILE / 2);
    enemy.spawnTimer = 0;
    enemy.aiTimer = 999;
    enemy.fireTimer = 999;
    enemy.direction = 'right';

    advance(game, 0.6, { dir: null, fire: false });
    const moved = enemy.x - startX;

    enemy.fireTimer = 0;
    game.bullets = [];
    advance(game, 1 / 60, { dir: null, fire: false });
    const bullet = game.bullets.find(function (item) { return item.alive && item.owner === 'enemy'; });

    return {
      game: game,
      enemy: enemy,
      moved: moved,
      bullet: bullet,
      expectedBulletSpeed: Math.round(spec.bulletSpeed * TG.DIFFICULTIES[id].enemyBulletSpeed),
    };
  }

  const easy = measure('easy');
  const normal = measure('normal');
  const hard = measure('hard');

  // 标准档保持原有手感，简单更慢、困难更快。
  assert.equal(normal.enemy.speed, spec.speed);
  assert.equal(normal.enemy.bulletSpeed, spec.bulletSpeed);
  assert.equal(normal.enemy.reload, spec.reload);
  assert.ok(Math.abs(normal.moved - spec.speed * 0.6) < 1, '标准难度下敌军 0.6 秒位移应保持基础值');
  assert.ok(easy.moved < normal.moved && normal.moved < hard.moved, '同一时间内敌军位移应随难度递增');
  assert.ok(easy.enemy.speed < normal.enemy.speed && normal.enemy.speed < hard.enemy.speed);
  assert.ok(easy.enemy.bulletSpeed < normal.enemy.bulletSpeed && normal.enemy.bulletSpeed < hard.enemy.bulletSpeed);
  assert.ok(easy.enemy.reload > normal.enemy.reload && normal.enemy.reload > hard.enemy.reload, '开火间隔应随难度缩短');

  // 敌军实际射出的炮弹速度也应采用难度缩放后的值。
  for (const item of [easy, normal, hard]) {
    assert.ok(item.bullet, '敌军开火后应生成炮弹');
    assert.equal(item.bullet.speed, item.expectedBulletSpeed);
  }

  assert.equal([easy, normal, hard].map(function (item) {
    return item.game.getActiveEnemyLimit();
  }).join(','), '3,4,5', '同屏敌军上限应随难度递增');

  const intervals = [easy, normal, hard].map(function (item) {
    return item.game.getSpawnInterval();
  });
  assert.ok(intervals[0] > intervals[1] && intervals[1] > intervals[2], '敌军刷新间隔应随难度缩短');
  assert.ok(Math.abs(intervals[1] - TG.LEVELS[0].spawnInterval) < 1e-9, '标准档刷新间隔应与关卡配置一致');

  function spawnedOver(id, seconds) {
    const game = freshGame([], { difficulty: id });
    game.spawnTimer = 0;
    advance(game, seconds, { dir: null, fire: false });
    return game.spawnedCount;
  }

  const spawnedEasy = spawnedOver('easy', 7.5);
  const spawnedNormal = spawnedOver('normal', 7.5);
  const spawnedHard = spawnedOver('hard', 7.5);
  assert.ok(spawnedEasy < spawnedNormal && spawnedNormal < spawnedHard,
    '相同时间内刷出的敌军数量应随难度递增：' + [spawnedEasy, spawnedNormal, spawnedHard].join(' / '));
  assert.equal(spawnedEasy, 3, '新兵档同屏最多 3 辆');
  assert.equal(spawnedNormal, 4, '老兵档同屏最多 4 辆');
  assert.equal(spawnedHard, 5, '精英档同屏最多 5 辆');
});

test('难度生效：初始装甲、重生护盾与过关抢修上限按难度结算', function () {
  for (const id of TG.DIFFICULTY_ORDER) {
    const diff = TG.DIFFICULTIES[id];
    const game = freshGame([], { difficulty: id });
    assert.equal(game.lives, diff.lives, id + ' 初始装甲');
    assert.equal(game.maxLives, diff.lives, id + ' 装甲上限');
    assert.equal(game.player.shield, diff.respawnShield, id + ' 开局护盾');

    // 被击毁一次：只损失 1 格装甲，重生后按该难度给予护盾。
    game.enemyQueue = ['basic'];
    game.player.shield = 0;
    game.bullets = [bulletAt(game.player.x, 540, 'enemy', 'down', 300)];
    advance(game, 0.25, { dir: null, fire: false });
    assert.equal(game.player.alive, false);
    assert.equal(game.lives, diff.lives - 1, id + ' 被击毁后应只损失 1 格装甲');

    advance(game, 1.25, { dir: null, fire: false });
    assert.equal(game.player.alive, true, id + ' 应在重生延迟后重新部署');
    assert.ok(game.player.shield > diff.respawnShield - 0.4 && game.player.shield <= diff.respawnShield,
      id + ' 重生护盾应使用难度配置，实际 ' + game.player.shield);

    // 过关抢修：回复 1 格，且上限为该难度的装甲上限（新兵 5 / 老兵 3 / 精英 2）。
    game.lives = diff.lives - 1;
    game.enemyQueue = [];
    game.enemies = [];
    game.checkLevelState();
    assert.equal(game.lives, diff.lives, id + ' 过关抢修应回复到该难度上限');
    assert.equal(game.lastClearRepair, true);

    // 满装甲过关不再溢出上限。
    const full = freshGame([], { difficulty: id });
    full.enemyQueue = [];
    full.enemies = [];
    full.checkLevelState();
    assert.equal(full.lives, diff.lives, id + ' 满装甲过关不应超过难度上限');
    assert.equal(full.lastClearRepair, false);
  }
});
