#!/usr/bin/env python3
"""
(cards) Build the bufo card catalogue and card images from a checkout of the community bufo emoji set
https://github.com/knobiknows/all-the-bufo (see game/public/cards/CREDITS.txt).

    git clone --depth 1 https://github.com/knobiknows/all-the-bufo.git /tmp/bufo
    python3 -m pip install pillow
    python3 tools/build_cards.py /tmp/bufo/all-the-bufo

Writes
    game/public/cards/i/<id>.webp|.gif     one image per card, still -> WebP, animated -> the smaller of
                                           animated WebP and the original GIF; nothing larger than 256 px
    game/src/cards/catalogue.json          the catalogue (lazily imported by the album / pack opening)

Deterministic: the same source folder gives the same catalogue on every run.
  - id      the file name without extension, lowercased, accents folded, anything else -> "-"
  - name    from the id ("bufo-offers-avocado" -> "Bufo Offers Avocado"); exact original spelling kept in
            `names` only where the id lost something (apostrophes, ß, ñ, tile coordinates)
  - set     first keyword rule that matches (SETS below), else the catch-all
  - rarity  ranked by a stable hash of the id (FNV-1a), animated cards ranked as if their hash were 0.35x,
            hand-picked promotions forced; the quotas below are filled rarest first
Images in EXCLUDE are left out (reviewed on contact sheets; named in the report).
"""
import io
import json
import os
import re
import sys
import unicodedata
from concurrent.futures import ProcessPoolExecutor

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_IMG = os.path.join(ROOT, "game", "public", "cards", "i")
OUT_CAT = os.path.join(ROOT, "game", "src", "cards", "catalogue.json")
MAX_PX = 256

# reviewed on contact sheets (every still, every GIF at 60 % of its length): sexual / self-harm / suggestive
EXCLUDE = {
    "bufo-is-having-a-really-bad-time",  # a noose (self-harm imagery)
    "you-left-your-typewriter-at-bufos-apartment",  # album-cover parody: photo of a woman in underwear in bed
    "tsa-bufo-gropes-you",  # sexual-assault joke
    "bufo-naked",  # censored nudity gag
    "bufo-is-better-known-for-the-things-he-does-on-the-mattress",  # sexual innuendo in the name
}

RARITIES = ["common", "uncommon", "rare", "epic", "legendary"]
# share of the pool, rarest first is filled first
QUOTA = {"legendary": 0.02, "epic": 0.06, "rare": 0.14, "uncommon": 0.28}

LEGENDARY = """all-the-bufo the-creation-of-bufo bufo-with-a-pearl-earring bufo-warhol bufo-fine-art bufo-santa bufo-claus
bufo-skiing bufo-is-on-a-sled bufo-caribou bufo-offers-caribufo bufo-rudolph bufo-goes-super-saiyan bufo-its-over-9000
interdimensional-bufo-rests-atop-the-terrarium-of-existence heavy-is-the-bufo-that-wears-the-crown bufo-has-midas-touch
gold-bufo bufo-universe bufo-marches-with-penguins bufo-stargazing bufo-the-builder christmas-bufo-on-a-goose
the-bufo-nightmare-before-christmas bufo-wields-mjolnir super-bufo-bros""".split()
EPIC = """bufo-snow bufo-is-ready-for-xmas holiday-bufo-offers-you-a-candy-cane bufo-christmas bufo-mittens
bufo-cozy-blanky bufo-offers-a-tiny-wood-stove bufo-wizard bufo-wizard-magic-charge bufo-magician bufo-king princebufo
bufo-royalty-sparkle bufo-iron-throne bufo-jedi bufo-sith bufo-dragon bufo-is-ready-to-slay-the-dragon bufo-unicorn
bufo-rainbow bufo-disco bufo-loves-disco bufo-party-conga-line bufo-goes-to-space bufo-is-getting-abducted
bufo-everything-is-on-fire bufo-this-is-fine silver-bufo bronze-bufo copper-bufo shiny-bufo mega-bufo
bufo-offers-you-the-moon bufo-offers-you-the-world bufo-the-osha-compliant-builder bufo-is-flying-and-is-the-plane
bufo-hangs-ten bufo-surf bufo-shredding bufo-matrix bufo-hackerman bufo-ninja bufo-pirate
bufo-hugs-moo-deng bufo-picked-you-a-flower bufo-bouquet bufo-in-a-pear-tree many-bufos one-of-101-bufos
just-a-bunch-of-bufos future-bufos bufos-jumping-on-the-bed pixel-bufo low-fidelity-bufo-excited""".split()

# (set name, blurb, keywords). A keyword matches a whole word of the id; "x*" matches word prefixes;
# a keyword with "-" matches anywhere in the id. First matching set wins; the last set is the catch-all.
SETS = [
    ("Iso-Bufo Mosaic", "Tiles of bufos too big for one card. Collect a whole one.", ["re:_\\d+_\\d+$", "re:^bufo-wider-\\d+$"]),
    ("Kultagalleria", "Fine art, precious metals and a crowd of bufos.",
     "fine-art modern-art warhol pearl-earring creation-of gold silver bronze copper shiny coin midas rainbow pixel low-fidelity vintage torus mega super-bufo "
     "giga-chad its-over-9000 super-saiyan universe omniscient interdimensional many-bufos bunch-of-bufos bag-of-bufos squad mitosis one-of-101 future-bufos "
     "circle-of two-bufos bufos-in-love friends crown paper-crown royalty royalty-sparkle wields-mjolnir pillars-of-creation not-bad-by-dalle".split()),
    ("Joulupukki's Workshop", "Holidays, birthdays and other excuses for cake.",
     "christmas xmas santa claus rudolph holiday birthday valentine* valentines halloween pumpkin pumpkin-head easter easter-bunny new-year lunar mardi midsommar "
     "leprechaun pilgrim cornucopia thanksgiving spooky ghost ghost-costume skeledance skellington* gift confetti wedding pride candy-cane spooky-szn".split()),
    ("Fell & Frost", "Snow, skis, sleds and staying warm afterwards.",
     "snow ski skiing sled ice just-ice frozen angryandfrozen freeze cold blanket blanky cozy comfy mittens jammies pajama pajama-party sleep sleepy naptime nap snore "
     "bed bath takes-a-bath shower fell-asleep sweet-dreams wood-stove night stargazing moon morning-sun sun-bless "
     "atmospheric-river mountains climbing trailhead warm-and-fuzzy".split()),
    ("Reindeer & Friends", "Every animal that agreed to be in a card. And some plants.",
     "caribou caribufo dog doges cat bee bee-leaf bird goose penguin* penguins fish koi snail chicken parrot llama kakapo crustacean spider tortoise toad dragon "
     "unicorn puppy moo-deng meerkat zebra seal dalmatian kirbufo bufodile great-white loch-ness poison-dart bigfoot tree flower rose bouquet monstera clover leaf "
     "garden gardener mushroom shrooms cactus frog wrong-frog".split()),
    ("Gifts from the Fell", "Bufos offering you things, taking things, giving things. A whole economy.",
     "offers offering gives give takes brings shares presents accepts bufo-give".split()),
    ("Vierailevat tähdet", "Guest stars. Any resemblance is entirely the bufo's fault.",
     "crewmate* crewmates imposter mario luigi bowser batman gandalf shrek simba kuzco thanos venom palpatine yugioh pikmin poliwhirl ditto chungus kermit ted "
     "barbie barney dbz hyrule link minecraft* dolly domo rick sharpay zorg hannibal-lecter bob-ross ross fieri chappell-roan hanson frank-n-furter peaky-blinder "
     "oreilly mrtayto littlefoot stay-puft willy-wonka mavis-beacon nyt dark-side buforce liberty uno deku flavortown cornelia spotify fellow-kids android iphone "
     "airpods adidas bufochu kermit-the jedi sith gaming gamer showgirl midwest-princess anti-hero antihero vin-diesel vin-bufo canonically-correct".split()),
    ("Kota Kitchen", "Food and drink, mostly eaten, occasionally worn.",
     "food lunch eat eats eating hotdog* hot-dog hotdogs pizza taco* burrito sandwich* bagel* bagels baguette croissant cake cupcake cookie cookies donut pancakes waffle toast "
     "bread dough focaccia flatbread bolillo pho ramen noodles rice sushi bento salad broccoli carrot corn cucumber garlic onion potato sweet-potato tomato olives "
     "leeks pickles pear pineapple lemon kiwi grapes cherries strawberry watermelon blueberries bufoberries bufonana banana apple avocado bufovacado coconut "
     "cantelope melon bufomelon orange egg eggplant cheese steak bbq omelette fishsticks popcorn crumbs crouton chomp nom yummy salivating "
     "juice juicebox boba tapioca-pearl coffee latte starbucks milk oatly oatmilk tea cuppa black-tea capri-sun coke pepsi dr-pepper dr-depper baja-blast sriracha "
     "ketchup spam tofu squash bell-pepper ube flan eclair stroopwafel timtam tim-tams lollipop popsicle ice-cream chocolate chocolates candy chef "
     "chefkiss* baker bon-appetit hot-pocket corndogs crunchwrap meatball footlong slice fresh-slice butter sodium spoon sip sipping sips".split()),
    ("Afterski Party", "Bars, dancing, karaoke and the bit nobody remembers.",
     "party dance dancing disco beer wine whisky tequila bloody-mary pint happy-hour celebrate yay yayy woop hype jam jammin music guitar headbang drumroll bongo "
     "open-mic micdrop conga lit vibe vibe-dance bop jazz lfg cheers dab dj headphones it-bar tada pours-one-out pour-one-out groove".split()),
    ("Toimisto", "The office at the foot of the fell. Tickets, meetings and the printer.",
     "pr pull-request ticket tickets incident jira slack meeting code coding deploy prod ship shipit shipping lgtm approval approve review reviews issue docs doc "
     "documentation azure aws cloud terraform oncall pager paged pagerduty ping pings typing keyboard laptop macbook office email load-test hacker hackerman ai "
     "claude copilot chatgpt openai data server git commit bug bugs intern business hahabusiness stonks stonks2 crypto bitcoin ethereum money cash rich broke "
     "refund printer print password 2fa zoom teams notion google-doc google-sheet google-drive datadog databricks redis rubberduck a11y telemetry feature-flag "
     "rate-limits logs webhook s3-bucket yubikey ldap zendesk sigma-dashboard factory status outage downvote upvote retweet folder bill-pay gtfm stripe ramp "
     "trunk-based scheduled platformizes rotates-keys demand-signal legal-entities comment comments tokens gpu python vibecoder blogging loading placeholder "
     "notification phonecall queue epic-update cache-buddy rubber-stamp homologates elliptic-curves buy-high buy-low cubo".split()),
    ("Ammatit", "Jobs, uniforms and hats with opinions.",
     "chef baker wizard magician pirate arr arrr arrrrrr arrrrrrr arrrrrrrrr arrrrrrrrrrrrrrr ninja doctor dentist judge judges police firefighter fire-engine king "
     "queen prince princebufo cowboy yeehaw farmer librarian artist photographer pilot bufopilot sailor marine nun vampire angel knight builder hardhat hazmat "
     "astronaut gentleman dapper tophat monocle fedora hat costume disguise barrister gavel captain bouncer security-jacket sir esquire mustache "
     "moustache haberdashery butler detective mask bandana sombrero purple-wig tin-foil-hat tin-foil-hat2 karen".split()),
    ("Liikkeellä", "Sports, trains, rockets and dramatic exits.",
     "football futbol fussball soccer basketball baseball softball sports goal medal champion workout flex buff cycle bike bicycle surf swims skate ping-pong "
     "segway run race hangs-ten american-football baller yankees red-sox pinch-hitter enter exit entrance appears poof bufopoof pops-by heads-out walk-away "
     "rolling-out roll roll-fast rush travels train high-speed-train rocket rides-in-style bufocopter safe-driver waddle hop-in get-in drags-knee was-in-paris "
     "in-rome nyc canada germany french italian australian backpack".split()),
    ("Kaamos Blues", "Polar night feelings. It gets lighter in January.",
     "sad cry crying cries tears sob sobbing lolsob depressed single-tear regret disappointed lonely will-miss rip dead breakdown cant-take pleading pray praying "
     "prays sigh welp ugh tired exhausted meltdown melting dread existential sinks drowns drowning lost worried worry nervous panic panicking anxious sweat "
     "stress-sweat oh-no im-in-danger help call-for-help phew headache horrible-fate war-flashbacks wits-end long-day vent concerned".split()),
    ("Revontuli Rage", "Angry bufos. Stand well back.",
     "angry rage enraged very-angry mad fight salty flips-table frustrated aggravated annoyed knife stab stabs bonk whack wallop thwack chancla slipper riot "
     "pitchfork pitchforks grenade sword evil devil nefarious threatens knuckle* screech eye-twitch rude throws-brick wreck-it carnage two-bufos-beefin "
     "yells-at robs-you red-flags audacity upset roasted hell zap zapped shadow-realm".split()),
    ("Pohdinta", "Thinking, wondering, investigating. Mostly wondering.",
     "think thinking thinks thonk thonks thunk hmm ponders wonder wonders question confused idk what wat wut doubt deep-hmm inspect inspecting investigates "
     "considers curious psychic science scientist speaking-math confused-math reading reads buforead librarian for-dummies pensivity conscience "
     "euneirophrenia strange discombobulated transfixed huh".split()),
    ("Peek from the Pines", "They are watching. Always.",
     "peek peeking peeks peaks lurk lurks lurk-delurk delurk watch watches watching stare eyes eyeballs sees see hide hides shifty sus sussy spy waldo "
     "keeping-his-eye-on-you notice-me-senpai side-eye sideeye can-see-everything on-the-ceiling eavesdropping censored redacted all-ears monitoring".split()),
    ("The Void", "Beyond the treeline there is only the void.",
     "void intensifies brain glitch corrupted dimension* space ufo alien abducted galaxy matrix hypno mindblown possessed cosmic transmutes "
     "inception qubit radioactive planet hubble fire inferno on-fire everything-is-on-fire this-is-fine".split()),
    ("Happy Days", "Joy, love and hugs. Mostly hugs.",
     "happy smile grin joy love loves heart hearts hug hugs cuddle blush cute wholesome proud thanks congrats welcome hello wave waves good-morning howdy hi "
     "kiss crush romantic bless blesses praise excited amaze starstruck smol uwu enjoys life-saver kindness appreciated feel-better good-day feelsgoodbufo "
     "bufoful baby".split()),
    ("Small Talk at the Lift", "Yes, no, maybe, and the face you make while queueing.",
     "yes no nope nah ok okay np no-prob no-problem nod nod-fast shrug check done-check thumbsup same this this2 ack 10-4 0-10 facepalm wtf omg lol rofl "
     "laugh-xd ha-ha hehe cackle laugh laughs pog pog-surprise sheesh whew whatever uhhh ayy actually preach salute clap clap-hd highfive* fistbump pat "
     "backpat back-pat fingerguns fingerguns-back pointing raised-hand please cool cool-glasses extra-cool smug smugo smirk deal-with-it glasses lookin-dope "
     "slay slaying elite fab style hipster rad wink tux roll-safe shh shy silly hands tongue tries-not-to-laugh who-me boi boiii crazy dizzy innocent "
     "oh-yeah oh-hai bouge just-checking am-i nerd emo stop stopsign timeout dont not-my-problem 6-7 10".split()),
    ("Sekalaiset", "Bufos that refuse to be categorised.", []),
]


def card_id(stem: str) -> str:
    s = stem.replace("ß", "ss")
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def default_name(cid: str) -> str:
    return " ".join(w[:1].upper() + w[1:] for w in cid.split("-") if w)


def nice_name(stem: str) -> str:
    m = re.match(r"^(.*?)_(\d+)_(\d+)$", stem)
    if m:
        base = " ".join(w[:1].upper() + w[1:] for w in re.split(r"[-_]", m.group(1)) if w)
        return f"{base} (tile {int(m.group(2)) + 1}·{int(m.group(3)) + 1})"
    return " ".join(w[:1].upper() + w[1:] for w in re.split(r"[-_]+", stem) if w)


def fnv(s: str) -> float:
    h = 0x811C9DC5
    for b in s.encode():
        h = ((h ^ b) * 0x01000193) & 0xFFFFFFFF
    return h / 2**32


def kw_match(cid: str, words: set, kw: str) -> bool:
    if kw.startswith("re:"):
        return re.search(kw[3:], cid) is not None
    kw = card_id(kw) if kw != "fußball" else "fussball"
    if "-" in kw:
        return kw in cid
    if kw.endswith("*"):
        return any(w.startswith(kw[:-1]) for w in words)
    return kw in words


def set_of(cid: str, stem: str) -> int:
    words = set(cid.split("-"))
    for i, (_, _, kws) in enumerate(SETS[:-1]):
        for kw in kws:
            if kw_match(cid if not kw.startswith("re:") else stem, words, kw):
                return i
    return len(SETS) - 1


def convert(args):
    src, cid = args
    im = Image.open(src)
    frames = getattr(im, "n_frames", 1)
    raw = os.path.getsize(src)
    if frames > 1:
        b = io.BytesIO()
        try:
            big = max(im.size) > MAX_PX
            if big:
                raise ValueError("resize animated: keep the gif")  # none of the source gifs is this big
            im.save(b, "WEBP", save_all=True, quality=78, method=4, minimize_size=True)
            webp = b.getvalue()
        except Exception:
            webp = None
        if webp and len(webp) < raw * 0.9:
            out, ext = webp, "webp"
        else:
            out, ext = open(src, "rb").read(), "gif"
        return cid, ext, 1, out, raw
    im = im.convert("RGBA")
    if max(im.size) > MAX_PX:
        im.thumbnail((MAX_PX, MAX_PX), Image.LANCZOS)
    best = None
    for kw in (dict(quality=88, method=6), dict(lossless=True, method=6)):
        b = io.BytesIO()
        im.save(b, "WEBP", **kw)
        if best is None or b.tell() < len(best):
            best = b.getvalue()
    return cid, "webp", 0, best, raw


def main():
    src = sys.argv[1]
    files = sorted(f for f in os.listdir(src) if f.lower().endswith((".png", ".gif", ".jpg", ".jpeg")))
    jobs, seen, names = [], {}, {}
    for f in files:
        stem = os.path.splitext(f)[0]
        cid = card_id(stem)
        if stem in EXCLUDE or cid in EXCLUDE:
            continue
        if cid in seen:  # a still and an animated version with the same name: the animated one gets "-anim"
            cid += "-anim"
            if cid in seen:
                print("duplicate id", cid, f, seen[cid])
                continue
        seen[cid] = f
        nm = nice_name(stem) + (" (animated)" if cid.endswith("-anim") else "")
        if nm != default_name(cid):
            names[cid] = nm
        jobs.append((os.path.join(src, f), cid))
    dry = "--dry" in sys.argv  # catalogue only (sets / rarity check), no images written
    results = {}
    raw_total = out_total = 0
    if dry:
        for path, cid in jobs:
            results[cid] = ("webp", 1 if path.endswith(".gif") else 0)
    else:
        os.makedirs(OUT_IMG, exist_ok=True)
        for old in os.listdir(OUT_IMG):
            os.remove(os.path.join(OUT_IMG, old))
    with ProcessPoolExecutor(max_workers=int(os.environ.get("JOBS", "2"))) as ex:
        for cid, ext, anim, data, raw in ex.map(convert, [] if dry else jobs, chunksize=8):
            with open(os.path.join(OUT_IMG, f"{cid}.{ext}"), "wb") as fh:
                fh.write(data)
            results[cid] = (ext, anim)
            raw_total += raw
            out_total += len(data)
    stems = {cid: os.path.splitext(os.path.basename(path))[0] for path, cid in jobs}
    ids = sorted(results)
    # ---- rarity
    forced = {}
    for cid in LEGENDARY:
        if cid in results:
            forced[cid] = "legendary"
        else:
            print("legendary pick not found:", cid)
    for cid in EPIC:
        if cid in results and cid not in forced:
            forced[cid] = "epic"
        elif cid not in results:
            print("epic pick not found:", cid)
    n = len(ids)
    quota = {r: round(q * n) for r, q in QUOTA.items()}
    rarity = dict(forced)
    for r in forced.values():
        quota[r] -= 1
    rest = sorted((c for c in ids if c not in forced), key=lambda c: (fnv(c) * (0.35 if results[c][1] else 1), c))
    k = 0
    for r in ("legendary", "epic", "rare", "uncommon"):
        for _ in range(max(0, quota[r])):
            rarity[rest[k]] = r
            k += 1
    for c in rest[k:]:
        rarity[c] = "common"
    # ---- sets, then order: set, rarity (rarest last), name
    cards = []
    for cid in ids:
        s = set_of(cid, stems[cid])
        cards.append((s, RARITIES.index(rarity[cid]), (names.get(cid) or default_name(cid)).lower(), cid))
    cards.sort()
    flags = lambda c: (1 if results[c][1] else 0) | (2 if results[c][0] == "gif" else 0)
    cat = {
        "v": 1,
        "src": "https://github.com/knobiknows/all-the-bufo",
        "rarities": RARITIES,
        "sets": [[name, blurb] for name, blurb, _ in SETS],
        # one card: [id, set, rarity, flags] where flags bit 0 = animated, bit 1 = .gif (else .webp)
        "cards": [[c, s, r, flags(c)] for s, r, _, c in cards],
        "names": names,
    }
    with open(OUT_CAT, "w") as fh:
        json.dump(cat, fh, separators=(",", ":"), ensure_ascii=False)
    # ---- report
    from collections import Counter

    print(f"{n} cards ({len(files) - n} left out); images {raw_total / 1e6:.1f} MB source -> {out_total / 1e6:.1f} MB")
    print("rarity", Counter(RARITIES[r] for _, r, _, _ in cards))
    print("animated", sum(1 for c in ids if results[c][1]), "as gif", sum(1 for c in ids if results[c][0] == "gif"))
    sc = Counter(s for s, _, _, _ in cards)
    for i, (name, _, _) in enumerate(SETS):
        rc = Counter(RARITIES[r] for s, r, _, _ in cards if s == i)
        print(f"  {name:24s} {sc[i]:4d}  " + " ".join(f"{k[0]}{rc[k]}" for k in RARITIES))
    print("catalogue bytes", os.path.getsize(OUT_CAT))
    if dry:
        print("catch-all:", " ".join(c for s, _, _, c in cards if s == len(SETS) - 1))


if __name__ == "__main__":
    main()
