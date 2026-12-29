/*
 * 关卡数据
 * 地图固定为 13 × 13：. 空地 / B 砖墙 / S 钢板 / W 水域 / T 丛林 / E 指挥核心
 * 指挥核心固定在底行中央，四周应保留砖墙护墙；玩家出生点为其左侧两格。
 */
(function (TG) {
  'use strict';

  const LEVELS = Object.freeze([
    {
      id: 1,
      code: 'SECTOR 01',
      name: '外围防线',
      subtitle: 'Outer Perimeter',
      description: '突破砖墙掩体，在开阔地带拦截敌军先头部队。',
      threat: 1,
      threatLabel: '低威胁',
      spawnInterval: 1.65,
      waves: [
        'basic', 'basic', 'fast', 'basic', 'heavy',
        'basic', 'fast', 'basic', 'heavy', 'fast',
      ],
      map: [
        '.............',
        '.BB.......BB.',
        '.BB...B...BB.',
        '......B......',
        '.BB...B...BB.',
        '.BB.......BB.',
        '....S...S....',
        '.BB.......BB.',
        '.BB...B...BB.',
        '.....BBB.....',
        '..BB.BBB.BB..',
        '..BB.BSB.BB..',
        'BBB..BEB..BBB',
      ],
    },
    {
      id: 2,
      code: 'SECTOR 02',
      name: '水岸迷阵',
      subtitle: 'Canal Labyrinth',
      description: '穿过水道与钢板构成的迷宫，分割敌军火力。',
      threat: 2,
      threatLabel: '中威胁',
      spawnInterval: 1.45,
      waves: [
        'basic', 'fast', 'basic', 'heavy', 'fast', 'basic', 'heavy',
        'basic', 'fast', 'fast', 'heavy', 'basic', 'fast', 'heavy',
      ],
      map: [
        '.............',
        '.BB..SSS..BB.',
        '.BB.......BB.',
        '....WW.WW....',
        '....WW.WW....',
        '.B.........B.',
        '..B..WWW..B..',
        '.B.........B.',
        '....BB.BB....',
        '.BB..BBB..BB.',
        '..B..BBB..B..',
        '..BB.BSB.BB..',
        'BBB..BEB..BBB',
      ],
    },
    {
      id: 3,
      code: 'SECTOR 03',
      name: '钢铁核心',
      subtitle: 'Iron Citadel',
      description: '重装集群压境，穿过最后屏障，死守核心。',
      threat: 3,
      threatLabel: '高威胁',
      spawnInterval: 1.25,
      waves: [
        'fast', 'heavy', 'basic', 'heavy', 'fast', 'heavy',
        'basic', 'fast', 'heavy', 'heavy', 'fast', 'basic',
        'heavy', 'fast', 'heavy', 'basic', 'fast', 'heavy',
      ],
      map: [
        '.............',
        '.S..BB.BB..S.',
        '.S.........S.',
        '.S.WWW.WWW.S.',
        '...WWW.WWW...',
        'SS...B.B...SS',
        '.....S.S.....',
        'BB.B.....B.BB',
        '.....WWWWW...',
        '..BB.BBB.BB..',
        '..B..BBB..B..',
        '..BB.BSB.BB..',
        '.....BEB.....',
      ],
    },
  ]);

  /**
   * 校验关卡数据，返回错误信息数组（空数组代表合法）。
   * 测试与加载关卡时都会调用，避免地图手误导致运行时异常。
   */
  function validateLevel(level) {
    const errors = [];
    const allowed = new Set(['.', 'B', 'S', 'W', 'T', 'E']);

    if (!level || typeof level !== 'object') {
      return ['关卡必须是一个对象'];
    }
    if (!Array.isArray(level.map) || level.map.length !== TG.ROWS) {
      errors.push('地图必须恰好有 ' + TG.ROWS + ' 行');
      return errors;
    }

    let baseCount = 0;
    level.map.forEach(function (row, rowIndex) {
      if (typeof row !== 'string' || row.length !== TG.COLS) {
        errors.push('第 ' + (rowIndex + 1) + ' 行必须恰好有 ' + TG.COLS + ' 列');
        return;
      }
      for (let col = 0; col < row.length; col += 1) {
        const ch = row[col];
        if (!allowed.has(ch)) errors.push('未知地形字符 ' + ch + ' @ ' + col + ',' + rowIndex);
        if (ch === 'E') baseCount += 1;
      }
    });

    if (baseCount !== 1) errors.push('每张地图必须有且仅有一个指挥核心 E');
    if (level.map[TG.BASE_POSITION.row] &&
        level.map[TG.BASE_POSITION.row][TG.BASE_POSITION.col] !== 'E') {
      errors.push('指挥核心必须位于底部中央');
    }
    TG.SPAWN_POINTS.forEach(function (point) {
      if (level.map[point.row][point.col] !== '.') {
        errors.push('敌军出生点 ' + point.col + ',' + point.row + ' 必须是空地');
      }
    });
    if (level.map[TG.PLAYER_SPAWN.row][TG.PLAYER_SPAWN.col] !== '.') {
      errors.push('玩家出生点必须是空地');
    }
    if (!Array.isArray(level.waves) || level.waves.length === 0) {
      errors.push('关卡必须包含至少一辆敌军坦克');
    } else {
      level.waves.forEach(function (type) {
        if (!TG.ENEMY_TYPES[type]) errors.push('未知敌军类型 ' + type);
      });
    }

    return errors;
  }

  TG.LEVELS = LEVELS;
  TG.validateLevel = validateLevel;
})((typeof window !== 'undefined' ? window : globalThis).TankGame =
  (typeof window !== 'undefined' ? window : globalThis).TankGame || {});
