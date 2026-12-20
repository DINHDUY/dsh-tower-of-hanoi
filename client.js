// Tower of Hanoi — a client panel plugin: the classic disk-moving puzzle
// presented as a native Harness Web UI panel. Everything (game loop,
// rendering, input) runs in the browser on an HTML5 canvas; the host side
// of this bundle is a stub. Left-nav entry (sidebar.panellist, order 57)
// plus a main-area panel page.
window.__ModuleLoader__.load({
  id: '@local/tower-of-hanoi',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useRef } = React;

    const NS = 'tower-of-hanoi.panel';
    const PANEL_ID = 'tower-of-hanoi';

    // Locale dictionaries. The browser locale package falls back to `en`
    // when a translation is missing. Both locales share one key set.
    const DICTS = {
      en: {
        'panel.label': 'Tower of Hanoi',
        title: 'Tower of Hanoi',
        controls:
          'Click a disk, then a peg · Keys: ←/→ pick peg, ↑ pick/drop, R undo, N restart',
        level: 'LEVEL',
        moves: 'MOVES',
        best: 'BEST',
        undo: 'UNDO: R',
        youWin: 'YOU WIN!',
        gameOver: 'ILLEGAL MOVE',
        pressStart: 'PRESS ENTER TO START',
      },

      zh: {
        'panel.label': '汉诺塔',
        title: '汉诺塔',
        controls:
          '点击圆盘，再点击目标柱 · 按键：←/→ 选柱，↑ 拿起/放下，R 撤销，N 重开',
        level: '关卡',
        moves: '步数',
        best: '最佳',
        undo: '撤销：R',
        youWin: '你赢了！',
        gameOver: '非法移动',
        pressStart: '按回车键开始',
      },
    };

    // Locale translate; bound in apply(). Falls back to the key itself.
    let T = (key) => key;
    function tk(key) {
      try {
        return T(key);
      } catch {
        return key;
      }
    }

    // ------------------------------------------------------------------
    // Board geometry (logical canvas units).
    // ------------------------------------------------------------------
    const W = 720;
    const H = 480;
    const HUD_H = 36; // top HUD strip height
    const PEG_X = [150, 360, 570]; // three peg centers
    const BASE_Y = 420; // top surface of the base platform
    const PEG_W = 14; // peg thickness
    const PEG_H = 220; // peg height above the base
    const DISK_H = 22; // disk height
    const MAX_DISKS = 8; // level disk cap
    const MIN_DISK_W = 90; // width of a size-1 disk
    const MAX_DISK_W = 240; // width of a size-8 disk
    const ZONE_HALF = 100; // half-width of a peg's click zone
    const MENU_LEVELS = 6; // levels offered in the level select
    const WIN_DELAY = 180; // win-overlay pause before auto-advance (3 s @ 60 Hz)

    function disksFor(level) {
      return Math.min(level + 2, MAX_DISKS);
    }
    function diskWidth(size) {
      return MIN_DISK_W + ((size - 1) * (MAX_DISK_W - MIN_DISK_W)) / (MAX_DISKS - 1);
    }
    function diskHue(size) {
      return ((size - 1) * 360) / MAX_DISKS; // rainbow spread per size
    }
    function parFor(n) {
      return Math.pow(2, n) - 1; // optimal move count
    }
    // Center y of the disk sitting at stack index i (0 = bottom).
    function stackY(i) {
      return BASE_Y - DISK_H * i - DISK_H / 2;
    }

    // ------------------------------------------------------------------
    // Game state.
    // ------------------------------------------------------------------
    function createGame() {
      const g = {
        state: 'menu', // 'menu' | 'playing' | 'win'
        frame: 0,
        level: 1,
        menuLevel: 1,
        n: disksFor(1), // disks on the current board
        moves: 0,
        best: {}, // level -> best (fewest) moves, kept in memory
        pegs: [[], [], []], // each peg: array of disk sizes, bottom first
        undoStack: [], // snapshots of `pegs` taken before each move
        held: null, // { size, from, x, y } — disk in hand
        cursor: 0, // keyboard peg cursor (0..2)
        dropAnim: null, // { peg, t, fx, fy } — disk settling onto a peg
        flash: null, // { peg, t } — illegal-move red flash / shake
        winT: 0, // frames elapsed in the win overlay (auto-advance timer)
        pointer: { x: 0, y: 0, active: false },
      };
      // Decorative board behind the start menu.
      for (let s = g.n; s >= 1; s--) g.pegs[0].push(s);
      return g;
    }

    function startLevel(g, level) {
      g.level = level;
      g.n = disksFor(level);
      g.pegs = [[], [], []];
      for (let s = g.n; s >= 1; s--) g.pegs[0].push(s);
      g.moves = 0;
      g.undoStack = [];
      g.held = null;
      g.cursor = 0;
      g.dropAnim = null;
      g.flash = null;
      g.winT = 0;
      g.state = 'playing';
    }

    function recordBest(g) {
      const b = g.best[g.level];
      if (b === undefined || g.moves < b) g.best[g.level] = g.moves;
    }

    // Lift the top disk of peg p into hand. Returns true on success.
    function pickTop(g, p) {
      const peg = g.pegs[p];
      if (!peg.length) return false;
      const size = peg.pop();
      g.held = {
        size,
        from: p,
        x: PEG_X[p],
        y: stackY(peg.length), // where it was sitting
      };
      return true;
    }

    // Try to drop the held disk on peg p.
    function tryDrop(g, p) {
      const held = g.held;
      if (!held) return;
      if (p === held.from) {
        // Put it back where it came from; no move counted.
        g.pegs[p].push(held.size);
        g.held = null;
        return;
      }
      const peg = g.pegs[p];
      const size = held.size;
      const legal = peg.length === 0 || peg[peg.length - 1] > size;
      if (!legal) {
        // Illegal drop: red flash + shake on the target, disk returns home.
        g.flash = { peg: p, t: 1 };
        g.pegs[held.from].push(size);
        g.held = null;
        return;
      }
      // Snapshot the pre-pick state: the held disk goes back onto its
      // source peg (pickTop already popped it off).
      const snap = g.pegs.map((a) => a.slice());
      snap[held.from].push(size);
      g.undoStack.push(snap);
      peg.push(size);
      g.held = null;
      g.moves++;
      g.dropAnim = { peg: p, t: 0, fx: held.x, fy: held.y };
      if (g.pegs[2].length === g.n) {
        // Win: every disk on the rightmost peg.
        g.state = 'win';
        g.winT = 0;
        recordBest(g);
      }
    }

    function undo(g) {
      if (g.state !== 'playing' || g.held || !g.undoStack.length) return;
      g.pegs = g.undoStack.pop();
      if (g.moves > 0) g.moves--;
      g.dropAnim = null;
    }

    // One fixed 60 Hz simulation step.
    function update(g) {
      g.frame++;

      // Win overlay: auto-advance to the next level after a short pause.
      if (g.state === 'win' && ++g.winT >= WIN_DELAY) {
        startLevel(g, g.level + 1);
        return;
      }

      // Held disk glides toward the pointer (or hovers above the cursor
      // peg when the pointer is outside the canvas).
      if (g.held) {
        const tx = g.pointer.active ? g.pointer.x : PEG_X[g.cursor];
        const ty = g.pointer.active ? g.pointer.y : HUD_H + 46;
        g.held.x += (tx - g.held.x) * 0.35;
        g.held.y += (ty - g.held.y) * 0.35;
      }

      // Drop-settle animation (~150 ms at 60 Hz).
      if (g.dropAnim) {
        g.dropAnim.t += 1 / 9;
        if (g.dropAnim.t >= 1) g.dropAnim = null;
      }

      // Illegal-move flash decays over ~0.5 s.
      if (g.flash) {
        g.flash.t -= 1 / 30;
        if (g.flash.t <= 0) g.flash = null;
      }
    }

    // ------------------------------------------------------------------
    // Canvas drawing helpers (pure Canvas 2D).
    // ------------------------------------------------------------------
    function rr(ctx, x, y, w, h, r) {
      const rad = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + rad, y);
      ctx.arcTo(x + w, y, x + w, y + h, rad);
      ctx.arcTo(x + w, y + h, x, y + h, rad);
      ctx.arcTo(x, y + h, x, y, rad);
      ctx.arcTo(x, y, x + w, y, rad);
      ctx.closePath();
    }

    function drawDisk(ctx, cx, cy, size, shakeX, redT) {
      const w = diskWidth(size);
      const x = cx - w / 2 + (shakeX || 0);
      const y = cy - DISK_H / 2;
      const hue = diskHue(size);

      const grad = ctx.createLinearGradient(0, y, 0, y + DISK_H);
      grad.addColorStop(0, `hsl(${hue}, 75%, 62%)`);
      grad.addColorStop(0.55, `hsl(${hue}, 72%, 50%)`);
      grad.addColorStop(1, `hsl(${hue}, 70%, 38%)`);
      ctx.fillStyle = grad;
      rr(ctx, x, y, w, DISK_H, 10);
      ctx.fill();

      // Glossy top highlight.
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      rr(ctx, x + 5, y + 3, w - 10, 6, 3);
      ctx.fill();

      // Outline; red tint while an illegal-move flash is active.
      ctx.lineWidth = 2;
      ctx.strokeStyle =
        redT > 0
          ? `rgba(255, 70, 70, ${0.5 + 0.5 * redT})`
          : 'rgba(0, 0, 0, 0.4)';
      rr(ctx, x, y, w, DISK_H, 10);
      ctx.stroke();
      if (redT > 0) {
        ctx.fillStyle = `rgba(255, 60, 60, ${0.4 * redT})`;
        rr(ctx, x, y, w, DISK_H, 10);
        ctx.fill();
      }
    }

    function drawBoard(ctx, g) {
      // Dark slate background.
      ctx.fillStyle = '#151c2c';
      ctx.fillRect(0, 0, W, H);
      const vg = ctx.createRadialGradient(W / 2, H / 2, 120, W / 2, H / 2, 520);
      vg.addColorStop(0, 'rgba(70, 95, 140, 0.12)');
      vg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);

      // Wooden base platform.
      const wood = ctx.createLinearGradient(0, BASE_Y, 0, BASE_Y + 22);
      wood.addColorStop(0, '#a06a3c');
      wood.addColorStop(1, '#6e4526');
      ctx.fillStyle = wood;
      rr(ctx, 46, BASE_Y, W - 92, 22, 7);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.lineWidth = 2;
      rr(ctx, 46, BASE_Y, W - 92, 22, 7);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 220, 170, 0.25)';
      rr(ctx, 50, BASE_Y + 2, W - 100, 4, 2);
      ctx.fill();

      // Metallic pegs.
      for (let p = 0; p < 3; p++) {
        const x = PEG_X[p];
        const pg = ctx.createLinearGradient(x - PEG_W / 2, 0, x + PEG_W / 2, 0);
        pg.addColorStop(0, '#6b7686');
        pg.addColorStop(0.5, '#d8dfe9');
        pg.addColorStop(1, '#59626f');
        ctx.fillStyle = pg;
        rr(ctx, x - PEG_W / 2, BASE_Y - PEG_H, PEG_W, PEG_H, 5);
        ctx.fill();
        ctx.fillStyle = '#e8edf4';
        ctx.beginPath();
        ctx.arc(x, BASE_Y - PEG_H, 6, 0, Math.PI * 2);
        ctx.fill();
      }

      // Keyboard peg cursor: soft highlight band + marker triangle.
      if (g.state === 'playing') {
        const cx = PEG_X[g.cursor];
        ctx.fillStyle = 'rgba(255, 210, 62, 0.07)';
        ctx.fillRect(cx - ZONE_HALF, HUD_H, ZONE_HALF * 2, BASE_Y - HUD_H);
        ctx.fillStyle = '#ffd23e';
        ctx.beginPath();
        ctx.moveTo(cx - 8, BASE_Y - PEG_H - 22);
        ctx.lineTo(cx + 8, BASE_Y - PEG_H - 22);
        ctx.lineTo(cx, BASE_Y - PEG_H - 10);
        ctx.closePath();
        ctx.fill();
      }
    }

    function drawDisks(ctx, g) {
      const anim = g.dropAnim;
      const flash = g.flash;
      for (let p = 0; p < 3; p++) {
        const peg = g.pegs[p];
        const shaking = flash && flash.peg === p;
        const shakeX = shaking ? Math.sin(flash.t * 32) * 5 * flash.t : 0;
        const redT = shaking ? flash.t : 0;
        for (let i = 0; i < peg.length; i++) {
          // The settling disk is drawn separately below.
          if (anim && anim.peg === p && i === peg.length - 1) continue;
          drawDisk(ctx, PEG_X[p], stackY(i), peg[i], shakeX, redT);
        }
      }
      if (anim) {
        const peg = g.pegs[anim.peg];
        const size = peg[peg.length - 1];
        const tx = PEG_X[anim.peg];
        const ty = stackY(peg.length - 1);
        const t = anim.t;
        const e = t * t * (3 - 2 * t); // smoothstep
        drawDisk(
          ctx,
          anim.fx + (tx - anim.fx) * e,
          anim.fy + (ty - anim.fy) * e,
          size,
          0,
          0,
        );
      }
      if (g.held) {
        drawDisk(ctx, g.held.x, g.held.y, g.held.size, 0, 0);
      }
    }

    function drawHUD(ctx, g) {
      ctx.fillStyle = '#0b1020';
      ctx.fillRect(0, 0, W, HUD_H);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, HUD_H + 0.5);
      ctx.lineTo(W, HUD_H + 0.5);
      ctx.stroke();

      ctx.font = 'bold 13px ui-monospace, Menlo, Consolas, monospace';
      ctx.textBaseline = 'middle';
      const midY = HUD_H / 2;

      ctx.textAlign = 'left';
      ctx.fillStyle = '#9fb2d0';
      ctx.fillText(`${tk('level')} ${g.level}`, 14, midY);

      ctx.fillStyle = '#e8eef8';
      const par = parFor(g.n);
      ctx.fillText(
        `${tk('moves')} ${g.moves} · Par ${par}`,
        120,
        midY,
      );

      ctx.fillStyle = '#9fb2d0';
      const best = g.best[g.level];
      ctx.fillText(
        `${tk('best')} ${best === undefined ? '—' : best}`,
        380,
        midY,
      );

      ctx.textAlign = 'right';
      ctx.fillStyle = '#7688a6';
      ctx.fillText(tk('undo'), W - 14, midY);
      ctx.textAlign = 'left';
    }

    function blinkOn(g, period) {
      return Math.floor(g.frame / period) % 2 === 0;
    }

    function drawMenu(ctx, g) {
      ctx.fillStyle = 'rgba(6, 10, 20, 0.78)';
      ctx.fillRect(0, 0, W, H);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      ctx.fillStyle = '#ffd23e';
      ctx.font = 'bold 30px ui-monospace, Menlo, Consolas, monospace';
      ctx.fillText(tk('title'), W / 2, 96);

      // Level select rows.
      ctx.font = 'bold 15px ui-monospace, Menlo, Consolas, monospace';
      const rowH = 34;
      const topY = 150;
      for (let i = 0; i < MENU_LEVELS; i++) {
        const lv = i + 1;
        const y = topY + i * rowH;
        const sel = lv === g.menuLevel;
        if (sel) {
          ctx.fillStyle = 'rgba(255, 210, 62, 0.16)';
          rr(ctx, W / 2 - 170, y - 14, 340, 28, 8);
          ctx.fill();
        }
        const b = g.best[lv];
        ctx.fillStyle = sel ? '#ffe28a' : '#c3d0e4';
        ctx.fillText(
          `${tk('level')} ${lv}${b === undefined ? '' : `  ·  ${tk('best')} ${b}`}`,
          W / 2,
          y,
        );
      }

      ctx.fillStyle = '#8fa2c0';
      ctx.font = '13px ui-monospace, Menlo, Consolas, monospace';
      ctx.fillText(tk('controls'), W / 2, topY + MENU_LEVELS * rowH + 26);

      if (blinkOn(g, 30)) {
        ctx.fillStyle = '#e8eef8';
        ctx.font = 'bold 16px ui-monospace, Menlo, Consolas, monospace';
        ctx.fillText(tk('pressStart'), W / 2, H - 52);
      }
      ctx.textAlign = 'left';
    }

    function drawWin(ctx, g) {
      ctx.fillStyle = 'rgba(6, 10, 20, 0.72)';
      ctx.fillRect(0, 0, W, H);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      ctx.fillStyle = '#5be07a';
      ctx.font = 'bold 34px ui-monospace, Menlo, Consolas, monospace';
      ctx.fillText(tk('youWin'), W / 2, 168);

      ctx.fillStyle = '#e8eef8';
      ctx.font = 'bold 17px ui-monospace, Menlo, Consolas, monospace';
      const par = parFor(g.n);
      ctx.fillText(`${tk('moves')} ${g.moves} · Par ${par}`, W / 2, 226);

      ctx.fillStyle = '#9fb2d0';
      ctx.font = '15px ui-monospace, Menlo, Consolas, monospace';
      ctx.fillText(`${tk('best')} ${g.best[g.level]}`, W / 2, 258);

      if (blinkOn(g, 30)) {
        ctx.fillStyle = '#ffd23e';
        ctx.font = 'bold 16px ui-monospace, Menlo, Consolas, monospace';
        ctx.fillText(tk('pressStart'), W / 2, 320);
      }
      ctx.textAlign = 'left';
    }

    function render(ctx, g) {
      drawBoard(ctx, g);
      drawDisks(ctx, g);
      if (g.flash) {
        // Illegal-move feedback text above the offending peg.
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, g.flash.t * 2));
        ctx.fillStyle = '#ff5d5d';
        ctx.font = 'bold 14px ui-monospace, Menlo, Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          tk('gameOver'),
          PEG_X[g.flash.peg],
          BASE_Y - PEG_H - 34,
        );
        ctx.restore();
      }
      drawHUD(ctx, g);
      if (g.state === 'menu') drawMenu(ctx, g);
      else if (g.state === 'win') drawWin(ctx, g);
    }

    // ------------------------------------------------------------------
    // Sidebar icon (inline SVG, no external assets).
    // ------------------------------------------------------------------
    function TowerOfHanoiIcon(props) {
      return h(
        'svg',
        {
          viewBox: '0 0 64 64',
          width: '1em',
          height: '1em',
          'aria-hidden': true,
          ...props,
        },
        h('rect', {
          x: 2,
          y: 2,
          width: 60,
          height: 60,
          rx: 10,
          fill: '#0b1020',
          stroke: 'rgba(120, 180, 255, 0.4)',
          strokeWidth: 2,
        }),
        h('rect', { x: 8, y: 48, width: 48, height: 6, rx: 2, fill: '#8a5a33' }),
        h('rect', { x: 14, y: 16, width: 4, height: 32, rx: 2, fill: '#c9d2de' }),
        h('rect', { x: 30, y: 16, width: 4, height: 32, rx: 2, fill: '#c9d2de' }),
        h('rect', { x: 46, y: 16, width: 4, height: 32, rx: 2, fill: '#c9d2de' }),
        h('rect', { x: 8, y: 42, width: 20, height: 6, rx: 3, fill: '#ff5555' }),
        h('rect', { x: 10, y: 36, width: 16, height: 6, rx: 3, fill: '#ffa030' }),
        h('rect', { x: 12, y: 30, width: 12, height: 6, rx: 3, fill: '#ffe14d' }),
        h('rect', { x: 32, y: 42, width: 16, height: 6, rx: 3, fill: '#4dd07a' }),
        h('rect', { x: 34, y: 36, width: 12, height: 6, rx: 3, fill: '#3fb7e0' }),
        h('rect', { x: 48, y: 42, width: 12, height: 6, rx: 3, fill: '#b06ae0' }),
      );
    }

    // ------------------------------------------------------------------
    // Main game panel.
    // ------------------------------------------------------------------
    function TowerOfHanoiGame(props) {
      const canvasRef = useRef(null);
      const wrapRef = useRef(null);

      useEffect(() => {
        const canvas = canvasRef.current;
        const wrap = wrapRef.current;
        if (!canvas || !wrap) return;
        const ctx = canvas.getContext('2d');

        const g = createGame();
        let raf = 0;
        let scale = 1;
        let dpr = Math.min(window.devicePixelRatio || 1, 2);

        function applySize() {
          const r = wrap.getBoundingClientRect();
          let aw = r.width;
          let ah = r.height;
          if (!aw || !ah) {
            // Fallback viewport before layout settles.
            aw = window.innerWidth * 0.6 || 720;
            ah = window.innerHeight * 0.6 || 480;
          }
          aw = Math.max(0, aw - 16);
          ah = Math.max(0, ah - 16);
          scale = Math.min(aw / W, ah / H) || 1;
          dpr = Math.min(window.devicePixelRatio || 1, 2);
          canvas.width = Math.max(1, Math.round(W * scale * dpr));
          canvas.height = Math.max(1, Math.round(H * scale * dpr));
          canvas.style.width = `${W * scale}px`;
          canvas.style.height = `${H * scale}px`;
        }

        // Convert a pointer event to logical canvas coordinates.
        function eventPos(e) {
          const r = canvas.getBoundingClientRect();
          return {
            x: (e.clientX - r.left) / scale,
            y: (e.clientY - r.top) / scale,
          };
        }

        function pegAt(x, y) {
          if (y < HUD_H) return -1;
          for (let p = 0; p < 3; p++) {
            if (Math.abs(x - PEG_X[p]) <= ZONE_HALF) return p;
          }
          return -1;
        }

        function onPointerDown(e) {
          e.preventDefault();
          const pos = eventPos(e);
          g.pointer.x = pos.x;
          g.pointer.y = pos.y;
          g.pointer.active = true;

          if (g.state === 'menu') {
            // Click a level row to start that level.
            const rowH = 34;
            const topY = 150;
            for (let i = 0; i < MENU_LEVELS; i++) {
              const y = topY + i * rowH;
              if (Math.abs(pos.x - W / 2) <= 170 && Math.abs(pos.y - y) <= 15) {
                startLevel(g, i + 1);
                return;
              }
            }
            startLevel(g, g.menuLevel);
            return;
          }
          if (g.state === 'win') {
            startLevel(g, g.level + 1);
            return;
          }

          const p = pegAt(pos.x, pos.y);
          if (p < 0) return;
          if (g.held) {
            tryDrop(g, p);
            return;
          }
          // Pick up the top disk when the click is near the stack.
          const len = g.pegs[p].length;
          if (!len) return;
          const topY = BASE_Y - DISK_H * len;
          if (pos.y >= topY - 26 && pos.y <= BASE_Y + 14) {
            pickTop(g, p);
          }
        }

        function onPointerMove(e) {
          const pos = eventPos(e);
          g.pointer.x = pos.x;
          g.pointer.y = pos.y;
          g.pointer.active = true;
        }

        function onPointerLeave() {
          g.pointer.active = false;
        }

        const GAME_KEYS = new Set([
          'ArrowLeft',
          'ArrowRight',
          'ArrowUp',
          'ArrowDown',
          'KeyR',
          'KeyN',
          'Enter',
          'Space',
        ]);

        function onKeyDown(e) {
          if (!GAME_KEYS.has(e.code)) return;
          e.preventDefault();

          if (g.state === 'menu') {
            if (
              e.code === 'ArrowLeft' ||
              e.code === 'ArrowUp' ||
              e.code === 'ArrowRight' ||
              e.code === 'ArrowDown'
            ) {
              const d =
                e.code === 'ArrowUp' || e.code === 'ArrowLeft' ? -1 : 1;
              g.menuLevel =
                ((g.menuLevel - 1 + d + MENU_LEVELS) % MENU_LEVELS) + 1;
              return;
            }
            if (e.code === 'Enter' || e.code === 'Space') {
              startLevel(g, g.menuLevel);
            }
            return;
          }

          if (g.state === 'win') {
            if (e.code === 'Enter' || e.code === 'Space') {
              startLevel(g, g.level + 1);
            }
            return;
          }

          // Playing.
          switch (e.code) {
            case 'ArrowLeft':
              g.cursor = Math.max(0, g.cursor - 1);
              break;
            case 'ArrowRight':
              g.cursor = Math.min(2, g.cursor + 1);
              break;
            case 'ArrowUp':
              if (g.held) tryDrop(g, g.cursor);
              else pickTop(g, g.cursor);
              break;
            case 'KeyR':
              undo(g);
              break;
            case 'KeyN':
              startLevel(g, g.level);
              break;
            default:
              break;
          }
        }

        canvas.addEventListener('pointerdown', onPointerDown);
        canvas.addEventListener('pointermove', onPointerMove);
        canvas.addEventListener('pointerleave', onPointerLeave);
        window.addEventListener('keydown', onKeyDown);

        applySize();
        const ro = new ResizeObserver(applySize);
        ro.observe(wrap);

        // Fixed 60 Hz accumulator loop.
        const STEP = 1000 / 60;
        let last = performance.now();
        let acc = 0;
        function frame(now) {
          raf = requestAnimationFrame(frame);
          acc += Math.min(now - last, 100);
          last = now;
          let steps = 0;
          while (acc >= STEP && steps < 5) {
            update(g);
            acc -= STEP;
            steps++;
          }
          if (acc >= STEP) acc = 0; // drop the backlog after the cap

          ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
          render(ctx, g);
        }
        raf = requestAnimationFrame(frame);

        return () => {
          cancelAnimationFrame(raf);
          ro.disconnect();
          canvas.removeEventListener('pointerdown', onPointerDown);
          canvas.removeEventListener('pointermove', onPointerMove);
          canvas.removeEventListener('pointerleave', onPointerLeave);
          window.removeEventListener('keydown', onKeyDown);
        };
      }, []);

      return h(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            height: '100%',
            minHeight: 0,
          },
        },
        // Header bar.
        h(
          'div',
          {
            style: {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '8px 12px',
              borderBottom: '1px solid var(--dsw-alias-border-l1)',
              background: 'var(--dsw-alias-bg-layer-1)',
              flex: '0 0 auto',
            },
          },
          h(
            'span',
            {
              style: {
                fontSize: 15,
                fontWeight: 700,
                color: 'var(--dsw-alias-label-primary)',
              },
            },
            tk('panel.label'),
          ),
          h(
            'span',
            {
              style: {
                fontSize: 12,
                color: 'var(--dsw-alias-label-secondary)',
                textAlign: 'right',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              },
            },
            tk('controls'),
          ),
        ),
        // Canvas area.
        h(
          'div',
          {
            ref: wrapRef,
            style: {
              flex: '1 1 auto',
              minHeight: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              padding: 8,
            },
          },
          h('canvas', {
            ref: canvasRef,
            role: 'img',
            'aria-label': tk('title'),
            style: { touchAction: 'none', display: 'block' },
          }),
        ),
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(
          () => ctx.locale.register(NS, DICTS),
          'tower-of-hanoi: dictionaries',
        );
        const t = ctx.locale.bind(NS);
        T = t;
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: PANEL_ID,
              order: 57,
              locale: NS,
              label: () => t('panel.label'),
            },
            TowerOfHanoiIcon,
          ),
        );
        ctx.slots.inject('main', () =>
          ctx.slots.register(
            {
              name: 'main',
              key: PANEL_ID,
              locale: NS,
              inject: () => ({ t }),
            },
            TowerOfHanoiGame,
          ),
        );
      },
    };
  },
});