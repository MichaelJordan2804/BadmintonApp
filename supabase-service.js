window.SupabaseQueueService = (() => {
  const config = window.BADMINTON_SUPABASE ?? {};
  const isConfigured = Boolean(config.url && config.anonKey && window.supabase);
  const client = isConfigured ? window.supabase.createClient(config.url, config.anonKey) : null;
  const realtimeChannels = [];

  async function getSessionUser() {
    if (!client) return null;
    const { data } = await client.auth.getUser();
    return data.user ?? null;
  }

  async function signInWithEmail({ name, email, password, skill }) {
    if (!client) return null;
    if (!password || password.length < 6) {
      throw new Error("Please enter a password with at least 6 characters.");
    }

    const signUpResult = await client.auth.signUp({
      email,
      password,
      options: {
        data: {
          display_name: name,
          skill_level: skill
        }
      }
    });

    if (signUpResult.error && !signUpResult.error.message.toLowerCase().includes("already")) {
      throw signUpResult.error;
    }

    const signInResult = signUpResult.data.session
      ? signUpResult
      : await client.auth.signInWithPassword({ email, password });

    if (signInResult.error) throw signInResult.error;
    const user = signInResult.data.user;
    await upsertProfile(user.id, name, email, skill);
    return user;
  }

  async function signOut() {
    if (!client) return;
    await client.auth.signOut();
  }

  async function upsertProfile(id, displayName, email, skillLevel) {
    const { error } = await client
      .from("profiles")
      .upsert({
        id,
        display_name: displayName,
        email,
        skill_level: skillLevel
      }, { onConflict: "id" });
    if (error) throw error;
  }

  async function ensureProfileFromAuth(user) {
    if (!user) return;
    const metadata = user.user_metadata ?? {};
    const displayName = metadata.display_name || metadata.full_name || user.email?.split("@")[0] || "Player";
    const skillLevel = metadata.skill_level || "Intermediate";
    await upsertProfile(user.id, displayName, user.email, skillLevel);
  }

  async function loadState() {
    if (!client) return null;
    const user = await getSessionUser();
    if (!user) return { currentUserId: null };

    await ensureProfileFromAuth(user);

    const [profiles, courts, queueEntries, matches, stats] = await Promise.all([
      client.from("profiles").select("*").order("display_name"),
      client.from("courts").select("*").eq("is_active", true).order("name"),
      client.from("queue_entries").select("*").eq("status", "waiting").order("queue_position"),
      client.from("matches").select("*").in("status", ["playing", "queued"]).order("game_number"),
      client.from("player_statistics").select("*")
    ]);

    for (const result of [profiles, courts, queueEntries, matches, stats]) {
      if (result.error) throw result.error;
    }

    const statistics = new Map(stats.data.map((item) => [item.profile_id, item]));
    const games = matches.data.map((match) => ({
      id: match.id,
      gameNumber: match.game_number,
      courtId: match.court_id,
      status: match.status,
      teamA: [match.team_a_player_1, match.team_a_player_2].filter(Boolean),
      teamB: [match.team_b_player_1, match.team_b_player_2].filter(Boolean),
      winningTeam: match.winning_team,
      startedAt: match.started_at ? new Date(match.started_at).getTime() : Date.now()
    }));

    return {
      currentUserId: user.id,
      nextGameNumber: getNextGameNumber(matches.data),
      players: profiles.data.map((profile) => {
        const playerStats = statistics.get(profile.id);
        return {
          id: profile.id,
          name: profile.display_name,
          email: profile.email,
          skill: profile.skill_level,
          stats: {
            played: playerStats?.games_played ?? 0,
            wins: playerStats?.wins ?? 0,
            losses: playerStats?.losses ?? 0
          }
        };
      }),
      waitingQueue: queueEntries.data.map((entry) => entry.player_id),
      courts: courts.data.map((court) => {
        const activeGame = games.find((game) => game.courtId === court.id && game.status === "playing");
        return { id: court.id, name: court.name, activeGameId: activeGame?.id ?? null };
      }),
      games
    };
  }

  async function joinQueue(playerId) {
    const { count, error: countError } = await client
      .from("queue_entries")
      .select("id", { count: "exact", head: true })
      .eq("status", "waiting");
    if (countError) throw countError;

    const { error } = await client
      .from("queue_entries")
      .insert({ player_id: playerId, queue_position: (count ?? 0) + 1 });
    if (error) throw error;
  }

  async function leaveQueue(playerId) {
    const { error } = await client
      .from("queue_entries")
      .update({ status: "cancelled" })
      .eq("player_id", playerId)
      .eq("status", "waiting");
    if (error) throw error;
  }

  async function createGame(courtId, gameNumber, playerIds) {
    const { error: matchError } = await client.from("matches").insert({
      game_number: gameNumber,
      court_id: courtId,
      status: "playing",
      team_a_player_1: playerIds[0],
      team_a_player_2: playerIds[3],
      team_b_player_1: playerIds[1],
      team_b_player_2: playerIds[2],
      started_at: new Date().toISOString()
    });
    if (matchError) throw matchError;

    const { error: queueError } = await client
      .from("queue_entries")
      .update({ status: "assigned" })
      .in("player_id", playerIds)
      .eq("status", "waiting");
    if (queueError) throw queueError;
  }

  async function completeGame(gameId, winningTeam) {
    const { error } = await client
      .from("matches")
      .update({
        status: "finished",
        winning_team: winningTeam,
        finished_at: new Date().toISOString()
      })
      .eq("id", gameId);
    if (error) throw error;
  }

  function subscribe(onChange) {
    if (!client) return;
    ["profiles", "courts", "queue_entries", "matches"].forEach((table) => {
      const channel = client
        .channel(`free-plan-${table}`)
        .on("postgres_changes", { event: "*", schema: "public", table }, onChange)
        .subscribe();
      realtimeChannels.push(channel);
    });
  }

  function unsubscribeAll() {
    realtimeChannels.splice(0).forEach((channel) => client?.removeChannel(channel));
  }

  function getNextGameNumber(matches) {
    const highest = matches.reduce((max, match) => Math.max(max, match.game_number), 0);
    return highest + 1;
  }

  return {
    client,
    isConfigured,
    getSessionUser,
    signInWithEmail,
    signOut,
    loadState,
    joinQueue,
    leaveQueue,
    createGame,
    completeGame,
    subscribe,
    unsubscribeAll
  };
})();
