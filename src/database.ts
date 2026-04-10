import Database from 'better-sqlite3';
import path from 'path';
import { Game, Player, Action, NightLog, RoleConfig, ActionType, GamePhase, RoleId } from './types';
import { ROLES } from './roles';

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'palermo.db');

let db: Database.Database;

export function getDb(): Database.Database {
  if (!db) {
    const fs = require('fs');
    const dir = path.dirname(DB_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    initSchema();
  }
  return db;
}

function initSchema() {
  const d = getDb();
  d.exec(`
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
      id INTEGER PRIMARY KEY AUTOINCREMENT,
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
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      round_number INTEGER NOT NULL,
      phase TEXT NOT NULL,
      actor_id INTEGER NOT NULL REFERENCES players(id),
      action_type TEXT NOT NULL,
      target_id INTEGER REFERENCES players(id),
      target2_id INTEGER REFERENCES players(id),
      detail TEXT DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS night_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      round_number INTEGER NOT NULL,
      message TEXT NOT NULL,
      visible_to TEXT DEFAULT NULL
    );

    INSERT OR IGNORE INTO game (id, phase, round_number, winner, round_duration, phase_started_at)
    VALUES (1, 'registration', 0, NULL, 1800, NULL);
  `);

  // Seed role_config with all roles at 0
  const insertConfig = d.prepare('INSERT OR IGNORE INTO role_config (role, count) VALUES (?, ?)');
  for (const role of ROLES) {
    insertConfig.run(role.id, 0);
  }
}

// ─── Game ───
export function getGame(): Game {
  return getDb().prepare('SELECT * FROM game WHERE id = 1').get() as Game;
}

export function updateGame(phase: GamePhase, roundNumber?: number, winner?: string | null) {
  const g = getGame();
  const now = Math.floor(Date.now() / 1000);
  getDb().prepare('UPDATE game SET phase = ?, round_number = ?, winner = ?, phase_started_at = ? WHERE id = 1').run(
    phase,
    roundNumber ?? g.round_number,
    winner ?? g.winner,
    now
  );
}

export function setRoundDuration(seconds: number) {
  getDb().prepare('UPDATE game SET round_duration = ? WHERE id = 1').run(seconds);
}

export function resetGame() {
  const d = getDb();
  d.exec(`
    DELETE FROM actions;
    DELETE FROM night_log;
    UPDATE players SET role = NULL, alive = 1, can_vote = 1, can_speak = 1, paralyzed = 0, protected_by_angel = NULL, is_loved_with = NULL;
    UPDATE game SET phase = 'registration', round_number = 0, winner = NULL, phase_started_at = NULL WHERE id = 1;
  `);
}

export function resetAll() {
  const d = getDb();
  d.exec(`
    DELETE FROM actions;
    DELETE FROM night_log;
    DELETE FROM players;
    UPDATE game SET phase = 'registration', round_number = 0, winner = NULL, phase_started_at = NULL WHERE id = 1;
  `);
  d.prepare('UPDATE role_config SET count = 0').run();
}

// ─── Players ───
export function getPlayers(): Player[] {
  return getDb().prepare('SELECT * FROM players ORDER BY id').all() as Player[];
}

export function getAlivePlayers(): Player[] {
  return getDb().prepare('SELECT * FROM players WHERE alive = 1 ORDER BY id').all() as Player[];
}

export function getPlayerBySlug(slug: string): Player | undefined {
  return getDb().prepare('SELECT * FROM players WHERE slug = ?').get(slug) as Player | undefined;
}

export function getPlayerById(id: number): Player | undefined {
  return getDb().prepare('SELECT * FROM players WHERE id = ?').get(id) as Player | undefined;
}

export function createPlayer(name: string, slug: string): Player {
  const result = getDb().prepare('INSERT INTO players (name, slug) VALUES (?, ?)').run(name, slug);
  return getPlayerById(result.lastInsertRowid as number)!;
}

export function updatePlayerRole(playerId: number, role: RoleId | null) {
  getDb().prepare('UPDATE players SET role = ? WHERE id = ?').run(role, playerId);
}

export function killPlayer(playerId: number) {
  getDb().prepare('UPDATE players SET alive = 0 WHERE id = ?').run(playerId);
}

export function revivePlayer(playerId: number) {
  getDb().prepare('UPDATE players SET alive = 1, can_vote = 1, can_speak = 1, paralyzed = 0 WHERE id = ?').run(playerId);
}

export function updatePlayerStatus(playerId: number, updates: Partial<Pick<Player, 'can_vote' | 'can_speak' | 'paralyzed' | 'protected_by_angel' | 'is_loved_with'>>) {
  const fields = Object.entries(updates)
    .filter(([_, v]) => v !== undefined)
    .map(([k, _]) => `${k} = ?`);
  const values = Object.entries(updates)
    .filter(([_, v]) => v !== undefined)
    .map(([_, v]) => v);
  if (fields.length === 0) return;
  getDb().prepare(`UPDATE players SET ${fields.join(', ')} WHERE id = ?`).run(...values, playerId);
}

export function resetPlayerStatuses() {
  getDb().prepare('UPDATE players SET paralyzed = 0 WHERE alive = 1').run();
}

// ─── Role Config ───
export function getRoleConfigs(): RoleConfig[] {
  return getDb().prepare('SELECT * FROM role_config ORDER BY role').all() as RoleConfig[];
}

export function setRoleConfig(role: string, count: number) {
  getDb().prepare('UPDATE role_config SET count = ? WHERE role = ?').run(count, role);
}

// ─── Actions ───
export function getActions(roundNumber: number, phase?: string): Action[] {
  if (phase) {
    return getDb().prepare('SELECT * FROM actions WHERE round_number = ? AND phase = ? ORDER BY id').all(roundNumber, phase) as Action[];
  }
  return getDb().prepare('SELECT * FROM actions WHERE round_number = ? ORDER BY id').all(roundNumber) as Action[];
}

export function getActionsByType(roundNumber: number, actionType: ActionType): Action[] {
  return getDb().prepare('SELECT * FROM actions WHERE round_number = ? AND action_type = ? ORDER BY id').all(roundNumber, actionType) as Action[];
}

export function getActionByActor(roundNumber: number, actorId: number, phase: string): Action | undefined {
  return getDb().prepare('SELECT * FROM actions WHERE round_number = ? AND actor_id = ? AND phase = ?').get(roundNumber, actorId, phase) as Action | undefined;
}

export function hasActed(roundNumber: number, actorId: number, actionType: ActionType): boolean {
  const row = getDb().prepare('SELECT COUNT(*) as cnt FROM actions WHERE round_number = ? AND actor_id = ? AND action_type = ?').get(roundNumber, actorId, actionType) as any;
  return row.cnt > 0;
}

export function hasEverActed(actorId: number, actionType: ActionType): boolean {
  const row = getDb().prepare('SELECT COUNT(*) as cnt FROM actions WHERE actor_id = ? AND action_type = ?').get(actorId, actionType) as any;
  return row.cnt > 0;
}

export function insertAction(roundNumber: number, phase: string, actorId: number, actionType: ActionType, targetId: number | null, target2Id?: number | null, detail?: string | null) {
  getDb().prepare(
    'INSERT INTO actions (round_number, phase, actor_id, action_type, target_id, target2_id, detail) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(roundNumber, phase, actorId, actionType, targetId, target2Id ?? null, detail ?? null);
}

// ─── Night Log ───
export function getNightLog(roundNumber: number, visibleTo?: string): NightLog[] {
  if (visibleTo) {
    return getDb().prepare("SELECT * FROM night_log WHERE round_number = ? AND (visible_to IS NULL OR visible_to = ? OR visible_to = 'all') ORDER BY id")
      .all(roundNumber, visibleTo) as NightLog[];
  }
  return getDb().prepare('SELECT * FROM night_log WHERE round_number = ? ORDER BY id').all(roundNumber) as NightLog[];
}

export function addNightLog(roundNumber: number, message: string, visibleTo?: string | null) {
  getDb().prepare('INSERT INTO night_log (round_number, message, visible_to) VALUES (?, ?, ?)').run(roundNumber, message, visibleTo ?? null);
}

export function getAllNightLogs(): NightLog[] {
  return getDb().prepare('SELECT * FROM night_log ORDER BY round_number, id').all() as NightLog[];
}
