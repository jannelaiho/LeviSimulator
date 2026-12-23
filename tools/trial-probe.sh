#!/bin/bash
H=https://$1-levi-simulator.rotsi.workers.dev
D=game/public/trial; mkdir -p $D/plain; brotli -dc $D/br/x.js > $D/plain/x.js
for round in 1 2; do for p in plain br brnt; do for e in br gzip zstd identity "gzip, deflate, br, zstd" none; do
if [ "$e" = none ]; then a=(-H 'accept-encoding:'); else a=(-H "accept-encoding: $e"); fi
rm -f o h; code=$(curl -sS -D h -o o -w '%{http_code}' "${a[@]}" $H/trial/$p/x.js)
ce=$(grep -i '^content-encoding' h | tr -d '\r' | cut -d' ' -f2); cs=$(grep -i cf-cache h | tr -d '\r'| cut -d' ' -f2)
s=$(stat -c%s o); cp o d; case "$ce" in br) brotli -dc o >d;; gzip) gzip -dc o >d;; zstd) zstd -dcq o >d;; esac
v=BAD; cmp -s d $D/plain/x.js && v=GOOD; cmp -s d $D/br/x.js && v=STILL-PACKED
echo "RESULT round$round $p | accept=$e | $code enc=${ce:-none} bytes=$s cache=$cs -> $v"
done; done; done
