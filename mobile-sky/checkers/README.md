# The made-up shop for the stores' checkers

Apple and Google want to sign in and look around. They get no staff account. They type a name and PIN
and see the same app on made-up data that is inside the phone app.

- **How.** `build-web.sh` builds the app twice: the real one, and the same source once more into `web/checkers` with Firebase swapped
  for the stand-ins in `scripts/diag/signal-studio`. The sign-in screen (`src/checkers`) compares name and PIN on the phone and changes
  the page; that ends the real page and its connection. The made-up shop's files hold no Firebase code, no live address and no key: the
  build stops if one is found.
- **Name and PIN** are only in `~/.marathon-sky-app/checkers.json` on Junid's Mac (`{"username": "...", "pin": "4 digits"}`, mode 600). `door.mjs` gives the
  build a salted hash of the two together. Without the file `build-web.sh` leaves this sign-in out and says so. A wrong PIN is an ordinary sign-in.
- **The wall** (`wall.js`, first in the page): only somebody the sign-in screen sent may stay; the phone's storage is one in memory; the page's
  content policy lets it reach its own files only; links to the outside do nothing.
- **Leaving.** Sign out, or closing the app: the normal sign-in. A reload starts the made-up data afresh.
- **Face ID.** The phone is told nobody is signed in, so the lock never offers itself and keeps nothing.
- **Phone apps only.** `SKY_CHECKERS` is set in `build-web.sh` alone. Without it the few lines in `Login.jsx` are not in the build, and the
  website has no `/checkers` page. A web address is open to everybody and no store checks it, so there is no reason for it there.
- **Proof.** `node mobile-sky/checkers/prove.mjs mobile-sky/web <out>` signs in, opens the screens, presses buttons and writes down every address asked for.
