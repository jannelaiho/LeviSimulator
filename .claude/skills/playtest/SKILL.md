---
name: playtest
description: Play the newest main as a person on an iPhone would, in Safari's engine with real touches and both art styles, and file what is wrong, ugly, slow or confusing. Use for the daily play-test or when asked to play the game and judge it.
---

# Play-testing the game

The point is to find what a player would be annoyed by, not to prove that things work. Fix nothing: file it.

## 1. Know what changed

`tools/playtest-list.sh --since <a day ago>` lists what nobody tried in the pull requests merged since. Read the open
issues and pull requests too, so that nothing is filed twice.

## 2. Start the round

From the repository root, on the newest `main` (the build and the five parts take about twenty minutes):

```sh
D=$(mktemp -d) && ln -s "$PWD"/game/tests/e2e/playtest/*.mjs "$D" && echo "$D"
setsid nohup tools/run-e2e.sh --players 2 --webkit --gfx full --as "phone+painted,phone+kunta" \
  --query "&notices&scoretest&season=on&wx=on" --steps "$D" --out "$D/out" > "$D/run.log" 2>&1 &
```

| Part | Plays | Gives |
|---|---|---|
| `1-arrival` | a new player: title, opening film, airport, bus, hotel | pictures, a film |
| `2-first-run` | both styles: ski rental, chairlift, first run | pictures, films, frame times |
| `3-street` | both styles: cars passing, sound off and on, a car round a house, a bar twice | recordings, films, longest frame |
| `4-friends` | an invitation refused and one accepted | pictures, what each player reads |
| `5-mixed` | eight minutes of everything | script time and memory, part by part |

Each result lands in `$D/NAME.out`, films and recordings in `$D/out/playtest`, pictures in `$D/out/shots`. A part that
breaks off says `failed` and keeps what it had. `touch "$D/3-street.mjs"` plays that part
again. A changed helper needs a new run (the results say so), a changed step file does not.

`season=on&wx=on` in the query gives the day's season and weather, as a player meets them; without them the run has
neither, also on Christmas Eve. So a part may break off in a storm that holds the lifts. For another day or hour add
`--clock 2026-12-31T21:50:00Z`, which moves the server too.

### In the live game

To see what players have now (a release, the day's season on its real day), from `game/`:

```sh
D=$(mktemp -d) && echo "$D"
setsid nohup sh tests/e2e/gate.sh node tests/e2e/live.mjs "$D" --as phone+painted > "$D/run.log" 2>&1 &
```

It builds nothing, so `$D/ready.out` says `online` in about half a minute. Step files, results and `stop` work as above, without
`rebuild` and `clock`. The address is `places/levi/place.json`'s (`--url` for a preview), with a room of its own, `debug`,
`noairport`, and the day's season and weather; `--query "&notices"` adds to it. A
`debug` page sends no scores, and every write over HTTP (scores, posts, saves, feedback, counts) is held back in the browser
and named in the step's result, also on a page that a step opens with `browser.newContext`. So open the live game only this
way, never with a browser of your own, and send nothing with `page.request`. **What still reaches the server** is the room's
own socket: the players count as online, chats, throws, hits and quest steps add to the statistics, and the room keeps its
chat and roster. So keep these tries short, and play long rounds on a local build. For the start as a new player has it, open such a page at `A.url()` without `debug`
and `noairport` and with another `room`; `lib.skipIntro` works there, `lib.play` does not, because it reads the game through `debug`.

## 3. Look and listen

- Open every film and picture. A step that passes says nothing about how it looks.
- Judge movement from films, never from a single picture. `clicks` in a recording should be 0, and `loudness` (dB for
  every quarter of a second) should rise and fall without holes.
- A frame over 50 ms in the cloud is a hint, not a fault: compare it with the same step before a change.
- Numbers of shapes and pictures should level off after the first round of `5-mixed`.

## 4. Play freely

Then play for half an hour with step files of your own in the same folder. The round's two players are `phone` (844x390);
look once at a small phone too, with `await openPhone(undefined, "painted", "phone-small")` (667x375). Go where the changes were, and somewhere no
play-test went before. `await lib.thumbs(A)` gives the thumbs (docs/agent-testing-run.md). Write down everything that
feels wrong, however small. Two traps that look like faults: something your own script did to the save, and a goal reached
by teleport.

## 5. File and report

- One issue for each real fault with a picture or film (`tools/pr-assets.sh`), a `## Spec` and a priority; the small ones
  may share one. Confirm each a second time first, and find its cause in the code when that takes minutes.
- Report the most annoying first, then what was played and found good, then what was not tried.
- Only a real phone shows heat, battery, how touch feels, its speaker, its memory limit and its graphics speed. Say so.

Stop the run with `touch "$D/stop"`, also in the middle of a part: it holds the machine's only runner slot.
