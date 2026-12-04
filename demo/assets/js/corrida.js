/* Corrida do Zappa · jogo de corrida em canvas, integrado ao clube. */

(function () {
  "use strict";

  const { ready, toast } = window.Zappa;
  const Store = window.ZappaStore;
  const UI = window.ZappaUI;

  const canvas = document.querySelector("[data-canvas]");
  const ctx = canvas.getContext("2d");
  const overlay = document.querySelector("[data-overlay]");
  const stage = document.querySelector("[data-stage]");
  const hitNode = document.querySelector("[data-hit]");
  const rotateNode = document.querySelector("[data-rotate]");
  const portraitQuery = window.matchMedia("(orientation: portrait) and (max-width: 920px)");
  const readLocal = (key, fallback = "") => {
    try {
      return localStorage.getItem(key) ?? fallback;
    } catch (_error) {
      return fallback;
    }
  };
  const writeLocal = (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch (_error) {
      /* armazenamento bloqueado: a sessão segue em memória */
    }
  };
  const W = 960;
  const H = 420;
  const GROUND = H - 58;

  const OBSTACLES = {
    pan: {
      type: "pan",
      label: "PANELA",
      w: 58,
      h: 34,
      hitTitle: "A panela te pegou.",
      hitText: "Panela quente na pista. Você perdeu uma vida."
    },
    cone: {
      type: "cone",
      label: "CONE",
      w: 32,
      h: 44,
      hitTitle: "Tropeçou no cone.",
      hitText: "Cone da feira no caminho. Você perdeu uma vida."
    },
    puddle: {
      type: "puddle",
      label: "ÓLEO",
      w: 88,
      h: 18,
      hitTitle: "Escorregou no óleo.",
      hitText: "Óleo derramado. Você perdeu uma vida e a corrida freou.",
      slow: 1.5
    },
    cat: {
      type: "cat",
      label: "GATO",
      w: 50,
      h: 32,
      hitTitle: "O gato cruzou.",
      hitText: "O gato do vizinho atravessou. Você perdeu uma vida."
    }
  };

  let tenant = null;
  let token = null;
  let mode = "idle";
  let raf = 0;
  let lastTs = 0;
  const gameSlug = () => tenant?.slug || new URLSearchParams(location.search).get("tenant") || "zappa";
  const bestKey = () => `zappa:${gameSlug()}:game:best`;
  let soundOn = readLocal("zappa:game:sound", "on") !== "off";
  let reduced = readLocal("zappa:game:reduced", "0") === "1";
  let audio = null;
  let best = Number(readLocal(bestKey(), "0") || 0);
  let hudTimer = 0;
  let shake = 0;
  let particles = [];
  let runPhase = 0;
  let pausedForRotation = false;
  let rotateForced = false;
  let hitTimer = 0;

  const game = {
    elapsed: 0,
    distance: 0,
    speed: 330,
    score: 0,
    coins: 0,
    lives: 3,
    inv: 0,
    slow: 0,
    lastHit: null,
    spawn: 0,
    coinSpawn: 0,
    obstacles: [],
    coinsList: [],
    player: { x: 150, y: GROUND - 46, w: 52, h: 42, vy: 0, jumps: 2 }
  };

  const buildings = Array.from({ length: 18 }).map((_, index) => ({
    x: index * 72,
    w: 42 + ((index * 37) % 38),
    h: 70 + ((index * 53) % 130),
    lights: 2 + ((index * 7) % 5)
  }));

  const setupCanvas = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const beep = (frequency, duration = 0.08, type = "square", volume = 0.03) => {
    if (!soundOn) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = type;
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(volume, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + duration);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start();
      osc.stop(audio.currentTime + duration + 0.02);
    } catch (_error) {
      /* áudio bloqueado */
    }
  };

  const jump = () => {
    if (mode !== "running") return;
    if (game.player.jumps <= 0) return;
    game.player.vy = game.player.jumps === 2 ? -640 : -560;
    game.player.jumps -= 1;
    beep(540, 0.09, "square", 0.025);
  };

  const reset = () => {
    game.elapsed = 0;
    game.distance = 0;
    game.speed = 330;
    game.score = 0;
    game.coins = 0;
    game.lives = 3;
    game.inv = 0;
    game.slow = 0;
    game.lastHit = null;
    game.spawn = 1.3;
    game.coinSpawn = 0.8;
    game.obstacles = [];
    game.coinsList = [];
    game.player = { x: 150, y: GROUND - 46, w: 52, h: 42, vy: 0, jumps: 2 };
    particles = [];
    shake = 0;
    runPhase = 0;
  };

  const start = () => {
    if (mode === "running") return;
    if (portraitQuery.matches) {
      rotateForced = true;
      stage.classList.add("is-portrait");
      document.body.classList.add("game-rotate-active");
      if (!document.fullscreenElement) toggleFullscreen();
      toast("Vire o celular para a horizontal antes de correr.", "error");
      return;
    }
    if (window.matchMedia("(max-width: 920px)").matches && !document.fullscreenElement) {
      toggleFullscreen();
    }
    reset();
    token = Store.startGame();
    mode = "running";
    overlay.classList.add("is-hidden");
    lastTs = performance.now();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(frame);
    beep(660, 0.1, "triangle", 0.03);
    updateHud(true);
  };

  const showOverlay = (html) => {
    overlay.innerHTML = html;
    overlay.classList.remove("is-hidden");
    syncFullscreenLabel();
  };

  const showHit = (obstacle) => {
    if (!hitNode) return;
    hitNode.textContent = `${obstacle.label} · ${obstacle.hitText}`;
    hitNode.classList.add("is-visible");
    clearTimeout(hitTimer);
    hitTimer = setTimeout(() => hitNode.classList.remove("is-visible"), 1250);
  };

  const end = (reason) => {
    if (mode !== "running") return;
    mode = "over";
    cancelAnimationFrame(raf);
    const seconds = Math.min(60, game.elapsed);
    let result = { ok: false, reason: "Rodada curta demais para validar." };
    if (seconds >= 10 && token) {
      result = Store.submitGame({
        token,
        score: game.score,
        coins: game.coins,
        distance: Math.round(game.distance),
        duration: Math.round(seconds)
      });
    }
    if (game.score > best) {
      best = game.score;
      writeLocal(bestKey(), String(best));
    }
    beep(reason === "time" ? 880 : 180, 0.22, reason === "time" ? "triangle" : "sawtooth", 0.04);
    const title = reason === "time" ? "Tempo. Que corrida." : game.lastHit?.hitTitle || "A pista te derrubou.";
    const lastHit = game.lastHit ? `<p class="game-overlay__last">Último obstáculo: ${UI.escapeHTML(game.lastHit.label)}. ${UI.escapeHTML(game.lastHit.hitText)}</p>` : "";
    showOverlay(`<div class="game-overlay__box">
      <p class="eyebrow eyebrow--light">Fim da rodada</p>
      <h2>${title}</h2>
      ${lastHit}
      <div class="game-result">
        <div><strong>${game.score}</strong><span>pontos</span></div>
        <div><strong>${game.coins}</strong><span>pastéis</span></div>
        <div><strong>${Math.round(seconds)}s</strong><span>na pista</span></div>
      </div>
      ${result.ok && result.reward ? `<div class="game-reward">+${result.reward} Pastéis validados · ${UI.escapeHTML(result.reason)}</div>` : `<p class="small" style="margin-top:.5rem">${UI.escapeHTML(result.reason || "Sem recompensa nesta rodada.")}</p>`}
      ${result.ok ? `<p class="small mt-1">Ranking: ${result.rank}º lugar · ${result.dailyGranted}/${result.cap} Pastéis hoje.</p>` : ""}
      <div class="game-overlay__actions">
        <button class="btn btn--primary" type="button" data-start>Jogar de novo</button>
        <a class="btn btn--on-dark" href="app.html?tenant=${encodeURIComponent(tenant.slug)}">Ver o clube</a>
      </div>
    </div>`);
    updateSummary();
  };

  const pause = () => {
    if (mode === "running") {
      mode = "paused";
      cancelAnimationFrame(raf);
      showOverlay(`<div class="game-overlay__box">
        <p class="eyebrow eyebrow--light">Pausa</p>
        <h2>Respira. A chapa espera.</h2>
        <p>O tempo da rodada está parado. A sessão de validação continua aberta.</p>
        <div class="game-overlay__actions"><button class="btn btn--primary" type="button" data-resume>Continuar</button><button class="btn btn--on-dark" type="button" data-start>Recomeçar</button></div>
      </div>`);
    } else if (mode === "paused") {
      resume();
    }
  };

  const resume = () => {
    if (mode !== "paused") return;
    mode = "running";
    overlay.classList.add("is-hidden");
    lastTs = performance.now();
    raf = requestAnimationFrame(frame);
  };

  const spawnObstacle = () => {
    const types = Object.values(OBSTACLES);
    const chosen = types[Math.floor(Math.random() * types.length)];
    game.obstacles.push({ ...chosen, x: W + 30, y: GROUND - chosen.h });
  };

  const spawnCoinPattern = () => {
    const baseY = GROUND - (70 + Math.random() * 90);
    const count = 2 + Math.floor(Math.random() * 3);
    for (let index = 0; index < count; index += 1) {
      game.coinsList.push({
        x: W + 40 + index * 42,
        y: baseY - (index % 2 === 0 ? 0 : 26),
        r: 11,
        spin: Math.random() * Math.PI
      });
    }
  };

  const update = (dt) => {
    game.elapsed += dt;
    if (game.slow > 0) game.slow = Math.max(0, game.slow - dt);
    game.speed = (330 + game.elapsed * 5.2) * (game.slow > 0 ? 0.72 : 1);
    game.distance += game.speed * dt;
    runPhase += dt * 12;
    game.score = Math.floor(game.distance / 90) + game.coins * 10;
    if (game.inv > 0) game.inv -= dt;
    if (shake > 0) shake = Math.max(0, shake - dt * 28);

    game.player.vy += 1900 * dt;
    game.player.y += game.player.vy * dt;
    if (game.player.y >= GROUND - game.player.h) {
      game.player.y = GROUND - game.player.h;
      game.player.vy = 0;
      game.player.jumps = 2;
    }

    game.spawn -= dt;
    if (game.spawn <= 0) {
      spawnObstacle();
      game.spawn = Math.max(0.62, 1.55 - game.elapsed * 0.012) + Math.random() * 0.45;
    }
    game.coinSpawn -= dt;
    if (game.coinSpawn <= 0) {
      spawnCoinPattern();
      game.coinSpawn = 1.1 + Math.random() * 1.1;
    }

    const move = game.speed * dt;
    game.obstacles.forEach((obstacle) => (obstacle.x -= move));
    game.coinsList.forEach((coin) => (coin.x -= move));
    game.obstacles = game.obstacles.filter((obstacle) => obstacle.x > -140);
    game.coinsList = game.coinsList.filter((coin) => coin.x > -40 && !coin.collected);

    const player = { x: game.player.x + 8, y: game.player.y + 8, w: game.player.w - 14, h: game.player.h - 10 };
    game.obstacles.forEach((obstacle) => {
      if (
        player.x < obstacle.x + obstacle.w &&
        player.x + player.w > obstacle.x &&
        player.y < obstacle.y + obstacle.h &&
        player.y + player.h > obstacle.y &&
        game.inv <= 0
      ) {
        game.lives -= 1;
        game.inv = 1.4;
        game.lastHit = obstacle;
        if (obstacle.slow) game.slow = obstacle.slow;
        showHit(obstacle);
        shake = 14;
        beep(140, 0.18, "sawtooth", 0.045);
        for (let index = 0; index < 10; index += 1) {
          particles.push({ x: game.player.x + 26, y: game.player.y + 20, vx: (Math.random() - 0.5) * 220, vy: (Math.random() - 0.7) * 200, life: 0.6, tone: "tomato" });
        }
        if (game.lives <= 0) end("hits");
      }
    });
    game.coinsList.forEach((coin) => {
      const dx = coin.x - (game.player.x + game.player.w / 2);
      const dy = coin.y - (game.player.y + game.player.h / 2);
      if (!coin.collected && Math.hypot(dx, dy) < coin.r + 22) {
        coin.collected = true;
        game.coins += 1;
        beep(980, 0.06, "square", 0.022);
        for (let index = 0; index < 5; index += 1) {
          particles.push({ x: coin.x, y: coin.y, vx: (Math.random() - 0.5) * 160, vy: (Math.random() - 0.5) * 160, life: 0.5, tone: "mustard" });
        }
      }
    });

    particles.forEach((particle) => {
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += 420 * dt;
      particle.life -= dt;
    });
    particles = particles.filter((particle) => particle.life > 0);

    if (game.elapsed >= 60 && mode === "running") end("time");
    updateHud();
  };

  const drawBackground = () => {
    const sky = ctx.createLinearGradient(0, 0, 0, GROUND);
    sky.addColorStop(0, "#14100d");
    sky.addColorStop(0.55, "#2a1a13");
    sky.addColorStop(1, "#44251a");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = "rgba(227, 161, 42, 0.9)";
    ctx.beginPath();
    ctx.arc(790, 92, 36, 0, Math.PI * 2);
    ctx.fill();

    const offset = reduced ? 0 : (game.distance * 0.06) % 72;
    buildings.forEach((building, index) => {
      const x = building.x - offset;
      ctx.fillStyle = index % 2 ? "#1d1510" : "#221811";
      ctx.fillRect(x, GROUND - building.h - 46, building.w, building.h + 46);
      ctx.fillStyle = "rgba(227, 161, 42, 0.55)";
      for (let light = 0; light < building.lights; light += 1) {
        const lx = x + 8 + ((light * 17) % Math.max(10, building.w - 16));
        const ly = GROUND - building.h - 34 + (light % 3) * 22;
        if (ly < GROUND - 40) ctx.fillRect(lx, ly, 6, 8);
      }
    });

    ctx.strokeStyle = "rgba(247, 238, 223, 0.45)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let x = -40; x < W + 40; x += 8) {
      const y = 118 + Math.sin((x + (reduced ? 0 : game.distance * 0.18)) / 70) * 18;
      if (x === -40) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    for (let x = -40; x < W + 40; x += 48) {
      const y = 118 + Math.sin((x + (reduced ? 0 : game.distance * 0.18)) / 70) * 18;
      ctx.fillStyle = x % 96 === 0 ? "#e3a12a" : "#d63b26";
      ctx.beginPath();
      ctx.arc(x, y + 5, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = "#efe1cb";
    ctx.fillRect(0, GROUND, W, H - GROUND);
    ctx.fillStyle = "#19130f";
    ctx.fillRect(0, GROUND, W, 3);

    const tile = 46;
    const shift = reduced ? 0 : game.distance % (tile * 2);
    for (let index = -2; index < W / tile + 2; index += 1) {
      ctx.fillStyle = index % 2 === 0 ? "#d63b26" : "#f7eedf";
      ctx.fillRect(index * tile - shift, GROUND + 8, tile, 10);
    }
    ctx.fillStyle = "rgba(25, 19, 15, 0.18)";
    for (let index = 0; index < 18; index += 1) {
      ctx.fillRect(((index * 73 - game.distance * 0.9) % (W + 100)) - 50, GROUND + 34 + (index % 3) * 7, 18, 2);
    }
    ctx.fillStyle = "#19130f";
    ctx.fillRect(0, H - 16, W, 16);
  };

  const drawPlayer = () => {
    const { x, y, w, h } = game.player;
    if (game.inv > 0 && Math.floor(game.inv * 14) % 2 === 0) return;
    ctx.save();
    ctx.translate(x, y);
    const bob = mode === "running" ? Math.sin(runPhase) * 1.6 : 0;
    ctx.translate(0, bob);

    const bodyGradient = ctx.createLinearGradient(0, 0, 0, h);
    bodyGradient.addColorStop(0, "#f7d27a");
    bodyGradient.addColorStop(0.55, "#e3a12a");
    bodyGradient.addColorStop(1, "#b8691f");
    ctx.fillStyle = bodyGradient;
    ctx.beginPath();
    ctx.moveTo(4, 6);
    for (let index = 0; index <= 12; index += 1) {
      const xx = 4 + (index / 12) * (w - 8);
      ctx.lineTo(xx, index % 2 === 0 ? 1 : 6);
    }
    ctx.lineTo(w - 2, h - 8);
    for (let index = 12; index >= 0; index -= 1) {
      const xx = 4 + (index / 12) * (w - 8);
      ctx.lineTo(xx, index % 2 === 0 ? h - 2 : h - 8);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#8c5a1f";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "#19130f";
    ctx.beginPath();
    ctx.arc(w - 15, 17, 2.4, 0, Math.PI * 2);
    ctx.arc(w - 27, 17, 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#19130f";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(w - 21, 22, 5, 0.1, Math.PI - 0.1);
    ctx.stroke();

    const legSwing = mode === "running" ? Math.sin(runPhase) * 6 : 0;
    ctx.strokeStyle = "#19130f";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(16, h - 2);
    ctx.lineTo(12 + legSwing, h + 9);
    ctx.moveTo(w - 20, h - 2);
    ctx.lineTo(w - 16 - legSwing, h + 9);
    ctx.stroke();
    ctx.restore();
  };

  const drawObstacle = (obstacle) => {
    ctx.save();
    ctx.translate(obstacle.x, obstacle.y);

    ctx.fillStyle = "rgba(12, 8, 6, 0.55)";
    ctx.beginPath();
    ctx.ellipse(obstacle.w / 2, obstacle.h + 2, obstacle.w / 2, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = "700 10px 'IBM Plex Mono', monospace";
    ctx.textBaseline = "middle";
    const tagWidth = Math.ceil(ctx.measureText(obstacle.label).width) + 9;
    ctx.fillStyle = "#19130f";
    ctx.fillRect(0, -19, tagWidth, 15);
    ctx.strokeStyle = "#f7eedf";
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, -18.5, tagWidth - 1, 14);
    ctx.fillStyle = "#f7eedf";
    ctx.fillText(obstacle.label, 4, -11.5);

    if (obstacle.type === "pan") {
      const body = ctx.createLinearGradient(4, 4, 44, 32);
      body.addColorStop(0, "#f6d7a6");
      body.addColorStop(0.45, "#c47a35");
      body.addColorStop(1, "#6f351c");
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.ellipse(26, 18, 24, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#f7eedf";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "#2b1810";
      ctx.beginPath();
      ctx.ellipse(26, 16, 17, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#e3a12a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(26, 16, 17, 8, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "#f7eedf";
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(47, 17);
      ctx.lineTo(58, 9);
      ctx.stroke();
      ctx.strokeStyle = "rgba(247, 238, 223, 0.65)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(14, 2);
      ctx.quadraticCurveTo(10, -8, 18, -12);
      ctx.moveTo(25, 1);
      ctx.quadraticCurveTo(20, -9, 29, -14);
      ctx.stroke();
    } else if (obstacle.type === "cone") {
      const body = ctx.createLinearGradient(2, 0, 30, 42);
      body.addColorStop(0, "#ff7a45");
      body.addColorStop(0.5, "#d63b26");
      body.addColorStop(1, "#8f2417");
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(30, 41);
      ctx.lineTo(2, 41);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#f7eedf";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "#f7eedf";
      ctx.fillRect(7, 21, 18, 7);
      ctx.fillStyle = "#19130f";
      ctx.fillRect(0, 39, 32, 5);
    } else if (obstacle.type === "puddle") {
      ctx.fillStyle = "#2a1a12";
      ctx.beginPath();
      ctx.ellipse(44, 8, 43, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#f7eedf";
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(227, 161, 42, 0.65)";
      ctx.beginPath();
      ctx.ellipse(29, 5, 15, 2.6, -0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(63, 107, 74, 0.65)";
      ctx.beginPath();
      ctx.ellipse(57, 8, 10, 1.8, 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(39, 93, 120, 0.7)";
      ctx.beginPath();
      ctx.ellipse(44, 10, 18, 2, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = "#19130f";
      ctx.strokeStyle = "#f7eedf";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(24, 19, 19, 12, -0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(39, 10, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(32, 4);
      ctx.lineTo(34, -6);
      ctx.lineTo(39, 2);
      ctx.moveTo(40, 2);
      ctx.lineTo(46, -5);
      ctx.lineTo(48, 4);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "#f7eedf";
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(7, 22);
      ctx.quadraticCurveTo(-8, 9, 2, 2);
      ctx.stroke();
      ctx.fillStyle = "#e3a12a";
      ctx.beginPath();
      ctx.arc(36, 10, 1.8, 0, Math.PI * 2);
      ctx.arc(43, 10, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  };

  const drawCoin = (coin) => {
    ctx.save();
    ctx.translate(coin.x, coin.y);
    ctx.rotate(Math.sin(coin.spin + performance.now() / 500) * 0.2);
    const gradient = ctx.createLinearGradient(-10, -8, 10, 8);
    gradient.addColorStop(0, "#fff1bf");
    gradient.addColorStop(1, "#d79a1c");
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(-10, -2);
    ctx.lineTo(10, -7);
    ctx.lineTo(8, 6);
    ctx.lineTo(-8, 7);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#8c5a1f";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = "rgba(255, 255, 255, 0.8)";
    ctx.fillRect(-4, -2, 4, 2);
    ctx.restore();
  };

  const draw = () => {
    ctx.save();
    if (shake > 0 && !reduced) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }
    drawBackground();
    game.coinsList.forEach(drawCoin);
    game.obstacles.forEach(drawObstacle);
    drawPlayer();
    particles.forEach((particle) => {
      ctx.globalAlpha = Math.max(0, particle.life);
      ctx.fillStyle = particle.tone === "mustard" ? "#e3a12a" : "#d63b26";
      ctx.fillRect(particle.x, particle.y, 4, 4);
    });
    ctx.globalAlpha = 1;
    if (mode === "idle") {
      ctx.fillStyle = "rgba(20, 16, 13, 0.2)";
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  };

  const frame = (timestamp) => {
    if (mode !== "running") return;
    const dt = Math.min(0.034, (timestamp - lastTs) / 1000 || 0.016);
    lastTs = timestamp;
    update(dt);
    draw();
    if (mode === "running") raf = requestAnimationFrame(frame);
  };

  const updateHud = (force = false) => {
    hudTimer += 1;
    if (!force && hudTimer % 6 !== 0) return;
    document.querySelector("[data-score]").textContent = String(game.score);
    document.querySelector("[data-coins]").textContent = String(game.coins);
    document.querySelector("[data-time]").textContent = String(Math.max(0, Math.ceil(60 - game.elapsed)));
    document.querySelector("[data-lives]").textContent = String(Math.max(0, game.lives));
  };

  const updateSummary = () => {
    const customer = Store.customer();
    const daily = Store.state.game.daily || { granted: 0 };
    document.querySelector("[data-best]").textContent = String(best);
    document.querySelector("[data-balance]").textContent = String(customer.pasteis || 0);
    document.querySelector("[data-daily]").textContent = String(daily.granted || 0);
    document.querySelector("[data-cap]").textContent = String(Store.state.game.dailyRewardCap || 80);
    const pct = Math.min(100, Math.round(((daily.granted || 0) / (Store.state.game.dailyRewardCap || 80)) * 100));
    document.querySelector("[data-daily-bar]").style.width = `${pct}%`;

    const leaders = Store.state.game.leaderboard.slice(0, 12);
    const you = customer.firstName;
    document.querySelector("[data-leaderboard]").innerHTML = leaders
      .map((entry, index) => `<tr class="${entry.name === you ? "is-you" : ""}"><td>${index + 1}</td><td>${UI.escapeHTML(entry.name)}</td><td>${entry.score}</td></tr>`)
      .join("") || '<tr><td colspan="3">Sem pontuações ainda.</td></tr>';

    document.querySelector("[data-game-missions]").innerHTML = Store.state.game.missions
      .map((mission, index) => {
        const done = Number(mission.progress) >= Number(mission.goal);
        const progress = Math.min(Number(mission.goal), Number(mission.progress || 0));
        return `<div class="game-mission"><span class="mono">${done ? "✓" : String(index + 1).padStart(2, "0")}</span><div><strong>${UI.escapeHTML(mission.title)}</strong><small>${UI.escapeHTML(mission.desc)} · ${progress}/${mission.goal}</small></div><span class="game-mission__reward">${done ? "concluída" : `+${mission.rewardPasteis} P`}</span></div>`;
      })
      .join("");
  };

  const isPseudoFullscreen = () => stage.classList.contains("is-pseudo-fullscreen");

  const syncFullscreenLabel = () => {
    const active = Boolean(document.fullscreenElement) || isPseudoFullscreen();
    document.querySelectorAll("[data-fullscreen]").forEach((button) => {
      button.textContent = active ? "Sair da tela cheia" : "Tela cheia";
      button.setAttribute("aria-pressed", String(active));
    });
  };

  const togglePseudoFullscreen = () => {
    const active = isPseudoFullscreen();
    stage.classList.toggle("is-pseudo-fullscreen", !active);
    document.body.classList.toggle("game-pseudo-fullscreen", !active);
    syncFullscreenLabel();
  };

  const toggleFullscreen = async () => {
    try {
      if (isPseudoFullscreen()) {
        togglePseudoFullscreen();
        return;
      }
      if (!document.fullscreenElement) {
        const request = stage.requestFullscreen || stage.webkitRequestFullscreen;
        if (!request) {
          rotateForced = true;
          togglePseudoFullscreen();
          if (portraitQuery.matches) document.body.classList.add("game-rotate-active");
          return;
        }
        await request.call(stage);
        rotateForced = true;
        if (portraitQuery.matches) document.body.classList.add("game-rotate-active");
        try {
          await screen.orientation?.lock?.("landscape");
        } catch (_error) {
          /* iOS e alguns navegadores não permitem travar a orientação */
        }
      } else {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        await exit?.call(document);
        try {
          screen.orientation?.unlock?.();
        } catch (_error) {
          /* sem trava para liberar */
        }
      }
    } catch (_error) {
      rotateForced = true;
      togglePseudoFullscreen();
      if (portraitQuery.matches) document.body.classList.add("game-rotate-active");
    }
    syncFullscreenLabel();
  };

  const syncOrientation = () => {
    const portrait = portraitQuery.matches;
    stage.classList.toggle("is-portrait", portrait);
    if (portrait && mode === "running") {
      pausedForRotation = true;
      rotateForced = true;
      mode = "paused";
      cancelAnimationFrame(raf);
    }
    document.body.classList.toggle("game-rotate-active", portrait && rotateForced);
    if (!portrait) {
      rotateForced = false;
      if (pausedForRotation) {
        pausedForRotation = false;
        mode = "running";
        lastTs = performance.now();
        overlay.classList.add("is-hidden");
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(frame);
      }
    }
  };

  const toggleMute = () => {
    soundOn = !soundOn;
    writeLocal("zappa:game:sound", soundOn ? "on" : "off");
    document.querySelectorAll("[data-mute]").forEach((button) => (button.textContent = `Som: ${soundOn ? "ligado" : "desligado"}`));
    if (soundOn) beep(720, 0.08, "triangle", 0.03);
  };

  const bind = () => {
    document.querySelectorAll("[data-start]").forEach((button) => button.addEventListener("click", start));
    document.querySelector("[data-pause]").addEventListener("click", pause);
    document.querySelectorAll("[data-mute]").forEach((button) => button.addEventListener("click", toggleMute));
    document.querySelector("[data-jump]").addEventListener("click", (event) => {
      event.stopPropagation();
      jump();
    });
    stage.addEventListener("pointerdown", (event) => {
      if (event.target.closest("button, a")) return;
      jump();
    });
    overlay.addEventListener("click", (event) => {
      if (event.target.closest("[data-start]")) start();
      if (event.target.closest("[data-resume]")) resume();
      if (event.target.closest("[data-mute]")) toggleMute();
    });
    document.addEventListener("click", (event) => {
      if (event.target.closest("[data-fullscreen]")) toggleFullscreen();
    });
    document.addEventListener("fullscreenchange", () => {
      syncFullscreenLabel();
      syncOrientation();
    });
    portraitQuery.addEventListener?.("change", syncOrientation);
    window.addEventListener("orientationchange", syncOrientation);
    document.addEventListener("keydown", (event) => {
      if (event.target.matches("input, textarea, select")) return;
      if (event.code === "Space" || event.code === "ArrowUp" || event.code === "KeyW") {
        if (mode === "running") {
          event.preventDefault();
          jump();
        } else if (mode === "idle" || mode === "over") {
          event.preventDefault();
          start();
        }
      }
      if (event.code === "Escape" && isPseudoFullscreen()) {
        event.preventDefault();
        togglePseudoFullscreen();
        return;
      }
      if (event.code === "KeyP" || event.code === "Escape") pause();
      if (event.code === "KeyF") {
        event.preventDefault();
        toggleFullscreen();
      }
    });
    document.querySelector("[data-reduced]").checked = reduced;
    document.querySelector("[data-reduced]").addEventListener("change", (event) => {
      reduced = event.target.checked;
      writeLocal("zappa:game:reduced", reduced ? "1" : "0");
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && mode === "running") pause();
    });
    window.addEventListener("resize", setupCanvas);
  };

  ready.then(async ({ tenant: loaded }) => {
    tenant = loaded;
    await Store.ready;
    best = Number(readLocal(bestKey(), String(best)) || best);
    setupCanvas();
    draw();
    updateSummary();
    bind();
    syncOrientation();
    syncFullscreenLabel();
    Store.subscribe(updateSummary);
  });
})();
