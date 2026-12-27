#!/usr/bin/env bash
# Puts the latest dev on the test page. For a Hermes job without an agent, see docs/hosting.md.
#
# What it prints goes to Mat, so it is silent unless there is news.
set -euo pipefail

# Only the tests set these.
own=${LIGHTSHOW_OWN:-/opt/data/lightshow-dev-page}
url=${LIGHTSHOW_URL:-https://github.com/amtivey/lightshow.git}
page=${LIGHTSHOW_PAGE:-https://amtivey.github.io/lightshow/}

repo=$own/repo # its own checkout. Next to it are:
# failed   the last commit that failed
# pending-<dev SHA>.html and .json  the validated page and its version.json, until the push succeeds or dev moves
# checked  the last gh-pages commit that was seen online, or that Mat was told about
# offline  since when GitHub fails. Not empty once Mat was told
# log      the last tests and build

export GIT_TERMINAL_PROMPT=0
export GIT_AUTHOR_NAME=Hermes GIT_AUTHOR_EMAIL=noreply@localhost
export GIT_COMMITTER_NAME=Hermes GIT_COMMITTER_EMAIL=noreply@localhost

mkdir -p "$own"
exec 9>"$own/lock"
flock -n 9 || exit 0
git init -q "$repo"
cd "$repo"

# Runs a git command that needs GitHub. If that fails, the next run tries again.
github() {
  local output
  output=$(timeout 300 git "$@" 2>&1) && return
  [ -e "$own/offline" ] || touch "$own/offline"
  if [ ! -s "$own/offline" ] && [ -n "$(find "$own/offline" -mmin +60)" ]; then
    echo "lightshow: for an hour the test page can't be updated, because GitHub can't be reached or refuses. It keeps trying."
    tail -5 <<<"$output"
    echo told >"$own/offline"
  fi
  exit 0
}

github fetch -q "$url" +dev:refs/remotes/origin/dev +gh-pages:refs/remotes/origin/gh-pages
commit=$(git rev-parse origin/dev)
short=${commit:0:7}
online=$(git rev-parse origin/gh-pages)

if [ "$online" != "$(cat "$own/checked" 2>/dev/null)" ]; then
  if [ "$(curl -fsSL --retry 2 --max-time 60 "$page" 2>/dev/null | git hash-object --stdin)" = \
    "$(git rev-parse origin/gh-pages:index.html)" ]; then
    echo "$online" >"$own/checked"
  elif [ $(($(date +%s) - $(git log -1 --format=%ct origin/gh-pages))) -gt 900 ]; then
    echo "lightshow: $page still isn't the new build after 15 minutes."
    echo "gh-pages has: $(git log -1 --format=%s origin/gh-pages)"
    echo "See https://github.com/amtivey/lightshow/deployments"
    echo "$online" >"$own/checked"
  fi
fi

message="Deploy test version $commit"
if [ "$(git log -1 --format=%s origin/gh-pages)" = "$message" ] ||
  [ "$commit" = "$(cat "$own/failed" 2>/dev/null)" ]; then
  rm -f "$own/offline" "$own"/pending-*
  exit 0
fi

build() {
  rm -f .git/index.lock && # from a run that was killed
    git checkout -qf --detach "$commit" &&
    git clean -ffdxq &&
    timeout -k 10 300 node --test tests/sequence.test.mjs &&
    timeout -k 10 60 node web.mjs --pack "--test=$short" &&
    { grep -q "Test version $short" Luma.html && grep -q 'content="noindex"' Luma.html ||
      { echo "Luma.html isn't marked as the test version."; false; }; } &&
    { grep -q "name=\"app-build\" content=\"$short\"" Luma.html && grep -q "\"build\":\"$short\"" version.json ||
      { echo "Luma.html and version.json don't both have build $short."; false; }; }
}

build_failed() {
  local code=$1
  [ "$code" -ne 143 ] || exit 0 # it was stopped, as by a restart. The next run starts over
  echo "lightshow: $short didn't pass the tests or the build, so the test page stays as it is."
  git log -1 --format=%s "$commit"
  echo "https://github.com/amtivey/lightshow/commit/$commit"
  echo
  reason=$(awk '/^✖ failing tests:/ { on = 1; next } on && NF && n++ < 6' "$own/log")
  [ -n "$reason" ] || reason=$(grep -a -m 3 'Error: ' "$own/log" || tail -5 "$own/log")
  cut -c 1-300 <<<"$reason"
  [ "$code" -ne 124 ] || echo "It took too long."
  echo
  echo "The next commit is tried again. All output is in $own/log."
  echo "$commit" >"$own/failed"
  rm -f "$own/offline"
  exit 0
}

pending=$own/pending-$commit
if [ ! -f "$pending.html" ] || [ ! -f "$pending.json" ]; then
  rm -f "$own"/pending-*
  build </dev/null >"$own/log" 2>&1 || build_failed "$?"
  mv Luma.html "$pending.html"
  mv version.json "$pending.json"
fi

# A commit on top of gh-pages with only these two files. If someone else pushed in between, this push fails and theirs stays.
html=$(git hash-object -w "$pending.html")
json=$(git hash-object -w "$pending.json")
tree=$(printf '100644 blob %s\t%s\n' "$html" index.html "$json" version.json | git mktree)
new=$(git commit-tree "$tree" -p origin/gh-pages -m "$message")
github push -q "$url" "$new:refs/heads/gh-pages"
rm -f "$own/offline" "$own"/pending-*
