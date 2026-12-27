#!/usr/bin/env bash
# Tests scripts/dev-page.sh in a scratch folder, with local git repos instead of GitHub.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export LIGHTSHOW_OWN=$tmp/own LIGHTSHOW_URL=$tmp/github.git LIGHTSHOW_PAGE=file://$tmp/page.html

fail() { echo "FAIL: $*" >&2; exit 1; }
pages() { git -C "$LIGHTSHOW_URL" "$@"; }
work() { git -C "$tmp/work" -c user.name=Test -c user.email=test@localhost "$@"; }
merge() { # merge <message>: puts what is in the work folder on dev
  work add -A
  work commit -q --allow-empty -m "$1"
  work push -q "$LIGHTSHOW_URL" HEAD:refs/heads/dev
  commit=$(work rev-parse HEAD)
}
publish() { pages show gh-pages:index.html >"$tmp/page.html"; } # what GitHub Pages does
run() { out=$(bash "$root/scripts/dev-page.sh" 2>&1) || fail "exit code $?: $out"; }
silent() { run; [ -z "$out" ] || fail "$1: it said: $out"; }
says() { run; [[ $out == *"$1"* ]] || fail "it should say '$1', but said: $out"; }
ago() { echo "@$(($(date +%s) - $1)) +0000"; }
is_online() { # is_online <commit> <number of commits on gh-pages>
  local count
  count=$(pages rev-list --count gh-pages)
  [ "$count" = "$2" ] || fail "gh-pages has $count commits instead of $2"
  [ "$(pages log -1 --format=%s gh-pages)" = "Deploy test version $1" ] || fail "$1 isn't online"
  [ "$(pages ls-tree -r --name-only gh-pages | xargs)" = 'index.html version.json' ] || fail 'gh-pages has other files'
  [[ $(pages show gh-pages:index.html) == *"<meta name=\"app-build\" content=\"${1:0:7}\">"* ]] || fail 'the page has another commit'
  [[ $(pages show gh-pages:version.json) == *"\"build\":\"${1:0:7}\""* ]] || fail 'version.json has another commit'
}

# The files as they are here, also before they are committed.
git init -q --bare "$LIGHTSHOW_URL"
git init -q "$tmp/work"
cp -r web web.mjs tests README.md .gitignore "$tmp/work/"
merge first
first=$commit
work checkout -q --orphan pages
work rm -rqf .
echo 'by hand' >"$tmp/work/index.html"
work add index.html
work commit -q -m 'by hand'
work push -q "$LIGHTSHOW_URL" HEAD:refs/heads/gh-pages
work checkout -q --detach "$first"
publish

echo '- a new commit goes online'
silent 'new commit'
is_online "$first" 2
[ "$(pages log --format=%s gh-pages | tail -1)" = 'by hand' ] || fail 'the history of gh-pages is gone'
page=$(pages show gh-pages:index.html)
[[ $page == *'<meta name="robots" content="noindex">'* ]] || fail 'the test page can be indexed'
[[ $page == *"<title>Test version ${first:0:7} · Luma"* ]] || fail 'the title has no commit'
[[ $page == *'<strong>Test version</strong>'* ]] || fail 'About has no label'

echo '- nothing happens without a new commit'
publish
rm "$LIGHTSHOW_OWN/log"
silent 'no change'
silent 'no change'
is_online "$first" 2
[ ! -e "$LIGHTSHOW_OWN/log" ] || fail 'it was built again'

echo '- a failed test is told once and leaves the page'
echo "test('Broken on purpose',()=>assert.equal(1,2));" >>"$tmp/work/tests/sequence.test.mjs"
merge 'break a test'
says "${commit:0:7} didn't pass"
[[ $out == *'break a test'*"$commit"*'Broken on purpose'*'1 !== 2'* ]] || fail "no commit or reason: $out"
silent 'the same failed test'
is_online "$first" 2

echo '- so is a failed build of the next commit'
cp tests/sequence.test.mjs "$tmp/work/tests/"
mv "$tmp/work/web/demo.mp3" "$tmp/demo.mp3"
merge 'break the build'
says "${commit:0:7} didn't pass"
[[ $out == *'break the build'*"$commit"*'demo.mp3'* ]] || fail "no commit or reason: $out"
silent 'the same failed build'
is_online "$first" 2

echo '- the commit after it goes online'
mv "$tmp/demo.mp3" "$tmp/work/web/"
merge repair
GIT_COMMITTER_DATE=$(ago 600) silent 'repair'
is_online "$commit" 3

echo '- an old page is told once, after 15 minutes'
silent 'old page after 10 minutes'
merge 'one more'
GIT_COMMITTER_DATE=$(ago 1000) silent 'one more'
is_online "$commit" 4
says "still isn't the new build"
silent 'the same old page'

echo '- GitHub out of reach is told once, after an hour'
mv "$LIGHTSHOW_URL" "$tmp/away.git"
silent 'just out of reach'
touch -d '61 minutes ago' "$LIGHTSHOW_OWN/offline"
says "can't be updated"
silent 'still out of reach'
mv "$tmp/away.git" "$LIGHTSHOW_URL"
silent 'back again'
[ ! -e "$LIGHTSHOW_OWN/offline" ] || fail 'it still counts as out of reach'

echo '- so is a push that is refused, and a later run makes up for it'
merge 'refused at first'
printf '#!/bin/sh\necho refused on purpose\nexit 1\n' >"$LIGHTSHOW_URL/hooks/pre-receive"
chmod +x "$LIGHTSHOW_URL/hooks/pre-receive"
silent 'just refused'
[ -s "$LIGHTSHOW_OWN/log" ] || fail 'the refused commit was not built'
version=$(<"$LIGHTSHOW_OWN/pending-$commit.json")
rm "$LIGHTSHOW_OWN/log" # another test or pack run would recreate it
touch -d '61 minutes ago' "$LIGHTSHOW_OWN/offline"
says 'refused on purpose'
silent 'still refused'
is_online "$(work rev-parse HEAD^)" 4
[ ! -e "$LIGHTSHOW_OWN/log" ] || fail 'it rebuilt while the push was refused'
rm "$LIGHTSHOW_URL/hooks/pre-receive"

# Someone else updated gh-pages before the retry. Keep their commit as the parent.
other=$(pages -c user.name=Test -c user.email=test@localhost commit-tree 'gh-pages^{tree}' -p gh-pages -m 'by hand again')
pages update-ref refs/heads/gh-pages "$other"
silent 'accepted'
is_online "$commit" 6
[ "$(pages rev-parse gh-pages^)" = "$other" ] || fail 'the retry lost the intervening commit'
[ ! -e "$LIGHTSHOW_OWN/log" ] || fail 'it rebuilt on recovery'
(cd "$tmp/work" && node web.mjs --pack "--test=${commit:0:7}" >/dev/null)
pages show gh-pages:index.html | cmp - "$tmp/work/Luma.html" || fail 'the retry published a different page'
[ "$(pages show gh-pages:version.json)" = "$version" ] || fail 'the retry published a different version.json'
! compgen -G "$LIGHTSHOW_OWN/pending-*" >/dev/null || fail 'the published files are still pending'

echo '- a newer dev commit supersedes a refused build'
merge 'refused and superseded'
pages config receive.maxInputSize 1
silent 'refused again'
[ -s "$LIGHTSHOW_OWN/log" ] || fail 'the new commit was not built'
pages config --unset receive.maxInputSize
merge 'newer dev'
silent 'newer dev'
is_online "$commit" 7

echo '- the live build and a local copy have no label'
(cd "$tmp/work" && node web.mjs --pack >/dev/null)
! grep -qE 'noindex|Test version|<title>Test' "$tmp/work/Luma.html" || fail 'the live build has the label'

echo 'All passed.'
