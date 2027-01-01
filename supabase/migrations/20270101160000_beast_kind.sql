-- The second monster (2027-01-01): which one a visit is. Visits planned before it stay the scorpion's.
alter table public.season_beasts
  add column kind text not null default 'scorpion' check (kind in ('scorpion', 'rukh'));
