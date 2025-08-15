import React, { useEffect, useRef, useState } from "react";

// 🎮 Arcade Dodger — petit jeu d'esquive en React + <canvas>
// Contrôles: ← → (ou A/D). Mobile: appuie à gauche/droite de l'écran.
// Objectif: éviter les météorites, ramasser des étoiles. Le jeu accélère progressivement.

export default function ArcadeDodger() {
  // --- UI State ---
  const [state, setState] = useState("menu"); // menu | play | pause | gameover
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [difficulty, setDifficulty] = useState(1); // 0.5 à 2.0
  const runningRef = useRef(false);

  // --- Canvas & Game State ---
  const canvasRef = useRef(null);
  const rafRef = useRef(0);
  const tPrevRef = useRef(0);
  const inputRef = useRef({ left: false, right: false });
  const gameRef = useRef(null);
  const pointerRef = useRef({ active: false, x: 0 });

  // --- Helpers ---
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const dist2 = (x1, y1, x2, y2) => {
    const dx = x1 - x2, dy = y1 - y2; return dx * dx + dy * dy;
  };

  // --- Init / Resize ---
  useEffect(() => {
    const canvas = canvasRef.current;
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    const resize = () => {
      const parent = canvas.parentElement;
      const w = parent.clientWidth;
      const h = Math.max(420, Math.min(720, Math.round(parent.clientWidth * 0.6)));
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = w + "px";
      canvas.style.height = h + "px";
      const ctx = canvas.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Adapter le monde
      if (gameRef.current) {
        gameRef.current.worldW = w;
        gameRef.current.worldH = h;
      }
      drawSplash();
    };
    window.addEventListener("resize", resize);
    resize();
    return () => window.removeEventListener("resize", resize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- Input clavier ---
  useEffect(() => {
    const onDown = (e) => {
      if (["ArrowLeft", "a", "A", "q", "Q"].includes(e.key)) inputRef.current.left = true;
      if (["ArrowRight", "d", "D"].includes(e.key)) inputRef.current.right = true;
      if (e.key === " " && (state === "menu" || state === "gameover")) startGame();
      if (e.key === "p" || e.key === "P") togglePause();
    };
    const onUp = (e) => {
      if (["ArrowLeft", "a", "A", "q", "Q"].includes(e.key)) inputRef.current.left = false;
      if (["ArrowRight", "d", "D"].includes(e.key)) inputRef.current.right = false;
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, [state]);

  // --- Input tactile / souris ---
  useEffect(() => {
    const canvas = canvasRef.current;
    const pointer = (x, type) => {
      pointerRef.current.active = type !== "end";
      pointerRef.current.x = x;
      if (type === "move" && pointerRef.current.active) {
        const rect = canvas.getBoundingClientRect();
        const relx = x - rect.left;
        const leftSide = relx < rect.width / 2;
        inputRef.current.left = leftSide;
        inputRef.current.right = !leftSide;
      }
      if (type === "end") {
        inputRef.current.left = false;
        inputRef.current.right = false;
      }
    };
    const down = (e) => pointer(e.clientX ?? e.touches?.[0]?.clientX, "start");
    const move = (e) => pointer(e.clientX ?? e.touches?.[0]?.clientX, "move");
    const up = (e) => pointer(e.clientX ?? e.changedTouches?.[0]?.clientX, "end");

    canvas.addEventListener("mousedown", down);
    canvas.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    canvas.addEventListener("touchstart", down, { passive: true });
    canvas.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("touchend", up, { passive: true });
    return () => {
      canvas.removeEventListener("mousedown", down);
      canvas.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      canvas.removeEventListener("touchstart", down);
      canvas.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", up);
    };
  }, []);

  // --- Loop ---
  const loop = (tNow) => {
    if (!runningRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    const g = gameRef.current;
    const dt = Math.min(0.05, (tNow - tPrevRef.current) / 1000 || 0);
    tPrevRef.current = tNow;

    // Clear
    ctx.clearRect(0, 0, g.worldW, g.worldH);

    // Update difficulty scaling
    g.time += dt;
    const accel = 1 + g.time * 0.03 * difficulty; // accélère doucement

    // Player input
    const speed = 380 * accel;
    const dir = (inputRef.current.right ? 1 : 0) - (inputRef.current.left ? 1 : 0);
    g.player.vx = dir * speed;
    g.player.x = clamp(g.player.x + g.player.vx * dt, g.player.r + 6, g.worldW - g.player.r - 6);

    // Spawn logic
    g.spawnTimer -= dt;
    if (g.spawnTimer <= 0) {
      g.spawnTimer = Math.max(0.15, 0.75 / accel);
      // 70% météorites, 30% étoiles
      if (Math.random() < 0.7) spawnRock(g);
      else spawnStar(g);
    }

    // Update rocks & stars
    for (let i = g.rocks.length - 1; i >= 0; i--) {
      const r = g.rocks[i];
      r.y += r.vy * dt * accel;
      r.x += r.vx * dt;
      r.rot += r.spin * dt;
      if (r.y - r.r > g.worldH + 40) g.rocks.splice(i, 1);
      // Collision player/rock
      if (dist2(r.x, r.y, g.player.x, g.player.y) <= (r.r + g.player.r) ** 2) {
        // Game over
        setState("gameover");
        inputRef.current.left = inputRef.current.right = false;
        stop();
        return;
      }
    }
    for (let i = g.stars.length - 1; i >= 0; i--) {
      const s = g.stars[i];
      s.y += s.vy * dt * accel;
      if (s.y - s.r > g.worldH + 20) g.stars.splice(i, 1);
      if (dist2(s.x, s.y, g.player.x, g.player.y) <= (s.r + g.player.r) ** 2) {
        g.stars.splice(i, 1);
        g.combo = Math.min(10, g.combo + 1);
        g.score += Math.round(25 * g.combo);
        setScore(g.score);
        // petit feedback
        g.flash = 0.3;
      }
    }

    // Passive scoring
    g.score += dt * 10 * accel;
    setScore(Math.floor(g.score));

    // BG gradient sky
    drawBackground(ctx, g);

    // Draw stars
    for (const s of g.stars) drawStar(ctx, s.x, s.y, s.r, 5, 0.5);

    // Draw rocks
    for (const r of g.rocks) drawRock(ctx, r);

    // Draw player
    drawShip(ctx, g.player.x, g.player.y, g.player.r, dir);

    // Combo flash overlay
    if (g.flash > 0) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, g.flash);
      g.flash -= dt * 1.5;
      ctx.fillStyle = "rgba(255,255,255,0.8)";
      ctx.fillRect(0, 0, g.worldW, g.worldH);
      ctx.restore();
    }

    if (runningRef.current) {
      rafRef.current = requestAnimationFrame(loop);  // ✅ replanifier uniquement si running
    }
  };

  // --- Start/Stop/Pause ---
  const startGame = () => {
    const canvas = canvasRef.current;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    gameRef.current = {
      worldW: w,
      worldH: h,
      time: 0,
      score: 0,
      combo: 0,
      flash: 0,
      player: { x: w / 2, y: h - 60, r: 16, vx: 0 },
      rocks: [],
      stars: [],
      spawnTimer: 0.2,
    };
    runningRef.current = true;
    setScore(0);
    setState("play");
    tPrevRef.current = performance.now();
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(loop);
  };

  const stop = () => {
    runningRef.current = false;
    cancelAnimationFrame(rafRef.current);
    setBest((b) => Math.max(b, Math.floor(gameRef.current?.score ?? 0)));
  };

  const togglePause = () => {
    if (state === "play") {
      setState("pause");
      stop();
    } else if (state === "pause") {
      setState("play");
      runningRef.current = true;
      tPrevRef.current = performance.now();
      rafRef.current = requestAnimationFrame(loop);
    }
  };

  useEffect(() => {
    return () => cancelAnimationFrame(rafRef.current);
  }, []);

  // --- Draw helpers ---
  const drawBackground = (ctx, g) => {
    const { worldW: w, worldH: h, time } = g;
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#0b1020");
    grad.addColorStop(1, "#111827");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // starscape parallax
    ctx.globalAlpha = 0.4;
    for (let i = 0; i < 60; i++) {
      const x = (i * 97.3 + time * 12) % (w + 40) - 20;
      const y = ((i * 53.1) % (h + 100)) - 50 + (time * 8) % 100;
      ctx.fillStyle = i % 7 === 0 ? "#a5b4fc" : "#e5e7eb";
      ctx.fillRect(x, y, 2, 2);
    }
    ctx.globalAlpha = 1;
  };

  const drawShip = (ctx, x, y, r, dir) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.7, r);
    ctx.lineTo(0, r * 0.5);
    ctx.lineTo(-r * 0.7, r);
    ctx.closePath();
    ctx.fillStyle = "#60a5fa";
    ctx.fill();
    // flame
    if (dir !== 0) {
      ctx.beginPath();
      ctx.moveTo(-r * 0.3, r * 0.5);
      ctx.quadraticCurveTo(0, r * (1.2 + Math.random() * 0.3), r * 0.3, r * 0.5);
      ctx.fillStyle = "#f59e0b";
      ctx.fill();
    }
    ctx.restore();
  };

  const drawRock = (ctx, r) => {
    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.rotate(r.rot);
    ctx.fillStyle = "#9ca3af";
    ctx.beginPath();
    const sides = r.sides;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const rr = r.r * (0.8 + 0.4 * Math.random());
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr;
      i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  const drawStar = (ctx, x, y, r, spikes, inset) => {
    ctx.save();
    ctx.beginPath();
    let rot = Math.PI / 2 * 3;
    let cx = x, cy = y;
    let step = Math.PI / spikes;
    ctx.moveTo(cx, cy - r);
    for (let i = 0; i < spikes; i++) {
      let x1 = cx + Math.cos(rot) * r;
      let y1 = cy + Math.sin(rot) * r;
      ctx.lineTo(x1, y1);
      rot += step;
      x1 = cx + Math.cos(rot) * r * inset;
      y1 = cy + Math.sin(rot) * r * inset;
      ctx.lineTo(x1, y1);
      rot += step;
    }
    ctx.lineTo(cx, cy - r);
    ctx.closePath();
    ctx.fillStyle = "#fcd34d";
    ctx.fill();
    ctx.restore();
  };

  const spawnRock = (g) => {
    const r = rand(12, 28);
    const x = rand(r + 10, g.worldW - r - 10);
    const y = -r - 20;
    const vy = rand(90, 170) * (1 + 0.1 * difficulty);
    const vx = rand(-40, 40);
    const sides = Math.floor(rand(6, 10));
    const spin = rand(-2, 2);
    g.rocks.push({ x, y, r, vx, vy, sides, spin, rot: 0 });
  };

  const spawnStar = (g) => {
    const r = rand(6, 10);
    const x = rand(r + 10, g.worldW - r - 10);
    const vy = rand(80, 140);
    g.stars.push({ x, y: -r - 20, r, vy });
  };

  // --- Splash screens (menu/gameover) drawn once ---
  const drawSplash = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const w = canvas.clientWidth, h = canvas.clientHeight;
    ctx.clearRect(0, 0, w, h);
    // simple bg
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#0b1020");
    grad.addColorStop(1, "#111827");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#e5e7eb";
    ctx.font = "700 28px ui-sans-serif, system-ui, -apple-system";
    ctx.fillText("ARCADE DODGER", 24, 48);
    ctx.font = "400 16px ui-sans-serif, system-ui, -apple-system";
    ctx.fillText("← → pour bouger — Espace pour jouer — P pour pause", 24, 78);
  };

  // --- UI ---
  return (
    <div className="w-full max-w-4xl mx-auto p-4">
      <div className="flex items-center justify-between mb-3">
        <h1 className="text-xl font-semibold text-slate-100">🎮 Arcade Dodger</h1>
        <div className="flex items-center gap-3 text-slate-200">
          <div className="px-3 py-1 rounded-xl bg-slate-800/60 border border-slate-700">Score : <span className="font-bold">{score}</span></div>
          <div className="px-3 py-1 rounded-xl bg-slate-800/60 border border-slate-700">Record : <span className="font-bold">{best}</span></div>
          <button
            className="px-3 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 active:scale-95 transition font-medium"
            onClick={() => (state === "play" ? togglePause() : startGame())}
          >{state === "play" ? "Pause" : state === "pause" ? "Reprendre" : "Jouer"}</button>
        </div>
      </div>

      {/* Canvas container */}
      <div className="relative rounded-2xl overflow-hidden shadow-2xl border border-slate-700 bg-slate-900">
        {/* Top HUD */}
        <div className="absolute top-3 left-3 z-10 text-slate-200 text-sm select-none">
          Diff.
          <input
            className="mx-2 align-middle"
            type="range" min={0.5} max={2} step={0.1}
            value={difficulty}
            onChange={(e) => setDifficulty(parseFloat(e.target.value))}
          />
          <span className="tabular-nums">x{difficulty.toFixed(1)}</span>
        </div>

        <canvas ref={canvasRef} className="block w-full h-[60vh] min-h-[420px]" />

        {/* Overlays */}
        {state !== "play" && (
          <div className="absolute inset-0 grid place-items-center bg-slate-900/60 backdrop-blur-sm">
            <div className="text-center text-slate-100 p-6">
              {state === "menu" && (
                <>
                  <h2 className="text-3xl font-bold mb-2">Prêt à jouer ?</h2>
                  <p className="mb-4 text-slate-300">Évite les météorites, attrape les étoiles ✨</p>
                  <div className="flex gap-3 justify-center">
                    <button onClick={startGame} className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 font-medium">Jouer (Espace)</button>
                    <button onClick={() => { setBest(0); }} className="px-4 py-2 rounded-xl bg-slate-800 border border-slate-700">Réinitialiser record</button>
                  </div>
                </>
              )}
              {state === "pause" && (
                <>
                  <h2 className="text-3xl font-bold mb-2">Pause ⏸️</h2>
                  <button onClick={togglePause} className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 font-medium">Reprendre</button>
                </>
              )}
              {state === "gameover" && (
                <>
                  <h2 className="text-3xl font-bold mb-2">Game Over 💥</h2>
                  <p className="mb-4 text-slate-300">Score : <span className="font-bold">{score}</span> — Record : <span className="font-bold">{best}</span></p>
                  <div className="flex gap-3 justify-center">
                    <button onClick={startGame} className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 font-medium">Rejouer</button>
                    <button onClick={() => setState("menu")} className="px-4 py-2 rounded-xl bg-slate-800 border border-slate-700">Menu</button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      <p className="mt-4 text-slate-400 text-sm leading-relaxed">
        Astuce : maintiens une difficulté modérée (1.0–1.4) au début. Sur mobile, appuie à gauche/droite de l’écran pour diriger le vaisseau.
      </p>

      <details className="mt-3 text-slate-300 text-sm">
        <summary className="cursor-pointer select-none font-medium">Comment ça marche ?</summary>
        <div className="mt-2 space-y-1">
          
        </div>
      </details>
    </div>
  );
}
