const STORAGE_KEY = "badminton-queue-state-v1";
const service = window.SupabaseQueueService;
const useSupabase = Boolean(service?.isConfigured);

const seedPlayers = [
  { id: "p-ana", name: "Ana Reyes", email: "ana@example.com", skill: "Advanced", stats: { played: 14, wins: 9, losses: 5 } },
  { id: "p-miguel", name: "Miguel Tan", email: "miguel@example.com", skill: "Intermediate", stats: { played: 11, wins: 6, losses: 5 } },
  { id: "p-kim", name: "Kim Santos", email: "kim@example.com", skill: "Intermediate", stats: { played: 8, wins: 5, losses: 3 } },
  { id: "p-jo", name: "Jo Lim", email: "jo@example.com", skill: "Beginner", stats: { played: 6, wins: 2, losses: 4 } },
  { id: "p-raf", name: "Rafael Cruz", email: "raf@example.com", skill: "Advanced", stats: { played: 18, wins: 12, losses: 6 } },
  { id: "p-bea", name: "Bea Chua", email: "bea@example.com", skill: "Intermediate", stats: { played: 9, wins: 4, losses: 5 } },
  { id: "p-luis", name: "Luis Ong", email: "luis@example.com", skill: "Beginner", stats: { played: 5, wins: 1, losses: 4 } },
  { id: "p-camille", name: "Camille Uy", email: "camille@example.com", skill: "Advanced", stats: { played: 16, wins: 10, losses: 6 } }
];

const defaultState = {
  currentUserId: null,
  nextGameNumber: 4,
  players: seedPlayers,
  waitingQueue: ["p-ana", "p-miguel", "p-kim", "p-jo", "p-raf", "p-bea", "p-luis", "p-camille"],
  courts: [
    { id: "court-1", name: "Court 1", activeGameId: "game-1" },
    { id: "court-2", name: "Court 2", activeGameId: "game-2" },
    { id: "court-3", name: "Court 3", activeGameId: null }
  ],
  games: [
    {
      id: "game-1",
      gameNumber: 1,
      courtId: "court-1",
      status: "playing",
      teamA: ["p-ana", "p-miguel"],
      teamB: ["p-kim", "p-jo"],
      startedAt: Date.now() - 9 * 60 * 1000
    },
    {
      id: "game-2",
      gameNumber: 2,
      courtId: "court-2",
      status: "playing",
      teamA: ["p-raf", "p-bea"],
      teamB: ["p-luis", "p-camille"],
      startedAt: Date.now() - 5 * 60 * 1000
    }
  ]
};

let state = structuredClone(defaultState);

const $ = (id) => document.getElementById(id);

const elements = {
  authView: $("authView"),
  dashboardView: $("dashboardView"),
  authForm: $("authForm"),
  usernameInput: $("usernameInput"),
  passwordInput: $("passwordInput"),
  skillInput: $("skillInput"),
  joinQueueButton: $("joinQueueButton"),
  leaveQueueButton: $("leaveQueueButton"),
  logoutButton: $("logoutButton"),
  generateMatchesButton: $("generateMatchesButton"),
  connectionStatus: $("connectionStatus"),
  myStatus: $("myStatus"),
  myGameNumber: $("myGameNumber"),
  gamesBeforeMe: $("gamesBeforeMe"),
  estimatedWait: $("estimatedWait"),
  courtGrid: $("courtGrid"),
  upcomingGames: $("upcomingGames"),
  waitingList: $("waitingList"),
  statsTitle: $("statsTitle"),
  gamesPlayed: $("gamesPlayed"),
  wins: $("wins"),
  losses: $("losses"),
  winRate: $("winRate"),
  adminPanel: $("adminPanel")
};

elements.authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  await withAction(async () => {
    const username = elements.usernameInput.value.trim();
    await signIn({
      username,
      name: username,
      email: usernameToInternalEmail(username),
      password: elements.passwordInput.value,
      skill: elements.skillInput.value
    });
  });
});

elements.joinQueueButton.addEventListener("click", async () => {
  await withAction(async () => {
    if (!state.currentUserId || state.waitingQueue.includes(state.currentUserId) || findUserGame(state.currentUserId)) return;
    if (useSupabase) {
      await service.joinQueue(state.currentUserId);
      await refreshFromSupabase();
      return;
    }

    state.waitingQueue.push(state.currentUserId);
    persistAndRender();
  });
});

elements.leaveQueueButton.addEventListener("click", async () => {
  await withAction(async () => {
    if (useSupabase) {
      await service.leaveQueue(state.currentUserId);
      await refreshFromSupabase();
      return;
    }

    state.waitingQueue = state.waitingQueue.filter((id) => id !== state.currentUserId);
    persistAndRender();
  });
});

elements.logoutButton.addEventListener("click", async () => {
  await withAction(async () => {
    if (useSupabase) {
      await service.signOut();
      state = { ...state, currentUserId: null };
      render();
      return;
    }

    state.currentUserId = null;
    persistAndRender();
  });
});

elements.generateMatchesButton.addEventListener("click", async () => {
  await withAction(async () => {
    await fillAvailableCourts();
    persistAndRender();
  });
});

async function init() {
  if (useSupabase) {
    setConnectionStatus("Supabase Free connected");
    await refreshFromSupabase();
    service.subscribe(async () => {
      await refreshFromSupabase();
    });
    service.client.auth.onAuthStateChange(async () => {
      await refreshFromSupabase();
    });
    return;
  }

  setConnectionStatus("Local demo mode. Add Free Supabase credentials to sync live.");
  state = loadLocalState();
  render();
}

function loadLocalState() {
  const stored = localStorage.getItem(STORAGE_KEY);
  return stored ? JSON.parse(stored) : structuredClone(defaultState);
}

function saveLocalState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

async function refreshFromSupabase() {
  const loadedState = await service.loadState();
  if (loadedState?.currentUserId) {
    state = loadedState;
  } else {
    state = { ...structuredClone(defaultState), currentUserId: null, players: [], waitingQueue: [], games: [], nextGameNumber: 1 };
    setConnectionStatus("Supabase Free connected. Sign in to enter the queue.");
  }
  render();
}

async function signIn(profile) {
  if (useSupabase) {
    await service.signInWithEmail(profile);
    await refreshFromSupabase();
    return;
  }

  const existing = state.players.find((player) => player.email === profile.email);
  if (existing) {
    state.currentUserId = existing.id;
  } else {
    const player = {
      id: `p-${crypto.randomUUID()}`,
      name: profile.name,
      email: profile.email,
      skill: profile.skill,
      stats: { played: 0, wins: 0, losses: 0 }
    };
    state.players.push(player);
    state.currentUserId = player.id;
  }
  persistAndRender();
}

async function fillAvailableCourts() {
  if (useSupabase) {
    let nextGameNumber = state.nextGameNumber;
    const queue = [...state.waitingQueue];

    for (const court of state.courts) {
      if (court.activeGameId || queue.length < 4) continue;
      const nextPlayers = queue.splice(0, 4);
      await service.createGame(court.id, nextGameNumber, nextPlayers);
      nextGameNumber += 1;
    }

    await refreshFromSupabase();
    return;
  }

  for (const court of state.courts) {
    if (court.activeGameId || state.waitingQueue.length < 4) continue;
    const nextPlayers = state.waitingQueue.slice(0, 4);

    state.waitingQueue.splice(0, 4);
    const game = {
      id: `game-${crypto.randomUUID()}`,
      gameNumber: state.nextGameNumber,
      courtId: court.id,
      status: "playing",
      teamA: [nextPlayers[0], nextPlayers[3]],
      teamB: [nextPlayers[1], nextPlayers[2]],
      startedAt: Date.now()
    };
    state.nextGameNumber += 1;
    state.games.push(game);
    court.activeGameId = game.id;
  }
}

async function completeGame(gameId, winningTeam) {
  if (useSupabase) {
    await service.completeGame(gameId, winningTeam);
    await refreshFromSupabase();
    await fillAvailableCourts();
    return;
  }

  const game = state.games.find((item) => item.id === gameId);
  if (!game || game.status !== "playing") return;

  const winners = winningTeam === "A" ? game.teamA : game.teamB;
  const losers = winningTeam === "A" ? game.teamB : game.teamA;

  winners.forEach((id) => updatePlayerStats(id, true));
  losers.forEach((id) => updatePlayerStats(id, false));

  game.status = "finished";
  game.winningTeam = winningTeam;
  game.finishedAt = Date.now();

  const court = state.courts.find((item) => item.id === game.courtId);
  if (court) court.activeGameId = null;

  await fillAvailableCourts();
  persistAndRender();
}

function updatePlayerStats(playerId, won) {
  const player = state.players.find((item) => item.id === playerId);
  if (!player) return;
  player.stats.played += 1;
  if (won) player.stats.wins += 1;
  else player.stats.losses += 1;
}

function findUserGame(playerId) {
  return state.games.find((game) => {
    if (game.status !== "playing") return false;
    return [...game.teamA, ...game.teamB].includes(playerId);
  });
}

function getPlayer(playerId) {
  return state.players.find((player) => player.id === playerId);
}

function getPlayerName(playerId) {
  return getPlayer(playerId)?.name ?? "Unknown player";
}

function render() {
  const isSignedIn = Boolean(state.currentUserId);
  elements.authView.classList.toggle("hidden", isSignedIn);
  elements.dashboardView.classList.toggle("hidden", !isSignedIn);
  if (!isSignedIn) return;

  renderMyStatus();
  renderCourts();
  renderUpcomingGames();
  renderWaitingList();
  renderStats();
  renderAdminPanel();
}

function renderMyStatus() {
  const userGame = findUserGame(state.currentUserId);
  const queueIndex = state.waitingQueue.indexOf(state.currentUserId);
  const user = getPlayer(state.currentUserId);

  if (userGame) {
    const court = state.courts.find((item) => item.id === userGame.courtId);
    elements.myStatus.textContent = `Playing on ${court?.name ?? "court"}`;
    elements.myGameNumber.textContent = `Game #${userGame.gameNumber}`;
    elements.gamesBeforeMe.textContent = "Now";
    elements.estimatedWait.textContent = "0 min";
  } else if (queueIndex >= 0) {
    const futureGameOffset = Math.floor(queueIndex / 4);
    elements.myStatus.textContent = `Queued as ${user?.name ?? "Player"}`;
    elements.myGameNumber.textContent = `Game #${state.nextGameNumber + futureGameOffset}`;
    elements.gamesBeforeMe.textContent = String(futureGameOffset);
    elements.estimatedWait.textContent = `${Math.max(1, futureGameOffset + 1) * 12} min`;
  } else {
    elements.myStatus.textContent = "Not queued";
    elements.myGameNumber.textContent = "-";
    elements.gamesBeforeMe.textContent = "-";
    elements.estimatedWait.textContent = "-";
  }
}

function renderCourts() {
  elements.courtGrid.innerHTML = state.courts.map((court) => {
    const game = state.games.find((item) => item.id === court.activeGameId);
    if (!game) {
      return `
        <article class="court-card">
          <div>
            <span class="badge">Available</span>
            <h3>${court.name}</h3>
          </div>
          <div class="court-lines">
            <p class="empty-state">No active match. Generate the next game when four players are ready.</p>
          </div>
        </article>
      `;
    }

    return `
      <article class="court-card">
        <div>
          <span class="badge">Game #${game.gameNumber}</span>
          <h3>${court.name}</h3>
        </div>
        <div class="court-lines">
          <div class="players">
            <div class="player-pill">${getPlayerName(game.teamA[0])} / ${getPlayerName(game.teamA[1])}</div>
            <div class="player-pill">${getPlayerName(game.teamB[0])} / ${getPlayerName(game.teamB[1])}</div>
          </div>
        </div>
        <p class="meta">Started ${minutesSince(game.startedAt)} min ago</p>
      </article>
    `;
  }).join("");
}

function renderUpcomingGames() {
  const chunks = [];
  for (let index = 0; index < state.waitingQueue.length; index += 4) {
    chunks.push(state.waitingQueue.slice(index, index + 4));
  }

  elements.upcomingGames.innerHTML = chunks.length
    ? chunks.map((playerIds, index) => `
      <article class="match-card">
        <div>
          <span class="badge">Game #${state.nextGameNumber + index}</span>
          <h3>${playerIds.map(getPlayerName).join(" / ")}</h3>
          <p class="meta">${playerIds.length === 4 ? "Ready to play" : `${4 - playerIds.length} more player${4 - playerIds.length === 1 ? "" : "s"} needed`}</p>
        </div>
      </article>
    `).join("")
    : `<p class="empty-state">No upcoming games yet.</p>`;
}

function renderWaitingList() {
  elements.waitingList.innerHTML = state.waitingQueue.length
    ? state.waitingQueue.map((playerId, index) => {
      const player = getPlayer(playerId);
      return `
        <article class="player-row">
          <div>
            <strong>${index + 1}. ${player?.name ?? "Unknown player"}</strong>
            <span>${player?.skill ?? "Skill not set"}</span>
          </div>
          <span>Game #${state.nextGameNumber + Math.floor(index / 4)}</span>
        </article>
      `;
    }).join("")
    : `<p class="empty-state">The waiting list is empty.</p>`;
}

function renderStats() {
  const user = getPlayer(state.currentUserId);
  const stats = user?.stats ?? { played: 0, wins: 0, losses: 0 };
  const winRate = stats.played ? Math.round((stats.wins / stats.played) * 100) : 0;
  elements.statsTitle.textContent = `${user?.name ?? "My"} games`;
  elements.gamesPlayed.textContent = stats.played;
  elements.wins.textContent = stats.wins;
  elements.losses.textContent = stats.losses;
  elements.winRate.textContent = `${winRate}%`;
}

function renderAdminPanel() {
  const activeGames = state.games.filter((game) => game.status === "playing");
  elements.adminPanel.innerHTML = activeGames.length
    ? activeGames.map((game) => `
      <article class="match-card">
        <div>
          <span class="badge">Game #${game.gameNumber}</span>
          <h3>${getPlayerName(game.teamA[0])} / ${getPlayerName(game.teamA[1])}</h3>
          <p class="meta">vs ${getPlayerName(game.teamB[0])} / ${getPlayerName(game.teamB[1])}</p>
        </div>
        <div class="match-actions">
          <button class="small-button" type="button" data-game="${game.id}" data-winner="A">Team A won</button>
          <button class="small-button" type="button" data-game="${game.id}" data-winner="B">Team B won</button>
        </div>
      </article>
    `).join("")
    : `<p class="empty-state">No active games to score.</p>`;

  elements.adminPanel.querySelectorAll("button[data-game]").forEach((button) => {
    button.addEventListener("click", async () => {
      await withAction(async () => completeGame(button.dataset.game, button.dataset.winner));
    });
  });
}

function minutesSince(timestamp) {
  return Math.max(0, Math.round((Date.now() - timestamp) / 60000));
}

function persistAndRender() {
  if (!useSupabase) saveLocalState();
  render();
}

function setConnectionStatus(message) {
  elements.connectionStatus.textContent = message;
}

async function withAction(action) {
  try {
    setBusy(true);
    await action();
  } catch (error) {
    alert(error.message ?? "Something went wrong.");
  } finally {
    setBusy(false);
  }
}

function setBusy(isBusy) {
  [
    elements.joinQueueButton,
    elements.leaveQueueButton,
    elements.generateMatchesButton,
    elements.logoutButton
  ].forEach((button) => {
    button.disabled = isBusy;
  });
}

function usernameToInternalEmail(username) {
  const normalized = username
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "");
  return `${normalized}@badminton.local`;
}

init();
