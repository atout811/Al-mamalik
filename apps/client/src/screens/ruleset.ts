/**
 * Combat Hex is the only combat ruleset.
 */
export type RulesetId = 'v6';

export interface SeasonRules {
  combatV6?: true | undefined;
}

export const rulesetOf = (_s: SeasonRules | null | undefined): RulesetId => 'v6';
export const rulesetPatch = (_id: RulesetId) => ({ combatV6: true });
export const RULESET_LABEL: Readonly<Record<RulesetId, string>> = { v6: 'Hex' };
