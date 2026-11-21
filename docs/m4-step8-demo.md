# M4 step 8 — Replay in Tiny Swords

Run `pnpm --filter @mamalik/client dev` and open `/?demo&visuals`. Open the top-right menu and choose
**الجيوش والبناء والتقارير**. Under **تقارير المعارك**, tap **شوف الإعادة** on the **قلعة الشمال** report.
The same sample is public in dev at `/?demo&share=demoxxxxxxxxxxxxxxxxxxxxxxxxxxxx`.

1. Watch both waves enter, the siege crews hammer the walls, and the soldiers advance. Around 12 seconds
   into the sample, the northern stone wall falls in a dust cloud. Look for archers drawing and arrows
   crossing the field after the breach. A squad falls and fades when its count reaches zero.
2. Pause with **Ⅱ**, tap **×2**, or drag the gold timeline thumb. The coloured marks jump to log events.
   Scrub back before the wall fell to see the standing wall again. **الحرارة** shows wall, tower and
   trap activity up to the current tick. Pinch or use **+**, **−** and **⤢** to inspect the field.
3. Open **التقرير** for the report and both sides' advice. In a capital practice battle a lesson with
   **صلّحها** opens the defence editor at that cell. The report pauses playback. Close it and press play to continue.
4. Turn on reduced motion and replay the breach. The field, count changes and event markers remain visible
   with static poses and no camera shake.

## Stored v2 battle and public link

Use the [local playtest runner](playtest.md) to train an army and march on a neutral region. Advance the
clock past its arrival, then open the battle in the command centre. Run `pnpm -s bot bot1 share <battle>`
and open the resulting link in a fresh browser session to see the same replay without signing in.
Public capital and field replays use the same controls as the command centre.

Chrome at 390×844 verified the sample siege and a battle resolved by the local worker against the
bandits at تل الرمان. The command centre and the unauthenticated share link both played the stored log.
The [captures](visuals/m4-08/) show the sample breach, the two views of the local battle and reduced motion.
Chrome requested the default favicon on the local share redirect and got a 404. The replay assets loaded.

On a real phone, check pinch-to-zoom, scrubbing, Arabic labels, and the volume of the music and hit sounds.
