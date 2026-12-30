# Visual language

The look of the game as it is now. Exact values live in code: colours and type in `apps/client/src/ui/kit/theme.ts`, art files in
`apps/client/src/ui/gameArt.ts`. A new screen starts from the shared kit in `apps/client/src/ui/kit/`. A new style, colour or font
needs Hesham's OK first.

## Style: Arabian Dawn

One painted style everywhere: map, buildings, soldiers, battle and interface.

- Warm dark-brown outline, light from the upper left, soft shadow to the lower right.
- Carved cedar, brass, parchment, limestone domes, arched gates, a little gold. Reference: the
  [capital](../apps/client/src/season/capital-b.png) and its [building angle](visual-refs/building-angle-b.png).
- Never: pixel art, ready-made packs, web panels or forms, magic wizards, pharaonic symbols.
- Icon and loading screen: a gold crown with a turquoise diamond on burgundy.

Soldiers have their own page: [characters/art-style.md](characters/art-style.md).

## The world

- **Close zoom** is my land: sites, buildings, armies on the road. **Far zoom** is politics: borders, flags, names, pacts, fog.
- A kingdom is its colour (20 of them) plus the symbol on its flag. Never rely on colour alone.
- Results stay visible: a burnt site smokes, taken land changes colour, a broken pact is drawn on the map.
- An army is soldiers walking with a timer, not a row in a list. Unknown land sits under clouds.
- Regions show only their name. Text over the map has an outline or sits on a chip.

## Battle

- Portrait field, one painted arena per terrain, calm in the middle with dressing at the edges.
- One figure for each soldier. My side is teal, the enemy red, each with a ring at the feet. The fallen stay for a while.
- The camera follows the fight; a tap shows the whole field. Skills, traps and buffs show where they happen with a short Arabic label.
- On the planning board an arrow shows what a squad was asked to do, not a promised path. Counters are written on the screen.

## Interface

- **Bottom bar:** الخريطة، جيوشي، الديوان، الأخبار، المزيد. On the map only «ابني» and «العالم / مملكتي», plus a small rank and time chip.
- **Sheets** slide up over the dimmed world. The region sheet has three tabs: الأرض والبناء، التدريب، الجيش.
- **Buttons:** blue is a normal action, red is war or something that cannot be undone. Demolish asks for a second tap.
- **Work dock:** round portraits for running builds and training, gold ✓ when done.
- **Sanad's guide:** one short bubble, one highlighted control, one pointing hand, always a skip button.
- Errors are short messages in the game, never raw text. Every list has an empty state.

## Text

- Lalezar for titles, Cairo for everything else. Right to left.
- Digits on screen are Arabic-Indic (`arDigits`); source code keeps ASCII digits.
- At least 12 px on a 360 px screen, 14 px for anything the player decides from.
- Phaser Arabic text needs `rtl: true` and a look on a real phone.

## Motion

- Something in the game causes it, it is short, and its result stays on screen after it ends.
- The battle is the show. The interface stays quiet.
- Reduced motion stops idle loops and lets the player skip to the result.

## Before calling a screen done

Look at 360, 390 and 430 px wide, short and tall. Nothing clipped, hidden or scrolling sideways. Touch targets at least 44 px with
8 px between them. Every tap answers at once. Say plainly if it was not seen on a real phone.
