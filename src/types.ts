export type GamePhase = 'registration' | 'night' | 'day_discussion' | 'day_voting' | 'game_over';
export type Side = 'mafia' | 'mesto' | 'solo';
export type Winner = 'mafia' | 'citizens' | 'serial_killer' | null;

export type RoleId =
  | 'mafia'
  | 'citizen'
  | 'katany'
  | 'angel'
  | 'bodyguard'
  | 'slime'
  | 'doctor'
  | 'pathologist'
  | 'amor'
  | 'girl'
  | 'blonde'
  | 'karel_gott'
  | 'prasak'
  | 'serial_killer'
  | 'tunneler'
  | 'bomber';

export type ActionType =
  | 'mafia_kill'
  | 'katany_investigate'
  | 'katany_shoot'
  | 'prasak_hands'
  | 'prasak_tongue'
  | 'prasak_shock'
  | 'angel_protect'
  | 'bodyguard_protect'
  | 'slime_protect'
  | 'doctor_heal'
  | 'pathologist_heal'
  | 'amor_pair'
  | 'girl_spy'
  | 'blonde_reveal'
  | 'serial_kill'
  | 'tunneler_tunnel'
  | 'bomber_explode'
  | 'day_vote';

export interface Game {
  id: number;
  phase: GamePhase;
  round_number: number;
  winner: Winner;
  round_duration: number;
  phase_started_at: number | null;
}

export interface Player {
  id: number;
  name: string;
  slug: string;
  role: RoleId | null;
  alive: number;
  can_vote: number;
  can_speak: number;
  paralyzed: number;
  protected_by_angel: number | null;
  is_loved_with: number | null;
}

export interface Action {
  id: number;
  round_number: number;
  phase: string;
  actor_id: number;
  action_type: ActionType;
  target_id: number | null;
  target2_id: number | null;
  detail: string | null;
}

export interface NightLog {
  id: number;
  round_number: number;
  message: string;
  visible_to: string | null;
}

export interface RoleConfig {
  role: RoleId;
  count: number;
}

export interface RoleDefinition {
  id: RoleId;
  name: string;
  side: Side;
  description: string;
  nightActions: ActionType[];
  maxCount: number;
  unique: boolean;
}
