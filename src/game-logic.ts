import {
  getGame, updateGame, getPlayers, getAlivePlayers, getPlayerById,
  getRoleConfigs, updatePlayerRole, killPlayer, updatePlayerStatus,
  resetPlayerStatuses, getActionsByType, insertAction, addNightLog,
  getActions, hasEverActed
} from './database';
import { ROLES, getRoleById } from './roles';
import { Player, RoleId, Winner, ActionType } from './types';

// ─── Role Assignment ───
export function assignRoles(): { success: boolean; error?: string } {
  const players = getPlayers();
  const configs = getRoleConfigs().filter(c => c.count > 0);

  let totalRoles = configs.reduce((sum, c) => sum + c.count, 0);
  if (totalRoles > players.length) {
    return { success: false, error: `Vice roli (${totalRoles}) nez hracu (${players.length})!` };
  }

  // Shuffle players
  const shuffled = [...players].sort(() => Math.random() - 0.5);

  let idx = 0;
  for (const config of configs) {
    for (let i = 0; i < config.count; i++) {
      updatePlayerRole(shuffled[idx].id, config.role as RoleId);
      idx++;
    }
  }
  // Remaining players become citizens
  for (; idx < shuffled.length; idx++) {
    updatePlayerRole(shuffled[idx].id, 'citizen');
  }

  return { success: true };
}

// ─── Win Condition ───
export function checkWinCondition(): Winner {
  const alive = getAlivePlayers();
  const mafiaAlive = alive.filter(p => p.role === 'mafia').length;
  const serialAlive = alive.filter(p => p.role === 'serial_killer').length;
  const othersAlive = alive.length - mafiaAlive;

  if (mafiaAlive === 0 && serialAlive === 0) return 'citizens';
  if (mafiaAlive >= othersAlive && mafiaAlive > 0) return 'mafia';
  if (serialAlive > 0 && alive.length === 1) return 'serial_killer';

  return null;
}

// ─── Start Night ───
export function startNight() {
  const game = getGame();
  const newRound = game.round_number + 1;
  // Reset per-round statuses
  resetPlayerStatuses();
  updateGame('night', newRound);
}

// ─── Resolve Night ───
export function resolveNight(): string[] {
  const game = getGame();
  const round = game.round_number;
  const log: string[] = [];

  const alive = getAlivePlayers();
  const aliveIds = new Set(alive.map(p => p.id));

  // 1. Tunneler: build tunnel map
  const tunnelActions = getActionsByType(round, 'tunneler_tunnel');
  const tunnelMap = new Map<number, number>(); // target -> redirected to target2
  for (const a of tunnelActions) {
    if (a.target_id && a.target2_id) {
      tunnelMap.set(a.target_id, a.target2_id);
      log.push(`Tunelar propojil ${nameOf(a.target_id)} a ${nameOf(a.target2_id)}`);
    }
  }

  // 2. Slime protection
  const slimeActions = getActionsByType(round, 'slime_protect');
  const slimedIds = new Set<number>();
  for (const a of slimeActions) {
    if (a.target_id) {
      slimedIds.add(a.target_id);
      log.push(`Slina naslinila ${nameOf(a.target_id)}`);
    }
  }

  // 3. Bodyguard protection
  const bgActions = getActionsByType(round, 'bodyguard_protect');
  const bodyguardMap = new Map<number, number>(); // protected -> bodyguard id
  for (const a of bgActions) {
    if (a.target_id) {
      bodyguardMap.set(a.target_id, a.actor_id);
      log.push(`Bodyguard ${nameOf(a.actor_id)} chrani ${nameOf(a.target_id)}`);
    }
  }

  // Angel protection (persistent)
  const angelProtected = new Set<number>();
  for (const p of alive) {
    if (p.protected_by_angel) {
      const angel = getPlayerById(p.protected_by_angel);
      if (angel && angel.alive) {
        angelProtected.add(p.id);
      }
    }
  }

  // Helper: try to kill someone, respecting protections
  const killed = new Set<number>();
  const tryKill = (targetId: number, method: 'gun' | 'knife', killerDesc: string): boolean => {
    let actualTarget = targetId;

    // Tunnel redirect (only for guns)
    if (method === 'gun' && tunnelMap.has(targetId)) {
      actualTarget = tunnelMap.get(targetId)!;
      log.push(`Tunel presmeroval utok z ${nameOf(targetId)} na ${nameOf(actualTarget)}`);
    }

    // Angel protection
    if (angelProtected.has(actualTarget)) {
      log.push(`${nameOf(actualTarget)} je chranen Andelem - prezil utok od ${killerDesc}`);
      return false;
    }

    // Bodyguard protection
    if (bodyguardMap.has(actualTarget)) {
      const bgId = bodyguardMap.get(actualTarget)!;
      if (aliveIds.has(bgId) && !killed.has(bgId)) {
        killed.add(bgId);
        killPlayer(bgId);
        log.push(`Bodyguard ${nameOf(bgId)} zemrel misto ${nameOf(actualTarget)} (utok od ${killerDesc})`);
        return false;
      }
    }

    // Slime protection (stops one attack)
    if (slimedIds.has(actualTarget)) {
      slimedIds.delete(actualTarget); // used up
      log.push(`Slina zachranila ${nameOf(actualTarget)} pred utokem od ${killerDesc}`);
      return false;
    }

    // Kill
    if (!killed.has(actualTarget) && aliveIds.has(actualTarget)) {
      killed.add(actualTarget);
      killPlayer(actualTarget);
      log.push(`${nameOf(actualTarget)} byl zabit - ${killerDesc}`);
      return true;
    }
    return false;
  };

  // 4. Mafia kills (majority vote)
  const mafiaVotes = getActionsByType(round, 'mafia_kill');
  if (mafiaVotes.length > 0) {
    const target = getMajorityTarget(mafiaVotes);
    if (target) {
      tryKill(target, 'gun', 'Mafie');
    } else {
      log.push('Mafie se neshodla na obeti');
    }
  }

  // 5. Serial killer (knife, tunnels don't apply)
  const serialActions = getActionsByType(round, 'serial_kill');
  for (const a of serialActions) {
    if (a.target_id) {
      // Knife kills ignore tunnels but respect angel/bodyguard/slime
      const actualTarget = a.target_id;
      if (angelProtected.has(actualTarget)) {
        log.push(`${nameOf(actualTarget)} je chranen Andelem - prezil utok Serioveho vraha`);
      } else if (bodyguardMap.has(actualTarget)) {
        const bgId = bodyguardMap.get(actualTarget)!;
        if (aliveIds.has(bgId) && !killed.has(bgId)) {
          killed.add(bgId);
          killPlayer(bgId);
          log.push(`Bodyguard ${nameOf(bgId)} zemrel misto ${nameOf(actualTarget)} (Seriovy vrah)`);
        }
      } else if (slimedIds.has(actualTarget)) {
        slimedIds.delete(actualTarget);
        log.push(`Slina zachranila ${nameOf(actualTarget)} pred Seriovym vrahem`);
      } else if (!killed.has(actualTarget) && aliveIds.has(actualTarget)) {
        killed.add(actualTarget);
        killPlayer(actualTarget);
        log.push(`${nameOf(actualTarget)} byl zabit nozem - Seriovy vrah`);
      }
    }
  }

  // 6. Katany (investigate or shoot)
  const katanyInv = getActionsByType(round, 'katany_investigate');
  for (const a of katanyInv) {
    if (a.target_id) {
      const target = getPlayerById(a.target_id);
      if (target) {
        const isMafia = target.role === 'mafia';
        const msg = `Katany vysetril ${target.name}: ${isMafia ? 'JE MAFIAN!' : 'NENI mafian'}`;
        log.push(msg);
        addNightLog(round, msg, String(a.actor_id));
      }
    }
  }
  const katanyShoot = getActionsByType(round, 'katany_shoot');
  for (const a of katanyShoot) {
    if (a.target_id) {
      tryKill(a.target_id, 'gun', 'Katany');
    }
  }

  // 7. Prasak
  for (const actionType of ['prasak_hands', 'prasak_tongue', 'prasak_shock'] as ActionType[]) {
    const actions = getActionsByType(round, actionType);
    for (const a of actions) {
      if (a.target_id && aliveIds.has(a.target_id) && !killed.has(a.target_id)) {
        if (actionType === 'prasak_hands') {
          updatePlayerStatus(a.target_id, { can_vote: 0 });
          log.push(`Prasak urizl ruce ${nameOf(a.target_id)} - nemuze hlasovat`);
        } else if (actionType === 'prasak_tongue') {
          updatePlayerStatus(a.target_id, { can_speak: 0 });
          log.push(`Prasak urizl jazyk ${nameOf(a.target_id)} - nemuze mluvit`);
        } else {
          updatePlayerStatus(a.target_id, { paralyzed: 1 });
          log.push(`Prasak zprasil ${nameOf(a.target_id)} - paralyzovan na 1 kolo`);
        }
      }
    }
  }

  // 8. Doctor (blind heal)
  const doctorActions = getActionsByType(round, 'doctor_heal');
  for (const a of doctorActions) {
    if (a.target_id && killed.has(a.target_id)) {
      // Check if killed by prasak (can't heal)
      const prasakVictims = new Set([
        ...getActionsByType(round, 'prasak_hands').map(x => x.target_id),
        ...getActionsByType(round, 'prasak_tongue').map(x => x.target_id),
        ...getActionsByType(round, 'prasak_shock').map(x => x.target_id),
      ]);
      if (!prasakVictims.has(a.target_id)) {
        killed.delete(a.target_id);
        // Revive in DB
        const { revivePlayer: revive } = require('./database');
        revive(a.target_id);
        log.push(`Doktor vylecil ${nameOf(a.target_id)}!`);
      } else {
        log.push(`Doktor se pokusil vylecit ${nameOf(a.target_id)}, ale obeti Prasaka nelze vylecit`);
      }
    } else if (a.target_id) {
      log.push(`Doktor lecil ${nameOf(a.target_id)}, ale ten nebyl zranen`);
    }
  }

  // 9. Pathologist (informed heal)
  const pathActions = getActionsByType(round, 'pathologist_heal');
  for (const a of pathActions) {
    if (a.target_id && killed.has(a.target_id)) {
      killed.delete(a.target_id);
      const { revivePlayer: revive } = require('./database');
      revive(a.target_id);
      log.push(`Patolog vylecil ${nameOf(a.target_id)}!`);
    }
  }

  // 10. Girl spy
  const girlActions = getActionsByType(round, 'girl_spy');
  for (const a of girlActions) {
    if (a.target_id) {
      const target = getPlayerById(a.target_id);
      if (target && target.role) {
        const roleDef = getRoleById(target.role);
        const msg = `Holcicka s dalekohledem zjistila, ze ${target.name} je: ${roleDef?.name || target.role}`;
        log.push(msg);
        addNightLog(round, msg, String(a.actor_id));
      }
    }
  }

  // 11. Blonde reveal
  const blondeActions = getActionsByType(round, 'blonde_reveal');
  for (const a of blondeActions) {
    if (a.target_id) {
      const target = getPlayerById(a.target_id);
      if (target) {
        const msg = `BLONDYNA KRICÍ: "${target.name} JE MAFIAN!"`;
        log.push(msg);
        addNightLog(round, msg, 'all');
      }
    }
  }

  // 12. Amor pairing (typically first night)
  const amorActions = getActionsByType(round, 'amor_pair');
  for (const a of amorActions) {
    if (a.target_id && a.target2_id) {
      updatePlayerStatus(a.target_id, { is_loved_with: a.target2_id });
      updatePlayerStatus(a.target2_id, { is_loved_with: a.target_id });
      log.push(`Amor sparoval ${nameOf(a.target_id)} a ${nameOf(a.target2_id)}`);
    }
  }

  // 13. Angel protect (first night)
  const angelActions = getActionsByType(round, 'angel_protect');
  for (const a of angelActions) {
    if (a.target_id) {
      updatePlayerStatus(a.target_id, { protected_by_angel: a.actor_id });
      log.push(`Andel strazny chrani ${nameOf(a.target_id)} (trvale dokud andel zije)`);
    }
  }

  // 14. Love chain deaths
  for (const deadId of killed) {
    const deadPlayer = getPlayerById(deadId);
    if (deadPlayer?.is_loved_with) {
      const lover = getPlayerById(deadPlayer.is_loved_with);
      if (lover && lover.alive && !killed.has(lover.id)) {
        killed.add(lover.id);
        killPlayer(lover.id);
        log.push(`${nameOf(lover.id)} zemrel zalem za ${nameOf(deadId)} (Amorovo kouzlo)`);
      }
    }
  }

  // 15. Bomber (can happen anytime)
  const bomberActions = getActionsByType(round, 'bomber_explode');
  for (const a of bomberActions) {
    if (!killed.has(a.actor_id)) {
      killed.add(a.actor_id);
      killPlayer(a.actor_id);
      log.push(`Atentátník ${nameOf(a.actor_id)} se odpalil!`);
      if (a.target_id && !killed.has(a.target_id)) {
        killed.add(a.target_id);
        killPlayer(a.target_id);
        log.push(`${nameOf(a.target_id)} zabit vybuhem atentátníka`);
      }
      if (a.target2_id && !killed.has(a.target2_id)) {
        killed.add(a.target2_id);
        killPlayer(a.target2_id);
        log.push(`${nameOf(a.target2_id)} zabit vybuhem atentátníka`);
      }
    }
  }

  // Save all log messages
  for (const msg of log) {
    addNightLog(round, msg, 'admin');
  }

  // Check win
  const winner = checkWinCondition();
  if (winner) {
    updateGame('game_over', undefined, winner);
    log.push(`HRA SKONCILA! Vitez: ${winner === 'citizens' ? 'Mesto' : winner === 'mafia' ? 'Mafie' : 'Seriovy vrah'}`);
  } else {
    updateGame('day_discussion');
  }

  return log;
}

// ─── Resolve Day Vote ───
export function resolveDayVote(): string[] {
  const game = getGame();
  const round = game.round_number;
  const log: string[] = [];

  const votes = getActionsByType(round, 'day_vote');
  if (votes.length === 0) {
    log.push('Nikdo nehlasoval - nikdo nebyl popraven');
    updateGame('night');
    startNightInternal();
    return log;
  }

  const target = getMajorityTarget(votes);
  if (target) {
    killPlayer(target);
    log.push(`${nameOf(target)} byl popraven hlasovanim!`);

    // Love chain
    const deadPlayer = getPlayerById(target);
    if (deadPlayer?.is_loved_with) {
      const lover = getPlayerById(deadPlayer.is_loved_with);
      if (lover && lover.alive) {
        killPlayer(lover.id);
        log.push(`${nameOf(lover.id)} zemrel zalem za ${nameOf(target)}`);
      }
    }
  } else {
    log.push('Remiza v hlasovani - nikdo nebyl popraven');
  }

  // Check win
  const winner = checkWinCondition();
  if (winner) {
    updateGame('game_over', undefined, winner);
    log.push(`HRA SKONCILA! Vitez: ${winner === 'citizens' ? 'Mesto' : winner === 'mafia' ? 'Mafie' : 'Seriovy vrah'}`);
  } else {
    startNightInternal();
  }

  return log;
}

function startNightInternal() {
  const game = getGame();
  resetPlayerStatuses();
  updateGame('night', game.round_number + 1);
}

// ─── Helpers ───
function getMajorityTarget(votes: { target_id: number | null }[]): number | null {
  const counts = new Map<number, number>();
  for (const v of votes) {
    if (v.target_id) {
      counts.set(v.target_id, (counts.get(v.target_id) || 0) + 1);
    }
  }
  if (counts.size === 0) return null;

  let maxCount = 0;
  let maxTarget: number | null = null;
  let tie = false;

  for (const [targetId, count] of counts) {
    if (count > maxCount) {
      maxCount = count;
      maxTarget = targetId;
      tie = false;
    } else if (count === maxCount) {
      tie = true;
    }
  }

  return tie ? null : maxTarget;
}

function nameOf(playerId: number): string {
  const p = getPlayerById(playerId);
  return p ? p.name : `Hrac #${playerId}`;
}

// ─── Get available actions for a player ───
export function getAvailableActions(player: Player): ActionType[] {
  const game = getGame();
  if (!player.alive || !player.role) return [];
  if (player.paralyzed) return []; // Paralyzovany nemuze nic delat

  const role = getRoleById(player.role);
  if (!role) return [];

  const actions: ActionType[] = [];

  if (game.phase === 'night') {
    for (const actionType of role.nightActions) {
      // Special: angel only protects first night
      if (actionType === 'angel_protect' && game.round_number > 1) continue;
      // Special: amor typically only pairs first night
      if (actionType === 'amor_pair' && game.round_number > 1) continue;
      // Special: blonde only once per game
      if (actionType === 'blonde_reveal' && hasEverActed(player.id, 'blonde_reveal')) continue;
      // Special: bomber only once per game
      if (actionType === 'bomber_explode' && hasEverActed(player.id, 'bomber_explode')) continue;

      actions.push(actionType);
    }
  }

  if (game.phase === 'day_voting') {
    if (player.can_vote) {
      actions.push('day_vote');
    }
  }

  // Bomber can explode anytime (day or night)
  if (player.role === 'bomber' && !hasEverActed(player.id, 'bomber_explode') && game.phase !== 'registration' && game.phase !== 'game_over') {
    if (!actions.includes('bomber_explode')) {
      actions.push('bomber_explode');
    }
  }

  return actions;
}

export function getActionLabel(actionType: ActionType): string {
  const labels: Record<ActionType, string> = {
    mafia_kill: 'Zastrelit (Mafie)',
    katany_investigate: 'Vysetrit',
    katany_shoot: 'Zastrelit (Katany)',
    prasak_hands: 'Uriznout ruce',
    prasak_tongue: 'Uriznout jazyk',
    prasak_shock: 'Zprasit (paralyzovat)',
    angel_protect: 'Chranit (trvale)',
    bodyguard_protect: 'Chranit telem',
    slime_protect: 'Naslinit (ochrana)',
    doctor_heal: 'Lecit',
    pathologist_heal: 'Lecit (informovane)',
    amor_pair: 'Sparovat zamilovane',
    girl_spy: 'Pozorovat',
    blonde_reveal: 'Prozradit mafiána!',
    serial_kill: 'Zabit nozem',
    tunneler_tunnel: 'Vytvorit tunel',
    bomber_explode: 'ODPALIT SE!',
    day_vote: 'Hlasovat pro popravu',
  };
  return labels[actionType] || actionType;
}

export function actionNeedsSecondTarget(actionType: ActionType): boolean {
  return actionType === 'amor_pair' || actionType === 'tunneler_tunnel';
}
