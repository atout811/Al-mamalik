import {
  RULE_WORDS,
  STANCE_WORDS,
  shortfall,
  type ApiErrorCode,
  type RefusalDetails,
  type ResourceAmounts,
  type ResourceCost,
} from '@mamalik/shared';

const hints: Record<RefusalDetails['code'], string> = {
  unauthorized: 'Sign in again.',
  forbidden: 'Ask a season admin to start it.',
  bad_request: 'Check the required fields and their values.',
  not_found: 'Refresh and select an available item.',
  profile_required: 'Set your profile name before joining.',
  season_closed: 'Choose an open season.',
  season_full: 'Choose a season with a free slot.',
  season_not_started: 'Wait for the season to start.',
  already_joined: 'Open your existing kingdom in this season.',
  name_taken: 'Choose a different kingdom name.',
  building_unavailable: 'Choose an available building.',
  wrong_location: 'Choose a plot where this building is allowed (see need and have).',
  no_production_here: 'Choose terrain with the required resource deposit (see need and have).',
  out_of_bounds: 'Pick a spot inside the capital grid.',
  blocked_by_building: 'Pick ground no other building uses.',
  on_water: 'Buildings cannot stand on water.',
  no_deposit_near: 'Place the building on or within two cells of its deposit.',
  on_road: 'A road is in the way.',
  on_wall: 'A wall is in the way.',
  not_built: 'That building is not built yet.',
  move_fixed: 'That building cannot be moved.',
  demolish_castle: 'The castle cannot be demolished.',
  demolish_storage: 'The last storehouse and granary must remain.',
  demolish_busy: 'Finish the work at this building before demolishing it.',
  move_busy: 'That building is being built, upgraded or repaired.',
  move_same_spot: 'It already stands there.',
  road_empty_edit: 'Nothing to change.',
  road_too_many: 'Too many road tiles at once.',
  road_limit: 'The capital cannot hold more road tiles.',
  road_bad_cell: 'That cell is outside the capital.',
  road_on_building: 'Roads cannot cross buildings.',
  road_on_wall: 'Roads cannot cross walls.',
  road_nothing_to_remove: 'There is no road there.',
  already_building: 'Wait for the current order or cancel it.',
  max_level: 'This building is at its highest level.',
  castle_level_too_low: 'Upgrade your castle first.',
  queue_full: 'Wait for a build slot or cancel a waiting order.',
  not_enough_resources: 'Wait for income or cancel a queued order to cover the shortfall.',
  unit_unavailable: 'Choose an available unit.',
  bad_count: 'Choose a valid batch size.',
  no_training_building: 'Build the required military building first.',
  not_enough_population:
    'Soldiers come out of your people, and some must stay to work. Raise popularity so more people come (taxes, rations, festivals), build houses, or dismiss troops you do not need.',
  festival_active: 'Wait for the festival in progress to end.',
  site_not_found: 'That site is not on this region.',
  site_not_yours: 'You can only staff sites in regions you own.',
  raid_not_foreign: 'Raid a site in a region owned by another kingdom (not a capital).',
  raid_no_site: 'Pick a site that exists in the target region.',
  raid_site_idle: 'That site is already idle after a raid.',
  raid_site_empty: 'Nobody works that site, so there is nothing to raid.',
  site_crew_too_big: 'The crew is bigger than the site can use.',
  goal_not_foreign: 'Plunder and burn need an enemy region you can reach directly.',
  plunder_protected: 'The capital stores are protected after a recent plunder.',
  burn_no_target:
    'Pick something burnable: a staffed site, or a production building outside the capital walls.',
  burn_already_burned: 'That target is already burned. Repair or pick another.',
  nothing_to_repair: 'Nothing there needs repair.',
  repair_in_progress: 'The repair is already under way.',
  site_not_built: 'Build it first, then upgrade it.',
  slot_taken: 'Pick an empty slot, or upgrade the building that stands there.',
  building_once_per_region: 'This region already has one; pick another building or region.',
  region_not_found: 'That region is not on this map.',
  not_your_region: 'Pick one of your own regions.',
  no_barracks: 'Build a finished barracks in this region first.',
  unit_locked: 'Upgrade the barracks to unlock this unit.',
  batch_too_big: 'The barracks level caps the batch size.',
  no_road: 'The two regions must be joined by a road.',
  bad_units: 'Pick at least one soldier and valid unit types.',
  not_enough_troops: 'The garrison has fewer soldiers than that.',
  too_many_moves: 'Too many groups are already on the road.',
  formation_too_many_squads: 'Use at most 8 squads, reserves included.',
  formation_board_full: 'Move a squad to the reserve: the fort level caps the squads on the board.',
  formation_bad_cell: 'Put each squad on its own cell of your half (3 columns × 5 rows), or in reserve.',
  formation_bad_size: 'Set each squad between the smallest and largest squad size.',
  formation_not_enough_troops: 'The squads use more soldiers than stand there.',
  formation_bad_piece: 'Place only the fort pieces your fort level gives, each on an allowed cell.',
  formation_empty: 'Put at least one squad on the board.',
  template_limit: 'Delete a template first: a kingdom keeps up to 5.',
  template_name_taken: 'Pick another name for the template.',
  training_queue_full: 'Wait for a training slot or cancel a waiting order.',
  no_army:
    'Select troops that are standing in the source region (not marching), and keep at least one soldier in the column that marches on.',
  not_enough_units: 'Reduce the number of troops assigned.',
  no_route: 'Choose a reachable destination.',
  same_region: 'Choose a destination other than the source.',
  settle_not_empty: 'Choose unowned land without bandits.',
  settle_not_neighbor: 'Choose land that borders one of your regions.',
  settle_already_sent: 'Wait for your settlers to reach this region.',
  fort_busy: 'Wait for or cancel the active fortification order.',
  fort_empty_edit: 'Add a placement or removal.',
  fort_too_many: 'Split the changes into smaller batches.',
  fort_bad_cell: 'Pick a cell within the capital grid.',
  fort_bad_kind: 'Choose a supported fortification piece.',
  fort_cell_taken: 'Pick a free cell or remove the existing piece.',
  fort_on_building: 'Select a free cell outside building footprints.',
  fort_nothing_to_remove: 'Select a cell containing a fortification.',
  fort_needs_wall: 'Place this piece against a compatible wall.',
  fort_limit: 'Remove a piece or upgrade the castle to raise the limit.',
  fort_castle_level: 'Upgrade your castle first.',
  garrison_bad_rule: `Choose a defence rule: ${Object.entries(RULE_WORDS)
    .map(([id, text]) => `${id} (${text})`)
    .join('; ')}.`,
  garrison_bad_unit: 'Assign trained units to the garrison.',
  garrison_not_enough_units: 'Assign fewer troops and keep the rest in reserve.',
  garrison_wall_full: 'Free space on the wall or build more wall or tower pieces.',
  garrison_gate_full: 'Free space at the gate or build another gate.',
  garrison_bad_post: 'Place wall troops on a built wall or tower, and the reserve on a free cell.',
  field_bad_position: 'Use a post shown on this region’s field.',
  field_bad_stance: `Choose a stance: ${Object.entries(STANCE_WORDS)
    .map(([id, text]) => `${id} (${text})`)
    .join('; ')}.`,
  field_bad_threshold: 'Set a fallback loss percentage only for the delay stance.',
  field_bad_unit: 'Use trained units and whole troop counts.',
  rate_limited: 'Wait before trying again.',
  army_too_small: 'Send more troops to attack the capital.',
  army_not_marching: 'Choose an army still on an outbound march.',
  capital_protected: 'Wait for the protection period to end.',
  reserve_protected: 'Wait until the late-join window ends to attack this region.',
  vassal_cannot_attack_overlord: 'Declare rebellion to fight your overlord.',
  vassal_capital_locked:
    'This capital already has an occupying garrison. A third kingdom can free it with an assault after protection ends.',
  vassal_land_protected: 'Your vassal keeps their outposts. You cannot attack them while they pay tribute.',
  vassal_garrison_required:
    'Leave the required number of your soldiers in the vassal?s capital to keep it occupied.',
  siege_not_foreign: 'Choose an enemy region to besiege.',
  siege_not_found: 'Select an active siege.',
  not_a_vassal: 'Rebellion requires an overlord.',
  rebellion_pending: 'Wait for the scheduled rebellion.',
  truce_hours: 'Wait until the night truce ends.',
  quest_incomplete: 'Finish the quest objectives before claiming the reward.',
  same_kingdom: 'Choose another kingdom.',
  pact_exists: 'Resolve the pending offer or wait for the active pact to end.',
  pact_unavailable: 'Refresh your treaties and choose a pending offer or an active pact.',
  pact_hostilities: 'Recall hostile marches and resolve active sieges before making a pact.',
  pact_partner_cannot_pay: 'Wait until your pact partner can cover the fee.',
  pact_confirmation_required: 'Preview the march and confirm betrayal, or wait for the pact to end.',
  trade_limit: 'Close an open offer before posting another.',
  trade_unavailable: 'Select an open trade offer.',
  trade_maker_cannot_pay: 'Choose a different offer or try again when the maker has enough stock.',
  scout_border_only: 'Send a scout to a rival region that borders your land.',
  market_storage_full: 'Make room for the received resource or exchange fewer lots.',
  caravan_after_season: 'Choose a closer partner so the shipment arrives before the season ends.',
  drop_not_on_route:
    'A garrison can only be left in one of your own regions that the road passes through. Run march --preview to see the road.',
  drop_not_yours: 'A garrison can only be left in a region you own.',
  order_finished: 'That order already finished; there is nothing left to cancel or refund.',
  trade_receiver_full:
    'Shipped goods are lost when the receiver’s storage is full. Wait for room, upgrade storage, or choose a smaller amount.',
  pact_renewal_unavailable:
    'Only an active pact that nobody has given notice on can be renewed, and only once the partner has not already been asked.',
  room_not_found: 'Check the invite code with whoever sent it.',
  room_full: 'This room has no free seat.',
  season_already_started: 'Wait for this season to end; the next one opens the lobby again.',
  room_too_small: 'Invite more friends before starting the season.',
  room_season_running: 'You can leave the room once its season has ended.',
  internal: 'Try again shortly.',
};

export function refusal(
  code: RefusalDetails['code'],
  fields: Partial<Omit<RefusalDetails, 'code'>> = {},
): RefusalDetails {
  return { code, hint: hints[code], ...fields };
}

export function resourceRefusal(have: ResourceAmounts, cost: ResourceCost): ApiError | undefined {
  const missing = shortfall(have, cost);
  if (!missing.length) return;
  return new ApiError(409, 'not_enough_resources', {
    need: Object.fromEntries(missing.map((r) => [r, cost[r] ?? 0])),
    have: Object.fromEntries(missing.map((r) => [r, have[r]])),
  });
}

/** An expected failure with an HTTP status and a stable code the client can translate. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    fields?: Partial<Omit<RefusalDetails, 'code'>>,
  ) {
    super(code);
    this.details = refusal(code, fields);
  }
  readonly details: RefusalDetails;
}
