# Design v2: what we agreed (main session)

Started 2026-12-01 after the test season failed (none of the friends liked it). This file collects decisions
until the new `docs/GDD.md` is written. The details come from two side discussions:
`regions-and-battles.md` and `visual-direction.md`.

## Agreed

- **Core idea stays.** Friends join a room together. Each player has land and resources and gathers more.
  Players expand into neighbouring land, raid or occupy other players' land, attack each other, make alliances
  and treaties and break them, and see what their decisions led to, good or bad.
- **Rooms.** Each friend group creates its own room and invites the others by link or code. A room keeps its own
  seasons, history and chronicle of kings. Rooms are part of the data model from the start.
- **No cap on play.** We drop the "open for 5 minutes" assumption and the "about 3 decisions per visit" limit.
  A player can stay as long as they like and do as many things as they like.
- **Fairness stays.** Playing longer gives more tactical options, not more resources. We keep the 12h storage
  cap, the night truce (01:00–09:00 Africa/Cairo) and the guaranteed 3h attack warning. They are fairness rules,
  not limits on the design.
- **The capital city-builder is removed.** Building moves onto map regions. A region can hold several things,
  and some regions are richer than others. The capital is your most important region, with the throne.
  Details: `regions-and-battles.md`.
- **Auto-chess battles.** Players set formations, the server resolves the battle, and players watch it as a
  replay in a separate battle arena scene, with a link to share on WhatsApp. Watching live together is an
  optional extra. Each defended region may have its own defensive formation (being settled).
- **Randomness.** Battles may have real randomness. The server picks a secret seed when the battle fires, so
  players can't predict the result, but every replay shows the same battle. How much luck, and in what form,
  is being settled.
- **Engine.** We stay on Phaser 4.
- **Docs.** We write one visual-language doc, and one coherent set of docs that Claude and Codex both read.
  Old drifting docs go to `docs/archive/`.

## Paused

J1 (capital juice pass), G7, G6, G8, M6 batch C and the review batches stay paused until the new GDD is written.
