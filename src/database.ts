import { Pool } from 'pg';
import { Game, Player, Action, NightLog, RoleConfig, ActionType, GamePhase, RoleId } from './types';
import { ROLES } from './roles';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('localhost') ? false : { rejectUnauthorized: false },
});

export function getPool(): Pool {
  return pool;
}

export async function initDb(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS game (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        phase TEXT NOT NULL DEFAULT 'registration',
        round_number INTEGER NOT NULL DEFAULT 0,
        winner TEXT DEFAULT NULL,
        round_duration INTEGER NOT NULL DEFAULT 1800,
        phase_started_at INTEGER DEFAULT NULL
      );

      CREATE TABLE IF NOT EXISTS role_config (
        role TEXT PRIMARY KEY,
        count INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS players (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        role TEXT DEFAULT NULL,
        alive INTEGER NOT NULL DEFAULT 1,
        can_vote INTEGER NOT NULL DEFAULT 1,
        can_speak INTEGER NOT NULL DEFAULT 1,
        paralyzed INTEGER NOT NULL DEFAULT 0,
        protected_by_angel INTEGER DEFAULT NULL,
        is_loved_with INTEGER DEFAULT NULL
      );

      CREATE TABLE IF NOT EXISTS actions (
        id SERIAL PRIMARY KEY,
        round_number INTEGER NOT NULL,
        phase TEXT NOT NULL,
        actor_id INTEGER NOT NULL REFERENCES players(id),
        action_type TEXT NOT NULL,
        target_id INTEGER REFERENCES players(id),
        target2_id INTEGER REFERENCES players(id),
        detail TEXT DEFAULT NULL
      );

      CREATE TABLE IF NOT EXISTS night_log (
        id SERIAL PRIMARY KEY,
        round_number INTEGER NOT NULL,
        message TEXT NOT NULL,
        visible_to TEXT DEFAULT NULL
      );

      INSERT INTO game (id, phase, round_number, winner, round_duration, phase_started_at)
      VALUES (1, 'registration', 0, NULL, 1800, NULL)
      ON CONFLICT (id) DO NOTHING;
    `);

    // Seed role_config with all roles at 0
    for (const role of ROLES) {
      await client.query(
        'INSERT INTO role_config (role, count) VALUES ($1, $2) ON CONFLICT (role) DO NOTHING',
        [role.id, 0]
      );
    }

    // Seed default players
    const defaultPlayers = [
      'Dejv', 'Pavel', 'Jirka', 'Riči', 'Jencek', 'Eliška', 'Kamča', 'Hany',
      'Luboš', 'Štěpánka', 'Natka', 'Lenka', 'Nikča', 'Martin', 'Barča', 'Filip'
    ];
    for (const name of defaultPlayers) {
      const slug = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
      await client.query(
        'INSERT INTO players (name, slug) VALUES ($1, $2) ON CONFLICT (slug) DO NOTHING',
        [name, slug]
      );
    }
  } finally {
    client.release();
  }
}

// ─── Game ───
export async function getGame(): Promise<Game> {
  const { rows } = await pool.query('SELECT * FROM game WHERE id = 1');
  return rows[0] as Game;
}

export async function updateGame(phase: GamePhase, roundNumber?: number, winner?: string | null) {
  const g = await getGame();
  const now = Math.floor(Date.now() / 1000);
  await pool.query(
    'UPDATE game SET phase = $1, round_number = $2, winner = $3, phase_started_at = $4 WHERE id = 1',
    [phase, roundNumber ?? g.round_number, winner ?? g.winner, now]
  );
}

export async function setRoundDuration(seconds: number) {
  await pool.query('UPDATE game SET round_duration = $1 WHERE id = 1', [seconds]);
}

export async function resetGame() {
  await pool.query(`
    DELETE FROM actions;
    DELETE FROM night_log;
    UPDATE players SET role = NULL, alive = 1, can_vote = 1, can_speak = 1, paralyzed = 0, protected_by_angel = NULL, is_loved_with = NULL;
    UPDATE game SET phase = 'registration', round_number = 0, winner = NULL, phase_started_at = NULL WHERE id = 1;
  `);
}

export async function resetAll() {
  await pool.query(`
    DELETE FROM actions;
    DELETE FROM night_log;
    DELETE FROM players;
    UPDATE game SET phase = 'registration', round_number = 0, winner = NULL, phase_started_at = NULL WHERE id = 1;
  `);
  await pool.query('UPDATE role_config SET count = 0');
}

// ─── Players ───
export async function getPlayers(): Promise<Player[]> {
  const { rows } = await pool.query('SELECT * FROM players ORDER BY id');
  return rows as Player[];
}

export async function getAlivePlayers(): Promise<Player[]> {
  const { rows } = await pool.query('SELECT * FROM players WHERE alive = 1 ORDER BY id');
  return rows as Player[];
}

export async function getPlayerBySlug(slug: string): Promise<Player | undefined> {
  const { rows } = await pool.query('SELECT * FROM players WHERE slug = $1', [slug]);
  return rows[0] as Player | undefined;
}

export async function getPlayerById(id: number): Promise<Player | undefined> {
  const { rows } = await pool.query('SELECT * FROM players WHERE id = $1', [id]);
  return rows[0] as Player | undefined;
}

export async function createPlayer(name: string, slug: string): Promise<Player> {
  const { rows } = await pool.query(
    'INSERT INTO players (name, slug) VALUES ($1, $2) RETURNING *',
    [name, slug]
  );
  return rows[0] as Player;
}

export async function updatePlayerRole(playerId: number, role: RoleId | null) {
  await pool.query('UPDATE players SET role = $1 WHERE id = $2', [role, playerId]);
}

export async function killPlayer(playerId: number) {
  await pool.query('UPDATE players SET alive = 0 WHERE id = $1', [playerId]);
}

export async function revivePlayer(playerId: number) {
  await pool.query('UPDATE players SET alive = 1, can_vote = 1, can_speak = 1, paralyzed = 0 WHERE id = $1', [playerId]);
}

export async function updatePlayerStatus(playerId: number, updates: Partial<Pick<Player, 'can_vote' | 'can_speak' | 'paralyzed' | 'protected_by_angel' | 'is_loved_with'>>) {
  const entries = Object.entries(updates).filter(([_, v]) => v !== undefined);
  if (entries.length === 0) return;
  const sets = entries.map(([k], i) => `${k} = $${i + 1}`);
  const values = entries.map(([_, v]) => v);
  await pool.query(`UPDATE players SET ${sets.join(', ')} WHERE id = $${values.length + 1}`, [...values, playerId]);
}

export async function resetPlayerStatuses() {
  await pool.query('UPDATE players SET paralyzed = 0 WHERE alive = 1');
}

// ─── Role Config ───
export async function getRoleConfigs(): Promise<RoleConfig[]> {
  const { rows } = await pool.query('SELECT * FROM role_config ORDER BY role');
  return rows as RoleConfig[];
}

export async function setRoleConfig(role: string, count: number) {
  await pool.query('UPDATE role_config SET count = $1 WHERE role = $2', [count, role]);
}

// ─── Actions ───
export async function getActions(roundNumber: number, phase?: string): Promise<Action[]> {
  if (phase) {
    const { rows } = await pool.query('SELECT * FROM actions WHERE round_number = $1 AND phase = $2 ORDER BY id', [roundNumber, phase]);
    return rows as Action[];
  }
  const { rows } = await pool.query('SELECT * FROM actions WHERE round_number = $1 ORDER BY id', [roundNumber]);
  return rows as Action[];
}

export async function getActionsByType(roundNumber: number, actionType: ActionType): Promise<Action[]> {
  const { rows } = await pool.query('SELECT * FROM actions WHERE round_number = $1 AND action_type = $2 ORDER BY id', [roundNumber, actionType]);
  return rows as Action[];
}

export async function getActionByActor(roundNumber: number, actorId: number, phase: string): Promise<Action | undefined> {
  const { rows } = await pool.query('SELECT * FROM actions WHERE round_number = $1 AND actor_id = $2 AND phase = $3', [roundNumber, actorId, phase]);
  return rows[0] as Action | undefined;
}

export async function hasActed(roundNumber: number, actorId: number, actionType: ActionType): Promise<boolean> {
  const { rows } = await pool.query('SELECT COUNT(*) as cnt FROM actions WHERE round_number = $1 AND actor_id = $2 AND action_type = $3', [roundNumber, actorId, actionType]);
  return parseInt(rows[0].cnt, 10) > 0;
}

export async function hasEverActed(actorId: number, actionType: ActionType): Promise<boolean> {
  const { rows } = await pool.query('SELECT COUNT(*) as cnt FROM actions WHERE actor_id = $1 AND action_type = $2', [actorId, actionType]);
  return parseInt(rows[0].cnt, 10) > 0;
}

export async function insertAction(roundNumber: number, phase: string, actorId: number, actionType: ActionType, targetId: number | null, target2Id?: number | null, detail?: string | null) {
  await pool.query(
    'INSERT INTO actions (round_number, phase, actor_id, action_type, target_id, target2_id, detail) VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [roundNumber, phase, actorId, actionType, targetId, target2Id ?? null, detail ?? null]
  );
}

// ─── Night Log ───
export async function getNightLog(roundNumber: number, visibleTo?: string): Promise<NightLog[]> {
  if (visibleTo) {
    const { rows } = await pool.query(
      "SELECT * FROM night_log WHERE round_number = $1 AND (visible_to IS NULL OR visible_to = $2 OR visible_to = 'all') ORDER BY id",
      [roundNumber, visibleTo]
    );
    return rows as NightLog[];
  }
  const { rows } = await pool.query('SELECT * FROM night_log WHERE round_number = $1 ORDER BY id', [roundNumber]);
  return rows as NightLog[];
}

export async function addNightLog(roundNumber: number, message: string, visibleTo?: string | null) {
  await pool.query('INSERT INTO night_log (round_number, message, visible_to) VALUES ($1, $2, $3)', [roundNumber, message, visibleTo ?? null]);
}

export async function getAllNightLogs(): Promise<NightLog[]> {
  const { rows } = await pool.query('SELECT * FROM night_log ORDER BY round_number, id');
  return rows as NightLog[];
}
