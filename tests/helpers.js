'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const CORE_FILES = ['src/config.js', 'src/levels.js', 'src/game.js'];

/** 在隔离沙箱中加载不依赖 DOM 的核心脚本，返回 TankGame 命名空间。 */
function loadTankGame() {
  const sandbox = {
    console: console,
    Math: Math,
    Date: Date,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);
  for (const relativePath of CORE_FILES) {
    const filename = path.join(ROOT, relativePath);
    vm.runInContext(fs.readFileSync(filename, 'utf8'), context, { filename: filename });
  }
  return sandbox.TankGame;
}

/** 可复现的伪随机数生成器，便于稳定测试敌方 AI 与粒子。 */
function seededRandom(seed) {
  let state = (seed >>> 0) || 1;
  return function () {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** 固定步长推进若干帧。 */
function advance(game, seconds, input, frameTime) {
  const dt = frameTime || 1 / 60;
  const frames = Math.ceil(seconds / dt);
  const state = input || {};
  for (let i = 0; i < frames; i += 1) game.update(dt, state);
}

module.exports = { loadTankGame, seededRandom, advance, ROOT };
