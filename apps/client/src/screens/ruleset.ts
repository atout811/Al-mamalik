/**
 * The lobby's combat ruleset choice (owner setting): which ruleset a season's lobby view reports, the settings
 * patch each choice sends, and the line under the chips. V5 and V4 are exclusive with the older rulesets; the
 * server makes them so, and the patches here also say it plainly.
 */
export type RulesetId = 'default' | 'v2' | 'v3' | 'v4' | 'v5' | 'v6';

export interface SeasonRules {
  combatV2?: true | undefined;
  combatV3?: true | undefined;
  combatV4?: true | undefined;
  combatV5?: true | undefined;
  combatV6?: true | undefined;
}

/** The ruleset a lobby view says is on (the newest wins when several flags are present). */
export const rulesetOf = (s: SeasonRules | null | undefined): RulesetId =>
  s?.combatV6 === true
    ? 'v6'
    : s?.combatV5 === true
      ? 'v5'
      : s?.combatV4 === true
        ? 'v4'
        : s?.combatV3 === true
          ? 'v3'
          : s?.combatV2 === true
            ? 'v2'
            : 'default';

/** The settings body that switches to a ruleset, turning every other one off. */
export const rulesetPatch = (id: RulesetId) => ({
  combatV2: id === 'v2',
  combatV3: id === 'v3',
  combatV4: id === 'v4',
  combatV5: id === 'v5',
  combatV6: id === 'v6',
});

export const RULESET_LABEL: Readonly<Record<RulesetId, string>> = {
  v6: 'V6 (دويلو)',
  v5: 'V5 (ساحة حرة)',
  v4: 'V4',
  v3: 'V3',
  v2: 'V2',
  default: 'العادي',
};
