/*
 * 钢铁前线 · 全局配置
 * 所有尺寸均使用逻辑像素，渲染层负责按设备像素比缩放。
 */
(function (TG) {
  'use strict';

  const TILE = 48;
  const COLS = 13;
  const ROWS = 13;
  const WORLD = TILE * COLS;

  const TILES = Object.freeze({
    EMPTY: '.',
    BRICK: 'B',
    STEEL: 'S',
    WATER: 'W',
    TREE: 'T',
    BASE: 'E',
  });

  const DIRECTIONS = Object.freeze({
    up: Object.freeze({ x: 0, y: -1, angle: 0 }),
    right: Object.freeze({ x: 1, y: 0, angle: Math.PI / 2 }),
    down: Object.freeze({ x: 0, y: 1, angle: Math.PI }),
    left: Object.freeze({ x: -1, y: 0, angle: -Math.PI / 2 }),
  });

  const DIRECTION_NAMES = Object.freeze(['up', 'right', 'down', 'left']);

  const COLORS = Object.freeze({
    player: '#43e6b3',
    playerDark: '#0e5a4c',
    playerLight: '#d7fff2',
    bulletPlayer: '#8fffe6',
    enemyBullet: '#ffbd66',
    basic: '#ff6b5a',
    basicDark: '#7c2a24',
    basicLight: '#ffd5ce',
    fast: '#ffb23f',
    fastDark: '#7d4a13',
    fastLight: '#ffe7b5',
    heavy: '#e86ad8',
    heavyDark: '#69245f',
    heavyLight: '#ffd3f8',
  });

  const PLAYER = Object.freeze({
    size: 36,
    speed: 150,
    bulletSpeed: 480,
    fireCooldown: 0.24,
    maxBullets: 2,
    respawnShield: 2.6,
    respawnDelay: 1.1,
    lives: 3,
  });

  const ENEMY_TYPES = Object.freeze({
    basic: Object.freeze({
      key: 'basic',
      label: '轻型',
      hp: 1,
      speed: 66,
      bulletSpeed: 285,
      reload: 1.9,
      score: 100,
      color: '#ff6b5a',
    }),
    fast: Object.freeze({
      key: 'fast',
      label: '突击',
      hp: 1,
      speed: 104,
      bulletSpeed: 315,
      reload: 1.6,
      score: 200,
      color: '#ffb23f',
    }),
    heavy: Object.freeze({
      key: 'heavy',
      label: '重装',
      hp: 3,
      speed: 54,
      bulletSpeed: 270,
      reload: 1.8,
      score: 400,
      color: '#e86ad8',
    }),
  });

  const ENEMY_SIZE = 36;
  const BULLET_SIZE = 8;
  const SPAWN_POINTS = Object.freeze([
    Object.freeze({ col: 0, row: 0 }),
    Object.freeze({ col: 6, row: 0 }),
    Object.freeze({ col: 12, row: 0 }),
  ]);
  const PLAYER_SPAWN = Object.freeze({ col: 4, row: 12 });
  const BASE_POSITION = Object.freeze({ col: 6, row: 12 });

  const MAX_ACTIVE_ENEMIES = 4;
  const LEVEL_CLEAR_DELAY = 2.3;
  const SPAWN_LOCK_TIME = 0.85;
  const HIGH_SCORE_KEY = 'steel-frontline.high-score.v1';
  const MUTED_KEY = 'steel-frontline.muted.v1';

  TG.TILE = TILE;
  TG.COLS = COLS;
  TG.ROWS = ROWS;
  TG.WORLD = WORLD;
  TG.TILES = TILES;
  TG.DIRECTIONS = DIRECTIONS;
  TG.DIRECTION_NAMES = DIRECTION_NAMES;
  TG.COLORS = COLORS;
  TG.PLAYER = PLAYER;
  TG.ENEMY_TYPES = ENEMY_TYPES;
  TG.ENEMY_SIZE = ENEMY_SIZE;
  TG.BULLET_SIZE = BULLET_SIZE;
  TG.SPAWN_POINTS = SPAWN_POINTS;
  TG.PLAYER_SPAWN = PLAYER_SPAWN;
  TG.BASE_POSITION = BASE_POSITION;
  TG.MAX_ACTIVE_ENEMIES = MAX_ACTIVE_ENEMIES;
  TG.LEVEL_CLEAR_DELAY = LEVEL_CLEAR_DELAY;
  TG.SPAWN_LOCK_TIME = SPAWN_LOCK_TIME;
  TG.HIGH_SCORE_KEY = HIGH_SCORE_KEY;
  TG.MUTED_KEY = MUTED_KEY;
})((typeof window !== 'undefined' ? window : globalThis).TankGame =
  (typeof window !== 'undefined' ? window : globalThis).TankGame || {});
