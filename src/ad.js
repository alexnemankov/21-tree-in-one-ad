import * as PIXI from 'pixi.js';
import { gsap } from 'gsap';
import { PixiPlugin } from 'gsap/PixiPlugin';

export function createPlayable({ width, height, onInstall, onFinish }) {
/**
       * THE PRIME DIRECTIVE
       * This playable is specifically about matching three golden coins via a swipe gesture
       * and the player feels escalating wealth and jackpot euphoria at the moment the fever mode triggers after the third match.
       */

      // --- BOOTSTRAP & SETUP ---
      gsap.registerPlugin(PixiPlugin);
      PixiPlugin.registerPIXI(PIXI);

      const app = new PIXI.Application({
        width,
        height,
        backgroundColor: 0x2a0000,
        antialias: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        autoDensity: true,
        powerPreference: "high-performance",
      });
      document.body.appendChild(app.view);

      const W = () => app.screen.width;
      const H = () => app.screen.height;
      const DW = 390,
        DH = 844;

      // --- LAYERS ---
      const layers = {
        bg: new PIXI.Container(),
        mid: new PIXI.Container(),
        fx: new PIXI.Container(),
        ui: new PIXI.Container(),
        tutorial: new PIXI.Container(),
        endcard: new PIXI.Container(),
      };
      Object.values(layers).forEach((l) => app.stage.addChild(l));
      layers.endcard.visible = false;

      // --- GAME STATE ---
      let phase = "hook"; // hook, play, fever, endcard
      let elapsed = 0;
      let matchCount = 0;
      let score = 0;
      let level = 1;
      let isAnimating = true; // Lock initially during drop
      let idleTimer = 0;
      const ROWS = 5,
        COLS = 5;
      const TILE_SIZE = 64;
      const PADDING = 8;
      const BOARD_W = COLS * (TILE_SIZE + PADDING);
      const BOARD_H = ROWS * (TILE_SIZE + PADDING);
      let board = []; // Logical board: { type, sprite }
      let startSwipe = null;

      // --- AUDIO ENGINE (Web Audio API Synthesizer) ---
      class AudioEngine {
        constructor() {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (AudioCtx) {
            this.ctx = new AudioCtx();
            this.master = this.ctx.createGain();
            this.master.connect(this.ctx.destination);
            this.master.gain.value = 0.2; // Base volume
            this.supported = true;
          } else {
            this.supported = false;
          }
          this.muted = false;
          this.nextNoteTime = 0;
          this.step = 0;
          // BGM Arpeggios (Royal Pentatonic vs Jackpot)
          this.notes = [
            392.0, 523.25, 659.25, 523.25, 392.0, 523.25, 659.25, 783.99,
          ];
          this.feverNotes = [523.25, 659.25, 783.99, 1046.5];
        }
        resume() {
          // Browsers require a user gesture to start audio
          if (this.supported && this.ctx.state === "suspended")
            this.ctx.resume();
        }
        toggleMute() {
          this.muted = !this.muted;
          if (this.supported) this.master.gain.value = this.muted ? 0 : 0.2;
          return this.muted;
        }
        playTone(freq, type, duration, vol = 1, slide = null) {
          if (!this.supported || this.muted) return;
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = type;
          osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
          if (slide)
            osc.frequency.exponentialRampToValueAtTime(
              slide,
              this.ctx.currentTime + duration,
            );

          gain.gain.setValueAtTime(vol, this.ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(
            0.01,
            this.ctx.currentTime + duration,
          );

          osc.connect(gain);
          gain.connect(this.master);
          osc.start();
          osc.stop(this.ctx.currentTime + duration);
        }
        update() {
          if (
            !this.supported ||
            this.muted ||
            (phase !== "play" && phase !== "fever")
          )
            return;

          // Sequencer for BGM
          if (this.ctx.currentTime >= this.nextNoteTime) {
            const isFever = phase === "fever";
            const arr = isFever ? this.feverNotes : this.notes;
            const note = arr[this.step % arr.length];

            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = isFever ? "square" : "triangle";
            osc.frequency.value = note;

            gain.gain.setValueAtTime(
              isFever ? 0.04 : 0.08,
              this.ctx.currentTime,
            );
            gain.gain.exponentialRampToValueAtTime(
              0.001,
              this.ctx.currentTime + (isFever ? 0.08 : 0.15),
            );

            osc.connect(gain);
            gain.connect(this.master);
            osc.start(this.ctx.currentTime);
            osc.stop(this.ctx.currentTime + (isFever ? 0.08 : 0.15));

            this.nextNoteTime = this.ctx.currentTime + (isFever ? 0.08 : 0.25);
            this.step++;
          }
        }
      }
      const audio = new AudioEngine();

      // The predefined board ensures the player has immediate valid moves
      // 1 = Gold, 2 = Silver, 3 = Bronze
      const initialLayout = [
        [2, 3, 2, 1, 3],
        [3, 1, 3, 2, 2],
        [2, 1, 2, 3, 1],
        [1, 3, 1, 1, 2], // Swapping (2,1)[Gold] down to (3,1) creates a Match-4
        [3, 2, 3, 2, 3],
      ];

      // --- ASSET GENERATION ---
      const textures = {};

      function createTextures() {
        // 1. Background Damask Pattern
        const damaskCanvas = document.createElement("canvas");
        damaskCanvas.width = 128;
        damaskCanvas.height = 128;
        const ctx = damaskCanvas.getContext("2d");
        ctx.fillStyle = "#2a0005";
        ctx.fillRect(0, 0, 128, 128);
        ctx.strokeStyle = "#3d0008";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(64, 0);
        ctx.lineTo(128, 64);
        ctx.lineTo(64, 128);
        ctx.lineTo(0, 64);
        ctx.closePath();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(64, 64, 24, 0, Math.PI * 2);
        ctx.stroke();
        textures.bg = PIXI.Texture.from(damaskCanvas);

        // 2. Faceted Gems
        function createGem(colors, sides, angleOffset = 0, isDiamond = false) {
          const g = new PIXI.Graphics();
          const cx = 32,
            cy = 32,
            r = 28;

          // Shadow
          g.beginFill(0x000000, 0.4);
          const shadowPoints = [];
          for (let i = 0; i < sides; i++) {
            const a = angleOffset + (i / sides) * Math.PI * 2;
            shadowPoints.push(
              cx + Math.cos(a) * r + 4,
              cy + Math.sin(a) * r + 8,
            );
          }
          g.drawPolygon(shadowPoints);
          g.endFill();

          // Facets
          for (let i = 0; i < sides; i++) {
            const a1 = angleOffset + (i / sides) * Math.PI * 2;
            const a2 = angleOffset + ((i + 1) / sides) * Math.PI * 2;
            const x1 = cx + Math.cos(a1) * r;
            const y1 = cy + Math.sin(a1) * r;
            const x2 = cx + Math.cos(a2) * r;
            const y2 = cy + Math.sin(a2) * r;

            g.beginFill(colors[i % colors.length]);
            g.drawPolygon([cx, cy, x1, y1, x2, y2]);
            g.endFill();

            // Inner lines for extra faceted look
            g.lineStyle(1, 0xffffff, 0.2);
            g.moveTo(cx, cy);
            g.lineTo(x1, y1);
            g.lineTo(x2, y2);
          }

          // Central flat table
          g.lineStyle(0);
          g.beginFill(colors[0], 0.5);
          const tablePoints = [];
          for (let i = 0; i < sides; i++) {
            const a = angleOffset + (i / sides) * Math.PI * 2;
            tablePoints.push(
              cx + Math.cos(a) * r * 0.5,
              cy + Math.sin(a) * r * 0.5,
            );
          }
          g.drawPolygon(tablePoints);
          g.endFill();

          // Glint/Diamond Star
          if (isDiamond) {
            g.beginFill(0xffffff, 0.9);
            const sr = r * 0.7;
            const mr = r * 0.15;
            g.drawPolygon([
              cx,
              cy - sr,
              cx + mr,
              cy - mr,
              cx + sr,
              cy,
              cx + mr,
              cy + mr,
              cx,
              cy + sr,
              cx - mr,
              cy + mr,
              cx - sr,
              cy,
              cx - mr,
              cy - mr,
            ]);
            g.endFill();
          } else {
            g.beginFill(0xffffff, 0.6);
            g.drawCircle(cx - r * 0.35, cy - r * 0.35, r * 0.15);
            g.endFill();
          }
          return app.renderer.generateTexture(g);
        }

        // Diamond (Ice Blue/White Brilliant Cut)
        textures.coin1 = createGem(
          [
            0xffffff, 0xe0f7fa, 0xb2ebf2, 0x80deea, 0x4dd0e1, 0x26c6da,
            0x00bcd4, 0x00acc1,
          ],
          8,
          0,
          true,
        );
        // Ruby (Deep Red Diamond Cut)
        textures.coin2 = createGem(
          [0xff5252, 0xff1744, 0xd50000, 0x8e0000],
          4,
          Math.PI / 4,
          false,
        );
        // Emerald (Rich Green Hexagon)
        textures.coin3 = createGem(
          [0x69f0ae, 0x00e676, 0x00c853, 0x009624, 0x00e676, 0x00c853],
          6,
          0,
          false,
        );

        // 3. Grid Cell (Velvet indent)
        const cellGfx = new PIXI.Graphics();
        cellGfx
          .beginFill(0x110000, 0.6)
          .drawRoundedRect(0, 0, TILE_SIZE, TILE_SIZE, 12)
          .endFill();
        textures.cell = app.renderer.generateTexture(cellGfx);

        // 4. Spark Particle (Gem Shard)
        const sparkGfx = new PIXI.Graphics();
        sparkGfx
          .beginFill(0xffffff)
          .drawPolygon([0, -4, 4, 0, 0, 4, -4, 0])
          .endFill();
        textures.spark = app.renderer.generateTexture(sparkGfx);

        // 5. Hand Cursor
        const handGfx = new PIXI.Graphics();
        handGfx.beginFill(0xffffff, 0.2).drawCircle(20, 20, 20).endFill();
        handGfx.beginFill(0xffffff, 0.9).drawCircle(20, 20, 8).endFill();
        textures.hand = app.renderer.generateTexture(handGfx);
      }

      createTextures();

      // --- VISUAL ELEMENTS ---

      // Background (Tiling Damask Pattern)
      const bgSprite = new PIXI.TilingSprite(textures.bg, W(), H());
      layers.bg.addChild(bgSprite);

      // Grain Texture Overlay (Calculated Imperfection)
      const grainGfx = new PIXI.Graphics();
      for (let i = 0; i < 1000; i++) {
        grainGfx.beginFill(0xffffff, Math.random() * 0.05);
        grainGfx.drawRect(Math.random() * DW, Math.random() * DH, 2, 2);
        grainGfx.endFill();
      }
      const grainTex = app.renderer.generateTexture(grainGfx);
      const grain = new PIXI.TilingSprite(grainTex, W(), H());
      grain.blendMode = PIXI.BLEND_MODES.OVERLAY;
      layers.fx.addChild(grain);

      // Game Board Container
      const boardCon = new PIXI.Container();
      // Lock hit area strictly to the board to prevent rogue touches
      boardCon.hitArea = new PIXI.Rectangle(0, 0, BOARD_W, BOARD_H);
      layers.mid.addChild(boardCon);

      // UI - Progress Bar
      const progressCon = new PIXI.Container();
      const barBg = new PIXI.Graphics()
        .beginFill(0x000000, 0.5)
        .drawRoundedRect(0, 0, 200, 16, 8)
        .endFill();
      const barFill = new PIXI.Graphics()
        .beginFill(0xffd700)
        .drawRoundedRect(0, 0, 200, 16, 8)
        .endFill();

      // Use mask to prevent rounded corners from distorting/overflowing on scale
      const barMask = new PIXI.Graphics()
        .beginFill(0xffffff)
        .drawRect(0, 0, 200, 16)
        .endFill();
      barMask.width = 0; // Starts empty
      barFill.mask = barMask;

      progressCon.addChild(barBg, barFill, barMask);
      layers.ui.addChild(progressCon);

      const titleTxt = new PIXI.Text("ROYAL TREASURY", {
        fontFamily: "Arial Black",
        fontSize: 28,
        fill: 0xffd700,
        dropShadow: true,
        dropShadowDistance: 2,
        dropShadowAlpha: 0.5,
        letterSpacing: 2,
      });
      titleTxt.anchor.set(0.5);
      layers.ui.addChild(titleTxt);

      const scoreTxt = new PIXI.Text("SCORE: 0", {
        fontFamily: "Arial Black",
        fontSize: 22,
        fill: 0xffffff,
        dropShadow: true,
        dropShadowDistance: 2,
        dropShadowAlpha: 0.5,
      });
      scoreTxt.anchor.set(0.5);
      layers.ui.addChild(scoreTxt);

      const levelTxt = new PIXI.Text("LEVEL 1", {
        fontFamily: "Arial Black",
        fontSize: 16,
        fill: 0xffaa00,
        letterSpacing: 2,
        dropShadow: true,
        dropShadowDistance: 2,
        dropShadowAlpha: 0.5,
      });
      levelTxt.anchor.set(0.5);
      layers.ui.addChild(levelTxt);

      // UI - Mute Button
      const muteBtn = new PIXI.Container();
      const muteBg = new PIXI.Graphics()
        .beginFill(0x000000, 0.4)
        .drawCircle(0, 0, 20)
        .endFill();
      const muteTxt = new PIXI.Text("🔊", { fontSize: 20 });
      muteTxt.anchor.set(0.5);
      muteBtn.addChild(muteBg, muteTxt);
      muteBtn.interactive = true;
      muteBtn.cursor = "pointer";
      muteBtn.on("pointerdown", () => {
        audio.resume(); // Ensure context is unlocked
        const muted = audio.toggleMute();
        muteTxt.text = muted ? "🔇" : "🔊";
      });
      layers.ui.addChild(muteBtn);

      // Tutorial Element
      const hand = new PIXI.Sprite(textures.hand);
      hand.anchor.set(0.5);
      hand.alpha = 0;
      layers.tutorial.addChild(hand);

      // --- PARTICLE ENGINE (Juice) ---
      class Particle {
        constructor() {
          this.sprite = new PIXI.Sprite(textures.spark);
          this.sprite.anchor.set(0.5);
          this.sprite.blendMode = PIXI.BLEND_MODES.ADD;
          this.sprite.visible = false;
          layers.fx.addChild(this.sprite);
        }
        reset(x, y, color = 0xffd700, speedScale = 1) {
          this.sprite.x = x;
          this.sprite.y = y;
          this.vx = (Math.random() - 0.5) * 15 * speedScale;
          this.vy = (Math.random() - 0.5) * 15 * speedScale - 2;
          this.life = 1.0;
          this.decay = 0.015 + Math.random() * 0.02;
          this.sprite.scale.set(Math.random() * 0.8 + 0.4);
          this.sprite.tint = color;
          this.sprite.visible = true;
        }
        update(delta) {
          if (!this.sprite.visible) return;
          this.sprite.x += this.vx * delta;
          this.sprite.y += this.vy * delta;
          this.vy += 0.3 * delta; // gravity
          this.life -= this.decay * delta;
          this.sprite.alpha = Math.max(0, this.life);
          if (this.life <= 0) this.sprite.visible = false;
        }
      }
      const pool = Array.from({ length: 100 }, () => new Particle());

      function burst(x, y, count = 15, color = 0xffd700, speedScale = 1) {
        let n = 0;
        for (const p of pool) {
          if (!p.sprite.visible) {
            p.reset(x, y, color, speedScale);
            if (++n >= count) break;
          }
        }
      }

      function spawnFloatingText(x, y, text, color) {
        const t = new PIXI.Text(text, {
          fontFamily: "Arial Black",
          fontSize: 32,
          fill: color,
          stroke: 0x000000,
          strokeThickness: 5,
          dropShadow: true,
          dropShadowDistance: 3,
        });
        t.anchor.set(0.5);
        t.x = x;
        t.y = y;
        t.scale.set(0);
        layers.fx.addChild(t);

        gsap
          .timeline()
          .to(t.scale, { x: 1.2, y: 1.2, duration: 0.2, ease: "back.out(2)" })
          .to(t.scale, { x: 1, y: 1, duration: 0.1 })
          .to(t, {
            y: y - 80,
            alpha: 0,
            duration: 0.6,
            delay: 0.4,
            ease: "power2.in",
            onComplete: () => t.destroy(),
          });
      }

      // --- CORE GAME LOGIC ---

      function initBoard() {
        // Add Chest border behind the board
        const chestBg = new PIXI.Graphics();
        // Dark velvet interior
        chestBg
          .beginFill(0x1a0005)
          .drawRoundedRect(-20, -20, BOARD_W + 40, BOARD_H + 40, 24)
          .endFill();
        // Gold Rim
        chestBg.lineStyle(10, 0xd4af37, 1);
        chestBg.drawRoundedRect(-20, -20, BOARD_W + 40, BOARD_H + 40, 24);
        // Inner shadow
        chestBg.lineStyle(6, 0x000000, 0.7);
        chestBg.drawRoundedRect(-15, -15, BOARD_W + 30, BOARD_H + 30, 20);

        // Wood/Metal corner rivets
        chestBg.lineStyle(0).beginFill(0x8b4513);
        chestBg.drawCircle(-20, -20, 8);
        chestBg.drawCircle(BOARD_W + 20, -20, 8);
        chestBg.drawCircle(-20, BOARD_H + 20, 8);
        chestBg.drawCircle(BOARD_W + 20, BOARD_H + 20, 8);
        chestBg.endFill();

        boardCon.addChild(chestBg);

        for (let r = 0; r < ROWS; r++) {
          board[r] = [];
          for (let c = 0; c < COLS; c++) {
            // Draw background cell
            const cell = new PIXI.Sprite(textures.cell);
            cell.x = c * (TILE_SIZE + PADDING);
            cell.y = r * (TILE_SIZE + PADDING);
            boardCon.addChild(cell);

            board[r][c] = { type: 0, sprite: null };
          }
        }

        // Staggered drop-in of initial layout
        let delayCounter = 0;
        for (let r = ROWS - 1; r >= 0; r--) {
          for (let c = 0; c < COLS; c++) {
            const type = initialLayout[r][c];
            spawnCoin(r, c, type, delayCounter * 0.04);
            delayCounter++;
          }
        }

        // Unlock board after initial drop
        gsap.delayedCall(1.2, () => {
          isAnimating = false;
          phase = "play";
          showTutorial();
        });
      }

      function spawnCoin(r, c, type, delay = 0) {
        const sprite = new PIXI.Sprite(textures[`coin${type}`]);
        sprite.anchor.set(0.5);
        // Origin is center of cell
        const targetX = c * (TILE_SIZE + PADDING) + TILE_SIZE / 2;
        const targetY = r * (TILE_SIZE + PADDING) + TILE_SIZE / 2;

        sprite.x = targetX;
        sprite.y = targetY - 400; // Drop from above
        sprite.alpha = 0;
        boardCon.addChild(sprite);

        board[r][c] = { type, sprite };

        // Intentional imperfection: slight random rotation and scale bounce
        sprite.rotation = (Math.random() - 0.5) * 0.2;

        gsap.to(sprite, {
          y: targetY,
          alpha: 1,
          duration: 0.5,
          delay: delay,
          ease: "back.out(1.2)",
          onComplete: () => {
            // Settle wobble
            gsap.to(sprite.scale, {
              x: 1.05,
              y: 0.95,
              duration: 0.1,
              yoyo: true,
              repeat: 1,
            });
          },
        });
      }

      // --- INTERACTION ---

      boardCon.interactive = true;
      boardCon.on("pointerdown", onDragStart);
      boardCon.on("pointermove", onDragMove);
      boardCon.on("pointerup", onDragEnd);
      boardCon.on("pointerupoutside", onDragEnd);

      function onDragStart(e) {
        if (isAnimating || phase !== "play") return;
        audio.resume(); // Unlock audio on first user gesture
        idleTimer = 0;
        hideTutorial();

        const pos = e.data.getLocalPosition(boardCon);
        const c = Math.floor(pos.x / (TILE_SIZE + PADDING));
        const r = Math.floor(pos.y / (TILE_SIZE + PADDING));

        if (
          r >= 0 &&
          r < ROWS &&
          c >= 0 &&
          c < COLS &&
          board[r][c].type !== 0
        ) {
          startSwipe = { r, c, x: pos.x, y: pos.y };

          const startObj = board[r][c];
          if (startObj.sprite) {
            // Bring dragged coin to front
            boardCon.addChild(startObj.sprite);
            audio.playTone(600, "sine", 0.1, 0.1, 800); // Satisfying pickup blip
            // Anticipation squeeze and lift to feel "picked up"
            gsap.to(startObj.sprite.scale, { x: 1.2, y: 1.2, duration: 0.1 });
            startObj.sprite.alpha = 0.9;
          }
        }
      }

      function onDragMove(e) {
        if (!startSwipe || isAnimating || phase !== "play") return;

        const pos = e.data.getLocalPosition(boardCon);
        const dx = pos.x - startSwipe.x;
        const dy = pos.y - startSwipe.y;

        const startObj = board[startSwipe.r][startSwipe.c];
        if (!startObj || !startObj.sprite) return;

        // Lock dragging to primary axis to feel like a strict grid slider (no resistance)
        let visualDx = 0;
        let visualDy = 0;
        if (Math.abs(dx) > Math.abs(dy)) {
          visualDx = Math.max(-TILE_SIZE, Math.min(TILE_SIZE, dx));
        } else {
          visualDy = Math.max(-TILE_SIZE, Math.min(TILE_SIZE, dy));
        }

        const originX = startSwipe.c * (TILE_SIZE + PADDING) + TILE_SIZE / 2;
        const originY = startSwipe.r * (TILE_SIZE + PADDING) + TILE_SIZE / 2;

        startObj.sprite.x = originX + visualDx;
        startObj.sprite.y = originY + visualDy;
      }

      function onDragEnd(e) {
        if (!startSwipe || isAnimating || phase !== "play") {
          startSwipe = null;
          return;
        }

        const pos = e.data.getLocalPosition(boardCon);
        const dx = pos.x - startSwipe.x;
        const dy = pos.y - startSwipe.y;

        const startObj = board[startSwipe.r][startSwipe.c];
        const originX = startSwipe.c * (TILE_SIZE + PADDING) + TILE_SIZE / 2;
        const originY = startSwipe.r * (TILE_SIZE + PADDING) + TILE_SIZE / 2;

        if (startObj && startObj.sprite) {
          // Restore scale and alpha
          gsap.to(startObj.sprite.scale, {
            x: 1,
            y: 1,
            duration: 0.15,
            ease: "back.out(2)",
          });
          startObj.sprite.alpha = 1.0;
        }

        // Determine swipe direction if distance > threshold
        if (
          Math.abs(dx) > TILE_SIZE * 0.35 ||
          Math.abs(dy) > TILE_SIZE * 0.35
        ) {
          let dirR = 0,
            dirC = 0;
          if (Math.abs(dx) > Math.abs(dy)) {
            dirC = dx > 0 ? 1 : -1;
          } else {
            dirR = dy > 0 ? 1 : -1;
          }

          attemptSwap(
            startSwipe.r,
            startSwipe.c,
            startSwipe.r + dirR,
            startSwipe.c + dirC,
          );
        } else {
          // Snap back if threshold not met
          if (startObj && startObj.sprite) {
            audio.playTone(300, "triangle", 0.15, 0.1, 150); // Dull thud for a failed move
            gsap.to(startObj.sprite, {
              x: originX,
              y: originY,
              duration: 0.2,
              ease: "back.out(2)",
            });
          }
        }
        startSwipe = null;
      }

      function attemptSwap(r1, c1, r2, c2) {
        if (r2 < 0 || r2 >= ROWS || c2 < 0 || c2 >= COLS) return;
        isAnimating = true;

        const obj1 = board[r1][c1];
        const obj2 = board[r2][c2];

        // Logical swap
        board[r1][c1] = obj2;
        board[r2][c2] = obj1;

        const targetX1 = c2 * (TILE_SIZE + PADDING) + TILE_SIZE / 2;
        const targetY1 = r2 * (TILE_SIZE + PADDING) + TILE_SIZE / 2;
        const targetX2 = c1 * (TILE_SIZE + PADDING) + TILE_SIZE / 2;
        const targetY2 = r1 * (TILE_SIZE + PADDING) + TILE_SIZE / 2;

        // Visual swap (snappy juice)
        gsap.to(obj1.sprite, {
          x: targetX1,
          y: targetY1,
          duration: 0.2,
          ease: "back.out(1.5)",
        });
        gsap.to(obj2.sprite, {
          x: targetX2,
          y: targetY2,
          duration: 0.2,
          ease: "back.out(1.5)",
          onComplete: () => {
            const matches = checkMatches();
            if (matches.length > 0) {
              processMatches(matches);
            } else {
              // Swap back if invalid
              board[r1][c1] = obj1;
              board[r2][c2] = obj2;
              gsap.to(obj1.sprite, {
                x: targetX2,
                y: targetY2,
                duration: 0.2,
                ease: "power2.out",
              });
              gsap.to(obj2.sprite, {
                x: targetX1,
                y: targetY1,
                duration: 0.2,
                ease: "power2.out",
                onComplete: () => (isAnimating = false),
              });
            }
          },
        });
      }

      function checkMatches() {
        const matched = new Set();

        // Horizontal
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS - 2; c++) {
            let t = board[r][c].type;
            if (
              t !== 0 &&
              t === board[r][c + 1].type &&
              t === board[r][c + 2].type
            ) {
              matched.add(`${r},${c}`);
              matched.add(`${r},${c + 1}`);
              matched.add(`${r},${c + 2}`);
            }
          }
        }
        // Vertical
        for (let c = 0; c < COLS; c++) {
          for (let r = 0; r < ROWS - 2; r++) {
            let t = board[r][c].type;
            if (
              t !== 0 &&
              t === board[r + 1][c].type &&
              t === board[r + 2][c].type
            ) {
              matched.add(`${r},${c}`);
              matched.add(`${r + 1},${c}`);
              matched.add(`${r + 2},${c}`);
            }
          }
        }
        return Array.from(matched).map((s) => {
          const p = s.split(",");
          return { r: +p[0], c: +p[1] };
        });
      }

      function processMatches(matches) {
        matchCount++;
        // Chord pitch rises as matches stack up!
        audio.playTone(
          600 + matchCount * 150,
          "square",
          0.3,
          0.15,
          1000 + matchCount * 200,
        );

        // Add Score & Floating Text
        score += matches.length * 100 * matchCount;
        scoreTxt.text = `SCORE: ${score}`;
        gsap.fromTo(
          scoreTxt.scale,
          { x: scoreTxt.scale.x * 1.5, y: scoreTxt.scale.y * 1.5 },
          { x: scoreTxt.scale.x, y: scoreTxt.scale.y, duration: 0.3 },
        );

        // Determine center of match for text spawn
        let cx = 0,
          cy = 0;
        matches.forEach((m) => {
          cx += m.c * (TILE_SIZE + PADDING) + TILE_SIZE / 2;
          cy += m.r * (TILE_SIZE + PADDING) + TILE_SIZE / 2;
        });
        cx /= matches.length;
        cy /= matches.length;
        const globalPos = boardCon.toGlobal({ x: cx, y: cy });

        let comboWord = "MATCH!";
        if (matches.length === 4) comboWord = "4-IN-A-ROW!";
        if (matches.length >= 5) comboWord = "EPIC COMBO!";
        if (matchCount > 1) comboWord = `${matchCount}X COMBO!`;

        spawnFloatingText(globalPos.x, globalPos.y, comboWord, 0xffd700);

        const targetWidth = Math.min((matchCount / 3) * 200, 200);
        // Animate the mask instead of the bar graphic to prevent corner stretching
        gsap.to(barMask, {
          width: targetWidth,
          duration: 0.4,
          ease: "power2.out",
        });

        let burstDelay = 0;

        matches.forEach(({ r, c }, i) => {
          const obj = board[r][c];
          const t = obj.type;
          obj.type = 0; // clear logical

          // Staggered pop
          gsap.to(obj.sprite.scale, {
            x: 1.3,
            y: 1.3,
            duration: 0.1,
            delay: i * 0.05,
            yoyo: true,
            repeat: 1,
            onComplete: () => {
              const globalPos = boardCon.toGlobal(obj.sprite.position);
              const color = t === 1 ? 0xffd700 : t === 2 ? 0xffffff : 0xffaa66;
              burst(globalPos.x, globalPos.y, 15, color);
              obj.sprite.destroy();
              obj.sprite = null;
            },
          });
          burstDelay = i * 0.05;
        });

        // Screen Shake juice
        gsap.to(app.stage, {
          x: (Math.random() - 0.5) * 10,
          y: (Math.random() - 0.5) * 10,
          duration: 0.05,
          yoyo: true,
          repeat: 5,
          ease: "linear",
          delay: burstDelay,
          onComplete: () => {
            app.stage.position.set(0, 0);
            applyGravity();
          },
        });
      }

      function applyGravity() {
        let longestDrop = 0;

        for (let c = 0; c < COLS; c++) {
          let emptySpaces = 0;
          for (let r = ROWS - 1; r >= 0; r--) {
            if (board[r][c].type === 0) {
              emptySpaces++;
            } else if (emptySpaces > 0) {
              // Move logic
              board[r + emptySpaces][c] = board[r][c];
              board[r][c] = { type: 0, sprite: null };

              // Move visual
              const sprite = board[r + emptySpaces][c].sprite;
              const targetY =
                (r + emptySpaces) * (TILE_SIZE + PADDING) + TILE_SIZE / 2;
              gsap.to(sprite, {
                y: targetY,
                duration: 0.3,
                ease: "bounce.out",
              });
              longestDrop = Math.max(longestDrop, 0.3);
            }
          }

          // Fill top
          for (let i = 0; i < emptySpaces; i++) {
            const r = emptySpaces - 1 - i;
            // Heavily weight towards gold to ensure fever cascade is beautiful
            const type = Math.random() > 0.6 ? 1 : Math.random() > 0.5 ? 2 : 3;
            spawnCoin(r, c, type, i * 0.05);
            longestDrop = Math.max(longestDrop, 0.3 + i * 0.05);
          }
        }

        gsap.delayedCall(longestDrop + 0.1, () => {
          const newMatches = checkMatches();
          if (newMatches.length > 0) {
            processMatches(newMatches);
          } else {
            // Cascade over. Check arc state.
            if (matchCount >= 3 && phase !== "fever" && phase !== "endcard") {
              triggerFever();
            } else {
              isAnimating = false;
              idleTimer = 0;
            }
          }
        });
      }

      // --- FEVER MODE (Peak Emotional Moment) ---
      function triggerFever() {
        phase = "fever";
        isAnimating = true;

        audio.playTone(400, "sawtooth", 1.0, 0.2, 2000); // Rising Jackpot Siren

        // Golden flash over screen
        const flash = new PIXI.Graphics()
          .beginFill(0xffd700, 0.4)
          .drawRect(0, 0, W(), H())
          .endFill();
        flash.blendMode = PIXI.BLEND_MODES.ADD;
        layers.fx.addChild(flash);
        gsap.to(flash, {
          alpha: 0,
          duration: 1,
          onComplete: () => flash.destroy(),
        });

        // Tint background warm
        gsap.to(bgSprite, { pixi: { tint: 0xff3300 }, duration: 1 });

        let delay = 0;
        // Turn all remaining coins to gold and burst them
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS; c++) {
            const obj = board[r][c];
            if (obj.sprite) {
              gsap.to(obj.sprite.scale, {
                x: 1.4,
                y: 1.4,
                duration: 0.1,
                delay: delay,
                yoyo: true,
                repeat: 1,
                onComplete: () => {
                  const globalPos = boardCon.toGlobal(obj.sprite.position);
                  burst(globalPos.x, globalPos.y, 20, 0xffd700, 1.5);
                  obj.sprite.destroy();
                },
              });
              delay += 0.04; // Rapid cascade rhythm
            }
          }
        }

        // Heavy shake
        gsap.to(app.stage, {
          x: 8,
          y: 8,
          duration: 0.05,
          yoyo: true,
          repeat: Math.floor(delay / 0.05),
          ease: "rough",
          onComplete: () => {
            app.stage.position.set(0, 0);
            gsap.delayedCall(0.8, showEndcard); // Wait 800ms at peak before transition
          },
        });
      }

      // --- TUTORIAL BEATS ---
      let tutTween = null;
      function showTutorial() {
        if (phase !== "play") return;

        // Hand points to the guaranteed first move: (2,1) dragged down to (3,1)
        const startX = 1 * (TILE_SIZE + PADDING) + TILE_SIZE / 2;
        const startY = 2 * (TILE_SIZE + PADDING) + TILE_SIZE / 2;
        const endY = 3 * (TILE_SIZE + PADDING) + TILE_SIZE / 2;

        hand.position = boardCon.toGlobal(new PIXI.Point(startX, startY));
        const endPos = boardCon.toGlobal(new PIXI.Point(startX, endY));

        tutTween = gsap
          .timeline({ repeat: -1, repeatDelay: 0.5 })
          .to(hand, { alpha: 1, duration: 0.3 })
          .to(hand, { y: endPos.y, duration: 0.8, ease: "power2.inOut" })
          .to(hand, { alpha: 0, duration: 0.2 });
      }

      function hideTutorial() {
        if (tutTween) tutTween.kill();
        gsap.to(hand, { alpha: 0, duration: 0.2 });
      }

      // --- END CARD ---
      function createCTA() {
        const btn = new PIXI.Container();
        const bg = new PIXI.Graphics()
          .beginFill(0xffaa00)
          .drawRoundedRect(-120, -32, 240, 64, 32)
          .endFill();

        // Glint effect inside CTA (Material Surprise 2)
        const glint = new PIXI.Graphics()
          .beginFill(0xffffff, 0.4)
          .drawRect(-10, -40, 20, 80)
          .endFill();
        glint.rotation = 0.5;
        glint.mask = new PIXI.Graphics()
          .beginFill(0xffaa00)
          .drawRoundedRect(-120, -32, 240, 64, 32)
          .endFill();
        btn.addChild(bg, glint.mask, glint);

        const txt = new PIXI.Text("CLAIM REWARD!", {
          fontFamily: "Arial Black",
          fontSize: 22,
          fill: 0x331100,
          fontWeight: "900",
        });
        txt.anchor.set(0.5);
        btn.addChild(txt);

        // Breathing pulse
        gsap.to(btn.scale, {
          x: 1.05,
          y: 1.05,
          duration: 0.8,
          yoyo: true,
          repeat: -1,
          ease: "sine.inOut",
        });

        // Glint sweep
        gsap.fromTo(
          glint,
          { x: -140 },
          {
            x: 140,
            duration: 1.5,
            repeat: -1,
            repeatDelay: 2,
            ease: "power1.inOut",
          },
        );

        btn.interactive = true;
        btn.cursor = "pointer";
        btn.on("pointerdown", () => {
          gsap.to(btn.scale, {
            x: 0.95,
            y: 0.95,
            duration: 0.1,
            yoyo: true,
            repeat: 1,
          });
          onInstall();
        });
        return btn;
      }

      function showEndcard() {
        phase = "endcard";
        onFinish();
        layers.endcard.visible = true;

        // Triumphant Fanfare chord
        audio.playTone(523.25, "square", 1.5, 0.15); // C
        audio.playTone(659.25, "square", 1.5, 0.15); // E
        audio.playTone(783.99, "square", 1.5, 0.15); // G

        const vignette = new PIXI.Graphics()
          .beginFill(0x000000, 0.85)
          .drawRect(0, 0, W(), H())
          .endFill();
        vignette.alpha = 0;
        layers.endcard.addChild(vignette);

        // Huge decorative chest/coin cluster (reusing textures)
        const icon = new PIXI.Sprite(textures.coin1);
        icon.anchor.set(0.5);
        icon.scale.set(3);
        icon.y = H() * 0.35;
        icon.x = W() * 0.5;
        icon.alpha = 0;
        layers.endcard.addChild(icon);

        const hl = new PIXI.Text("JACKPOT UNLOCKED", {
          fontFamily: "Arial Black",
          fontSize: 32,
          fill: 0xffd700,
          dropShadow: true,
          dropShadowDistance: 3,
          dropShadowAlpha: 0.8,
        });
        hl.anchor.set(0.5);
        hl.x = W() * 0.5;
        hl.y = H() * 0.55;
        hl.alpha = 0;
        layers.endcard.addChild(hl);

        const cta = createCTA();
        cta.x = W() * 0.5;
        cta.y = H() * 0.75;
        cta.alpha = 0;
        layers.endcard.addChild(cta);

        // Staggered entrance
        const tl = gsap.timeline();
        tl.to(vignette, { alpha: 1, duration: 0.6 })
          .to(
            icon,
            { alpha: 1, y: H() * 0.4, duration: 0.8, ease: "back.out(1.2)" },
            "-=0.2",
          )
          .to(
            hl,
            { alpha: 1, y: H() * 0.58, duration: 0.6, ease: "back.out(1)" },
            "-=0.5",
          )
          .to(cta, { alpha: 1, duration: 0.5 }, "-=0.3");
      }

      // --- LAYOUT & LOOP ---

      function repositionAll() {
        const sw = W();
        const sh = H();

        bgSprite.width = sw;
        bgSprite.height = sh;
        grain.width = sw;
        grain.height = sh;

        // Scale board to fit on smaller screens perfectly
        const maxBoardWidth = sw * 0.9;
        const maxBoardHeight = sh * 0.55;
        let boardScale = Math.min(
          maxBoardWidth / BOARD_W,
          maxBoardHeight / BOARD_H,
        );
        boardScale = Math.min(1.1, boardScale); // Limit max scale

        boardCon.scale.set(boardScale);
        boardCon.x = (sw - BOARD_W * boardScale) / 2;
        boardCon.y = sh * 0.5 - BOARD_H * boardScale * 0.15;

        // UI Scaling
        const uiScale = Math.min(1, sw / 380);
        progressCon.scale.set(uiScale);
        progressCon.x = (sw - 200 * uiScale) / 2;
        progressCon.y = Math.max(40, sh * 0.08);

        titleTxt.scale.set(uiScale);
        titleTxt.x = sw / 2;
        titleTxt.y = progressCon.y + 35 * uiScale;

        scoreTxt.scale.set(uiScale);
        scoreTxt.x = sw / 2;
        scoreTxt.y = titleTxt.y + 30 * uiScale;

        levelTxt.scale.set(uiScale);
        levelTxt.x = sw / 2;
        levelTxt.y = progressCon.y - 20 * uiScale;

        muteBtn.scale.set(uiScale);
        muteBtn.x = sw - 30 * uiScale - 10;
        muteBtn.y = progressCon.y + 8 * uiScale;

        // Ensure tutorial hand snaps correctly on resize if active
        if (phase === "play" && tutTween && tutTween.isActive()) {
          hideTutorial();
          gsap.delayedCall(0.5, showTutorial);
        }
      }

      window.addEventListener("resize", () => {
        app.renderer.resize(window.innerWidth, window.innerHeight);
        repositionAll();
      });

      app.ticker.add((delta) => {
        elapsed += delta;

        audio.update(); // Keep the synth sequencer running

        // Update juice particles
        pool.forEach((p) => p.update(delta));

        // Ambient grain movement
        grain.tilePosition.x += 0.5 * delta;
        grain.tilePosition.y += 0.5 * delta;

        // Idle tutorial trigger
        if (phase === "play" && !isAnimating) {
          idleTimer += delta;
          if (idleTimer > 150 && (!tutTween || !tutTween.isActive())) {
            // ~2.5 seconds at 60fps
            showTutorial();
          }
        }

        // Ambient floating for coins during play phase
        if (phase === "play" && !isAnimating) {
          const time = elapsed * 0.05;
          for (let r = 0; r < ROWS; r++) {
            for (let c = 0; c < COLS; c++) {
              const s = board[r][c].sprite;
              const type = board[r][c].type;
              if (
                s &&
                (!startSwipe || startSwipe.r !== r || startSwipe.c !== c)
              ) {
                // skip dragged coin
                const originY = r * (TILE_SIZE + PADDING) + TILE_SIZE / 2;
                // Polyrhythmic float (prime ratios based on grid pos)
                s.y = originY + Math.sin(time + r * 3.1 + c * 4.7) * 2;

                // High-value item (Diamond) spins/pulses
                if (type === 1) {
                  s.rotation = Math.sin(time * 0.5 + c) * 0.15; // Gentle wiggle
                  s.scale.set(1 + Math.sin(time * 1.5 + r) * 0.08); // Breathe
                } else {
                  s.rotation = 0;
                  s.scale.set(1);
                }

                // Active State Glow (Hinting move)
                // If tutorial is active, pulse the involved gems
                if (idleTimer > 150) {
                  // The valid move is row 3 gems: (3,0), (3,2), (3,3) and the swappable (2,1)
                  if (
                    (r === 2 && c === 1) ||
                    (r === 3 && (c === 0 || c === 2 || c === 3))
                  ) {
                    s.scale.set(
                      (type === 1 ? 1.08 : 1) + Math.sin(time * 3) * 0.1,
                    );
                  }
                }
              }
            }
          }
        }

        // Endcard ambient FX
        if (phase === "endcard" && Math.random() < 0.05) {
          burst(Math.random() * W(), -20, 1, 0xffd700, 0.5); // Light gold rain
        }
      });

      // Boot
      repositionAll();
      initBoard(); // Starts hook -> drops coins -> enters play phase

  return {
    resize(nextWidth, nextHeight) {
      app.renderer.resize(nextWidth, nextHeight);
      repositionAll();
    },
    pause() {
      app.ticker.stop();
    },
    resume() {
      app.ticker.start();
    },
    volume(value) {
      if (audio.supported) audio.master.gain.value = audio.muted ? 0 : 0.2 * value;
    },
    finish() {
      if (phase !== 'endcard') showEndcard();
    },
    destroy() {
      app.destroy(true);
    }
  };
}
