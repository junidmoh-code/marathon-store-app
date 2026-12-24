# Approved photo → display photo (S65-PHOTOSYNC, Junid 10 Dec 2026)

Rule: `src/utils/approvedPhoto.js`. When a photo is approved (Black Friday card or New Arrivals card, both
recorded in `bf_campaign_2026/picks/{pid}`), `products/{pid}/photoUrl` becomes that photo and the till
thumbnail `products/{pid}/thumb_300.webp` is rebuilt from it, so Admin, the store app, the POS and the
offline mirror all show it. The original stays in `photoUrlOriginal` and `photoHistory`; the Black Friday
card's "Original", Regenerate and the generator read it (`originalPhotoOf`). Nothing is deleted.

- Live job: `com.marathon.photosync` (KeepAlive) runs `run.mjs --watch`.
- Kill switch (no unload needed): `/config/photoSync/off = true`.
- Backfill: `node scripts/photoSync/run.mjs --backfill` (dry) then `--apply`. Backup of every approved
  product's photo fields first: `~/marathon-rollbacks/s65-photosync/backup-*.json`.
- Every write: one line in `~/marathon-rollbacks/s65-photosync/ledger-YYYY-MM-DD.jsonl` (before-state) and
  the old thumbnail in `.../thumbs/`. Undo: `run.mjs --undo=<ledger> --apply` (only products still showing
  what the job wrote).
- A human change after the approval (re-shoot, Undo photo, edit) always wins; an approval taken back
  brings the original back.

Install / update (from merged main):

    git -C ~/marathon-store-app fetch origin
    git -C ~/marathon-store-app worktree add --detach ~/.marathon-photosync/app origin/main   # first time
    git -C ~/.marathon-photosync/app checkout --detach origin/main                            # updates
    ln -sfn ~/marathon-store-app/functions/node_modules ~/.marathon-photosync/app/functions/node_modules
    mkdir -p ~/.marathon-photosync/logs
    cp ~/.marathon-photosync/app/scripts/photoSync/com.marathon.photosync.plist ~/Library/LaunchAgents/
    launchctl bootout gui/$(id -u)/com.marathon.photosync 2>/dev/null; launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.marathon.photosync.plist
