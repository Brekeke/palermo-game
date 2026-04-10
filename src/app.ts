import express from 'express';
import path from 'path';
import {
  initDb, getGame, updateGame, resetGame, resetAll,
  getPlayers, getAlivePlayers, getPlayerBySlug, getPlayerById,
  createPlayer, updatePlayerRole, killPlayer, revivePlayer, updatePlayerStatus,
  getRoleConfigs, setRoleConfig, setRoundDuration,
  getActions, insertAction, hasActed, hasEverActed,
  getNightLog, getAllNightLogs
} from './database';
import { ROLES, getRoleById } from './roles';
import {
  assignRoles, checkWinCondition, startNight, resolveNight,
  resolveDayVote, getAvailableActions, getActionLabel, actionNeedsSecondTarget
} from './game-logic';
import { ActionType } from './types';

const app = express();
const PORT = parseInt(process.env.PORT || '3000', 10);

// Setup
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use(express.urlencoded({ extended: true }));

// Simple flash message via query params
function getFlash(req: express.Request): { flash: string | null; flashType: string } {
  const flash = (req.query.flash as string) || null;
  const flashType = (req.query.flashType as string) || 'info';
  return { flash, flashType };
}

// ─── Auto-resolve when timer expires ───

async function checkAutoResolve() {
  const game = await getGame();
  if (game.round_duration === 0 || !game.phase_started_at) return;
  const now = Math.floor(Date.now() / 1000);
  const deadline = game.phase_started_at + game.round_duration;
  if (now >= deadline && game.phase === 'day_voting') {
    await resolveDayVote();
  }
}

// ─── API (for timer polling) ───

app.get('/api/state', async (req, res) => {
  await checkAutoResolve();
  const game = await getGame();
  const now = Math.floor(Date.now() / 1000);
  const deadline = game.phase_started_at ? game.phase_started_at + game.round_duration : null;
  const remaining = deadline ? Math.max(0, deadline - now) : null;
  res.json({
    phase: game.phase,
    round_number: game.round_number,
    remaining,
    deadline,
    winner: game.winner,
  });
});

// ─── Registration ───

app.get('/', async (req, res) => {
  const game = await getGame();
  const players = await getPlayers();
  res.render('index', { game, players, ...getFlash(req) });
});

app.post('/register', async (req, res) => {
  const { name, slug } = req.body;
  if (!name || !slug) {
    return res.redirect('/?flash=Vyplnte+jmeno+i+slug&flashType=error');
  }

  const cleanSlug = slug.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '');
  if (!cleanSlug) {
    return res.redirect('/?flash=Slug+musi+obsahovat+pismena+nebo+cisla&flashType=error');
  }

  try {
    await createPlayer(name.trim(), cleanSlug);
    return res.redirect(`/player/${cleanSlug}?flash=Registrace+uspesna!&flashType=success`);
  } catch (err: any) {
    if (err.message?.includes('unique') || err.message?.includes('duplicate') || err.code === '23505') {
      return res.redirect('/?flash=Tento+slug+uz+nekdo+pouziva!&flashType=error');
    }
    return res.redirect('/?flash=Chyba+pri+registraci&flashType=error');
  }
});

// ─── Player Page ───

app.get('/player/:slug', async (req, res) => {
  const player = await getPlayerBySlug(req.params.slug);
  if (!player) {
    return res.redirect('/?flash=Hrac+nenalezen&flashType=error');
  }

  const game = await getGame();
  const roleDef = player.role ? getRoleById(player.role) : null;
  const alivePlayers = await getAlivePlayers();
  const targets = alivePlayers.filter(p => p.id !== player.id);
  const availableActions = await getAvailableActions(player);

  const actionLabels: Record<string, string> = {};
  for (const a of availableActions) {
    actionLabels[a] = getActionLabel(a);
  }

  const alreadyActed: Record<string, boolean> = {};
  for (const a of availableActions) {
    alreadyActed[a] = await hasActed(game.round_number, player.id, a);
  }

  let mafiaMembers: any[] = [];
  if (player.role === 'mafia') {
    mafiaMembers = (await getPlayers()).filter(p => p.role === 'mafia' && p.alive);
  }

  const investigations = await getNightLog(game.round_number, String(player.id));
  const announcements = await getNightLog(game.round_number, 'all');

  let killedThisNight: string[] = [];
  if (player.role === 'pathologist' && game.phase === 'night') {
    // Show previous round's kills for context
  }

  res.render('player', {
    player, game, roleDef, targets, availableActions, actionLabels,
    alreadyActed, mafiaMembers, investigations, announcements, allRoles: ROLES,
    ...getFlash(req)
  });
});

app.post('/player/:slug/action', async (req, res) => {
  const player = await getPlayerBySlug(req.params.slug);
  if (!player || !player.alive) {
    return res.redirect(`/player/${req.params.slug}?flash=Neplatna+akce&flashType=error`);
  }

  const game = await getGame();
  const { action_type, target_id, target2_id } = req.body;

  if (!action_type) {
    return res.redirect(`/player/${req.params.slug}?flash=Nebyla+vybrana+akce&flashType=error`);
  }

  const available = await getAvailableActions(player);
  if (!available.includes(action_type as ActionType)) {
    return res.redirect(`/player/${req.params.slug}?flash=Tuto+akci+nemuze+provest&flashType=error`);
  }

  if (await hasActed(game.round_number, player.id, action_type as ActionType)) {
    return res.redirect(`/player/${req.params.slug}?flash=Uz+jste+tuto+akci+provedli&flashType=error`);
  }

  const phase = game.phase;
  const targetIdNum = target_id ? parseInt(target_id, 10) : null;
  const target2IdNum = target2_id ? parseInt(target2_id, 10) : null;

  await insertAction(
    game.round_number,
    phase,
    player.id,
    action_type as ActionType,
    targetIdNum,
    target2IdNum
  );

  return res.redirect(`/player/${req.params.slug}?flash=Akce+odeslana!&flashType=success`);
});

// ─── Admin ───

function getDefaultRoleCounts(playerCount: number): Record<string, number> {
  const defaults: Record<string, number> = {};
  const mafiaCount = Math.max(1, Math.floor(playerCount / 3));
  defaults['mafia'] = mafiaCount;
  defaults['katany'] = playerCount >= 4 ? 1 : 0;
  defaults['bodyguard'] = playerCount >= 8 ? 1 : 0;
  defaults['doctor'] = playerCount >= 10 ? 1 : 0;
  defaults['angel'] = playerCount >= 12 ? 1 : 0;
  defaults['slime'] = playerCount >= 14 ? 1 : 0;
  defaults['amor'] = playerCount >= 16 ? 1 : 0;
  defaults['girl'] = playerCount >= 18 ? 1 : 0;
  defaults['prasak'] = playerCount >= 10 ? 1 : 0;
  defaults['serial_killer'] = playerCount >= 15 ? 1 : 0;
  return defaults;
}

app.get('/admin', async (req, res) => {
  const game = await getGame();
  const players = await getPlayers();
  const roleConfigs = await getRoleConfigs();
  const actions = game.round_number > 0 ? await getActions(game.round_number) : [];
  const nightLogs = await getAllNightLogs();
  const defaults = getDefaultRoleCounts(players.length);

  const playerMap: Record<number, string> = {};
  for (const p of players) {
    playerMap[p.id] = p.name;
  }

  res.render('admin', {
    game, players, roleConfigs, actions, nightLogs, playerMap,
    allRoles: ROLES, defaults,
    ...getFlash(req)
  });
});

app.post('/admin/seed-players', async (req, res) => {
  const names = [
    'Honza', 'Petra', 'Karel', 'Jana', 'Tomas', 'Eva', 'Martin', 'Lucie',
    'David', 'Tereza', 'Jakub', 'Klara', 'Vojta', 'Aneta', 'Marek', 'Simona'
  ];
  let added = 0;
  for (const name of names) {
    const slug = name.toLowerCase();
    try {
      await createPlayer(name, slug);
      added++;
    } catch {}
  }
  res.redirect(`/admin?flash=${added}+hracu+vygenerovano&flashType=success`);
});

app.post('/admin/reset', async (req, res) => {
  await resetGame();
  res.redirect('/admin?flash=Hra+resetovana!+Hraci+zachovani.&flashType=success');
});

app.post('/admin/reset-all', async (req, res) => {
  await resetAll();
  res.redirect('/admin?flash=Vse+smazano!&flashType=success');
});

app.post('/admin/config', async (req, res) => {
  for (const key of Object.keys(req.body)) {
    if (key.startsWith('role_')) {
      const roleId = key.replace('role_', '');
      const count = parseInt(req.body[key], 10) || 0;
      await setRoleConfig(roleId, count);
    }
  }
  if (req.body.round_duration) {
    const mins = parseInt(req.body.round_duration, 10);
    if (mins > 0) await setRoundDuration(mins * 60);
  }
  res.redirect('/admin?flash=Nastaveni+ulozeno&flashType=success');
});

app.post('/admin/assign-roles', async (req, res) => {
  const result = await assignRoles();
  if (!result.success) {
    return res.redirect(`/admin?flash=${encodeURIComponent(result.error || 'Chyba')}&flashType=error`);
  }
  await startNight();
  res.redirect('/admin?flash=Role+prirazeny,+hra+zahajena!&flashType=success');
});

app.post('/admin/set-role', async (req, res) => {
  const { player_id, role } = req.body;
  if (player_id && role) {
    await updatePlayerRole(parseInt(player_id, 10), role);
  }
  res.redirect('/admin?flash=Role+prirazena&flashType=success');
});

app.post('/admin/advance', async (req, res) => {
  const game = await getGame();
  if (game.phase === 'day_discussion') {
    await updateGame('day_voting');
    res.redirect('/admin?flash=Hlasovani+zahajeno&flashType=success');
  } else {
    res.redirect('/admin?flash=Nelze+posunut+fazi&flashType=error');
  }
});

app.post('/admin/resolve', async (req, res) => {
  const game = await getGame();
  let log: string[] = [];

  if (game.phase === 'night') {
    log = await resolveNight();
  } else if (game.phase === 'day_voting') {
    log = await resolveDayVote();
  } else {
    return res.redirect('/admin?flash=Nelze+vyresit+tuto+fazi&flashType=error');
  }

  const flashMsg = log.length > 0 ? log.join(' | ') : 'Faze vyresena';
  res.redirect(`/admin?flash=${encodeURIComponent(flashMsg)}&flashType=success`);
});

app.post('/admin/kill', async (req, res) => {
  const { player_id } = req.body;
  if (player_id) {
    await killPlayer(parseInt(player_id, 10));
  }
  res.redirect('/admin?flash=Hrac+zabit&flashType=success');
});

app.post('/admin/revive', async (req, res) => {
  const { player_id } = req.body;
  if (player_id) {
    await revivePlayer(parseInt(player_id, 10));
  }
  res.redirect('/admin?flash=Hrac+oziven&flashType=success');
});

// ─── Start Server ───

async function start() {
  await initDb();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Mestecko Palermo bezi na http://localhost:${PORT}`);
    console.log(`Admin panel: http://localhost:${PORT}/admin`);
  });
}

start().catch(err => {
  console.error('Failed to start:', err);
  process.exit(1);
});
