# Look reference frames

One reference frame per time of day, to judge colour grade, exposure and bloom changes against. Same place, camera,
date and weather every time; the cloud container needs `--gfx high`, because automatic quality picks the low tier on
software WebGL and that tier draws no grade at all.

```sh
cd game
for t in 08:00 12:00 15:30 21:00; do
  sh tests/e2e/gate.sh node tests/e2e/look.mjs http://127.0.0.1:<port> /tmp/ref --gfx high --date 2027-02-20 \
    --weather clear --time $t --do "window.__leviSeason.setDate('02-20')" \
    --at frontslope@yaw=3.14,dist=8,pitch=0.15 --settle 40 --shot ${t/:/}
done
```

Dawn 08:00, day 12:00, twilight 15:30, night 21:00. Snow in shade should read blue-white, not violet: shadow tints keep
green near red (`GRADE` in `src/render/index.ts`). The frames of the current grade are in the pull request for issue 1210.
