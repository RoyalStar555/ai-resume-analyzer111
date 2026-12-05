export const RECRUITER_PRIORITY_SCORES = {
  urgent: 10,
  standard: 100,
  batch_archive: 500,
} as const;

export type PriorityTier = keyof typeof RECRUITER_PRIORITY_SCORES;

export function getPriorityScore(tier: PriorityTier): number {
  return RECRUITER_PRIORITY_SCORES[tier];
}