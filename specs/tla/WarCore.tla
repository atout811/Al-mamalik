------------------------------- MODULE WarCore -------------------------------
(***************************************************************************)
(* Al-Mamalik war core: armies marching, fighting, occupying and going     *)
(* home, with the absence shield and non-aggression pacts.                 *)
(*                                                                         *)
(* Modelled on apps/server/src/services/march.ts (startMarch,              *)
(* completeArrival, occupy, rerouteOrphanedReturns, completeReturn) and    *)
(* apps/server/src/services/politics.ts (changeShield, respondToPact,      *)
(* betrayPact) at deploy head a0b5c7a. Each worker event and each player   *)
(* command is one atomic step, as each runs in one DB transaction.         *)
(* Time is abstract: any due event may fire in any order, which also       *)
(* covers real-time seasons where arrivals interleave freely.              *)
(*                                                                         *)
(* Flags record a broken rule the moment a fight happens, so TLC returns   *)
(* the shortest trace that leads to it.                                    *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS Kingdoms,   \* e.g. {k1, k2, k3}
          Regions,    \* all regions
          Capital,    \* [Kingdoms -> Regions], capitals can only be raided (capital_raid_only)
          Adj,        \* [Regions -> SUBSET Regions], roads
          Armies,     \* army ids
          KingOf,     \* [Armies -> Kingdoms]
          InitOwner,  \* [Regions -> Kingdoms \cup {None}]
          None,
          \* Switches for the fixes proposed in the review; FALSE = current code.
          FixPactOnAccept,   \* accepting a pact turns home armies marching between the two (decision 2026-12-14)
          FixRecheckArrival  \* on arrival, a changed owner, shield or pact turns the army home

Capitals == {Capital[k] : k \in Kingdoms}

VARIABLES owner,        \* region -> kingdom or None (bandits)
          status,       \* army -> "standing" | "marching" | "returning"
          loc,          \* standing: where it stands; marching/returning: where it left from
          target,       \* marching: target region; returning: home region
          warned,       \* marching: the kingdom that got the warning when it was sent
          shield,       \* kingdom -> BOOLEAN
          pacts,        \* set of {k, j} with an active non-aggression pact
          betrayer,     \* kingdoms carrying the betrayal mark
          \* history flags (a TRUE flag is a broken rule)
          hitShielded, hitPactPartner, hitUnwarned, orphaned

vars == <<owner, status, loc, target, warned, shield, pacts, betrayer,
          hitShielded, hitPactPartner, hitUnwarned, orphaned>>

Pair(k, j) == {k, j}
HasPact(k, j) == j # None /\ Pair(k, j) \in pacts

TypeOK ==
  /\ owner \in [Regions -> Kingdoms \cup {None}]
  /\ status \in [Armies -> {"standing", "marching", "returning"}]
  /\ loc \in [Armies -> Regions]
  /\ target \in [Armies -> Regions]
  /\ shield \in [Kingdoms -> BOOLEAN]
  /\ betrayer \subseteq Kingdoms

Init ==
  /\ owner = InitOwner
  /\ status = [a \in Armies |-> "standing"]
  /\ loc = [a \in Armies |-> Capital[KingOf[a]]]
  /\ target = [a \in Armies |-> Capital[KingOf[a]]]
  /\ warned = [a \in Armies |-> None]
  /\ shield = [k \in Kingdoms |-> FALSE]
  /\ pacts = {}
  /\ betrayer = {}
  /\ hitShielded = FALSE /\ hitPactPartner = FALSE
  /\ hitUnwarned = FALSE /\ orphaned = FALSE

Marching(k) == \E a \in Armies : status[a] = "marching" /\ KingOf[a] = k
MarchedOn(k) == \E a \in Armies : status[a] = "marching" /\ owner[target[a]] = k
MarchingAt(k, j) == \E a \in Armies :
                      status[a] = "marching" /\ KingOf[a] = k /\ owner[target[a]] = j

(* Any returning army of k whose home k no longer owns turns to the capital  *)
(* (rerouteOrphanedReturns). Its standing forces on lost land retreat there. *)
Reroute(k, newOwner) ==
  [a \in Armies |->
     IF KingOf[a] = k /\ status[a] = "returning" /\ newOwner[target[a]] # k
     THEN Capital[k] ELSE target[a]]

-----------------------------------------------------------------------------
(* Player commands *)

(* startMarch, goal occupy. Shield: assertMarchUnshielded. Pact: betrayPact. *)
SendAttack(a, t) ==
  LET k == KingOf[a] IN
  LET d == owner[t] IN
  /\ status[a] = "standing"
  /\ t \in Adj[loc[a]]
  /\ d # k
  /\ t \notin Capitals
  /\ ~shield[k]
  /\ d = None \/ ~shield[d]
  /\ status' = [status EXCEPT ![a] = "marching"]
  /\ target' = [target EXCEPT ![a] = t]
  /\ warned' = [warned EXCEPT ![a] = d]
  /\ IF HasPact(k, d)
       THEN /\ pacts' = pacts \ {Pair(k, d)}
            /\ betrayer' = betrayer \cup {k}
       ELSE UNCHANGED <<pacts, betrayer>>
  /\ UNCHANGED <<owner, loc, shield, hitShielded, hitPactPartner, hitUnwarned, orphaned>>

(* changeShield activate: refused while k marches or anyone marches on k. *)
ActivateShield(k) ==
  /\ ~shield[k]
  /\ ~Marching(k)
  /\ ~MarchedOn(k)
  /\ shield' = [shield EXCEPT ![k] = TRUE]
  /\ UNCHANGED <<owner, status, loc, target, warned, pacts, betrayer,
                 hitShielded, hitPactPartner, hitUnwarned, orphaned>>

EndShield(k) ==
  /\ shield[k]
  /\ shield' = [shield EXCEPT ![k] = FALSE]
  /\ UNCHANGED <<owner, status, loc, target, warned, pacts, betrayer,
                 hitShielded, hitPactPartner, hitUnwarned, orphaned>>

(* respondToPact accept. Before the 2026-12-14 fix it only checked that no   *)
(* pact was active. With the fix (owner decision: "pact sends army home"),   *)
(* every army either side has marching on the other's land turns home.     *)
Between(b, k, j) == status[b] = "marching" /\
                    ((KingOf[b] = k /\ owner[target[b]] = j) \/ (KingOf[b] = j /\ owner[target[b]] = k))
AcceptPact(k, j) ==
  /\ k # j
  /\ Pair(k, j) \notin pacts
  /\ pacts' = pacts \cup {Pair(k, j)}
  /\ IF FixPactOnAccept
       THEN /\ status' = [b \in Armies |-> IF Between(b, k, j) THEN "returning" ELSE status[b]]
            /\ target' = [b \in Armies |->
                           IF Between(b, k, j)
                           THEN IF owner[loc[b]] = KingOf[b] THEN loc[b] ELSE Capital[KingOf[b]]
                           ELSE target[b]]
       ELSE UNCHANGED <<status, target>>
  /\ UNCHANGED <<owner, loc, warned, shield, betrayer,
                 hitShielded, hitPactPartner, hitUnwarned, orphaned>>

EndPact(k, j) ==
  /\ Pair(k, j) \in pacts
  /\ pacts' = pacts \ {Pair(k, j)}
  /\ UNCHANGED <<owner, status, loc, target, warned, shield, betrayer,
                 hitShielded, hitPactPartner, hitUnwarned, orphaned>>

-----------------------------------------------------------------------------
(* Worker events *)

GoHome(a) ==
  /\ status' = [status EXCEPT ![a] = "returning"]
  /\ target' = [target EXCEPT ![a] =
                  IF owner[loc[a]] = KingOf[a] THEN loc[a] ELSE Capital[KingOf[a]]]

(* completeArrival. won is the battle's outcome, any outcome is possible.   *)
Arrive(a, won) ==
  LET k == KingOf[a] IN
  LET t == target[a] IN
  LET d == owner[t] IN
  /\ status[a] = "marching"
  /\ IF d = k
     THEN \* "The region became ours meanwhile: no fight, the army just stays there."
          /\ status' = [status EXCEPT ![a] = "standing"]
          /\ loc' = [loc EXCEPT ![a] = t]
          /\ UNCHANGED <<owner, target, hitShielded, hitPactPartner, hitUnwarned>>
     ELSE IF (FixPactOnAccept /\ HasPact(k, d))
             \/ (FixRecheckArrival /\ (d # warned[a] \/ (d # None /\ shield[d])))
     THEN \* Pact fix (decision 2026-12-14): the land now belongs to a pact partner.
          \* Proposed recheck: owner changed since the warning, or is now shielded.
          \* Either way the army turns home without a fight.
          /\ GoHome(a)
          /\ UNCHANGED <<owner, loc, hitShielded, hitPactPartner, hitUnwarned>>
     ELSE
          /\ hitShielded' = (hitShielded \/ (d # None /\ shield[d]))
          /\ hitPactPartner' = (hitPactPartner \/ HasPact(k, d))
          /\ hitUnwarned' = (hitUnwarned \/ d # warned[a])
          /\ IF won
             THEN LET o2 == [owner EXCEPT ![t] = k] IN
                  /\ owner' = o2
                  /\ status' = [status EXCEPT ![a] = "standing"]
                  \* our army stands on t; defender forces on t retreat to their capital
                  /\ loc' = [b \in Armies |->
                               IF b = a THEN t
                               ELSE IF d # None /\ KingOf[b] = d /\ status[b] = "standing"
                                       /\ loc[b] = t
                                    THEN Capital[d] ELSE loc[b]]
                  /\ target' = IF d = None THEN target ELSE Reroute(d, o2)
             ELSE /\ GoHome(a)
                  /\ UNCHANGED <<owner, loc>>
  /\ UNCHANGED <<warned, shield, pacts, betrayer, orphaned>>

(* completeReturn: home if still owned, else the capital (homeRegion).       *)
Return(a) ==
  LET k == KingOf[a] IN
  /\ status[a] = "returning"
  /\ orphaned' = (orphaned \/ owner[target[a]] # k)
  /\ status' = [status EXCEPT ![a] = "standing"]
  /\ loc' = [loc EXCEPT ![a] = IF owner[target[a]] = k THEN target[a] ELSE Capital[k]]
  /\ UNCHANGED <<owner, target, warned, shield, pacts, betrayer,
                 hitShielded, hitPactPartner, hitUnwarned>>

-----------------------------------------------------------------------------

Next ==
  \/ \E a \in Armies, t \in Regions : SendAttack(a, t)
  \/ \E a \in Armies, w \in BOOLEAN : Arrive(a, w)
  \/ \E a \in Armies : Return(a)
  \/ \E k \in Kingdoms : ActivateShield(k) \/ EndShield(k)
  \/ \E k, j \in Kingdoms : AcceptPact(k, j) \/ EndPact(k, j)

Spec == Init /\ [][Next]_vars
          /\ \A a \in Armies : WF_vars(\E w \in BOOLEAN : Arrive(a, w)) /\ WF_vars(Return(a))

-----------------------------------------------------------------------------
(* Properties *)

\* Design rule 3: a shielded (absent) player is never fought.
NoFightWhileShielded == ~hitShielded
\* GDD §10: pact partners do not fight unless the attacker took the betrayal mark.
NoSilentPactBreach == ~hitPactPartner
\* Design rule 3 / GDD §3: whoever is fought got the warning for that army.
DefenderWasWarned == ~hitUnwarned
\* An army's home is never land its kingdom lost (no "stuck" army, 12-10 fix).
NoOrphanedReturn == ~orphaned
ReturningHomeOwned == \A a \in Armies :
                        status[a] = "returning" => owner[target[a]] = KingOf[a]
\* Forces only ever stand on their own land.
StandOnOwnLand == \A a \in Armies :
                    status[a] = "standing" => owner[loc[a]] = KingOf[a]
\* Design rule 4: nobody is knocked out; every kingdom keeps its capital.
CapitalsHeld == \A k \in Kingdoms : owner[Capital[k]] = k

\* Liveness: no army is stuck on a road forever.
ArmiesSettle == \A a \in Armies :
                  (status[a] # "standing") ~> (status[a] = "standing")
=============================================================================
