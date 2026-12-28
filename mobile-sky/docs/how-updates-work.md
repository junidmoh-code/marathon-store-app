# How each app gets its updates

**App two (Marathon Sky, this folder).** All screens are inside the app itself. Nothing is loaded from a preview link, so nothing runs out.
The shop data comes live from the same database as today's app. A change to the screens reaches a phone only with a new
build: `sh mobile-sky/scripts/build-web.sh`, raise the build number, build, send to the store. If app two is chosen and its
screens go live on the website, it can later be pointed at the website instead, and then a web deploy updates it at once.

**App one (Marathon Store, S145's design).** Its screens are now inside the app too, so a change needs a new build. S145's older
shell opened the live website `marathon-club.web.app`: that one follows every web deploy, but shows today's app and not app one.
