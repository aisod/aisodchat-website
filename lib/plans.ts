export const DAILY_LIMITS = {
  Free: { messages: 30, images: 4, voice: 10, titles: 30 },
  Pro: { messages: 300, images: 40, voice: 100, titles: 300 },
};

export type Plan = keyof typeof DAILY_LIMITS;
export type Metric = keyof typeof DAILY_LIMITS.Free;
export type Usage = Record<Metric, number>;
export interface PlanSummary {
  plan: Plan;
  used: Usage;
  limits?: Usage;
  resetsAt: string;
  canUpgrade: boolean;
  canManage: boolean;
  preview: boolean;
}
