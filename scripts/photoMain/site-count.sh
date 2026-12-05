#!/bin/sh
# READ-ONLY: image count + first image file of public product pages (storefront .js), with 429 backoff.  site-count.sh handle...
for h in "$@"; do
  for t in 1 2 3 4 5 6; do
    out=$(curl -s -m 20 "https://marathonclub.co.za/products/$h.js" | python3 -c "import sys,json;d=json.load(sys.stdin);print(len(d['images']),d['images'][0].split('/files/')[-1][:60])" 2>/dev/null) && [ -n "$out" ] && { echo "$h $out"; break; }
    sleep $((t*8))
  done
  sleep 3
done
