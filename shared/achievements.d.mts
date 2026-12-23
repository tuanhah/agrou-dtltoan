export type AchievementId = 'new' | 'detective' | 'wolf' | 'witch' | 'guard' | 'oracle' | 'chief' | 'legend';
export interface AchievementRule {
  id: AchievementId;
  name: string;
  rule: string;
  counter: string;
  goal: number;
}
export type ReportReason = 'abuse' | 'cheat' | 'afk' | 'spam' | 'name' | 'other';
export const ACHIEVEMENTS: ReadonlyArray<Readonly<AchievementRule>>;
export const REPORT_REASONS: Readonly<Record<ReportReason, string>>;
export function achievementById(id: unknown): Readonly<AchievementRule> | null;
