# M5 step 5: world resource sites

Branch `claude/m5-step5-sites-b9feb5`. Migration (not applied): `supabase/migrations/20261121210000_resource_sites.sql` (new table `site_staffing`).

## Rules (`packages/shared`, numbers in `config/sites.ts`)

- **Sites**: mine (iron), quarry (stone), forest (wood), pasture (horses), gold. Each ordinary region has 1–3, picked from its id and terrain (`generateSites`), so nothing is stored for them. An iron mountain always has a mine. Capitals and the Great Citadel have none.
- **Staffing**: a crew of 0–8 workers (6 on pasture). Output = full rate × crew / max × 1.5 with tools. Workers come out of the people: they count like soldiers, so the crew must fit in `recruitHeadroom`.
- **Tools**: bought once with wood + iron, kept when the crew goes home. Rule 4: the first site a kingdom equips costs half.
- **Lazy, no ticking**: staffed sites add to `rate_per_hour` through `deriveEconomy`, so they keep working while the owner is away (rule 3). `resourceBreakdown` has a `sites` line.
- **Raid**: a normal battle against the region's garrison; on a win the attacker carries off 6 hours of the site's output (never more than the owner holds, never more than its own storage room) and the site is idle for 8 hours. The region is not captured. A scheduled `economy_rebalance` restarts the site. The sim is unchanged. A captured region loses its crews.

## Server

- `PUT /kingdoms/:id/sites` `{ regionId, siteKey, workers, tools? }`.
- `POST /kingdoms/:id/marches` and `/marches/preview` accept `raidSite`; the preview returns `raid` (site, workers, most it can take, idle hours, or why it is blocked).
- `GET /seasons/:id/map`: every region has `sites` with public crew, tools, idle time and rate.
- Refusals: `site_not_found`, `site_not_yours`, `site_crew_too_big`, `not_enough_population`, `raid_not_foreign`, `raid_no_site`, `raid_site_empty`, `raid_site_idle`.
- Tests: `packages/shared/src/sites/sites.test.ts`, `apps/server/src/sites.test.ts` (staffing, lazy output while away, tools, refusals, a full raid with idle and restart, capture clears crews).

## Client (Phaser)

- `map/sitesLayer.ts`: Tiny Swords icon per site (tree, rock, rock + pickaxe, sheep, gold stone). Dim when empty, normal and ringed when mine and working, smoke after a raid. At close zoom pawns chop or mine; sites you run pulse a soft "+N". Hidden in the kingdoms zoom tier. The old per-region "produces" icon is hidden where real sites stand.
- Tap a site: `screens/SiteSheet.tsx`, a bottom sheet. Mine: crew stepper, tools button with the price, "keeps working while you are away". Someone else's: crew, idle state and a "raid" button that opens the march sheet.
- March sheet: a "goal" row (take the region, or raid one site) and the raid preview line.

## Bots

`pnpm bot <name>`: `sites [--all]`, `staff <region> <siteKey> <workers> [--tools]`, `raid <army> <region> <siteKey> [--preview|--yes]`. Scripted bots keep sites staffed (builder 3, turtle 3, twice-a-day 2, raider 1); the raider raids a rival's staffed site next to its land when the preview is fair.

## Screenshots

Not taken in this session: the preview server was refused by the permission classifier, so nothing was seen in a browser. To capture (390 px): `?demo&visuals` on the client dev server shows two of my sites staffed, two of a rival's, and one raided; zoom in for workers and "+N"; tap a site for the sheet; drag an army onto a rival region and pick "غارة" for the raid preview.

## Known gaps

- Not seen in a browser or on a phone yet; icon placement inside regions (`sitesLayer.ts`, `drawSites` in `WorldMap.tsx`) may need tuning.
- Plain sprites stand in for mines; no Tiny Swords mine building.
- Raiders only get the stolen resource up to their storage room.
- Full raids, burning and repair are step 8.
