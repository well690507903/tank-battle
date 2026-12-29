/*
 * 钢铁前线 · Canvas 渲染器
 * 负责战场的所有视觉层：地形、基地、坦克、炮弹、爆炸粒子与丛林遮罩。
 */
(function (TG) {
  'use strict';

  const TILE = TG.TILE;
  const COLS = TG.COLS;
  const ROWS = TG.ROWS;
  const WORLD = TG.WORLD;
  const T = TG.TILES;
  const C = TG.COLORS;
  const TAU = Math.PI * 2;

  const BRICK_PALETTE = ['#9b563e', '#884a35', '#a56047', '#7c4231'];
  const TREE_COLORS = ['#153f2f', '#1e5942', '#287355', '#3a8c6a'];

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function traceRoundRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function hexToRgba(hex, alpha) {
    const value = parseInt(hex.slice(1), 16);
    const r = (value >> 16) & 255;
    const g = (value >> 8) & 255;
    const b = value & 255;
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
  }

  function paletteFor(tank) {
    if (tank.side === 'player') {
      return { base: C.player, dark: C.playerDark, light: C.playerLight };
    }
    return {
      base: C[tank.type],
      dark: C[tank.type + 'Dark'],
      light: C[tank.type + 'Light'],
    };
  }

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.dpr = 1;
      this.resize = this.resize.bind(this);
      this.resize();
      window.addEventListener('resize', this.resize);
    }

    resize() {
      const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
      this.dpr = dpr;
      const width = Math.round(WORLD * dpr);
      if (this.canvas.width !== width) {
        this.canvas.width = width;
        this.canvas.height = width;
      }
    }

    render(game, time) {
      const ctx = this.ctx;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.clearRect(0, 0, WORLD, WORLD);

      ctx.save();
      if (game.shake > 0.05) {
        const amount = Math.min(game.shake, 10);
        ctx.translate((Math.random() * 2 - 1) * amount, (Math.random() * 2 - 1) * amount);
      }

      this.drawGround(ctx);
      this.drawTiles(ctx, game.map, time);
      this.drawSpawnMarkers(ctx, time);
      this.drawBase(ctx, game.base, time);
      this.drawTanks(ctx, game, time);
      this.drawBullets(ctx, game.bullets);
      this.drawTreeCanopy(ctx, game.map, time);
      this.drawPlayerBeacon(ctx, game.player, game.map, time);
      this.drawParticles(ctx, game.particles);
      this.drawFloatingTexts(ctx, game.floatTexts);
      this.drawVignette(ctx);

      ctx.restore();
    }

    /* ----------------------------- 地面与地形 ----------------------------- */

    drawGround(ctx) {
      const bg = ctx.createLinearGradient(0, 0, 0, WORLD);
      bg.addColorStop(0, '#111e29');
      bg.addColorStop(0.55, '#0b141c');
      bg.addColorStop(1, '#080e14');
      ctx.fillStyle = bg;
      ctx.fillRect(-12, -12, WORLD + 24, WORLD + 24);

      const glow = ctx.createRadialGradient(WORLD * 0.5, 20, 10, WORLD * 0.5, 20, WORLD * 0.72);
      glow.addColorStop(0, 'rgba(79, 147, 181, 0.12)');
      glow.addColorStop(0.6, 'rgba(79, 147, 181, 0.03)');
      glow.addColorStop(1, 'rgba(79, 147, 181, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, WORLD, WORLD);

      // 细微的棋盘底纹，让空地也有层次
      for (let row = 0; row < ROWS; row += 1) {
        for (let col = 0; col < COLS; col += 1) {
          if ((row + col) % 2 === 0) {
            ctx.fillStyle = 'rgba(190, 222, 240, 0.018)';
            ctx.fillRect(col * TILE, row * TILE, TILE, TILE);
          }
        }
      }

      // 战术网格
      ctx.strokeStyle = 'rgba(143, 180, 205, 0.055)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i <= COLS; i += 1) {
        const p = i * TILE + 0.5;
        ctx.moveTo(p, 0);
        ctx.lineTo(p, WORLD);
        ctx.moveTo(0, p);
        ctx.lineTo(WORLD, p);
      }
      ctx.stroke();

      // 网格交点的小十字
      ctx.strokeStyle = 'rgba(143, 180, 205, 0.14)';
      ctx.beginPath();
      for (let row = 1; row < ROWS; row += 1) {
        for (let col = 1; col < COLS; col += 1) {
          const x = col * TILE;
          const y = row * TILE;
          ctx.moveTo(x - 2.5, y);
          ctx.lineTo(x + 2.5, y);
          ctx.moveTo(x, y - 2.5);
          ctx.lineTo(x, y + 2.5);
        }
      }
      ctx.stroke();
    }

    drawTiles(ctx, map, time) {
      for (let row = 0; row < ROWS; row += 1) {
        for (let col = 0; col < COLS; col += 1) {
          const tile = map[row][col];
          const x = col * TILE;
          const y = row * TILE;
          if (tile === T.BRICK) this.drawBrickTile(ctx, x, y, row * COLS + col);
          else if (tile === T.STEEL) this.drawSteelTile(ctx, x, y);
          else if (tile === T.WATER) this.drawWaterTile(ctx, x, y, time, row * COLS + col);
        }
      }
    }

    drawBrickTile(ctx, x, y, seed) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, TILE, TILE);
      ctx.clip();

      ctx.fillStyle = '#2a1814';
      ctx.fillRect(x, y, TILE, TILE);

      const rowHeight = 12;
      const brickWidth = 24;
      for (let row = 0; row < 4; row += 1) {
        const offset = row % 2 === 0 ? 0 : -brickWidth / 2;
        for (let k = -1; k < 3; k += 1) {
          const bx = x + k * brickWidth + offset + 1.2;
          const by = y + row * rowHeight + 1.2;
          const bw = brickWidth - 2.4;
          const bh = rowHeight - 2.4;
          const color = BRICK_PALETTE[Math.abs(seed + row * 3 + k) % BRICK_PALETTE.length];

          traceRoundRect(ctx, bx, by, bw, bh, 1.7);
          ctx.fillStyle = color;
          ctx.fill();

          ctx.fillStyle = 'rgba(255, 199, 164, 0.17)';
          ctx.fillRect(bx + 1.5, by + 1.1, bw - 3, 1.2);

          ctx.fillStyle = 'rgba(18, 9, 7, 0.24)';
          ctx.fillRect(bx + 3 + ((seed + row * 5) % 7), by + bh - 3.2, 6, 1.3);
        }
      }

      // 边缘压暗，增强体积感
      const shade = ctx.createLinearGradient(x, y, x, y + TILE);
      shade.addColorStop(0, 'rgba(255, 255, 255, 0.05)');
      shade.addColorStop(0.3, 'rgba(0, 0, 0, 0)');
      shade.addColorStop(1, 'rgba(0, 0, 0, 0.2)');
      ctx.fillStyle = shade;
      ctx.fillRect(x, y, TILE, TILE);
      ctx.restore();
    }

    drawSteelTile(ctx, x, y) {
      const plate = ctx.createLinearGradient(x, y, x + TILE, y + TILE);
      plate.addColorStop(0, '#dbe6ef');
      plate.addColorStop(0.42, '#9db0c1');
      plate.addColorStop(0.72, '#72879a');
      plate.addColorStop(1, '#4d6072');

      traceRoundRect(ctx, x + 2.5, y + 2.5, TILE - 5, TILE - 5, 5.5);
      ctx.fillStyle = plate;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(7, 14, 21, 0.72)';
      ctx.stroke();

      // 内嵌面板
      traceRoundRect(ctx, x + 9, y + 9, TILE - 18, TILE - 18, 3);
      ctx.fillStyle = 'rgba(14, 27, 39, 0.34)';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.stroke();

      // 内板高光与斜向反光
      ctx.save();
      traceRoundRect(ctx, x + 9, y + 9, TILE - 18, TILE - 18, 3);
      ctx.clip();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.beginPath();
      ctx.moveTo(x + 6, y + 8);
      ctx.lineTo(x + 21, y + 8);
      ctx.lineTo(x + 10, y + 30);
      ctx.lineTo(x + 6, y + 30);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // 铆钉与中心锁扣
      ctx.fillStyle = 'rgba(9, 17, 25, 0.75)';
      const rivets = [
        [x + 12, y + 12], [x + TILE - 12, y + 12],
        [x + 12, y + TILE - 12], [x + TILE - 12, y + TILE - 12],
      ];
      rivets.forEach(function (point) {
        ctx.beginPath();
        ctx.arc(point[0], point[1], 1.8, 0, TAU);
        ctx.fill();
      });
      ctx.fillStyle = 'rgba(230, 242, 250, 0.42)';
      ctx.beginPath();
      ctx.arc(x + TILE / 2 - 1, y + TILE / 2 - 1, 2.3, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(8, 16, 24, 0.55)';
      ctx.beginPath();
      ctx.arc(x + TILE / 2 + 1, y + TILE / 2 + 1, 2.3, 0, TAU);
      ctx.fill();
    }

    drawWaterTile(ctx, x, y, time, seed) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, TILE, TILE);
      ctx.clip();

      const water = ctx.createLinearGradient(x, y, x, y + TILE);
      water.addColorStop(0, '#0b3247');
      water.addColorStop(1, '#0e4257');
      ctx.fillStyle = water;
      ctx.fillRect(x, y, TILE, TILE);

      ctx.lineCap = 'round';
      for (let line = 0; line < 4; line += 1) {
        const baseY = y + 9 + line * 10.5;
        const phase = time * 1.9 + line * 1.25 + seed * 0.37;
        ctx.beginPath();
        for (let px = -4; px <= TILE + 4; px += 4) {
          const wave = Math.sin(px * 0.16 + phase) * 2.2;
          if (px === -4) ctx.moveTo(x + px, baseY + wave);
          else ctx.lineTo(x + px, baseY + wave);
        }
        ctx.strokeStyle = line % 2 === 0 ? 'rgba(103, 208, 228, 0.5)' : 'rgba(54, 151, 179, 0.52)';
        ctx.lineWidth = line % 2 === 0 ? 2 : 1.4;
        ctx.stroke();
      }

      // 波光短划
      const blink = 0.35 + 0.3 * Math.sin(time * 2.6 + seed);
      ctx.strokeStyle = 'rgba(189, 243, 250, ' + blink.toFixed(3) + ')';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      const fx = x + 10 + ((seed * 7) % 18);
      const fy = y + 18 + ((seed * 11) % 12);
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + 7, fy);
      ctx.stroke();

      ctx.restore();

      // 水岸内阴影
      ctx.strokeStyle = 'rgba(3, 14, 22, 0.5)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, TILE - 2, TILE - 2);
    }

    drawTreeCanopy(ctx, map, time) {
      for (let row = 0; row < ROWS; row += 1) {
        for (let col = 0; col < COLS; col += 1) {
          if (map[row][col] !== T.TREE) continue;
          const cx = col * TILE + TILE / 2;
          const cy = row * TILE + TILE / 2;
          const seed = row * 31 + col * 17;
          const sway = Math.sin(time * 0.85 + seed * 0.21) * 1.1;
          const scale = 1 + ((seed % 5) - 2) * 0.018;

          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(scale, scale);

          ctx.fillStyle = TREE_COLORS[0];
          ctx.beginPath();
          ctx.arc(0 + sway * 0.4, 2, 22, 0, TAU);
          ctx.fill();

          const blobs = [
            [-9, -5, 13.5, 1],
            [9, -4, 13, 1],
            [0, 8, 14, 1],
            [-12, 8, 9, 2],
            [12, 9, 9.5, 1],
            [-2, -9, 11, 2],
          ];
          for (let i = 0; i < blobs.length; i += 1) {
            const blob = blobs[i];
            ctx.fillStyle = TREE_COLORS[blob[3]];
            ctx.beginPath();
            ctx.arc(blob[0] + sway * (i % 2 === 0 ? 1 : -0.6), blob[1], blob[2], 0, TAU);
            ctx.fill();
          }

          ctx.fillStyle = TREE_COLORS[3];
          ctx.beginPath();
          ctx.arc(-5 + sway, -6, 5.8, 0, TAU);
          ctx.arc(7 + sway * 0.7, -1, 4.6, 0, TAU);
          ctx.fill();

          ctx.fillStyle = 'rgba(126, 211, 165, 0.3)';
          ctx.beginPath();
          ctx.arc(-7 + sway, -8, 2.4, 0, TAU);
          ctx.arc(5 + sway, -3, 1.8, 0, TAU);
          ctx.fill();

          ctx.restore();
        }
      }
    }

    /* ----------------------------- 基地与出生点 ----------------------------- */

    drawSpawnMarkers(ctx, time) {
      TG.SPAWN_POINTS.forEach(function (point, index) {
        const cx = point.col * TILE + TILE / 2;
        const cy = point.row * TILE + TILE / 2;
        const pulse = 0.5 + 0.5 * Math.sin(time * 2.2 + index * 1.4);

        ctx.save();
        ctx.translate(cx, cy);
        ctx.strokeStyle = 'rgba(255, 118, 96, ' + (0.16 + pulse * 0.16).toFixed(3) + ')';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.lineDashOffset = -time * 8;
        traceRoundRect(ctx, -14, -14, 28, 28, 4);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = 'rgba(255, 137, 112, ' + (0.2 + pulse * 0.2).toFixed(3) + ')';
        ctx.beginPath();
        ctx.moveTo(-5, 0);
        ctx.lineTo(5, 0);
        ctx.moveTo(0, -5);
        ctx.lineTo(0, 5);
        ctx.stroke();
        ctx.restore();
      });
    }

    drawBase(ctx, base, time) {
      const cx = base.col * TILE + TILE / 2;
      const cy = base.row * TILE + TILE / 2;

      // 基座
      traceRoundRect(ctx, cx - 22, cy - 21, 44, 42, 6);
      ctx.fillStyle = '#0c151d';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(255, 200, 87, 0.2)';
      ctx.stroke();

      if (!base.alive) {
        // 被摧毁后的残骸
        ctx.fillStyle = '#1a232c';
        ctx.beginPath();
        ctx.moveTo(cx - 17, cy + 14);
        ctx.lineTo(cx - 9, cy - 4);
        ctx.lineTo(cx - 1, cy + 3);
        ctx.lineTo(cx + 7, cy - 10);
        ctx.lineTo(cx + 17, cy + 14);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = 'rgba(255, 122, 74, 0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx - 11, cy + 4);
        ctx.lineTo(cx + 2, cy + 11);
        ctx.moveTo(cx + 9, cy - 2);
        ctx.lineTo(cx + 3, cy + 9);
        ctx.stroke();

        ctx.fillStyle = 'rgba(6, 10, 14, 0.55)';
        ctx.beginPath();
        ctx.ellipse(cx, cy + 13, 21, 6, 0, 0, TAU);
        ctx.fill();
        return;
      }

      const pulse = 0.5 + 0.5 * Math.sin(time * 2.4);
      const halo = ctx.createRadialGradient(cx, cy, 4, cx, cy, 46);
      halo.addColorStop(0, 'rgba(255, 194, 82, ' + (0.14 + pulse * 0.08).toFixed(3) + ')');
      halo.addColorStop(1, 'rgba(255, 194, 82, 0)');
      ctx.fillStyle = halo;
      ctx.fillRect(cx - 48, cy - 48, 96, 96);

      // 外层盾牌
      const shieldGradient = ctx.createLinearGradient(cx, cy - 20, cx, cy + 19);
      shieldGradient.addColorStop(0, '#ffdd8e');
      shieldGradient.addColorStop(0.45, '#ffb443');
      shieldGradient.addColorStop(1, '#db6c1d');

      ctx.beginPath();
      ctx.moveTo(cx, cy - 18);
      ctx.lineTo(cx + 15, cy - 11.5);
      ctx.lineTo(cx + 15, cy + 1.5);
      ctx.quadraticCurveTo(cx + 14, cy + 11, cx, cy + 18.5);
      ctx.quadraticCurveTo(cx - 14, cy + 11, cx - 15, cy + 1.5);
      ctx.lineTo(cx - 15, cy - 11.5);
      ctx.closePath();
      ctx.fillStyle = shieldGradient;
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = 'rgba(38, 19, 6, 0.6)';
      ctx.stroke();

      // 内层盾面
      ctx.beginPath();
      ctx.moveTo(cx, cy - 13.5);
      ctx.lineTo(cx + 11, cy - 8.5);
      ctx.lineTo(cx + 11, cy + 0.8);
      ctx.quadraticCurveTo(cx + 10, cy + 8.5, cx, cy + 14);
      ctx.quadraticCurveTo(cx - 10, cy + 8.5, cx - 11, cy + 0.8);
      ctx.lineTo(cx - 11, cy - 8.5);
      ctx.closePath();
      ctx.fillStyle = '#122a36';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255, 232, 172, 0.45)';
      ctx.stroke();

      // 展翼徽记
      ctx.fillStyle = '#ffd77e';
      ctx.beginPath();
      ctx.moveTo(cx - 1.5, cy - 1);
      ctx.lineTo(cx - 10, cy - 8);
      ctx.lineTo(cx - 9, cy + 1.5);
      ctx.lineTo(cx - 2.5, cy + 6);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx + 1.5, cy - 1);
      ctx.lineTo(cx + 10, cy - 8);
      ctx.lineTo(cx + 9, cy + 1.5);
      ctx.lineTo(cx + 2.5, cy + 6);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#fff1c8';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 8);
      ctx.lineTo(cx + 3.4, cy - 0.5);
      ctx.lineTo(cx, cy + 8.5);
      ctx.lineTo(cx - 3.4, cy - 0.5);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = 'rgba(14, 30, 40, 0.65)';
      ctx.beginPath();
      ctx.arc(cx, cy - 5.2, 1.5, 0, TAU);
      ctx.fill();
    }

    /* ------------------------------- 坦克 ------------------------------- */

    drawTanks(ctx, game, time) {
      for (let i = 0; i < game.enemies.length; i += 1) {
        const enemy = game.enemies[i];
        if (enemy.alive) this.drawTank(ctx, enemy, time);
      }
      if (game.player && game.player.alive) this.drawTank(ctx, game.player, time);
    }

    drawTank(ctx, tank, time) {
      const pal = paletteFor(tank);
      const spawning = tank.side === 'enemy' && tank.spawnTimer > 0;

      ctx.save();
      ctx.translate(tank.x, tank.y);

      if (spawning) {
        const progress = clamp(1 - tank.spawnTimer / tank.spawnTotal, 0, 1);
        this.drawSpawnPortal(ctx, progress, pal, time);
        const scale = 0.5 + 0.5 * progress;
        ctx.globalAlpha = 0.25 + progress * 0.75;
        ctx.scale(scale, scale);
      }

      // 地面投影
      ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
      ctx.beginPath();
      ctx.ellipse(2.5, 3.8, 16.5, 14.5, 0, 0, TAU);
      ctx.fill();

      const angle = TG.DIRECTIONS[tank.direction].angle;
      ctx.save();
      ctx.rotate(angle);

      // 履带
      ctx.fillStyle = '#070d12';
      traceRoundRect(ctx, -18, -17, 6.6, 34, 2.6);
      ctx.fill();
      traceRoundRect(ctx, 11.4, -17, 6.6, 34, 2.6);
      ctx.fill();

      ctx.strokeStyle = 'rgba(157, 181, 199, 0.26)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      const shift = ((tank.tread * 0.42) % 5.5 + 5.5) % 5.5;
      for (let y = -15.5 + shift; y < 16; y += 5.5) {
        ctx.moveTo(-17.4, y);
        ctx.lineTo(-12.6, y);
        ctx.moveTo(12.6, y);
        ctx.lineTo(17.4, y);
      }
      ctx.stroke();

      // 重装坦克的侧裙甲
      if (tank.side === 'enemy' && tank.type === 'heavy') {
        ctx.fillStyle = pal.dark;
        traceRoundRect(ctx, -18.4, -11, 4.6, 23, 1.4);
        ctx.fill();
        traceRoundRect(ctx, 13.8, -11, 4.6, 23, 1.4);
        ctx.fill();
        ctx.fillStyle = hexToRgba(pal.light, 0.38);
        ctx.fillRect(-17.6, -9, 1.2, 19);
        ctx.fillRect(16.4, -9, 1.2, 19);
      }

      // 炮管
      ctx.fillStyle = '#0b141b';
      traceRoundRect(ctx, -2.8, -27, 5.6, 21, 1.5);
      ctx.fill();
      ctx.fillStyle = hexToRgba(pal.light, 0.34);
      ctx.fillRect(-1.5, -25.5, 1.1, 15.5);
      ctx.fillStyle = pal.dark;
      traceRoundRect(ctx, -4.5, -29, 9, 5.4, 1.6);
      ctx.fill();
      ctx.fillStyle = hexToRgba(pal.light, 0.75);
      ctx.fillRect(-3.2, -28.2, 6.4, 1.1);

      // 车体
      const hull = ctx.createLinearGradient(-12, -16, 12, 16);
      hull.addColorStop(0, pal.dark);
      hull.addColorStop(0.28, pal.base);
      hull.addColorStop(0.72, pal.base);
      hull.addColorStop(1, pal.dark);
      ctx.beginPath();
      ctx.moveTo(-11, -12);
      ctx.lineTo(-7, -16);
      ctx.lineTo(7, -16);
      ctx.lineTo(11, -12);
      ctx.lineTo(11, 13.5);
      ctx.lineTo(7, 16.8);
      ctx.lineTo(-7, 16.8);
      ctx.lineTo(-11, 13.5);
      ctx.closePath();
      ctx.fillStyle = hull;
      ctx.fill();
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = 'rgba(3, 9, 13, 0.62)';
      ctx.stroke();

      // 车首高光
      ctx.fillStyle = hexToRgba(pal.light, 0.5);
      traceRoundRect(ctx, -8, -15.2, 16, 2.9, 1.1);
      ctx.fill();

      // 甲板
      ctx.fillStyle = 'rgba(5, 12, 18, 0.3)';
      traceRoundRect(ctx, -7.6, -10.5, 15.2, 22.5, 3);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // 铆钉
      ctx.fillStyle = hexToRgba(pal.light, 0.6);
      const bolts = [[-8.8, -5], [8.8, -5], [-8.8, 8], [8.8, 8]];
      for (let i = 0; i < bolts.length; i += 1) {
        ctx.beginPath();
        ctx.arc(bolts[i][0], bolts[i][1], 1.25, 0, TAU);
        ctx.fill();
      }

      // 炮塔
      const turret = ctx.createRadialGradient(-2.6, -4.2, 0.8, 0, -1, 9.2);
      turret.addColorStop(0, pal.light);
      turret.addColorStop(0.35, pal.base);
      turret.addColorStop(1, pal.dark);
      ctx.beginPath();
      ctx.arc(0, -1, 8.6, 0, TAU);
      ctx.fillStyle = turret;
      ctx.fill();
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = 'rgba(3, 9, 13, 0.55)';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, -1, 4.7, 0, TAU);
      ctx.fillStyle = 'rgba(6, 13, 19, 0.36)';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, -1, 6.7, -2.45, -1.15);
      ctx.strokeStyle = hexToRgba(pal.light, 0.72);
      ctx.lineWidth = 1.35;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, -7.4, 1.25, 0, TAU);
      ctx.fillStyle = hexToRgba(pal.light, 0.92);
      ctx.fill();

      ctx.restore();

      // 受击闪光
      if (tank.flash > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const flash = ctx.createRadialGradient(0, 0, 2, 0, 0, 26);
        flash.addColorStop(0, 'rgba(255, 255, 255, ' + clamp(tank.flash * 4.5, 0, 0.7).toFixed(3) + ')');
        flash.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = flash;
        ctx.beginPath();
        ctx.arc(0, 0, 26, 0, TAU);
        ctx.fill();
        ctx.restore();
      }

      ctx.restore();

      // 重装坦克的装甲格（固定在车体下方，不随方向旋转）
      if (!spawning && tank.side === 'enemy' && tank.maxHp > 1) {
        const count = tank.maxHp;
        const pipGap = 6.2;
        const startX = tank.x - ((count - 1) * pipGap) / 2;
        const pipY = tank.y + tank.size / 2 + 6.5;
        ctx.save();
        ctx.fillStyle = 'rgba(6, 11, 16, 0.62)';
        traceRoundRect(ctx, startX - 4, pipY - 3, (count - 1) * pipGap + 8, 6, 3);
        ctx.fill();
        for (let i = 0; i < count; i += 1) {
          const filled = i < tank.hp;
          ctx.beginPath();
          ctx.arc(startX + i * pipGap, pipY, 2, 0, TAU);
          ctx.fillStyle = filled ? pal.light : 'rgba(255, 255, 255, 0.14)';
          ctx.fill();
        }
        ctx.restore();
      }
    }

    drawSpawnPortal(ctx, progress, pal, time) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const radius = 22 - progress * 5;
      const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, radius + 4);
      glow.addColorStop(0, hexToRgba(pal.base, 0.32));
      glow.addColorStop(1, hexToRgba(pal.base, 0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, radius + 6, 0, TAU);
      ctx.fill();

      ctx.save();
      ctx.rotate(time * 3.2);
      ctx.strokeStyle = hexToRgba(pal.light, 0.8);
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, TAU);
      ctx.stroke();
      ctx.restore();

      ctx.strokeStyle = hexToRgba(pal.base, 0.65);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, radius - 6, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    /* --------------------------- 护盾与炮弹 --------------------------- */

    drawPlayerBeacon(ctx, player, map, time) {
      if (!player || !player.alive) return;
      const row = clamp(Math.floor(player.y / TILE), 0, ROWS - 1);
      const col = clamp(Math.floor(player.x / TILE), 0, COLS - 1);
      const underTrees = map[row][col] === T.TREE;

      ctx.save();
      ctx.translate(player.x, player.y);

      if (underTrees) {
        ctx.strokeStyle = 'rgba(92, 239, 196, 0.55)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 5]);
        ctx.beginPath();
        ctx.arc(0, 0, 22.5, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (player.shield > 0) {
        const ratio = clamp(player.shield / TG.PLAYER.respawnShield, 0, 1);
        const blinking = ratio < 0.28 ? 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(time * 22)) : 1;
        const alpha = (0.55 + 0.25 * Math.sin(time * 6)) * blinking;

        const halo = ctx.createRadialGradient(0, 0, 12, 0, 0, 31);
        halo.addColorStop(0, 'rgba(67, 230, 179, 0)');
        halo.addColorStop(0.72, 'rgba(67, 230, 179, ' + (0.13 * blinking).toFixed(3) + ')');
        halo.addColorStop(1, 'rgba(67, 230, 179, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(0, 0, 31, 0, TAU);
        ctx.fill();

        ctx.save();
        ctx.rotate(time * 1.15);
        ctx.strokeStyle = 'rgba(126, 255, 218, ' + alpha.toFixed(3) + ')';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([9, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, 25.5, 0, TAU);
        ctx.stroke();
        ctx.restore();

        ctx.strokeStyle = 'rgba(67, 230, 179, ' + (alpha * 0.5).toFixed(3) + ')';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, 0, 28, 0, TAU);
        ctx.stroke();
      }

      ctx.restore();
    }

    drawBullets(ctx, bullets) {
      for (let i = 0; i < bullets.length; i += 1) {
        const bullet = bullets[i];
        if (!bullet.alive) continue;
        const color = bullet.owner === 'player' ? C.bulletPlayer : C.enemyBullet;
        const dir = TG.DIRECTIONS[bullet.dir];
        const tailX = bullet.x - dir.x * 19;
        const tailY = bullet.y - dir.y * 19;

        ctx.save();
        const trail = ctx.createLinearGradient(tailX, tailY, bullet.x, bullet.y);
        trail.addColorStop(0, hexToRgba(color, 0));
        trail.addColorStop(0.65, hexToRgba(color, 0.55));
        trail.addColorStop(1, hexToRgba(color, 0.95));
        ctx.strokeStyle = trail;
        ctx.lineWidth = 4.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(bullet.x, bullet.y);
        ctx.stroke();

        ctx.shadowColor = color;
        ctx.shadowBlur = 11;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(bullet.x, bullet.y, 4.1, 0, TAU);
        ctx.fill();
        ctx.shadowBlur = 0;

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(bullet.x, bullet.y, 1.75, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }

    /* --------------------------- 粒子与浮动文字 --------------------------- */

    drawParticles(ctx, particles) {
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        if (p.delay && p.delay > 0) continue;
        const t = clamp(p.life / p.maxLife, 0, 1);
        const elapsed = 1 - t;

        if (p.type === 'spark') {
          ctx.save();
          ctx.globalAlpha = Math.pow(t, 0.65) * (p.alpha || 1);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(0.8, p.size * (0.4 + 0.6 * t));
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.032, p.y - p.vy * 0.032);
          ctx.stroke();
          ctx.restore();
        } else if (p.type === 'ring') {
          ctx.save();
          ctx.globalAlpha = Math.pow(t, 1.15) * (p.alpha || 1);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(0.8, (p.width || 3) * t);
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(0.1, p.size), 0, TAU);
          ctx.stroke();
          ctx.restore();
        } else if (p.type === 'smoke') {
          ctx.save();
          ctx.globalAlpha = Math.pow(t, 0.9) * (p.alpha || 0.45) * 0.7;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(0.1, p.size), 0, TAU);
          ctx.fill();
          ctx.restore();
        } else if (p.type === 'debris') {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot || 0);
          ctx.globalAlpha = Math.pow(t, 0.45) * (p.alpha || 1);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.8);
          ctx.restore();
        } else if (p.type === 'flare') {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const radius = p.size * (0.7 + elapsed * 0.5);
          const flare = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius);
          flare.addColorStop(0, 'rgba(255, 255, 255, ' + (t * 0.9).toFixed(3) + ')');
          flare.addColorStop(0.35, hexToRgba(p.color, t * 0.75));
          flare.addColorStop(1, hexToRgba(p.color, 0));
          ctx.fillStyle = flare;
          ctx.beginPath();
          ctx.arc(p.x, p.y, radius, 0, TAU);
          ctx.fill();
          ctx.restore();
        }
      }
    }

    drawFloatingTexts(ctx, texts) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < texts.length; i += 1) {
        const item = texts[i];
        const alpha = clamp(item.life / 0.3, 0, 1);
        ctx.globalAlpha = alpha;
        ctx.font = '700 15px "Bahnschrift", "DIN Alternate", "Segoe UI", sans-serif';
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = 'rgba(5, 10, 14, 0.85)';
        ctx.strokeText(item.text, item.x, item.y);
        ctx.fillStyle = item.color;
        ctx.fillText(item.text, item.x, item.y);
      }
      ctx.restore();
    }

    drawVignette(ctx) {
      const vignette = ctx.createRadialGradient(
        WORLD / 2, WORLD / 2, WORLD * 0.36,
        WORLD / 2, WORLD / 2, WORLD * 0.76
      );
      vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vignette.addColorStop(1, 'rgba(0, 0, 0, 0.33)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, WORLD, WORLD);
    }
  }

  TG.Renderer = Renderer;
})((typeof window !== 'undefined' ? window : globalThis).TankGame =
  (typeof window !== 'undefined' ? window : globalThis).TankGame || {});
