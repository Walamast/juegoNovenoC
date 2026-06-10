(() => {
  "use strict";

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const startPanel = document.getElementById("startPanel");
  const btnCreateRoom = document.getElementById("btnCreateRoom");
  const btnJoinRoom = document.getElementById("btnJoinRoom");
  const btnDemo = document.getElementById("btnDemo");
  const roomInput = document.getElementById("roomInput");
  const roomBox = document.getElementById("roomBox");
  const roomCodeEl = document.getElementById("roomCode");
  const copyRoom = document.getElementById("copyRoom");
  const connectionText = document.getElementById("connectionText");
  const roleLabel = document.getElementById("roleLabel");
  const statusLabel = document.getElementById("statusLabel");
  const btnBack = document.getElementById("btnBack");
  const btnRestart = document.getElementById("btnRestart");
  const toast = document.getElementById("toast");
  const timerHud = document.getElementById("timerHud");
  const sheriffHud = document.getElementById("sheriffHud");
  const ghostHud = document.getElementById("ghostHud");
  const botsHud = document.getElementById("botsHud");
  const matchHud = document.getElementById("matchHud");
  const mobileControls = document.getElementById("mobileControls");
  const touchPad = document.getElementById("touchPad");
  const stick = document.getElementById("stick");

  const TILE = 32;
  const COLS = 30;
  const ROWS = 20;
  const WIDTH = COLS * TILE;
  const HEIGHT = ROWS * TILE;
  const MATCH_TIME = 180;
  const GHOST_COUNT = 5;
  const BOT_COUNT = 4;
  const MAX_GHOST_LIVES = 3;

  let peer = null;
  let conn = null;
  let role = "none"; // none | sheriff | ghost | demo
  let roomCode = "";
  let connected = false;
  let lastFrame = performance.now();
  let lastStateSent = 0;
  let game = null;
  let networkState = null;
  let toastTimer = null;
  let ghostInput = { x: 0, y: 0 };
  let remoteGhostInput = { x: 0, y: 0 };
  let localKeys = Object.create(null);
  let eatPressed = false;

  const abilityInfo = {
    speed: { label: "Velocidad", color: "#49ff9f", letter: "V" },
    shield: { label: "Escudo", color: "#5de2ff", letter: "E" },
    slow: { label: "Lento", color: "#ff73c6", letter: "L" },
    life: { label: "Vida", color: "#ffd84a", letter: "+" },
    hide: { label: "Sombra", color: "#b18cff", letter: "S" }
  };

  function buildMaze() {
    const grid = Array.from({ length: ROWS }, (_, r) =>
      Array.from({ length: COLS }, (_, c) => (r === 0 || c === 0 || r === ROWS - 1 || c === COLS - 1 ? "#" : " "))
    );

    // Muros horizontales con puertas para dar sensación de mapa tipo arcade sin copiar un mapa oficial.
    const horizontalWalls = [3, 7, 12, 16];
    for (const r of horizontalWalls) {
      for (let c = 2; c < COLS - 2; c++) {
        if (![4, 9, 14, 15, 20, 25].includes(c)) grid[r][c] = "#";
      }
    }

    // Muros verticales con espacios de paso.
    const verticalWalls = [5, 11, 18, 24];
    for (const c of verticalWalls) {
      for (let r = 2; r < ROWS - 2; r++) {
        if (![4, 8, 11, 15].includes(r)) grid[r][c] = "#";
      }
    }

    // Cámaras centrales y laterales.
    const blocks = [
      [13, 9, 4, 2],
      [2, 9, 3, 2],
      [25, 9, 3, 2],
      [8, 5, 2, 1],
      [20, 14, 2, 1]
    ];
    for (const [x, y, w, h] of blocks) {
      for (let r = y; r < y + h; r++) {
        for (let c = x; c < x + w; c++) grid[r][c] = "#";
      }
    }

    return grid.map(row => row.join(""));
  }

  const maze = buildMaze();
  const spawnPoints = [
    { x: 1.5 * TILE, y: 1.5 * TILE },
    { x: 28.5 * TILE, y: 1.5 * TILE },
    { x: 1.5 * TILE, y: 18.5 * TILE },
    { x: 28.5 * TILE, y: 18.5 * TILE },
    { x: 14.5 * TILE, y: 15.5 * TILE }
  ];

  function makeInitialGame() {
    const ghosts = Array.from({ length: GHOST_COUNT }, (_, i) => ({
      id: i,
      x: spawnPoints[i].x,
      y: spawnPoints[i].y,
      radius: 13,
      lives: MAX_GHOST_LIVES,
      active: true,
      dir: { x: 0, y: 0 },
      aiTimer: 0,
      bot: i !== 0,
      boostUntil: 0,
      shieldUntil: 0,
      invisibleUntil: 0,
      invulnerableUntil: performance.now() + 1200
    }));

    return {
      sheriff: { x: 14.5 * TILE, y: 1.5 * TILE, radius: 15, eatCooldownUntil: 0 },
      ghosts,
      abilities: createAbilities(13),
      timeLeft: MATCH_TIME,
      matchStatus: "playing",
      winner: "",
      sheriffSlowUntil: 0,
      message: "El Sheriff caza con WASD + E. Los fantasmas sobreviven y comen puntos de habilidad."
    };
  }

  function createAbilities(count) {
    const list = [];
    const types = Object.keys(abilityInfo);
    for (let i = 0; i < count; i++) {
      const pos = randomFreePosition();
      list.push({
        id: i,
        x: pos.x,
        y: pos.y,
        type: types[i % types.length],
        active: true,
        respawnAt: 0
      });
    }
    return list;
  }

  function randomFreePosition() {
    for (let tries = 0; tries < 600; tries++) {
      const c = 1 + Math.floor(Math.random() * (COLS - 2));
      const r = 1 + Math.floor(Math.random() * (ROWS - 2));
      if (!isWallTile(c, r)) return { x: c * TILE + TILE / 2, y: r * TILE + TILE / 2 };
    }
    return { x: TILE * 2.5, y: TILE * 2.5 };
  }

  function isWallTile(c, r) {
    if (r < 0 || c < 0 || r >= ROWS || c >= COLS) return true;
    return maze[r][c] === "#";
  }

  function isCircleBlocked(x, y, radius) {
    const points = [
      [x - radius, y - radius], [x + radius, y - radius],
      [x - radius, y + radius], [x + radius, y + radius],
      [x, y - radius], [x, y + radius], [x - radius, y], [x + radius, y]
    ];
    return points.some(([px, py]) => isWallTile(Math.floor(px / TILE), Math.floor(py / TILE)));
  }

  function moveEntity(entity, vx, vy, speed, dt) {
    const mag = Math.hypot(vx, vy);
    if (mag < 0.01) return;
    vx /= mag;
    vy /= mag;
    const nx = entity.x + vx * speed * dt;
    const ny = entity.y + vy * speed * dt;
    if (!isCircleBlocked(nx, entity.y, entity.radius)) entity.x = nx;
    if (!isCircleBlocked(entity.x, ny, entity.radius)) entity.y = ny;
  }

  function resetMatch() {
    game = makeInitialGame();
    networkState = null;
    btnRestart.classList.add("hidden");
    showToast("Partida reiniciada.");
  }

  function chooseRoomCode() {
    return `SVF-${Math.random().toString(36).slice(2, 6).toUpperCase()}-${Date.now().toString(36).slice(-3).toUpperCase()}`;
  }

  function cleanConnection() {
    connected = false;
    if (conn) {
      try { conn.close(); } catch (_) {}
      conn = null;
    }
    if (peer) {
      try { peer.destroy(); } catch (_) {}
      peer = null;
    }
  }

  function startAsSheriff() {
    if (!window.Peer) {
      showToast("No se pudo cargar PeerJS. Revisa la conexión a internet o usa el modo demo local.");
      return;
    }
    cleanConnection();
    role = "sheriff";
    roomCode = chooseRoomCode();
    game = makeInitialGame();
    setupRoleUI();
    startPanel.classList.remove("hidden");
    roomBox.classList.remove("hidden");
    roomCodeEl.textContent = roomCode;
    connectionText.textContent = "Sala creada. Esperando al jugador fantasma...";
    btnCreateRoom.disabled = true;

    peer = new Peer(roomCode, { debug: 1 });
    peer.on("open", id => {
      roomCode = id;
      roomCodeEl.textContent = id;
      connectionText.textContent = "Sala lista. Comparte el código con el fantasma.";
      updateStatus("Sala activa. El fantasma puede unirse.");
    });
    peer.on("connection", incoming => {
      if (conn && conn.open) {
        incoming.on("open", () => incoming.send({ type: "full", reason: "La sala ya tiene un fantasma real." }));
        setTimeout(() => incoming.close(), 500);
        return;
      }
      conn = incoming;
      bindHostConnection(conn);
    });
    peer.on("error", err => {
      connectionText.textContent = "Error de sala: " + (err?.message || err);
      btnCreateRoom.disabled = false;
      showToast("No se pudo crear la sala. Intenta de nuevo con otro código.");
    });
  }

  function bindHostConnection(c) {
    c.on("open", () => {
      connected = true;
      connectionText.textContent = "Fantasma conectado. Ya pueden jugar desde dos dispositivos.";
      updateStatus("Conectado: Sheriff vs Fantasma real + 4 bots.");
      showToast("Fantasma real conectado.");
      c.send({ type: "welcome", ghostIndex: 0, state: serializeState() });
    });
    c.on("data", data => {
      if (!data || typeof data !== "object") return;
      if (data.type === "input") remoteGhostInput = clampVector(data.input || { x: 0, y: 0 });
      if (data.type === "restart" && game?.matchStatus !== "playing") resetMatch();
    });
    c.on("close", () => {
      connected = false;
      remoteGhostInput = { x: 0, y: 0 };
      connectionText.textContent = "El fantasma se desconectó. El fantasma real queda como bot temporal.";
      showToast("Fantasma desconectado. El bot tomará su lugar temporalmente.");
    });
    c.on("error", () => {
      connected = false;
      showToast("Hubo un problema con la conexión del fantasma.");
    });
  }

  function joinAsGhost() {
    const code = roomInput.value.trim();
    if (!code) {
      showToast("Escribe el código de sala que aparece en la pantalla del Sheriff.");
      return;
    }
    if (!window.Peer) {
      showToast("No se pudo cargar PeerJS. Revisa la conexión a internet.");
      return;
    }
    cleanConnection();
    role = "ghost";
    roomCode = code;
    networkState = null;
    setupRoleUI();
    connectionText.textContent = "Conectando con el Sheriff...";
    peer = new Peer(undefined, { debug: 1 });
    peer.on("open", () => {
      conn = peer.connect(code, { reliable: true });
      bindGhostConnection(conn);
    });
    peer.on("error", err => {
      connectionText.textContent = "Error de conexión: " + (err?.message || err);
      showToast("No se pudo conectar. Revisa el código de sala.");
    });
  }

  function bindGhostConnection(c) {
    c.on("open", () => {
      connected = true;
      connectionText.textContent = "Conectado al Sheriff. Usa el panel táctil para moverte.";
      updateStatus("Conectado como fantasma real.");
      showToast("Entraste como fantasma real.");
    });
    c.on("data", data => {
      if (!data || typeof data !== "object") return;
      if (data.type === "state" || data.type === "welcome") networkState = data.state;
      if (data.type === "full") showToast(data.reason || "La sala ya está llena.");
      if (data.type === "restart") networkState = data.state;
    });
    c.on("close", () => {
      connected = false;
      connectionText.textContent = "Conexión cerrada. Vuelve al menú para reconectar.";
      showToast("Se perdió la conexión con el Sheriff.");
    });
  }

  function startDemo() {
    cleanConnection();
    role = "demo";
    roomCode = "DEMO LOCAL";
    game = makeInitialGame();
    setupRoleUI();
    startPanel.classList.add("hidden");
    updateStatus("Demo local: Sheriff con WASD + E, todos los fantasmas son bots.");
    showToast("Demo local iniciada.");
  }

  function setupRoleUI() {
    const label = role === "sheriff" ? "Sheriff" : role === "ghost" ? "Fantasma real" : role === "demo" ? "Demo local" : "Sin elegir";
    roleLabel.textContent = `Rol: ${label}`;
    btnRestart.classList.toggle("hidden", !(role === "sheriff" || role === "demo"));
    mobileControls.classList.toggle("hidden", role !== "ghost");
    if (role === "sheriff") {
      sheriffHud.textContent = "WASD + E";
      matchHud.textContent = "Cazando";
    } else if (role === "ghost") {
      sheriffHud.textContent = "Lo controla el host";
      matchHud.textContent = "Sobrevive";
    } else if (role === "demo") {
      sheriffHud.textContent = "WASD + E";
      matchHud.textContent = "Demo";
    }
  }

  function updateStatus(text) {
    statusLabel.textContent = text;
  }

  function showToast(text) {
    toast.textContent = text;
    toast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.add("hidden"), 2600);
  }

  function clampVector(v) {
    const x = Number(v.x) || 0;
    const y = Number(v.y) || 0;
    const mag = Math.hypot(x, y);
    if (mag > 1) return { x: x / mag, y: y / mag };
    return { x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)) };
  }

  function getSheriffInput() {
    let x = 0, y = 0;
    if (localKeys["a"]) x -= 1;
    if (localKeys["d"]) x += 1;
    if (localKeys["w"]) y -= 1;
    if (localKeys["s"]) y += 1;
    return clampVector({ x, y });
  }

  function getGhostKeyboardInput() {
    let x = 0, y = 0;
    if (localKeys["a"] || localKeys["arrowleft"]) x -= 1;
    if (localKeys["d"] || localKeys["arrowright"]) x += 1;
    if (localKeys["w"] || localKeys["arrowup"]) y -= 1;
    if (localKeys["s"] || localKeys["arrowdown"]) y += 1;
    return clampVector({ x, y });
  }

  function updateHostGame(dt, now) {
    if (!game || game.matchStatus !== "playing") return;

    game.timeLeft = Math.max(0, game.timeLeft - dt);
    const sheriffInput = getSheriffInput();
    let sheriffSpeed = 154;
    if (game.sheriffSlowUntil > now) sheriffSpeed *= 0.48;
    moveEntity(game.sheriff, sheriffInput.x, sheriffInput.y, sheriffSpeed, dt);

    const realGhost = game.ghosts[0];
    if (realGhost.active) {
      if (connected && role === "sheriff") {
        const realSpeed = getGhostSpeed(realGhost, now);
        moveEntity(realGhost, remoteGhostInput.x, remoteGhostInput.y, realSpeed, dt);
      } else {
        // Si todavía no se conecta el jugador fantasma, este lugar lo ocupa un bot temporal.
        updateBot(realGhost, dt, now);
      }
    }

    for (let i = 1; i < game.ghosts.length; i++) updateBot(game.ghosts[i], dt, now);
    updateAbilities(now);
    checkAbilityCollisions(now);
    checkEndConditions();
  }

  function getGhostSpeed(ghost, now) {
    return ghost.boostUntil > now ? 160 : 112;
  }

  function updateBot(ghost, dt, now) {
    if (!ghost.active || !game || game.matchStatus !== "playing") return;
    ghost.aiTimer -= dt;
    const blocked = isCircleBlocked(ghost.x + ghost.dir.x * 12, ghost.y + ghost.dir.y * 12, ghost.radius);
    if (ghost.aiTimer <= 0 || blocked || Math.hypot(ghost.dir.x, ghost.dir.y) < 0.01) {
      ghost.dir = chooseBotDirection(ghost);
      ghost.aiTimer = 0.25 + Math.random() * 0.5;
    }
    moveEntity(ghost, ghost.dir.x, ghost.dir.y, getGhostSpeed(ghost, now), dt);
  }

  function chooseBotDirection(ghost) {
    const dirs = [
      { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }
    ];
    let best = dirs[0];
    let bestScore = -Infinity;
    const scared = distance(ghost, game.sheriff) < 170;
    const nearestAbility = game.abilities
      .filter(a => a.active)
      .sort((a, b) => distance(ghost, a) - distance(ghost, b))[0];

    for (const d of dirs) {
      const nx = ghost.x + d.x * TILE;
      const ny = ghost.y + d.y * TILE;
      if (isCircleBlocked(nx, ny, ghost.radius)) continue;
      let score = Math.random() * 0.35;
      if (scared) score += distance({ x: nx, y: ny }, game.sheriff) / 120;
      else if (nearestAbility) score -= distance({ x: nx, y: ny }, nearestAbility) / 130;
      // Evita vibrar demasiado entre dos tiles.
      score += (d.x === ghost.dir.x && d.y === ghost.dir.y) ? 0.28 : 0;
      if (score > bestScore) {
        bestScore = score;
        best = d;
      }
    }
    return best;
  }

  function updateAbilities(now) {
    for (const ability of game.abilities) {
      if (!ability.active && ability.respawnAt <= now) {
        const pos = randomFreePosition();
        ability.x = pos.x;
        ability.y = pos.y;
        ability.type = randomAbilityType();
        ability.active = true;
      }
    }
  }

  function randomAbilityType() {
    const types = Object.keys(abilityInfo);
    return types[Math.floor(Math.random() * types.length)];
  }

  function checkAbilityCollisions(now) {
    for (const ghost of game.ghosts) {
      if (!ghost.active) continue;
      for (const ability of game.abilities) {
        if (!ability.active) continue;
        if (distance(ghost, ability) < ghost.radius + 12) {
          applyAbility(ghost, ability.type, now);
          ability.active = false;
          ability.respawnAt = now + 2800 + Math.random() * 2600;
          break;
        }
      }
    }
  }

  function applyAbility(ghost, type, now) {
    if (type === "speed") ghost.boostUntil = now + 5600;
    if (type === "shield") ghost.shieldUntil = now + 8500;
    if (type === "slow") game.sheriffSlowUntil = now + 4200;
    if (type === "life") ghost.lives = Math.min(MAX_GHOST_LIVES, ghost.lives + 1);
    if (type === "hide") ghost.invisibleUntil = now + 5000;
    game.message = `Un fantasma obtuvo ${abilityInfo[type].label}.`;
  }

  function attemptEat(now) {
    if (!game || game.matchStatus !== "playing") return;
    if (game.sheriff.eatCooldownUntil > now) return;
    game.sheriff.eatCooldownUntil = now + 420;

    const target = game.ghosts
      .filter(g => g.active && g.invulnerableUntil < now)
      .sort((a, b) => distance(a, game.sheriff) - distance(b, game.sheriff))[0];

    if (!target || distance(target, game.sheriff) > 52) {
      game.message = "El Sheriff intentó comer, pero no había un fantasma lo bastante cerca.";
      showToast("Demasiado lejos para comer.");
      return;
    }

    if (target.shieldUntil > now) {
      target.shieldUntil = 0;
      target.invulnerableUntil = now + 900;
      game.message = "El escudo del fantasma bloqueó al Sheriff.";
      showToast("El fantasma tenía escudo.");
      return;
    }

    target.lives -= 1;
    if (target.lives <= 0) {
      target.active = false;
      target.x = -100;
      target.y = -100;
      game.message = `Fantasma ${target.id + 1} eliminado.`;
      showToast(`Fantasma ${target.id + 1} eliminado.`);
    } else {
      const pos = spawnPoints[target.id] || randomFreePosition();
      target.x = pos.x;
      target.y = pos.y;
      target.boostUntil = 0;
      target.shieldUntil = 0;
      target.invisibleUntil = 0;
      target.invulnerableUntil = now + 1300;
      game.message = `Fantasma ${target.id + 1} perdió una vida. Le quedan ${target.lives}.`;
      showToast(`Fantasma ${target.id + 1}: ${target.lives} vidas.`);
    }
  }

  function checkEndConditions() {
    if (game.ghosts.every(g => !g.active)) {
      game.matchStatus = "ended";
      game.winner = "Sheriff";
      game.message = "El Sheriff ganó: eliminó a todos los fantasmas.";
      btnRestart.classList.toggle("hidden", !(role === "sheriff" || role === "demo"));
      showToast("Ganó el Sheriff.");
    } else if (game.timeLeft <= 0) {
      game.matchStatus = "ended";
      game.winner = "Fantasmas";
      game.message = "Ganaron los fantasmas: sobrevivieron hasta que terminó el tiempo.";
      btnRestart.classList.toggle("hidden", !(role === "sheriff" || role === "demo"));
      showToast("Ganaron los fantasmas.");
    }
  }

  function serializeState() {
    if (!game) return null;
    return {
      sheriff: { ...game.sheriff },
      ghosts: game.ghosts.map(g => ({ ...g })),
      abilities: game.abilities.map(a => ({ ...a })),
      timeLeft: game.timeLeft,
      matchStatus: game.matchStatus,
      winner: game.winner,
      sheriffSlowUntil: game.sheriffSlowUntil,
      message: game.message,
      connected
    };
  }

  function sendState(now) {
    if (role !== "sheriff" || !conn || !conn.open || !game) return;
    if (now - lastStateSent < 50) return;
    conn.send({ type: "state", state: serializeState() });
    lastStateSent = now;
  }

  function sendGhostInput() {
    if (role !== "ghost" || !conn || !conn.open) return;
    const keyboard = getGhostKeyboardInput();
    const input = Math.hypot(keyboard.x, keyboard.y) > 0.01 ? keyboard : ghostInput;
    conn.send({ type: "input", input });
  }

  function distance(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function draw() {
    const state = role === "ghost" ? networkState : serializeState();
    drawBackground();
    drawMaze();

    if (!state) {
      drawCenteredText("Elige un rol para iniciar", "Crea sala como Sheriff o entra como Fantasma", "#ffd84a");
      updateHud(null);
      return;
    }

    drawAbilities(state.abilities || []);
    drawSheriff(state.sheriff, state);
    for (const ghost of state.ghosts || []) drawGhost(ghost, state);
    drawForegroundText(state);
    updateHud(state);
  }

  function drawBackground() {
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    const grad = ctx.createRadialGradient(WIDTH / 2, HEIGHT / 2, 30, WIDTH / 2, HEIGHT / 2, WIDTH * 0.8);
    grad.addColorStop(0, "#0c1238");
    grad.addColorStop(1, "#04050d");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.save();
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = "#ffd84a";
    ctx.font = "900 132px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("PACMA", WIDTH / 2, HEIGHT / 2 + 8);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.strokeStyle = "#28b7ff";
    for (let x = 0; x <= WIDTH; x += TILE) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, HEIGHT);
      ctx.stroke();
    }
    for (let y = 0; y <= HEIGHT; y += TILE) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(WIDTH, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawMaze() {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (maze[r][c] === "#") {
          const x = c * TILE;
          const y = r * TILE;
          roundedRect(x + 2, y + 2, TILE - 4, TILE - 4, 8, "#173cff", "#28b7ff");
        } else {
          ctx.save();
          ctx.globalAlpha = 0.18;
          ctx.fillStyle = "#ffd84a";
          ctx.beginPath();
          ctx.arc(c * TILE + TILE / 2, r * TILE + TILE / 2, 2.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }
  }

  function roundedRect(x, y, w, h, r, fill, stroke) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  function drawAbilities(abilities) {
    const now = performance.now();
    for (const ability of abilities) {
      if (!ability.active) continue;
      const info = abilityInfo[ability.type] || abilityInfo.speed;
      const pulse = 1 + Math.sin(now / 180 + ability.id) * 0.12;
      ctx.save();
      ctx.shadowColor = info.color;
      ctx.shadowBlur = 18;
      ctx.fillStyle = info.color;
      ctx.beginPath();
      ctx.arc(ability.x, ability.y, 10 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#04050d";
      ctx.font = "900 12px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(info.letter, ability.x, ability.y + 0.5);
      ctx.restore();
    }
  }

  function drawSheriff(sheriff, state) {
    if (!sheriff) return;
    const now = performance.now();
    const slow = state.sheriffSlowUntil > now;
    const eatReady = sheriff.eatCooldownUntil <= now;
    ctx.save();
    ctx.translate(sheriff.x, sheriff.y);

    if (slow) {
      ctx.strokeStyle = "rgba(255, 115, 198, .8)";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 24, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.shadowColor = eatReady ? "#ffd84a" : "#ff4b7d";
    ctx.shadowBlur = 18;
    ctx.fillStyle = "#ffd84a";
    ctx.beginPath();
    ctx.arc(0, 2, sheriff.radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = "#3b2104";
    ctx.fillRect(-17, -17, 34, 7);
    roundedCanvasRect(-12, -27, 24, 13, 4, "#6c3b09");

    ctx.fillStyle = "#10131f";
    ctx.beginPath();
    ctx.arc(-5, 0, 2.4, 0, Math.PI * 2);
    ctx.arc(6, 0, 2.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#10131f";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 5, 6, 0.15, Math.PI - 0.15);
    ctx.stroke();

    // Estrella de sheriff.
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5;
      const rr = i % 2 === 0 ? 5.8 : 2.5;
      ctx.lineTo(Math.cos(a) * rr, 17 + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function roundedCanvasRect(x, y, w, h, r, fill) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function drawGhost(ghost, state) {
    if (!ghost || !ghost.active) return;
    const now = performance.now();
    const invisible = ghost.invisibleUntil > now;
    const shield = ghost.shieldUntil > now;
    const boosted = ghost.boostUntil > now;
    const invulnerable = ghost.invulnerableUntil > now;
    const sheriffScreen = role === "sheriff" || role === "demo";

    ctx.save();
    ctx.translate(ghost.x, ghost.y);
    ctx.globalAlpha = invisible && sheriffScreen ? 0.28 : 1;

    if (shield) {
      ctx.strokeStyle = "rgba(93, 226, 255, .9)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 1, 22, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (boosted) {
      ctx.strokeStyle = "rgba(73, 255, 159, .85)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 1, 26, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.shadowColor = "#a36bff";
    ctx.shadowBlur = 14;
    ctx.fillStyle = invulnerable ? "#c5a8ff" : "#a36bff";
    ctx.beginPath();
    ctx.arc(0, -3, ghost.radius, Math.PI, 0);
    ctx.lineTo(ghost.radius, 13);
    for (let i = 0; i < 3; i++) {
      const px = ghost.radius - i * (ghost.radius * 0.66);
      ctx.quadraticCurveTo(px - 5, 20, px - 10, 13);
    }
    ctx.lineTo(-ghost.radius, 13);
    ctx.closePath();
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(-5, -2, 4, 0, Math.PI * 2);
    ctx.arc(6, -2, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#10131f";
    ctx.beginPath();
    ctx.arc(-4, -1, 1.7, 0, Math.PI * 2);
    ctx.arc(7, -1, 1.7, 0, Math.PI * 2);
    ctx.fill();

    // En la pantalla del jugador fantasma se muestra un indicador local para saber cuál controla.
    // El Sheriff no ve este indicador, así todos los fantasmas conservan el mismo aspecto para él.
    if (role === "ghost" && ghost.id === 0) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#ffd84a";
      ctx.font = "900 12px system-ui";
      ctx.textAlign = "center";
      ctx.fillText("TÚ", 0, -24);
    }
    ctx.restore();

    drawLives(ghost);
  }

  function drawLives(ghost) {
    ctx.save();
    ctx.translate(ghost.x - 13, ghost.y + 26);
    for (let i = 0; i < MAX_GHOST_LIVES; i++) {
      ctx.fillStyle = i < ghost.lives ? "#ffd84a" : "rgba(255,255,255,.18)";
      ctx.beginPath();
      ctx.arc(i * 10, 0, 3.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawForegroundText(state) {
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,.55)";
    roundedCanvasRect(16, 16, 430, 48, 14, "rgba(0,0,0,.55)");
    ctx.fillStyle = "#f8f7ff";
    ctx.font = "800 17px system-ui";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(formatTime(state.timeLeft), 32, 28);
    ctx.fillStyle = "#b8b6d9";
    ctx.font = "13px system-ui";
    ctx.fillText(state.message || "", 92, 30, 330);

    if (state.matchStatus === "ended") {
      ctx.fillStyle = "rgba(0,0,0,.72)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      drawCenteredText(
        state.winner === "Sheriff" ? "Ganó el Sheriff" : "Ganaron los Fantasmas",
        "Presiona Reiniciar en la pantalla del Sheriff para jugar otra vez.",
        state.winner === "Sheriff" ? "#ffd84a" : "#a36bff"
      );
    }
    ctx.restore();
  }

  function drawCenteredText(title, subtitle, color) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "900 46px system-ui";
    ctx.fillText(title, WIDTH / 2, HEIGHT / 2 - 18);
    ctx.fillStyle = "#f8f7ff";
    ctx.font = "600 18px system-ui";
    ctx.fillText(subtitle, WIDTH / 2, HEIGHT / 2 + 26);
    ctx.restore();
  }

  function updateHud(state) {
    if (!state) {
      timerHud.textContent = "03:00";
      ghostHud.textContent = "3 vidas";
      botsHud.textContent = "4";
      matchHud.textContent = "Sin partida";
      return;
    }
    timerHud.textContent = formatTime(state.timeLeft || 0);
    const realGhost = state.ghosts?.[0];
    ghostHud.textContent = realGhost?.active ? `${realGhost.lives} vidas` : "eliminado";
    botsHud.textContent = String((state.ghosts || []).slice(1).filter(g => g.active).length);
    if (state.matchStatus === "ended") matchHud.textContent = `Ganó: ${state.winner}`;
    else if (role === "ghost") matchHud.textContent = connected ? "Conectado" : "Reconectando";
    else if (role === "sheriff") matchHud.textContent = connected ? "Online" : "Esperando fantasma";
    else matchHud.textContent = "Demo";
  }

  function formatTime(seconds) {
    const s = Math.max(0, Math.ceil(seconds));
    const m = Math.floor(s / 60).toString().padStart(2, "0");
    const r = (s % 60).toString().padStart(2, "0");
    return `${m}:${r}`;
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;

    if (role === "sheriff" || role === "demo") {
      updateHostGame(dt, now);
      if (eatPressed) {
        attemptEat(now);
        eatPressed = false;
      }
      sendState(now);
    } else if (role === "ghost") {
      sendGhostInput();
    }

    draw();
    requestAnimationFrame(loop);
  }

  function setupInput() {
    window.addEventListener("keydown", e => {
      const key = e.key.toLowerCase();
      localKeys[key] = true;
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) e.preventDefault();
      if (key === "e" && (role === "sheriff" || role === "demo")) {
        eatPressed = true;
        e.preventDefault();
      }
    });
    window.addEventListener("keyup", e => {
      localKeys[e.key.toLowerCase()] = false;
    });

    let activePointer = null;
    const resetStick = () => {
      ghostInput = { x: 0, y: 0 };
      stick.style.transform = "translate(0px, 0px)";
      activePointer = null;
    };
    const updateStick = e => {
      const rect = touchPad.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const max = rect.width * 0.34;
      const mag = Math.hypot(dx, dy);
      const clamped = mag > max ? max / mag : 1;
      const sx = dx * clamped;
      const sy = dy * clamped;
      ghostInput = clampVector({ x: sx / max, y: sy / max });
      stick.style.transform = `translate(${sx}px, ${sy}px)`;
    };

    touchPad.addEventListener("pointerdown", e => {
      activePointer = e.pointerId;
      touchPad.setPointerCapture(activePointer);
      updateStick(e);
    });
    touchPad.addEventListener("pointermove", e => {
      if (activePointer === e.pointerId) updateStick(e);
    });
    touchPad.addEventListener("pointerup", resetStick);
    touchPad.addEventListener("pointercancel", resetStick);
  }

  function setupButtons() {
    btnCreateRoom.addEventListener("click", startAsSheriff);
    btnJoinRoom.addEventListener("click", joinAsGhost);
    btnDemo.addEventListener("click", startDemo);
    btnBack.addEventListener("click", () => {
      cleanConnection();
      role = "none";
      game = null;
      networkState = null;
      remoteGhostInput = { x: 0, y: 0 };
      startPanel.classList.remove("hidden");
      roomBox.classList.add("hidden");
      btnCreateRoom.disabled = false;
      connectionText.textContent = "Sin conexión todavía.";
      updateStatus("Listo para iniciar");
      setupRoleUI();
      showToast("Volviste al menú.");
    });
    btnRestart.addEventListener("click", () => {
      resetMatch();
      if (role === "sheriff" && conn?.open) conn.send({ type: "restart", state: serializeState() });
    });
    copyRoom.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(roomCodeEl.textContent.trim());
        showToast("Código copiado.");
      } catch (_) {
        showToast("No se pudo copiar automáticamente. Selecciona el código manualmente.");
      }
    });
    roomInput.addEventListener("keydown", e => {
      if (e.key === "Enter") joinAsGhost();
    });
  }

  setupInput();
  setupButtons();
  setupRoleUI();
  requestAnimationFrame(loop);
})();
