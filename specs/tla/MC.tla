---- MODULE MC ----
\* Run from specs/tla: sh run.sh <cfg>  (needs Java 17 and tla2tools.jar under ~/tools/tla)
\*   Fairness_current.cfg  shield / pact / warning rules before the 2026-12-14 fixes (2 violations)
\*   PactFix.cfg           pact fix only (pact rule passes)
\*   Deployed.cfg          both fixes as deployed 2026-12-14: every rule passes
\*   Structure.cfg         armies on own land, no orphaned return, capitals held (passes)
\*   Liveness.cfg          structure + no army stuck on a road (slow; partial run only)
EXTENDS WarCore
\* Three kingdoms, two contested regions between them, one army each plus a second for k1.
MCCapital == [k \in Kingdoms |-> CASE k = "k1" -> "c1" [] k = "k2" -> "c2" [] OTHER -> "c3"]
MCAdj == [r \in Regions |->
           CASE r = "c1" -> {"m1"}
             [] r = "c2" -> {"m1", "m2"}
             [] r = "c3" -> {"m2"}
             [] r = "m1" -> {"c1", "c2", "m2"}
             [] OTHER    -> {"c2", "c3", "m1"}]
MCKingOf == [a \in Armies |-> CASE a = "a1" -> "k1" [] a = "b1" -> "k1" [] a = "a2" -> "k2" [] OTHER -> "k3"]
MCInitOwner == [r \in Regions |->
           CASE r = "c1" -> "k1" [] r = "c2" -> "k2" [] r = "c3" -> "k3"
             [] r = "m1" -> "k1" [] OTHER -> "k2"]
====
