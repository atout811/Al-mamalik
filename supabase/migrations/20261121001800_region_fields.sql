-- M3 step 4: only the region's current owner can read or set its field orders through the API.
-- Capturing a region clears its previous owner's orders in the same update.
alter table public.regions
  add column field_orders jsonb check (jsonb_typeof(field_orders) = 'object');

-- An assault ordered after a siege starts still enters by the last road of the besieging march.
alter table public.sieges
  add column entry_side text check (entry_side in ('N', 'E', 'S', 'W'));
