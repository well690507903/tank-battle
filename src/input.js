/*
 * 钢铁前线 · 输入管理
 * 统一键盘与触控输入，向游戏提供 { dir, fire }；动作键通过 onAction 回调通知主程序。
 */
(function (TG) {
  'use strict';

  const DIRECTION_KEYS = {
    ArrowUp: 'up',
    KeyW: 'up',
    ArrowRight: 'right',
    KeyD: 'right',
    ArrowDown: 'down',
    KeyS: 'down',
    ArrowLeft: 'left',
    KeyA: 'left',
  };

  const FIRE_KEYS = new Set(['Space', 'KeyJ']);

  const ACTION_KEYS = {
    Enter: 'confirm',
    NumpadEnter: 'confirm',
    KeyP: 'pause',
    Escape: 'pause',
    KeyR: 'restart',
    KeyM: 'mute',
  };

  class InputManager {
    constructor(options) {
      const opts = options || {};
      this.onAction = typeof opts.onAction === 'function' ? opts.onAction : function () {};
      this.root = opts.root || document;

      this.keys = new Set();
      this.fireKeys = new Set();
      this.directionOrder = [];
      this.touchPointers = new Map();
      this.touchFireCount = 0;

      this.handleKeyDown = this.handleKeyDown.bind(this);
      this.handleKeyUp = this.handleKeyUp.bind(this);
      this.clear = this.clear.bind(this);

      window.addEventListener('keydown', this.handleKeyDown, { passive: false });
      window.addEventListener('keyup', this.handleKeyUp, { passive: false });
      window.addEventListener('blur', this.clear);
      document.addEventListener('visibilitychange', this.clear);

      this.bindTouchControls();
    }

    bindTouchControls() {
      const buttons = this.root.querySelectorAll('[data-touch]');
      buttons.forEach((button) => {
        const value = button.dataset.touch;

        button.addEventListener('pointerdown', (event) => {
          event.preventDefault();
          if (button.setPointerCapture) {
            try { button.setPointerCapture(event.pointerId); } catch (error) { /* 忽略不支持的指针 */ }
          }
          this.addTouchPointer(event.pointerId, value);
          button.classList.add('is-pressed');
        });

        const release = (event) => {
          if (this.releaseTouchPointer(event.pointerId)) {
            button.classList.remove('is-pressed');
          }
        };
        button.addEventListener('pointerup', release);
        button.addEventListener('pointercancel', release);
        button.addEventListener('lostpointercapture', release);
      });
    }

    addTouchPointer(pointerId, value) {
      if (this.touchPointers.has(pointerId)) this.releaseTouchPointer(pointerId);
      if (value === 'fire') {
        this.touchPointers.set(pointerId, { kind: 'fire' });
        this.touchFireCount += 1;
      } else if (['up', 'right', 'down', 'left'].includes(value)) {
        this.touchPointers.set(pointerId, { kind: 'dir', value: value });
        this.promoteDirection(value);
      }
    }

    releaseTouchPointer(pointerId) {
      const entry = this.touchPointers.get(pointerId);
      if (!entry) return false;
      this.touchPointers.delete(pointerId);
      if (entry.kind === 'fire') {
        this.touchFireCount = Math.max(0, this.touchFireCount - 1);
      } else if (!this.isDirectionHeld(entry.value)) {
        const index = this.directionOrder.indexOf(entry.value);
        if (index >= 0) this.directionOrder.splice(index, 1);
      }
      return true;
    }

    promoteDirection(direction) {
      const index = this.directionOrder.indexOf(direction);
      if (index >= 0) this.directionOrder.splice(index, 1);
      this.directionOrder.unshift(direction);
    }

    isDirectionHeld(direction) {
      for (const code of this.keys) {
        if (DIRECTION_KEYS[code] === direction) return true;
      }
      for (const entry of this.touchPointers.values()) {
        if (entry.kind === 'dir' && entry.value === direction) return true;
      }
      return false;
    }

    handleKeyDown(event) {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;

      const code = event.code;
      const target = event.target;
      const isInteractive = target && typeof target.closest === 'function' &&
        target.closest('button, a, input, textarea, select, [role="button"]');

      // 表单控件内的方向键与 Enter/Space 交给浏览器处理（例如难度单选组的箭头切换），不拦截。
      if (target && typeof target.closest === 'function' && target.closest('input, select, textarea')) {
        if (code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight' ||
            code === 'Enter' || code === 'NumpadEnter' || code === 'Space') {
          return;
        }
      }

      // 焦点位于按钮 / 链接上时，让 Enter 与 Space 走浏览器原生点击，避免重复触发。
      if (isInteractive && (code === 'Enter' || code === 'NumpadEnter' || code === 'Space')) return;

      const direction = DIRECTION_KEYS[code];
      const action = ACTION_KEYS[code];
      const isFire = FIRE_KEYS.has(code);
      if (!direction && !action && !isFire) return;

      event.preventDefault();

      if (action) {
        if (!event.repeat) this.onAction(action, event);
        return;
      }

      if (direction) {
        if (event.repeat || this.keys.has(code)) return;
        this.keys.add(code);
        this.promoteDirection(direction);
      }

      if (isFire) {
        if (event.repeat) return;
        this.fireKeys.add(code);
      }
    }

    handleKeyUp(event) {
      const code = event.code;
      const direction = DIRECTION_KEYS[code];

      if (direction) {
        this.keys.delete(code);
        if (!this.isDirectionHeld(direction)) {
          const index = this.directionOrder.indexOf(direction);
          if (index >= 0) this.directionOrder.splice(index, 1);
        }
      }

      if (FIRE_KEYS.has(code)) this.fireKeys.delete(code);
    }

    clear() {
      this.keys.clear();
      this.fireKeys.clear();
      this.directionOrder.length = 0;
      this.touchPointers.clear();
      this.touchFireCount = 0;
      const pressed = this.root.querySelectorAll('[data-touch].is-pressed');
      pressed.forEach(function (button) { button.classList.remove('is-pressed'); });
    }

    getState() {
      return {
        dir: this.directionOrder.length > 0 ? this.directionOrder[0] : null,
        fire: this.fireKeys.size > 0 || this.touchFireCount > 0,
      };
    }
  }

  TG.InputManager = InputManager;
})((typeof window !== 'undefined' ? window : globalThis).TankGame =
  (typeof window !== 'undefined' ? window : globalThis).TankGame || {});
