-- Step 9 (march-battle): what an army needs besides its units.
alter table public.armies
  -- When the defender was told (GDD §3). Others see the army heading for a region only after this.
  add column warned_at timestamptz,
  -- A recalled army starts mid-way along the first leg of its way home (0..1).
  add column start_fraction real not null default 0 check (start_fraction >= 0 and start_fraction < 1),
  -- Burn raids: which building, e.g. {"type": "slot", "position": 1}.
  add column raid_target jsonb check (raid_target is null or jsonb_typeof(raid_target) = 'object'),
  add column finished_at timestamptz;

create index scheduled_events_army_idx on public.scheduled_events ((payload->>'armyId')) where status = 'pending';
