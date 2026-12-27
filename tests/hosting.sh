#!/bin/bash
# Exercise the installed copy against a local main, without sudo or a server.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ $EUID != 0 ]]
root=$(mktemp -d)
trap 'rm -rf -- "$root"' EXIT
export LIGHTSHOW_TEST_ROOT=$root
repo=$root/repo
site=$root/www/lightshow
lib=$root/var/lib/lightshow
cron=$root/etc/cron.d/lightshow
mkdir -p "$site" "$root/etc/cron.d" "$root/var/lib" "$repo/tests"
echo manual > "$site/index.html"
git init -q -b main "$repo"
commit() {
  git -C "$repo" add .
  git -C "$repo" -c user.name=Test -c user.email=test@example.invalid commit -qm change
  sha=$(git -C "$repo" rev-parse HEAD)
}
pack() {
  printf "import fs from 'node:fs';\n%s\n" "$1" > "$repo/web.mjs"
  commit
}
poll() { python3 -I "$lib/deploy.py"; }
stable() {
  local before
  before=$(stat -c '%i:%y' "$site/index.html" "$lib" "$lib/log" "$lib/attempt")
  poll
  [[ $before == "$(stat -c '%i:%y' "$site/index.html" "$lib" "$lib/log" "$lib/attempt")" ]]
}
touch "$repo/tests/sequence.test.mjs"
pack "fs.writeFileSync('Luma.html', 'first')"
first=$sha
mkdir "$root/bin"
printf '#!/bin/sh\necho 18\n' > "$root/bin/node"
chmod +x "$root/bin/node"
if PATH="$root/bin:$PATH" scripts/install.sh "$root/www" 2> "$root/error"; then exit 1; fi
grep -q 'Node.js' "$root/error"
chmod 777 "$site"
if scripts/install.sh "$root/www" 2> "$root/error"; then exit 1; fi
chmod 755 "$site"
mv "$repo" "$repo.offline"
if scripts/install.sh "$root/www" 2> "$root/error"; then exit 1; fi
mv "$repo.offline" "$repo"
grep -q "^Can't read main from GitHub" "$root/error"
if grep -q Traceback "$root/error"; then exit 1; fi
for action in --back --remove; do
  if scripts/install.sh "$action" 2> "$root/error"; then exit 1; fi
  [[ $(<"$root/error") == 'Nothing is installed.' ]]
done
[[ ! -e $lib && ! -e $cron ]]
scripts/install.sh "$root/www"
scripts/install.sh "$root/www"
[[ $(grep -c 'deploy.py' "$cron") == 1 && $(<"$site/index.html") == manual ]]
poll
[[ $(<"$site/index.html") == first && $(<"$lib/live") == "$sha" ]]
stable
pack "fs.writeFileSync('Luma.html', 'second'); fs.writeFileSync('version.json', 'v2')"
poll
[[ $(<"$site/index.html") == second && $(<"$site/version.json") == v2 ]]

# While GitHub can't be reached, each poll adds one line to the log.
mv "$repo" "$repo.offline"
lines=$(wc -l < "$lib/log")
if poll; then exit 1; fi
if poll; then exit 1; fi
[[ $(wc -l < "$lib/log") == $((lines + 2)) ]]
tail -1 "$lib/log" | grep -q "Can't read main from GitHub: fatal: "
mv "$repo.offline" "$repo"
pack "throw Error('pack failed')"
if poll; then exit 1; fi
grep -q 'pack failed' "$lib/log"
[[ $(<"$site/index.html") == second && $(<"$site/version.json") == v2 ]]
stable
scripts/install.sh --back
[[ $(<"$site/index.html") == first && $(<"$lib/live") == "$first" ]]
[[ ! -e $site/version.json ]]  # The first page had none.
stable
pack "fs.writeFileSync('Luma.html', 'newer'); fs.writeFileSync('version.json', 'v3')"
newer=$sha
poll
pack "fs.writeFileSync('Luma.html', 'third'); fs.writeFileSync('version.json', 'v4')"
poll
[[ $(<"$site/index.html") == third && $(<"$site/version.json") == v4 ]]
[[ $(stat -c %a "$site/index.html" "$site/version.json" | xargs) == '644 644' ]]
scripts/install.sh --back
[[ $(<"$site/index.html") == newer && $(<"$site/version.json") == v3 && $(<"$lib/live") == "$newer" ]]
pack "fs.writeFileSync('Luma.html', 'third'); fs.writeFileSync('version.json', 'v5')"
poll
for bad in "fs.writeFileSync('Luma.html','x'); fs.symlinkSync('web.mjs','version.json')" \
           "fs.writeFileSync('Luma.html','x'); fs.writeFileSync('version.json','')" \
           "fs.symlinkSync('web.mjs','Luma.html')" "fs.linkSync('web.mjs','Luma.html')" \
           "fs.writeFileSync('Luma.html','')" "fs.writeFileSync('Luma.html',Buffer.alloc(17*1024*1024))"; do
  pack "$bad"
  if poll; then exit 1; fi
  [[ $(<"$site/index.html") == third && $(<"$site/version.json") == v5 ]]
done
echo "throw Error('test failed')" > "$repo/tests/sequence.test.mjs"
pack "fs.writeFileSync('Luma.html','untested')"
if poll; then exit 1; fi
grep -q 'test failed' "$lib/log"
stable
[[ $(<"$site/index.html") == third ]]

# Simulate a connection lost after the ref lookup, before checkout.
printf '#!/bin/sh\nif [ "$1" = fetch ]; then echo offline >&2; exit 1; fi\nexec "%s" "$@"\n' "$(command -v git)" > "$root/bin/git"
chmod +x "$root/bin/git"
mv "$root/bin/node" "$root/bin/old-node"
pack "fs.writeFileSync('Luma.html','unfetched')"
if PATH="$root/bin:$PATH" poll; then exit 1; fi
grep -q 'offline' "$lib/log"
stable
[[ $(<"$site/index.html") == third ]]

# Exercise the actual sequence tests and packer as well as the small fixture.
git archive HEAD README.md web web.mjs tests/sequence.test.mjs | tar -x -C "$repo"
commit
poll || { tail -25 "$lib/log"; exit 1; }
[[ $(<"$lib/live") == "$sha" ]]
grep -q 'data:audio/mpeg;base64,' "$site/index.html"
# web.mjs reads the commit from Git, so the page is stamped without help from deploy.py.
grep -q "<meta name=\"app-build\" content=\"${sha:0:7}\">" "$site/index.html"
grep -q "\"build\":\"${sha:0:7}\"" "$site/version.json"

# Removing forgets the web root and commit, but keeps the page and log.
mkdir "$root/wrong"
if scripts/install.sh "$root/wrong" 2> "$root/error"; then exit 1; fi
grep -q 'another web root' "$root/error"
cp "$lib/deploy.py" "$root/waiting.py"
scripts/install.sh --remove
[[ ! -e $cron && -s $site/index.html && $(ls "$lib") == log ]]
python3 -I "$root/waiting.py"  # A job that waited for the lock does nothing.
if scripts/install.sh --back 2> "$root/error"; then exit 1; fi
[[ $(<"$root/error") == 'Nothing is installed.' ]]

# Install for the wrong root, remove, then install for the right one.
echo by-hand > "$site/index.html"
pack "fs.writeFileSync('Luma.html','fourth')"
scripts/install.sh "$root/wrong"
poll
[[ $(<"$root/wrong/lightshow/index.html") == fourth && $(<"$site/index.html") == by-hand ]]
scripts/install.sh --remove
scripts/install.sh "$root/www"
poll
[[ $(<"$site/index.html") == fourth && $(<"$lib/live") == "$sha" ]]
scripts/install.sh --back
[[ $(<"$site/index.html") == by-hand ]]

# Also after a rollback, a new install puts main online again.
scripts/install.sh --remove
scripts/install.sh "$root/www"
poll
[[ $(<"$site/index.html") == fourth ]]
scripts/install.sh --remove
[[ ! -e $cron && $(<"$site/index.html") == fourth ]]
echo 'Hosting lifecycle passed'
