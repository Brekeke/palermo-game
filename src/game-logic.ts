import {
  getGame, updateGame, getPlayers, getAlivePlayers, getPlayerById,
  getRoleConfigs, updatePlayerRole, killPlayer, updatePlayerStatus,
  resetPlayerStatuses, getActionsByType, insertAction, addNightLog,
  getActions, hasEverActed, revivePlayer
} from './database';
import { ROLES, getRoleById } from './roles';
import { Player, RoleId, Winner, ActionType } from './types';

// ─── Role Assignment ───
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

export async function assignRoles(): Promise<{ success: boolean; error?: string }> {
  const players = await getPlayers();
  const allConfigs = await getRoleConfigs();
  let configs = allConfigs.filter(c => c.count > 0);

  // If no roles configured, use defaults based on player count
  if (configs.length === 0) {
    const defaults = getDefaultRoleCounts(players.length);
    configs = Object.entries(defaults)
      .filter(([_, count]) => count > 0)
      .map(([role, count]) => ({ role: role as RoleId, count }));
  }

  let totalRoles = configs.reduce((sum, c) => sum + c.count, 0);
  if (totalRoles > players.length) {
    return { success: false, error: `Vice roli (${totalRoles}) nez hracu (${players.length})!` };
  }

  // Shuffle players
  const shuffled = [...players].sort(() => Math.random() - 0.5);

  let idx = 0;
  for (const config of configs) {
    for (let i = 0; i < config.count; i++) {
      await updatePlayerRole(shuffled[idx].id, config.role as RoleId);
      idx++;
    }
  }
  // Remaining players become citizens
  for (; idx < shuffled.length; idx++) {
    await updatePlayerRole(shuffled[idx].id, 'citizen');
  }

  return { success: true };
}

// ─── Win Condition ───
export async function checkWinCondition(): Promise<Winner> {
  const alive = await getAlivePlayers();
  const mafiaAlive = alive.filter(p => p.role === 'mafia').length;
  const serialAlive = alive.filter(p => p.role === 'serial_killer').length;
  const othersAlive = alive.length - mafiaAlive;

  if (mafiaAlive === 0 && serialAlive === 0) return 'citizens';
  if (mafiaAlive >= othersAlive && mafiaAlive > 0) return 'mafia';
  if (serialAlive > 0 && alive.length === 1) return 'serial_killer';

  return null;
}

// ─── Start Night ───
export async function startNight() {
  const game = await getGame();
  const newRound = game.round_number + 1;
  await resetPlayerStatuses();
  await updateGame('night', newRound);
}

// ─── Resolve Night ───
export async function resolveNight(): Promise<string[]> {
  const game = await getGame();
  const round = game.round_number;
  const log: string[] = [];

  const alive = await getAlivePlayers();
  const aliveIds = new Set(alive.map(p => p.id));

  // 1. Tunneler: build tunnel map
  const tunnelActions = await getActionsByType(round, 'tunneler_tunnel');
  const tunnelMap = new Map<number, number>();
  for (const a of tunnelActions) {
    if (a.target_id && a.target2_id) {
      tunnelMap.set(a.target_id, a.target2_id);
      log.push(`Tunelar propojil ${await nameOf(a.target_id)} a ${await nameOf(a.target2_id)}`);
    }
  }

  // 2. Slime protection
  const slimeActions = await getActionsByType(round, 'slime_protect');
  const slimedIds = new Set<number>();
  for (const a of slimeActions) {
    if (a.target_id) {
      slimedIds.add(a.target_id);
      log.push(`Slina naslinila ${await nameOf(a.target_id)}`);
    }
  }

  // 3. Bodyguard protection
  const bgActions = await getActionsByType(round, 'bodyguard_protect');
  const bodyguardMap = new Map<number, number>();
  for (const a of bgActions) {
    if (a.target_id) {
      bodyguardMap.set(a.target_id, a.actor_id);
      log.push(`Bodyguard ${await nameOf(a.actor_id)} chrani ${await nameOf(a.target_id)}`);
    }
  }

  // Angel protection (persistent)
  const angelProtected = new Set<number>();
  for (const p of alive) {
    if (p.protected_by_angel) {
      const angel = await getPlayerById(p.protected_by_angel);
      if (angel && angel.alive) {
        angelProtected.add(p.id);
      }
    }
  }

  // Helper: try to kill someone, respecting protections
  const killed = new Set<number>();
  const tryKill = async (targetId: number, method: 'gun' | 'knife', killerDesc: string): Promise<boolean> => {
    let actualTarget = targetId;

    if (method === 'gun' && tunnelMap.has(targetId)) {
      actualTarget = tunnelMap.get(targetId)!;
      log.push(`Tunel presmeroval utok z ${await nameOf(targetId)} na ${await nameOf(actualTarget)}`);
    }

    if (angelProtected.has(actualTarget)) {
      log.push(`${await nameOf(actualTarget)} je chranen Andelem - prezil utok od ${killerDesc}`);
      return false;
    }

    if (bodyguardMap.has(actualTarget)) {
      const bgId = bodyguardMap.get(actualTarget)!;
      if (aliveIds.has(bgId) && !killed.has(bgId)) {
        killed.add(bgId);
        await killPlayer(bgId);
        log.push(`Bodyguard ${await nameOf(bgId)} zemrel misto ${await nameOf(actualTarget)} (utok od ${killerDesc})`);
        return false;
      }
    }

    if (slimedIds.has(actualTarget)) {
      slimedIds.delete(actualTarget);
      log.push(`Slina zachranila ${await nameOf(actualTarget)} pred utokem od ${killerDesc}`);
      return false;
    }

    if (!killed.has(actualTarget) && aliveIds.has(actualTarget)) {
      killed.add(actualTarget);
      await killPlayer(actualTarget);
      log.push(`${await nameOf(actualTarget)} byl zabit - ${killerDesc}`);
      return true;
    }
    return false;
  };

  // 4. Mafia kills (majority vote)
  const mafiaVotes = await getActionsByType(round, 'mafia_kill');
  if (mafiaVotes.length > 0) {
    const target = getMajorityTarget(mafiaVotes);
    if (target) {
      await tryKill(target, 'gun', 'Mafie');
    } else {
      log.push('Mafie se neshodla na obeti');
    }
  }

  // 5. Serial killer
  const serialActions = await getActionsByType(round, 'serial_kill');
  for (const a of serialActions) {
    if (a.target_id) {
      const actualTarget = a.target_id;
      if (angelProtected.has(actualTarget)) {
        log.push(`${await nameOf(actualTarget)} je chranen Andelem - prezil utok Serioveho vraha`);
      } else if (bodyguardMap.has(actualTarget)) {
        const bgId = bodyguardMap.get(actualTarget)!;
        if (aliveIds.has(bgId) && !killed.has(bgId)) {
          killed.add(bgId);
          await killPlayer(bgId);
          log.push(`Bodyguard ${await nameOf(bgId)} zemrel misto ${await nameOf(actualTarget)} (Seriovy vrah)`);
        }
      } else if (slimedIds.has(actualTarget)) {
        slimedIds.delete(actualTarget);
        log.push(`Slina zachranila ${await nameOf(actualTarget)} pred Seriovym vrahem`);
      } else if (!killed.has(actualTarget) && aliveIds.has(actualTarget)) {
        killed.add(actualTarget);
        await killPlayer(actualTarget);
        log.push(`${await nameOf(actualTarget)} byl zabit nozem - Seriovy vrah`);
      }
    }
  }

  // 6. Katany
  const katanyInv = await getActionsByType(round, 'katany_investigate');
  for (const a of katanyInv) {
    if (a.target_id) {
      const target = await getPlayerById(a.target_id);
      if (target) {
        const isMafia = target.role === 'mafia';
        const msg = `Katany vysetril ${target.name}: ${isMafia ? 'JE MAFIAN!' : 'NENI mafian'}`;
        log.push(msg);
        await addNightLog(round, msg, String(a.actor_id));
      }
    }
  }
  const katanyShoot = await getActionsByType(round, 'katany_shoot');
  for (const a of katanyShoot) {
    if (a.target_id) {
      await tryKill(a.target_id, 'gun', 'Katany');
    }
  }

  // 7. Prasak
  for (const actionType of ['prasak_hands', 'prasak_tongue', 'prasak_shock'] as ActionType[]) {
    const actions = await getActionsByType(round, actionType);
    for (const a of actions) {
      if (a.target_id && aliveIds.has(a.target_id) && !killed.has(a.target_id)) {
        if (actionType === 'prasak_hands') {
          await updatePlayerStatus(a.target_id, { can_vote: 0 });
          log.push(`Prasak urizl ruce ${await nameOf(a.target_id)} - nemuze hlasovat`);
        } else if (actionType === 'prasak_tongue') {
          await updatePlayerStatus(a.target_id, { can_speak: 0 });
          log.push(`Prasak urizl jazyk ${await nameOf(a.target_id)} - nemuze mluvit`);
        } else {
          await updatePlayerStatus(a.target_id, { paralyzed: 1 });
          log.push(`Prasak zprasil ${await nameOf(a.target_id)} - paralyzovan na 1 kolo`);
        }
      }
    }
  }

  // 8. Doctor
  const doctorActions = await getActionsByType(round, 'doctor_heal');
  for (const a of doctorActions) {
    if (a.target_id && killed.has(a.target_id)) {
      const prasakVictims = new Set([
        ...(await getActionsByType(round, 'prasak_hands')).map(x => x.target_id),
        ...(await getActionsByType(round, 'prasak_tongue')).map(x => x.target_id),
        ...(await getActionsByType(round, 'prasak_shock')).map(x => x.target_id),
      ]);
      if (!prasakVictims.has(a.target_id)) {
        killed.delete(a.target_id);
        await revivePlayer(a.target_id);
        log.push(`Doktor vylecil ${await nameOf(a.target_id)}!`);
      } else {
        log.push(`Doktor se pokusil vylecit ${await nameOf(a.target_id)}, ale obeti Prasaka nelze vylecit`);
      }
    } else if (a.target_id) {
      log.push(`Doktor lecil ${await nameOf(a.target_id)}, ale ten nebyl zranen`);
    }
  }

  // 9. Pathologist
  const pathActions = await getActionsByType(round, 'pathologist_heal');
  for (const a of pathActions) {
    if (a.target_id && killed.has(a.target_id)) {
      killed.delete(a.target_id);
      await revivePlayer(a.target_id);
      log.push(`Patolog vylecil ${await nameOf(a.target_id)}!`);
    }
  }

  // 10. Girl spy
  const girlActions = await getActionsByType(round, 'girl_spy');
  for (const a of girlActions) {
    if (a.target_id) {
      const target = await getPlayerById(a.target_id);
      if (target && target.role) {
        const roleDef = getRoleById(target.role);
        const msg = `Holcicka s dalekohledem zjistila, ze ${target.name} je: ${roleDef?.name || target.role}`;
        log.push(msg);
        await addNightLog(round, msg, String(a.actor_id));
      }
    }
  }

  // 11. Blonde reveal
  const blondeActions = await getActionsByType(round, 'blonde_reveal');
  for (const a of blondeActions) {
    if (a.target_id) {
      const target = await getPlayerById(a.target_id);
      if (target) {
        const msg = `BLONDYNA KRICÍ: "${target.name} JE MAFIAN!"`;
        log.push(msg);
        await addNightLog(round, msg, 'all');
      }
    }
  }

  // 12. Amor pairing
  const amorActions = await getActionsByType(round, 'amor_pair');
  for (const a of amorActions) {
    if (a.target_id && a.target2_id) {
      await updatePlayerStatus(a.target_id, { is_loved_with: a.target2_id });
      await updatePlayerStatus(a.target2_id, { is_loved_with: a.target_id });
      log.push(`Amor sparoval ${await nameOf(a.target_id)} a ${await nameOf(a.target2_id)}`);
    }
  }

  // 13. Angel protect (first night)
  const angelActions = await getActionsByType(round, 'angel_protect');
  for (const a of angelActions) {
    if (a.target_id) {
      await updatePlayerStatus(a.target_id, { protected_by_angel: a.actor_id });
      log.push(`Andel strazny chrani ${await nameOf(a.target_id)} (trvale dokud andel zije)`);
    }
  }

  // 14. Love chain deaths
  for (const deadId of killed) {
    const deadPlayer = await getPlayerById(deadId);
    if (deadPlayer?.is_loved_with) {
      const lover = await getPlayerById(deadPlayer.is_loved_with);
      if (lover && lover.alive && !killed.has(lover.id)) {
        killed.add(lover.id);
        await killPlayer(lover.id);
        log.push(`${await nameOf(lover.id)} zemrel zalem za ${await nameOf(deadId)} (Amorovo kouzlo)`);
      }
    }
  }

  // 15. Bomber
  const bomberActions = await getActionsByType(round, 'bomber_explode');
  for (const a of bomberActions) {
    if (!killed.has(a.actor_id)) {
      killed.add(a.actor_id);
      await killPlayer(a.actor_id);
      log.push(`Atentátník ${await nameOf(a.actor_id)} se odpalil!`);
      if (a.target_id && !killed.has(a.target_id)) {
        killed.add(a.target_id);
        await killPlayer(a.target_id);
        log.push(`${await nameOf(a.target_id)} zabit vybuhem atentátníka`);
      }
      if (a.target2_id && !killed.has(a.target2_id)) {
        killed.add(a.target2_id);
        await killPlayer(a.target2_id);
        log.push(`${await nameOf(a.target2_id)} zabit vybuhem atentátníka`);
      }
    }
  }

  // Save all log messages
  for (const msg of log) {
    await addNightLog(round, msg, 'admin');
  }

  // Check win
  const winner = await checkWinCondition();
  if (winner) {
    await updateGame('game_over', undefined, winner);
    log.push(`HRA SKONCILA! Vitez: ${winner === 'citizens' ? 'Mesto' : winner === 'mafia' ? 'Mafie' : 'Seriovy vrah'}`);
  } else {
    await updateGame('day_discussion');
  }

  return log;
}

// ─── Resolve Day Vote ───
export async function resolveDayVote(): Promise<string[]> {
  const game = await getGame();
  const round = game.round_number;
  const log: string[] = [];

  const votes = await getActionsByType(round, 'day_vote');
  if (votes.length === 0) {
    log.push('Nikdo nehlasoval - nikdo nebyl popraven');
    await startNightInternal();
    return log;
  }

  const target = getMajorityTarget(votes);
  if (target) {
    await killPlayer(target);
    log.push(`${await nameOf(target)} byl popraven hlasovanim!`);

    const deadPlayer = await getPlayerById(target);
    if (deadPlayer?.is_loved_with) {
      const lover = await getPlayerById(deadPlayer.is_loved_with);
      if (lover && lover.alive) {
        await killPlayer(lover.id);
        log.push(`${await nameOf(lover.id)} zemrel zalem za ${await nameOf(target)}`);
      }
    }
  } else {
    log.push('Remiza v hlasovani - nikdo nebyl popraven');
  }

  const winner = await checkWinCondition();
  if (winner) {
    await updateGame('game_over', undefined, winner);
    log.push(`HRA SKONCILA! Vitez: ${winner === 'citizens' ? 'Mesto' : winner === 'mafia' ? 'Mafie' : 'Seriovy vrah'}`);
  } else {
    await startNightInternal();
  }

  return log;
}

async function startNightInternal() {
  const game = await getGame();
  await resetPlayerStatuses();
  await updateGame('night', game.round_number + 1);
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

async function nameOf(playerId: number): Promise<string> {
  const p = await getPlayerById(playerId);
  return p ? p.name : `Hrac #${playerId}`;
}

// ─── Get available actions for a player ───
export async function getAvailableActions(player: Player): Promise<ActionType[]> {
  const game = await getGame();
  if (!player.alive || !player.role) return [];
  if (player.paralyzed) return [];

  const role = getRoleById(player.role);
  if (!role) return [];

  const actions: ActionType[] = [];

  if (game.phase === 'night') {
    for (const actionType of role.nightActions) {
      if (actionType === 'angel_protect' && game.round_number > 1) continue;
      if (actionType === 'amor_pair' && game.round_number > 1) continue;
      if (actionType === 'blonde_reveal' && await hasEverActed(player.id, 'blonde_reveal')) continue;
      if (actionType === 'bomber_explode' && await hasEverActed(player.id, 'bomber_explode')) continue;

      actions.push(actionType);
    }
  }

  if (game.phase === 'day_voting') {
    if (player.can_vote) {
      actions.push('day_vote');
    }
  }

  if (player.role === 'bomber' && !(await hasEverActed(player.id, 'bomber_explode')) && game.phase !== 'registration' && game.phase !== 'game_over') {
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
