---
name: protocol-change-check
description: Checklist for any change to the wire protocol (game/src/net/protocol.ts, game/worker/room.ts) or to venue, lift, piste, road and spawn ids. Use before editing them.
user-invocable: false
---

# Protocol and stable-id check

Old clients and old servers talk to new ones, and saves and other players reference ids. Before and after the edit:

1. Add capability bits or optional trailing fields. Never renumber, reuse or reorder an existing message type, field or bit.
2. A new client must work against the previous server, and a new server against the previous client. Say how in the pull request.
3. Validate the new field in `game/worker/room.ts` (a quest message: in `game/worker/questChecks/`) and treat a missing field as the old behaviour.
4. Ids for venues, lifts, pistes, roads and spawns are append-only.
5. Add or update a unit test in `game/tests` that decodes a message without the new field.
6. Play the change with the last release and this checkout in one room, started from each side, with `tools/run-e2e.sh --versions` ("Old and new version together" in docs/agent-testing-run.md).
7. Server or multiplayer changes count as risky: the review adds the silent-failure-hunter and pr-test-analyzer agents (see the review skill).
