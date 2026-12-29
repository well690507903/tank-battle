/*
 * 钢铁前线 · 游戏核心
 * 纯逻辑模块：不依赖 DOM，可直接在浏览器或 Node 测试沙箱中运行。
 * 状态机：menu → playing ⇄ paused → (level-clear → playing)* → victory / gameover
 */
(function (TG) {
  'use strict';

  const TILE = TG.TILE;
  const COLS = TG.COLS;
  const ROWS = TG.ROWS;
  const WORLD = TG.WORLD;
  const T = TG.TILES;
  const DIRS = TG.DIRECTIONS;
  const DIR_NAMES = TG.DIRECTION_NAMES;
  const BULLET_SIZE = TG.BULLET_SIZE;
  const ENEMY_SIZE = TG.ENEMY_SIZE;
  const PLAYER = TG.PLAYER;
  const ENEMY_TYPES = TG.ENEMY_TYPES;
  const TAU = Math.PI * 2;
  const EPS = 1e-6;

  function laneCenter(value) {
    return Math.round((value - TILE / 2) / TILE) * TILE + TILE / 2;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function isSolidForTank(tile) {
    return tile === T.BRICK || tile === T.STEEL || tile === T.WATER || tile === T.BASE;
  }

  class Game {
    constructor(options) {
      const opts = options || {};
      this.onEvent = typeof opts.onEvent === 'function' ? opts.onEvent : function () {};
      this.random = typeof opts.random === 'function' ? opts.random : Math.random;
      this.levels = opts.levels || TG.LEVELS;
      this.bestScore = Math.max(0, Number(opts.bestScore) || 0);
      this.difficultyId = TG.DIFFICULTIES[opts.difficulty] ? opts.difficulty : TG.DEFAULT_DIFFICULTY;
      this.difficulty = TG.DIFFICULTIES[this.difficultyId];

      this.state = 'menu';
      this.previousState = null;
      this.levelIndex = 0;
      this.score = 0;
      this.lives = this.difficulty.lives;
      this.maxLives = this.difficulty.lives;
      this.time = 0;
      this.shake = 0;

      this.nextTankId = 1;
      this.nextBulletId = 1;

      this.level = null;
      this.map = [];
      this.base = { col: TG.BASE_POSITION.col, row: TG.BASE_POSITION.row, alive: true };
      this.player = null;
      this.enemies = [];
      this.bullets = [];
      this.particles = [];
      this.floatTexts = [];
      this.enemyQueue = [];
      this.totalEnemies = 0;
      this.spawnedCount = 0;
      this.spawnTimer = 0;
      this.spawnCursor = 1;
      this.levelKills = 0;
      this.levelTime = 0;
      this.levelClearTimer = 0;
      this.lastClearBonus = 0;
      this.lastClearRepair = false;
      this.gameOverReason = null;
      this.runStats = this.createRunStats();

      this.loadLevel(0, true);
    }

    createRunStats() {
      return { kills: 0, shots: 0, hits: 0, tanksLost: 0 };
    }

    /* ----------------------------- 状态与流程 ----------------------------- */

    emit(type, payload) {
      this.onEvent(Object.assign({ type: type }, payload || {}));
    }

    setState(nextState) {
      if (this.state === nextState) return;
      const previous = this.state;
      this.previousState = previous;
      this.state = nextState;
      this.emit('statechange', { state: nextState, previous: previous });
    }

    setDifficulty(id) {
      const next = TG.DIFFICULTIES[id];
      if (!next || this.state !== 'menu') return false;
      if (this.difficultyId === id) return true;

      this.difficultyId = id;
      this.difficulty = next;
      this.maxLives = next.lives;
      this.lives = next.lives;
      this.loadLevel(0, true);
      this.emit('difficultyChange', { id: id, difficulty: next });
      return true;
    }

    loadLevel(index, silent) {
      const level = this.levels[index];
      if (!level) throw new Error('关卡不存在：' + index);
      const errors = TG.validateLevel(level);
      if (errors.length > 0) throw new Error('关卡配置无效：' + errors.join('；'));

      this.levelIndex = index;
      this.level = level;
      this.map = level.map.map(function (row) { return row.split(''); });
      this.base = {
        col: TG.BASE_POSITION.col,
        row: TG.BASE_POSITION.row,
        alive: true,
      };
      this.enemies = [];
      this.bullets = [];
      this.particles = [];
      this.floatTexts = [];
      this.enemyQueue = level.waves.slice();
      this.totalEnemies = level.waves.length;
      this.spawnedCount = 0;
      this.spawnTimer = 0.85;
      this.spawnCursor = 1;
      this.levelKills = 0;
      this.levelTime = 0;
      this.levelClearTimer = 0;
      this.lastClearRepair = false;
      this.shake = 0;
      this.player = this.createPlayer();
      this.cleanupDead();

      if (!silent) this.emit('levelStart', { level: level, index: index });
    }

    createPlayer() {
      const x = TG.PLAYER_SPAWN.col * TILE + TILE / 2;
      const y = TG.PLAYER_SPAWN.row * TILE + TILE / 2;
      return {
        id: this.nextTankId++,
        side: 'player',
        type: 'player',
        x: x,
        y: y,
        size: PLAYER.size,
        direction: 'up',
        speed: PLAYER.speed,
        bulletSpeed: PLAYER.bulletSpeed,
        hp: 1,
        maxHp: 1,
        alive: true,
        moving: false,
        tread: 0,
        shield: this.difficulty.respawnShield,
        fireCooldown: 0,
        respawnTimer: 0,
        flash: 0,
      };
    }

    startNewGame() {
      this.score = 0;
      this.lives = this.difficulty.lives;
      this.maxLives = this.difficulty.lives;
      this.runStats = this.createRunStats();
      this.gameOverReason = null;
      this.lastClearBonus = 0;
      this.levelClearTimer = 0;
      this.loadLevel(0);
      this.setState('playing');
      this.emit('runStart', {});
    }

    restart() {
      this.startNewGame();
    }

    goToMenu() {
      this.score = 0;
      this.lives = this.difficulty.lives;
      this.maxLives = this.difficulty.lives;
      this.runStats = this.createRunStats();
      this.gameOverReason = null;
      this.lastClearBonus = 0;
      this.loadLevel(0, true);
      this.setState('menu');
    }

    pause() {
      if (this.state === 'playing') this.setState('paused');
    }

    resume() {
      if (this.state === 'paused') this.setState('playing');
    }

    togglePause() {
      if (this.state === 'playing') this.pause();
      else if (this.state === 'paused') this.resume();
    }

    /* ------------------------------- 主更新 ------------------------------- */

    update(dt, input) {
      const step = clamp(Number(dt) || 0, 0, 0.05);
      this.time += step;

      if (this.state === 'playing') {
        this.updatePlayer(step, input || {});
        if (this.state === 'playing') this.updateEnemies(step);
        if (this.state === 'playing') this.updateBullets(step);
        this.updateParticles(step);
        this.updateWorldFx(step);
        this.cleanupDead();
        if (this.state === 'playing') {
          this.updateSpawning(step);
          this.checkLevelState();
        }
        return;
      }

      if (this.state === 'level-clear') {
        this.updateParticles(step);
        this.updateWorldFx(step);
        this.levelClearTimer -= step;
        if (this.levelClearTimer <= 0) {
          this.loadLevel(this.levelIndex + 1);
          this.setState('playing');
        }
        return;
      }

      if (this.state === 'gameover' || this.state === 'victory') {
        this.updateParticles(step);
        this.updateWorldFx(step);
      }
    }

    /* ------------------------------- 玩家 ------------------------------- */

    updatePlayer(dt, input) {
      const player = this.player;
      if (!player) return;

      if (!player.alive) {
        if (player.respawnTimer > 0) {
          player.respawnTimer -= dt;
          if (player.respawnTimer <= 0) this.tryRespawnPlayer();
        }
        return;
      }

      if (player.flash > 0) player.flash = Math.max(0, player.flash - dt);
      if (player.shield > 0) player.shield = Math.max(0, player.shield - dt);
      if (player.fireCooldown > 0) player.fireCooldown = Math.max(0, player.fireCooldown - dt);
      player.moving = false;

      if (input.dir && DIRS[input.dir]) {
        this.moveTank(player, input.dir, dt);
      }

      if (input.fire && player.fireCooldown <= 0) {
        let activePlayerBullets = 0;
        for (let i = 0; i < this.bullets.length; i += 1) {
          if (this.bullets[i].alive && this.bullets[i].owner === 'player') activePlayerBullets += 1;
        }
        if (activePlayerBullets < PLAYER.maxBullets) {
          this.fireBullet(player, 'player');
          player.fireCooldown = PLAYER.fireCooldown;
        }
      }
    }

    tryRespawnPlayer() {
      const player = this.player;
      const x = TG.PLAYER_SPAWN.col * TILE + TILE / 2;
      const y = TG.PLAYER_SPAWN.row * TILE + TILE / 2;

      if (!this.canTankOccupy(player, x, y)) {
        player.respawnTimer = 0.25;
        return;
      }

      player.x = x;
      player.y = y;
      player.direction = 'up';
      player.alive = true;
      player.moving = false;
      player.shield = this.difficulty.respawnShield;
      player.fireCooldown = 0;
      player.flash = 0;
      player.respawnTimer = 0;
      this.emit('playerRespawn', { x: x, y: y });
    }

    hitPlayer() {
      const player = this.player;
      if (!player || !player.alive) return;

      player.alive = false;
      player.shield = 0;
      player.moving = false;
      this.lives = Math.max(0, this.lives - 1);
      this.runStats.tanksLost += 1;

      this.spawnExplosion(player.x, player.y, TG.COLORS.player, 1.15);
      this.shake = Math.max(this.shake, 8.5);
      this.emit('playerHit', { lives: this.lives });

      if (this.lives <= 0) {
        player.respawnTimer = 0;
        this.endGame('lives');
      } else {
        player.respawnTimer = PLAYER.respawnDelay;
      }
    }

    /* ------------------------------- 敌军 ------------------------------- */

    getActiveEnemyLimit() {
      return this.level.maxActiveEnemies || this.difficulty.maxActiveEnemies;
    }

    getSpawnInterval() {
      return this.level.spawnInterval * this.difficulty.spawnInterval;
    }

    updateEnemies(dt) {
      for (let i = 0; i < this.enemies.length; i += 1) {
        const enemy = this.enemies[i];
        if (!enemy.alive) continue;

        if (enemy.flash > 0) enemy.flash = Math.max(0, enemy.flash - dt);

        if (enemy.spawnTimer > 0) {
          enemy.spawnTimer = Math.max(0, enemy.spawnTimer - dt);
          enemy.moving = false;
          continue;
        }

        enemy.aiTimer -= dt;
        enemy.fireTimer -= dt;
        enemy.moving = false;

        let moved;
        if (enemy.aiTimer <= 0) {
          const nextDirection = this.chooseEnemyDirection(enemy);
          enemy.aiTimer = 0.65 + this.random() * 1.35;
          moved = this.moveTank(enemy, nextDirection, dt);
          if (!moved) enemy.aiTimer = 0;
        } else {
          moved = this.moveTank(enemy, enemy.direction, dt);
          if (!moved) enemy.aiTimer = 0;
        }

        if (enemy.fireTimer <= 0) {
          this.fireBullet(enemy, 'enemy');
          enemy.fireTimer = enemy.reload * (0.75 + this.random() * 0.55);
        }
      }
    }

    chooseEnemyDirection(enemy) {
      const options = [];
      for (let i = 0; i < DIR_NAMES.length; i += 1) {
        const name = DIR_NAMES[i];
        if (this.canTankAdvance(enemy, name, 10)) options.push(name);
      }
      if (options.length === 0) return enemy.direction;

      const baseX = this.base.col * TILE + TILE / 2;
      const targetX = this.random() < 0.58
        ? baseX
        : (this.player && this.player.alive ? this.player.x : baseX);
      const dx = targetX - enemy.x;

      const weights = { up: 0.55, down: 3.2, left: 1.15, right: 1.15 };
      if (dx > TILE * 0.55) weights.right += 2.1;
      else if (dx < -TILE * 0.55) weights.left += 2.1;
      else weights.down += 1.7;

      if (this.player && this.player.alive && this.player.y < enemy.y - TILE * 2) {
        weights.up += 0.7;
      }

      // 不要把刚才的方向完全堵死，避免在两个格子之间抖动
      const opposite = { up: 'down', down: 'up', left: 'right', right: 'left' };
      options.forEach(function (name) {
        if (name === enemy.direction) weights[name] += 0.9;
        if (opposite[enemy.direction] === name) weights[name] *= 0.45;
      });

      let total = 0;
      for (let i = 0; i < options.length; i += 1) total += weights[options[i]];
      let roll = this.random() * total;
      for (let i = 0; i < options.length; i += 1) {
        roll -= weights[options[i]];
        if (roll <= 0) return options[i];
      }
      return options[options.length - 1];
    }

    updateSpawning(dt) {
      if (this.enemyQueue.length === 0) return;
      if (this.enemies.length >= this.getActiveEnemyLimit()) return;

      this.spawnTimer -= dt;
      if (this.spawnTimer > 0) return;

      for (let attempt = 0; attempt < TG.SPAWN_POINTS.length; attempt += 1) {
        const index = (this.spawnCursor + attempt) % TG.SPAWN_POINTS.length;
        const point = TG.SPAWN_POINTS[index];
        const x = point.col * TILE + TILE / 2;
        const y = point.row * TILE + TILE / 2;

        if (this.canEnemySpawnAt(x, y)) {
          const type = this.enemyQueue.shift();
          this.spawnEnemy(type, x, y);
          this.spawnCursor = (index + 1) % TG.SPAWN_POINTS.length;
          this.spawnTimer = this.getSpawnInterval();
          return;
        }
      }

      // 三个出生点都被堵住时稍后重试
      this.spawnTimer = 0.3;
    }

    canEnemySpawnAt(x, y) {
      const probe = { id: -1, side: 'enemy', size: ENEMY_SIZE };
      return this.canTankOccupy(probe, x, y);
    }

    spawnEnemy(type, x, y) {
      const spec = ENEMY_TYPES[type];
      if (!spec) throw new Error('未知敌军类型：' + type);
      const modifiers = this.difficulty;

      const enemy = {
        id: this.nextTankId++,
        side: 'enemy',
        type: type,
        label: spec.label,
        x: x,
        y: y,
        size: ENEMY_SIZE,
        direction: 'down',
        speed: Math.round(spec.speed * modifiers.enemySpeed),
        bulletSpeed: Math.round(spec.bulletSpeed * modifiers.enemyBulletSpeed),
        reload: spec.reload * modifiers.enemyReload,
        hp: spec.hp,
        maxHp: spec.hp,
        scoreValue: spec.score,
        alive: true,
        moving: false,
        tread: 0,
        spawnTimer: TG.SPAWN_LOCK_TIME,
        spawnTotal: TG.SPAWN_LOCK_TIME,
        fireTimer: 0.7 + this.random() * 0.9,
        aiTimer: 0,
        flash: 0,
      };

      this.enemies.push(enemy);
      this.spawnedCount += 1;
      this.emit('enemySpawn', { enemy: enemy });
      return enemy;
    }

    /* --------------------------- 移动与碰撞检测 --------------------------- */

    canTankOccupy(tank, x, y) {
      const half = tank.size / 2;
      const left = x - half;
      const right = x + half;
      const top = y - half;
      const bottom = y + half;

      if (left < -0.001 || top < -0.001 || right > WORLD + 0.001 || bottom > WORLD + 0.001) {
        return false;
      }

      const colStart = Math.max(0, Math.floor(left / TILE));
      const colEnd = Math.min(COLS - 1, Math.floor((right - EPS) / TILE));
      const rowStart = Math.max(0, Math.floor(top / TILE));
      const rowEnd = Math.min(ROWS - 1, Math.floor((bottom - EPS) / TILE));

      for (let row = rowStart; row <= rowEnd; row += 1) {
        for (let col = colStart; col <= colEnd; col += 1) {
          if (isSolidForTank(this.map[row][col])) return false;
        }
      }

      return !this.intersectsOtherTank(tank, x, y);
    }

    intersectsOtherTank(tank, x, y) {
      const half = tank.size / 2;

      function overlaps(other) {
        if (!other || !other.alive || other.id === tank.id) return false;
        const otherHalf = other.size / 2;
        return Math.abs(x - other.x) < half + otherHalf - 0.01 &&
          Math.abs(y - other.y) < half + otherHalf - 0.01;
      }

      if (tank.side === 'enemy') {
        if (overlaps(this.player)) return true;
        for (let i = 0; i < this.enemies.length; i += 1) {
          if (overlaps(this.enemies[i])) return true;
        }
        return false;
      }

      for (let i = 0; i < this.enemies.length; i += 1) {
        if (overlaps(this.enemies[i])) return true;
      }
      return false;
    }

    canTankAdvance(tank, directionName, distance) {
      const dir = DIRS[directionName];
      if (!dir) return false;

      let x = tank.x;
      let y = tank.y;
      if (dir.x !== 0) y = laneCenter(y);
      else x = laneCenter(x);

      if (!this.canTankOccupy(tank, x, y)) return false;
      return this.canTankOccupy(tank, x + dir.x * distance, y + dir.y * distance);
    }

    moveTank(tank, directionName, dt) {
      const dir = DIRS[directionName];
      if (!dir) return false;
      tank.moving = false;

      if (tank.direction !== directionName) {
        let snapX = tank.x;
        let snapY = tank.y;
        if (dir.x !== 0) snapY = laneCenter(snapY);
        else snapX = laneCenter(snapX);

        if (!this.canTankOccupy(tank, snapX, snapY)) return false;
        tank.direction = directionName;
        tank.x = snapX;
        tank.y = snapY;
      }

      const distance = tank.speed * dt;
      const nextX = tank.x + dir.x * distance;
      const nextY = tank.y + dir.y * distance;

      if (!this.canTankOccupy(tank, nextX, nextY)) return false;

      tank.x = nextX;
      tank.y = nextY;
      tank.moving = true;
      tank.tread += distance;
      return true;
    }

    /* ------------------------------- 射击 ------------------------------- */

    fireBullet(tank, owner) {
      const dir = DIRS[tank.direction];
      const offset = tank.size / 2 + 6;
      const x = tank.x + dir.x * offset;
      const y = tank.y + dir.y * offset;
      const speed = owner === 'player' ? PLAYER.bulletSpeed : tank.bulletSpeed;

      const bullet = {
        id: this.nextBulletId++,
        x: x,
        y: y,
        dir: tank.direction,
        vx: dir.x * speed,
        vy: dir.y * speed,
        speed: speed,
        owner: owner,
        tankId: tank.id,
        alive: true,
      };
      this.bullets.push(bullet);

      if (owner === 'player') {
        this.runStats.shots += 1;
        this.spawnMuzzle(x, y, dir, TG.COLORS.bulletPlayer);
      } else {
        this.spawnMuzzle(x, y, dir, TG.COLORS.enemyBullet);
      }

      this.emit('shoot', { owner: owner, x: x, y: y, direction: tank.direction, tankId: tank.id });
      return bullet;
    }

    updateBullets(dt) {
      if (this.bullets.length === 0) return;

      let maxSpeed = 0;
      for (let i = 0; i < this.bullets.length; i += 1) {
        if (this.bullets[i].alive) maxSpeed = Math.max(maxSpeed, this.bullets[i].speed);
      }
      if (maxSpeed === 0) return;

      const steps = Math.max(1, Math.ceil((maxSpeed * dt) / 6));
      const stepDt = dt / steps;

      for (let step = 0; step < steps; step += 1) {
        for (let i = 0; i < this.bullets.length; i += 1) {
          if (this.state !== 'playing') return;
          const bullet = this.bullets[i];
          if (bullet.alive) this.stepBullet(bullet, stepDt);
        }
        if (this.state !== 'playing') return;
        this.resolveBulletCollisions();
      }
    }

    stepBullet(bullet, dt) {
      bullet.x += bullet.vx * dt;
      bullet.y += bullet.vy * dt;

      // 飞出战场
      if (bullet.x < -4 || bullet.x > WORLD + 4 || bullet.y < -4 || bullet.y > WORLD + 4) {
        bullet.alive = false;
        const edgeX = clamp(bullet.x, 0, WORLD);
        const edgeY = clamp(bullet.y, 0, WORLD);
        this.spawnSparks(edgeX, edgeY, '#d9e7f2', 3, 75, 1.6);
        return;
      }

      // 地形
      const tileHit = this.findTileHit(bullet);
      if (tileHit) {
        const tile = this.map[tileHit.row][tileHit.col];

        if (tile === T.BRICK) {
          this.map[tileHit.row][tileHit.col] = T.EMPTY;
          bullet.alive = false;
          const dir = DIRS[bullet.dir];
          const cx = tileHit.col * TILE + TILE / 2;
          const cy = tileHit.row * TILE + TILE / 2;
          this.spawnBrickDebris(bullet.x, bullet.y, cx, cy, dir);
          this.shake = Math.max(this.shake, 2);
          this.emit('hitBrick', { col: tileHit.col, row: tileHit.row });
          return;
        }

        if (tile === T.STEEL) {
          bullet.alive = false;
          this.spawnSparks(bullet.x, bullet.y, '#e9f4fd', 5, 155, 2);
          this.spawnRing(bullet.x, bullet.y, 'rgba(208, 231, 249, 0.9)', 2, 46, 0.18, 1.6, 0.8);
          this.emit('hitSteel', { col: tileHit.col, row: tileHit.row });
          return;
        }

        if (tile === T.BASE) {
          bullet.alive = false;
          if (bullet.owner === 'enemy') {
            this.destroyBase();
          } else {
            // 己方炮弹不会误伤指挥核心，只会在护盾上激起一圈涟漪。
            const cx = tileHit.col * TILE + TILE / 2;
            const cy = tileHit.row * TILE + TILE / 2;
            this.spawnRing(cx, cy, 'rgba(255, 216, 130, 0.9)', 12, 46, 0.26, 1.8, 0.85);
            this.spawnSparks(bullet.x, bullet.y, '#ffe2a1', 4, 120, 1.8);
            this.emit('shieldBlock', { x: bullet.x, y: bullet.y });
          }
          return;
        }
      }

      // 坦克
      if (bullet.owner === 'player') {
        for (let i = 0; i < this.enemies.length; i += 1) {
          const enemy = this.enemies[i];
          if (!enemy.alive || enemy.spawnTimer > 0) continue;
          if (this.bulletHitsTank(bullet, enemy)) {
            this.hitEnemy(enemy, bullet);
            return;
          }
        }
      } else {
        const player = this.player;
        if (player && player.alive && this.bulletHitsTank(bullet, player)) {
          bullet.alive = false;
          if (player.shield > 0) {
            this.spawnRing(player.x, player.y, 'rgba(126, 255, 218, 0.95)', 20, 84, 0.28, 2.4, 1);
            this.spawnSparks(bullet.x, bullet.y, TG.COLORS.playerLight, 6, 150, 2.2);
            this.emit('shieldBlock', { x: bullet.x, y: bullet.y });
          } else {
            this.hitPlayer();
          }
          return;
        }
      }
    }

    findTileHit(bullet) {
      const half = BULLET_SIZE / 2;
      const left = bullet.x - half;
      const right = bullet.x + half;
      const top = bullet.y - half;
      const bottom = bullet.y + half;

      const colStart = Math.max(0, Math.floor(left / TILE));
      const colEnd = Math.min(COLS - 1, Math.floor((right - EPS) / TILE));
      const rowStart = Math.max(0, Math.floor(top / TILE));
      const rowEnd = Math.min(ROWS - 1, Math.floor((bottom - EPS) / TILE));
      const dir = DIRS[bullet.dir];

      let best = null;
      let bestScore = -Infinity;

      for (let row = rowStart; row <= rowEnd; row += 1) {
        for (let col = colStart; col <= colEnd; col += 1) {
          const tile = this.map[row][col];
          if (tile !== T.BRICK && tile !== T.STEEL && tile !== T.BASE) continue;
          const centerX = col * TILE + TILE / 2;
          const centerY = row * TILE + TILE / 2;
          // 优先命中前进方向上最靠前、离弹丸中心更近的格子
          const forward = -(row * dir.y + col * dir.x) * 1000;
          const near = -(Math.abs(centerX - bullet.x) + Math.abs(centerY - bullet.y));
          const score = forward + near;
          if (score > bestScore) {
            bestScore = score;
            best = { col: col, row: row };
          }
        }
      }

      return best;
    }

    bulletHitsTank(bullet, tank) {
      const bulletHalf = BULLET_SIZE / 2;
      const tankHalf = tank.size / 2;
      return Math.abs(bullet.x - tank.x) < bulletHalf + tankHalf &&
        Math.abs(bullet.y - tank.y) < bulletHalf + tankHalf;
    }

    resolveBulletCollisions() {
      for (let i = 0; i < this.bullets.length; i += 1) {
        const a = this.bullets[i];
        if (!a.alive || a.owner !== 'player') continue;
        for (let j = 0; j < this.bullets.length; j += 1) {
          const b = this.bullets[j];
          if (!b.alive || b.owner !== 'enemy') continue;
          if (Math.abs(a.x - b.x) < BULLET_SIZE * 0.9 && Math.abs(a.y - b.y) < BULLET_SIZE * 0.9) {
            a.alive = false;
            b.alive = false;
            const x = (a.x + b.x) / 2;
            const y = (a.y + b.y) / 2;
            this.spawnSparks(x, y, '#fff2c2', 8, 170, 2.2);
            this.spawnRing(x, y, 'rgba(255, 240, 194, 0.9)', 2, 34, 0.2, 1.8, 0.9);
            this.emit('bulletClash', { x: x, y: y });
            break;
          }
        }
      }
    }

    hitEnemy(enemy, bullet) {
      bullet.alive = false;
      enemy.hp -= 1;
      enemy.flash = 0.13;
      this.runStats.hits += 1;

      if (enemy.hp > 0) {
        const lightColor = TG.COLORS[enemy.type + 'Light'];
        this.spawnSparks(bullet.x, bullet.y, lightColor, 7, 150, 2.2);
        this.spawnRing(enemy.x, enemy.y, lightColor, 16, 42, 0.2, 2, 0.75);
        this.emit('hitArmor', { enemyId: enemy.id, hp: enemy.hp });
      } else {
        enemy.alive = false;
        enemy.moving = false;
        this.score += enemy.scoreValue;
        this.runStats.kills += 1;
        this.levelKills += 1;
        this.updateBestScore();

        this.spawnExplosion(enemy.x, enemy.y, TG.COLORS[enemy.type], 1);
        this.addFloatText(
          enemy.x,
          enemy.y - 18,
          '+' + enemy.scoreValue,
          TG.COLORS[enemy.type + 'Light']
        );
        this.emit('enemyDestroyed', {
          enemyType: enemy.type,
          score: enemy.scoreValue,
          x: enemy.x,
          y: enemy.y,
        });
      }
    }

    destroyBase() {
      if (!this.base.alive) return;
      const centerX = this.base.col * TILE + TILE / 2;
      const centerY = this.base.row * TILE + TILE / 2;

      this.base.alive = false;
      this.map[this.base.row][this.base.col] = T.EMPTY;
      this.spawnExplosion(centerX, centerY, '#ffc857', 1.55);
      this.shake = Math.max(this.shake, 13);
      this.emit('baseDestroyed', { x: centerX, y: centerY });
      this.endGame('base');
    }

    /* ------------------------------ 胜负判定 ------------------------------ */

    updateBestScore() {
      if (this.score > this.bestScore) {
        this.bestScore = this.score;
        this.emit('highscore', { score: this.bestScore });
        return true;
      }
      return false;
    }

    checkLevelState() {
      if (this.state !== 'playing') return;
      if (this.enemyQueue.length > 0) return;

      for (let i = 0; i < this.enemies.length; i += 1) {
        if (this.enemies[i].alive) return;
      }

      const bonus = 300 * (this.levelIndex + 1);
      this.lastClearBonus = bonus;
      this.score += bonus;
      this.updateBestScore();

      if (this.levelIndex >= this.levels.length - 1) {
        this.setState('victory');
        this.emit('victory', { score: this.score, bonus: bonus });
        return;
      }

      // 战区肃清后的战地抢修：回复 1 点装甲（不超过当前难度的装甲上限），帮助玩家撑过后续战区。
      const repaired = this.lives < this.maxLives;
      if (repaired) this.lives += 1;
      this.lastClearRepair = repaired;

      this.levelClearTimer = TG.LEVEL_CLEAR_DELAY;
      this.setState('level-clear');
      this.emit('levelClear', {
        bonus: bonus,
        nextLevel: this.levels[this.levelIndex + 1],
        index: this.levelIndex,
        repaired: repaired,
        lives: this.lives,
      });
    }

    endGame(reason) {
      if (this.state === 'gameover') return;
      this.gameOverReason = reason;
      this.levelClearTimer = 0;
      this.updateBestScore();
      this.setState('gameover');
      this.emit('gameOver', { reason: reason, score: this.score });
    }

    getRemainingByType() {
      const counts = { basic: 0, fast: 0, heavy: 0 };
      for (let i = 0; i < this.enemyQueue.length; i += 1) counts[this.enemyQueue[i]] += 1;
      for (let i = 0; i < this.enemies.length; i += 1) {
        const enemy = this.enemies[i];
        if (enemy.alive) counts[enemy.type] += 1;
      }
      return counts;
    }

    getRemainingEnemies() {
      let active = 0;
      for (let i = 0; i < this.enemies.length; i += 1) {
        if (this.enemies[i].alive) active += 1;
      }
      return this.enemyQueue.length + active;
    }

    cleanupDead() {
      this.bullets = this.bullets.filter(function (bullet) { return bullet.alive; });
      this.enemies = this.enemies.filter(function (enemy) { return enemy.alive; });
    }

    /* ------------------------------- 特效数据 ------------------------------- */

    addParticle(particle) {
      if (this.particles.length >= 460) this.particles.shift();
      this.particles.push(particle);
      return particle;
    }

    spawnRing(x, y, color, startSize, grow, life, width, alpha) {
      return this.addParticle({
        type: 'ring',
        x: x,
        y: y,
        vx: 0,
        vy: 0,
        size: startSize,
        grow: grow,
        life: life,
        maxLife: life,
        width: width,
        color: color,
        alpha: alpha === undefined ? 1 : alpha,
      });
    }

    spawnSparks(x, y, color, count, speed, size) {
      const total = count || 6;
      const maxSpeed = speed || 150;
      const sparkSize = size || 2;
      for (let i = 0; i < total; i += 1) {
        const angle = this.random() * TAU;
        const velocity = maxSpeed * (0.3 + this.random() * 0.8);
        const life = 0.2 + this.random() * 0.28;
        this.addParticle({
          type: 'spark',
          x: x,
          y: y,
          vx: Math.cos(angle) * velocity,
          vy: Math.sin(angle) * velocity,
          life: life,
          maxLife: life,
          size: sparkSize * (0.7 + this.random() * 0.6),
          color: color,
          drag: 0.9,
        });
      }
    }

    spawnMuzzle(x, y, dir, color) {
      const baseAngle = Math.atan2(dir.y, dir.x);
      this.addParticle({
        type: 'flare',
        x: x,
        y: y,
        vx: dir.x * 35,
        vy: dir.y * 35,
        size: 11,
        life: 0.09,
        maxLife: 0.09,
        color: color,
        alpha: 1,
        drag: 0.9,
      });
      for (let i = 0; i < 6; i += 1) {
        const angle = baseAngle + (this.random() - 0.5) * 1.25;
        const velocity = 70 + this.random() * 140;
        const life = 0.08 + this.random() * 0.11;
        this.addParticle({
          type: 'spark',
          x: x,
          y: y,
          vx: Math.cos(angle) * velocity,
          vy: Math.sin(angle) * velocity,
          life: life,
          maxLife: life,
          size: 2.2 + this.random() * 1.2,
          color: color,
          drag: 0.88,
        });
      }
    }

    spawnBrickDebris(impactX, impactY, tileX, tileY, dir) {
      const colors = ['#b56a4c', '#8c4f3a', '#d18a66', '#5b3428'];
      const baseAngle = Math.atan2(-dir.y, -dir.x);
      const count = 9;

      this.spawnRing(impactX, impactY, 'rgba(236, 172, 128, 0.8)', 3, 50, 0.22, 2, 0.8);

      for (let i = 0; i < count; i += 1) {
        const angle = baseAngle + (this.random() - 0.5) * 2.1;
        const velocity = 70 + this.random() * 190;
        const life = 0.36 + this.random() * 0.34;
        this.addParticle({
          type: 'debris',
          x: impactX + (tileX - impactX) * 0.35,
          y: impactY + (tileY - impactY) * 0.35,
          vx: Math.cos(angle) * velocity,
          vy: Math.sin(angle) * velocity - 40,
          life: life,
          maxLife: life,
          size: 3 + this.random() * 3.2,
          color: colors[Math.floor(this.random() * colors.length)],
          rot: this.random() * TAU,
          rotSpeed: (this.random() - 0.5) * 14,
          gravity: 250,
          drag: 0.985,
          alpha: 1,
        });
      }

      for (let i = 0; i < 4; i += 1) {
        const angle = this.random() * TAU;
        const velocity = 16 + this.random() * 36;
        const life = 0.4 + this.random() * 0.3;
        this.addParticle({
          type: 'smoke',
          x: tileX + (this.random() - 0.5) * 24,
          y: tileY + (this.random() - 0.5) * 24,
          vx: Math.cos(angle) * velocity,
          vy: Math.sin(angle) * velocity - 10,
          life: life,
          maxLife: life,
          size: 5 + this.random() * 4,
          grow: 18,
          color: '#6d5c52',
          drag: 0.94,
          alpha: 0.55,
        });
      }
    }

    spawnExplosion(x, y, color, scale) {
      const s = scale || 1;
      const fireColors = ['#fff3c4', '#ffc857', color || '#ff9d4d'];
      this.shake = Math.max(this.shake, 5 * s);

      this.spawnRing(x, y, '#fff1d2', 5 * s, 110 * s, 0.36, 3.4 * s, 1);
      this.spawnRing(x, y, color || '#ff9d4d', 2 * s, 74 * s, 0.5, 2.3 * s, 0.85);
      this.addParticle({
        type: 'flare',
        x: x,
        y: y,
        vx: 0,
        vy: 0,
        size: 33 * s,
        life: 0.18,
        maxLife: 0.18,
        color: '#ffb347',
        alpha: 1,
        drag: 1,
      });

      const sparkCount = Math.round(14 * s);
      for (let i = 0; i < sparkCount; i += 1) {
        const angle = this.random() * TAU;
        const velocity = (90 + this.random() * 190) * s;
        const life = 0.28 + this.random() * 0.42;
        this.addParticle({
          type: 'spark',
          x: x,
          y: y,
          vx: Math.cos(angle) * velocity,
          vy: Math.sin(angle) * velocity,
          life: life,
          maxLife: life,
          size: 2.2 + this.random() * 1.8,
          color: fireColors[Math.floor(this.random() * fireColors.length)],
          drag: 0.92,
          alpha: 1,
        });
      }

      const smokeCount = Math.round(6 * s);
      for (let i = 0; i < smokeCount; i += 1) {
        const angle = this.random() * TAU;
        const velocity = (14 + this.random() * 48) * s;
        const life = 0.55 + this.random() * 0.5;
        this.addParticle({
          type: 'smoke',
          x: x + (this.random() - 0.5) * 10,
          y: y + (this.random() - 0.5) * 10,
          vx: Math.cos(angle) * velocity,
          vy: Math.sin(angle) * velocity - 16,
          life: life,
          maxLife: life,
          size: (7 + this.random() * 5) * s,
          grow: 26 * s,
          color: '#2a3038',
          drag: 0.93,
          alpha: 0.62,
        });
      }

      const debrisCount = Math.round(6 * s);
      const debrisColors = [color || '#ff7a3d', '#1c262e', '#c5d1dc'];
      for (let i = 0; i < debrisCount; i += 1) {
        const angle = this.random() * TAU;
        const velocity = (70 + this.random() * 150) * s;
        const life = 0.4 + this.random() * 0.4;
        this.addParticle({
          type: 'debris',
          x: x,
          y: y,
          vx: Math.cos(angle) * velocity,
          vy: Math.sin(angle) * velocity,
          life: life,
          maxLife: life,
          size: (2.6 + this.random() * 2.6) * s,
          color: debrisColors[Math.floor(this.random() * debrisColors.length)],
          rot: this.random() * TAU,
          rotSpeed: (this.random() - 0.5) * 18,
          gravity: 190,
          drag: 0.98,
          alpha: 1,
        });
      }
    }

    addFloatText(x, y, text, color) {
      this.floatTexts.push({
        x: clamp(x, 36, WORLD - 36),
        y: Math.max(30, y),
        text: text,
        color: color || '#ffffff',
        life: 0.95,
        maxLife: 0.95,
        vy: -30,
      });
    }

    updateParticles(dt) {
      const list = this.particles;
      for (let i = list.length - 1; i >= 0; i -= 1) {
        const p = list[i];
        p.life -= dt;
        if (p.life <= 0) {
          list.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.gravity) p.vy += p.gravity * dt;
        if (p.drag && p.drag !== 1) {
          const drag = Math.pow(p.drag, dt * 60);
          p.vx *= drag;
          p.vy *= drag;
        }
        if (p.grow) p.size += p.grow * dt;
        if (p.rotSpeed) p.rot = (p.rot || 0) + p.rotSpeed * dt;
      }
    }

    updateWorldFx(dt) {
      if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 26);

      const texts = this.floatTexts;
      for (let i = texts.length - 1; i >= 0; i -= 1) {
        const item = texts[i];
        item.life -= dt;
        item.y += item.vy * dt;
        if (item.life <= 0) texts.splice(i, 1);
      }
    }
  }

  TG.Game = Game;
})((typeof window !== 'undefined' ? window : globalThis).TankGame =
  (typeof window !== 'undefined' ? window : globalThis).TankGame || {});
