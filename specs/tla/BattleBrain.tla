----------------------------- MODULE BattleBrain -----------------------------
(***************************************************************************)
(* Battle trial (sim_version 15): the life of a squad through its cue,     *)
(* dividing, rout, rally and flight, and what the result card says.        *)
(*                                                                         *)
(* Modelled on packages/shared/src/battle/ranks/sim.ts: `think`, `divide`, *)
(* the casualty/morale pass, flight off the field, and `planOutcome`.      *)
(* `think` visits squads one by one, so each visit is one step here.       *)
(*                                                                         *)
(* One placed squad and its half are enough for any army: the only state   *)
(* another squad feeds into this one is the "shaken" cue and the tick the  *)
(* lines meet, and both are free here.                                     *)
(*                                                                         *)
(* Positions, damage and morale numbers are not modelled: the enemy may    *)
(* come near, strike, break or spare any squad at any tick. That allows    *)
(* more than the real battle does. Men use the real limits; ticks are      *)
(* scaled down (see the cfg). Rounding of real numbers is not modelled.    *)
(*                                                                         *)
(* sh run.sh <cfg> BattleBrain                                             *)
(*   BrainQuick.cfg         every rule, fewer sizes and ticks              *)
(*   Brain.cfg              every rule, all sizes (about 50 minutes)       *)
(*   BrainEnds.cfg          every battle ends                              *)
(*   BrainCard_before.cfg   result card before 2026-12-23: must fail       *)
(*   BrainRing_before.cfg   waiting ring before 2026-12-23: must fail      *)
(*   BrainBug_*.cfg         seeded mistakes: must fail                     *)
(***************************************************************************)
EXTENDS Integers, FiniteSets

CONSTANTS Sizes,      \* men a squad may start with
          MinSize,    \* cfg.minSquadSize
          SplitMin,   \* brain.split.minMen
          Late,       \* BATTLE_CUES.lateTicks
          Latest,     \* BATTLE_CUES.latest
          MaxTick,    \* cfg.maxTicks
          FixReport,  \* TRUE: result card and waiting ring tell flight and death apart from waiting
          Bug         \* "none", or a seeded mistake that the rules must catch

Squads == {1}                    \* the squad the player placed
All == 1..2                      \* 2 is the half that leaves it
Half(s) == 2
Parent(k) == 1
Family(s) == {s, Half(s)}
Cues == {"none", "contact", "late", "near", "shaken"}

VARIABLES tick, phase, at,       \* phase: "think" | "fight" | "over"; at: squad visited by think
          contactAt,             \* first tick the lines met, or -1
          exists, bornAt, n, startN, wait, pincer, rout, rallied, wing,
          init,                  \* what the player asked for: men, cue, pincer, breaker
          \* history, only to state the rules
          goes, struck, broke, dead, escaped, splits, birth, dist

vars == <<tick, phase, at, contactAt, exists, bornAt, n, startN, wait, pincer, rout, rallied, wing,
          init, goes, struck, broke, dead, escaped, splits, birth, dist>>

Up(s) == exists[s] /\ n[s] > 0 /\ ~rout[s]

Init ==
  /\ tick = 1 /\ phase = "think" /\ at = 1 /\ contactAt = -1
  /\ init \in [Squads -> [men: Sizes, cue: Cues, pincer: BOOLEAN, breaker: BOOLEAN]]
  /\ exists = [s \in All |-> s \in Squads]
  /\ bornAt = [s \in All |-> 0]
  /\ n = [s \in All |-> IF s \in Squads THEN init[s].men ELSE 0]
  /\ startN = n
  /\ wait = [s \in All |-> IF s \in Squads THEN init[s].cue ELSE "none"]
  /\ pincer = [s \in All |-> s \in Squads /\ init[s].pincer]
  /\ rout = [s \in All |-> FALSE] /\ rallied = rout /\ wing = rout
  /\ struck = [s \in Squads |-> FALSE] /\ broke = rout
  /\ goes = [s \in All |-> 0] /\ dead = goes /\ escaped = goes
  /\ splits = [s \in Squads |-> 0]
  /\ birth = [s \in Squads |-> <<0, 0>>]
  /\ dist = [s \in All |-> "far"]

(* ---- think: one squad ------------------------------------------------- *)

\* Math.round(startN * away / n)
Share(S, away, m) == (2 * S * away + m) \div (2 * m)

\* The lines may meet at the start of a tick, before any squad is visited.
MeetOrNot ==
  IF at = 1 /\ contactAt < 0 THEN contactAt' \in {-1, tick}
  ELSE UNCHANGED contactAt

Divide(s, away) ==
  LET S == Share(startN[s], away, n[s]) IN
  /\ exists' = [exists EXCEPT ![Half(s)] = TRUE]
  /\ bornAt' = [bornAt EXCEPT ![Half(s)] = tick]
  /\ n' = [n EXCEPT ![s] = @ - away, ![Half(s)] = away]
  /\ startN' = [startN EXCEPT ![s] = @ - S, ![Half(s)] = S]
  /\ rallied' = [rallied EXCEPT ![Half(s)] = rallied[s]]
  /\ wing' = [wing EXCEPT ![s] = TRUE, ![Half(s)] = TRUE]
  /\ splits' = [splits EXCEPT ![Parent(s)] = @ + 1]
  /\ birth' = [birth EXCEPT ![Parent(s)] = <<n[s] - away, away>>]

Whole == UNCHANGED <<exists, bornAt, n, startN, rallied, wing, splits, birth>>

NextSquad ==
  IF at = 2 THEN phase' = "fight" /\ at' = 1 ELSE phase' = phase /\ at' = at + 1

Visit(s) ==
  \E d \in {"far", "near", "self"}, low, stuck, room \in BOOLEAN :
    LET called == CASE wait[s] = "contact" -> contactAt' >= 0
                    [] wait[s] = "late"    -> contactAt' >= 0 /\ tick >= contactAt' + Late
                    [] wait[s] = "near"    -> d # "far"
                    [] OTHER               -> low
        stays == wait[s] # "none" /\ ~called /\ d # "self"
                 /\ (Bug = "no_deadline" \/ tick < Latest)
    IN /\ dist' = [dist EXCEPT ![s] = d]
       /\ IF stays THEN Whole /\ UNCHANGED <<wait, pincer, goes>>
          ELSE /\ wait' = [wait EXCEPT ![s] = "none"]
               /\ goes' = [goes EXCEPT ![s] = @ + (IF wait[s] # "none" THEN 1 ELSE 0)]
               \* without room for both halves it stays whole and tries again on the next tick
               /\ pincer' = [pincer EXCEPT ![s] = @ /\ n[s] >= 2 * MinSize /\ ~room]
               /\ IF pincer[s]
                    THEN IF n[s] >= 2 * MinSize /\ room THEN Divide(s, n[s] \div 2) ELSE Whole
                    ELSE IF /\ stuck /\ room /\ init[Parent(s)].breaker /\ n[s] >= SplitMin
                            /\ (~wing[s] \/ Bug = "divide_again") /\ s \in Squads
                         THEN Divide(s, n[s] \div 2) ELSE Whole

Think ==
  /\ phase = "think"
  /\ MeetOrNot
  /\ NextSquad
  /\ IF Up(at) /\ bornAt[at] < tick THEN Visit(at)
     ELSE Whole /\ UNCHANGED <<wait, pincer, goes, dist>>
  /\ UNCHANGED <<tick, init, rout, struck, broke, dead, escaped>>

(* ---- the fight: anything the enemy can do to each squad ---------------- *)

\* Outcomes for one squad: <<men left, routing, rallied, fled off the field>>
Outcomes(s) ==
  IF ~exists[s] \/ n[s] = 0 THEN {<<n[s], FALSE, rallied[s], 0>>}
  ELSE {<<0, FALSE, rallied[s], 0>>}
       \cup {<<m, r, rallied[s], 0>> : m \in 1..n[s], r \in (IF rout[s] THEN {TRUE} ELSE BOOLEAN)}
       \cup (IF rout[s] THEN {<<0, FALSE, rallied[s], n[s]>>} ELSE {})
       \cup (IF rout[s] /\ ~rallied[s] THEN {<<m, FALSE, TRUE, 0>> : m \in 1..n[s]} ELSE {})

\* Squads take their losses one by one; neither outcome depends on the other's.
Fight ==
  /\ phase = "fight"
  /\ \E o \in Outcomes(at), hit \in BOOLEAN :
       /\ n' = [n EXCEPT ![at] = o[1]]
       /\ rout' = [rout EXCEPT ![at] = o[2]]
       /\ rallied' = [rallied EXCEPT ![at] = o[3]]
       /\ escaped' = [escaped EXCEPT ![at] = @ + o[4]]
       /\ dead' = [dead EXCEPT ![at] = @ + n[at] - o[1] - o[4]]
       \* TRUE while the last rout event has no rally after it
       /\ broke' = [broke EXCEPT ![at] = IF o[2] THEN TRUE ELSE IF rout[at] /\ o[1] > 0 THEN FALSE ELSE @]
       \* blows land only from a squad that stands and has moved off
       /\ struck' = [struck EXCEPT ![1] = @ \/ (hit /\ Up(at) /\ wait[at] = "none")]
  \* the rest of the field decides when the battle stops
  /\ IF at = 1 THEN at' = 2 /\ UNCHANGED <<phase, tick>>
     ELSE /\ at' = 1
          /\ \/ phase' = "over" /\ tick' = tick
             \/ tick < MaxTick /\ phase' = "think" /\ tick' = tick + 1
  /\ dist' = [s \in All |-> IF at = 2 THEN "far" ELSE dist[s]]
  /\ UNCHANGED <<contactAt, exists, bornAt, startN, wait, pincer, wing, init, goes, splits, birth>>

Done == phase = "over" /\ UNCHANGED vars
Next == Think \/ Fight \/ Done
Spec == Init /\ [][Next]_vars /\ WF_vars(Think \/ Fight)

(* ---- what the player is told ------------------------------------------- *)

Planned(s) == init[s].cue # "none" \/ init[s].pincer
Gone(s) == \A k \in Family(s) : n[k] = 0
Broken(s) == \E k \in Family(s) : broke[k]
Card(s) ==
  IF ~Planned(s) THEN "nothing"
  ELSE IF init[s].cue # "none" /\ goes[s] = 0
    THEN IF FixReport /\ Broken(s) THEN "fled while waiting"
         ELSE IF FixReport /\ Gone(s) THEN "killed while waiting"
         ELSE "waited to the end"
  ELSE IF struck[s] THEN "struck"
  ELSE IF FixReport /\ Broken(s) THEN "fled before striking"
  ELSE IF Gone(s) THEN "killed on the way" ELSE "no time to strike"
\* the golden ring under a waiting squad
Ring(s) == exists[s] /\ n[s] > 0 /\ wait[s] # "none" /\ (~FixReport \/ ~rout[s])

(* ---- rules -------------------------------------------------------------- *)

TypeOK ==
  /\ tick \in 1..MaxTick /\ phase \in {"think", "fight", "over"} /\ at \in All
  /\ contactAt \in -1..MaxTick
  /\ \A s \in All : n[s] >= 0 /\ startN[s] >= 0 /\ wait[s] \in Cues
\* Dividing, dying and fleeing neither make nor lose a man.
MenConserved ==
  \A s \in Squads : LET h == Half(s) IN
    n[s] + n[h] + dead[s] + dead[h] + escaped[s] + escaped[h] = init[s].men
\* Loss shares stay meaningful in both halves.
StartsAddUp ==
  \A s \in Squads : startN[s] + startN[Half(s)] = init[s].men /\ \A k \in Family(s) : startN[k] >= n[k]
DividesOnce == \A s \in Squads : splits[s] <= 1
HalvesLegal == \A s \in Squads : splits[s] > 0 => birth[s][1] >= MinSize /\ birth[s][2] >= MinSize
GoesOnce == \A s \in All : goes[s] <= 1 /\ (goes[s] = 1 => s \in Squads /\ init[s].cue # "none")
\* After thinking, a standing squad waits only before the deadline and with no enemy on top of it.
DeadlineKept ==
  phase = "fight" /\ at = 1 => \A s \in All : Up(s) /\ wait[s] # "none" => tick < Latest /\ dist[s] # "self"
WaitingStaysWhole == \A s \in Squads : wait[s] # "none" => splits[s] = 0
\* The order to divide is dropped only once carried out, or when the squad has become too small for it.
PincerObeyed ==
  phase = "fight" /\ at = 1 => \A s \in All :
    Up(s) /\ wait[s] = "none" /\ pincer[s] => splits[1] = 0 /\ n[s] >= 2 * MinSize

CardTrue ==
  phase = "over" => \A s \in Squads :
    /\ Card(s) \in {"waited to the end"} => Up(s) /\ wait[s] # "none"
    /\ Card(s) \in {"killed on the way", "killed while waiting"} =>
         Gone(s) /\ \A k \in Family(s) : escaped[k] = 0
RingTrue == \A s \in All : Ring(s) => Up(s)

Ends == <>(phase = "over")
=============================================================================
