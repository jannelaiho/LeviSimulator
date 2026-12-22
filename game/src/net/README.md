# Multiplayer connection: drops, resumes and replaced connections

The client (`client.ts`, `index.ts`) talks to one Room Durable Object (`worker/room.ts`) per room over a
WebSocket. The game simulation stays on each client; the room relays and validates. This page says what happens
when a connection goes away and comes back.

## The page token

Each browser tab has a random page token in `sessionStorage`, sent in the hello. It is never shown to other
players. It is how the room recognises the same page coming back; the nick is never used for that, since two
players may share a name.

## How a connection ends

| What happened | Close the room sees | What the room does |
|---|---|---|
| The page is closed or navigated away (`pagehide`) | 1000 from the client, or 1001 from the browser | The player leaves at once: everyone sees "… flew home" |
| Online play switched off, or `/room` to another room | 1000 | Leaves at once |
| The network vanished, the phone slept, the server errored | usually 1006, or an error | The slot is **held** (below) |
| The client gave up on a quiet socket (no pong for 13 s, or no reply to a wake-up probe) | 4000 (`CLOSE_RECONNECTING`) | The slot is held |
| No message or ping for 90 s (`SILENT_MS`) | none: the room closes it with 4004 | Leaves at once (the grace is long over) |
| A new connection with the same page token while the old one is still open | the room closes the old one with 4003 | The new connection takes over the old player in place |
| The room is full | the room closes it with 4001 after sending `["f", nextRoom]` | Never joined; the client tries the next room |

## Held slots and resuming

When a joined player's connection drops (not a goodbye), the room keeps their slot for `RESUME_GRACE_MS`
(30 s, `resume.ts`): their id, nick, outfit, last pose and the parked cars they hold. Nobody is told they left,
their id and nick are not given to anyone else, and a newcomer's welcome lists them where they stood.

- **Resume:** a hello with the same page token within the grace gets the same id and nick back. Its welcome has
  `re: 1`. The others hear a `j` for an id they already have, which clients ignore, so nobody sees a leave or an
  arrival.
- **Expiry:** when the grace runs out, the room announces `["l", id]`, frees their parked cars and closes the
  session in the stats. A hello after that is a new arrival.

The expiry is a `setTimeout`, which keeps the Durable Object awake (not hibernated) for at most the grace after
a drop.

- **Restart:** a deploy closes every socket and starts the room again. The room keeps its roster (page token, id,
  nick, look and parked cars) in storage, and a room that starts without the connections in it holds those slots for a
  fresh grace. A release is then the same as a short drop for everyone: ids, passengers, group quests and bets carry on,
  and nobody "flies home". What lies on the ground (`drops`) is kept in storage too.

The client ignores `re` after two late greetings in a row (`NetClient.lateHellos`): the first made a new slot and its
welcome was lost, so what the room did not keep is gone although the second one resumes.

## The client side

- **Waking up.** Timers barely run in a hidden tab or on a sleeping phone. On `visibilitychange` (back to
  visible), `pageshow` and the browser's `online` event the client checks at once: if it is offline it
  reconnects now instead of waiting out its back-off; if it is online but has heard nothing for 5 s it pings
  and gives the socket up after 4 s without an answer.
- **While offline** the others stay drawn where they were for the same 30 s, and the "Lost the connection"
  toast waits 6 s, so a short drop goes unnoticed. After 30 s offline the others are cleared.
- **The welcome back** into the same room keeps every player who is still there (no blink), removes those who
  left meanwhile, and replays only the chat lines newer than the last one seen. Into a different room it starts
  afresh.
- **Old clients and servers.** Clients before this closed a dead socket with 1000, which a new room treats as
  leaving: the old behaviour. An old room ignores the close code and never sends `re`; a new client then just
  rebuilds its roster from the welcome.
