# Hosting

| Version | Branch | Where |
| --- | --- | --- |
| Live | `main` | <https://virtualarenas.com/lightshow/> |
| Test | `dev` | <https://amtivey.github.io/lightshow/> |

## The test version

A Hermes job without an agent looks for a new commit on `dev` every 2 minutes. It runs `node --test tests/sequence.test.mjs`, builds the page and `version.json` and pushes both to the `gh-pages` branch, which GitHub Pages publishes. If the tests or the build fail, the page stays as it is.

The tab title and **About** say that it is the test version, and which commit. If you still see the old one, reload after a few minutes: browsers may keep the page for 10 minutes. GitHub Pages sends that limit with every file, also `version.json`, and it can't be changed.

The job works in `/opt/data/lightshow-dev-page` and never in `/opt/data/home/lightshow`.

### Turn it on

Once, in the Hermes container. Hermes can do this if you ask:

```sh
cd /opt/data/home/lightshow && git fetch origin
git show origin/dev:scripts/dev-page.sh > /opt/data/scripts/lightshow_dev_page.sh
hermes cron create '*/2 * * * *' --name 'lightshow test page' --script lightshow_dev_page.sh --no-agent --deliver telegram
```

After a change to `scripts/dev-page.sh`, run the first two commands again. The job doesn't update itself.

### Pause it

`hermes cron pause <id>`, with the id from `hermes cron list`. The page stays as it is. `hermes cron resume <id>` goes on with the latest `dev`.

### See what is online

Look at the tab title or **About**, or ask the page itself:

```sh
curl -s https://amtivey.github.io/lightshow/ | grep -o '<title>.*</title>'
```

The [history of `gh-pages`](https://github.com/amtivey/lightshow/commits/gh-pages) has every version that was put online.

### Messages

The job is silent when all is well. It sends one message if:

- **A commit fails the tests or the build.** The next commit is tried again. To try the same one again: `rm /opt/data/lightshow-dev-page/failed`. All output is in `log` in the same folder.
- **GitHub can't be reached, or refuses the push, for an hour.** It keeps trying.
- **The page still isn't the new build after 15 minutes.** See the [deployments](https://github.com/amtivey/lightshow/deployments) on GitHub.

### Test the job

`bash tests/dev-page.sh` uses a scratch folder and local git repos. It pushes nothing to GitHub.

## Release

Only Mat decides on a release, after trying the test version. He runs the script himself, or Hermes runs it after he asks for that release in a chat and agrees to the plan. Kanban workers and scheduled jobs never release; the script refuses to run in them. That guards against mistakes. It is not a security barrier, because agents use Mat's GitHub account.

It needs Node 22 or newer, Git and `gh`, logged in as Mat. It works on what is on GitHub, in a scratch checkout, so your own checkout and uncommitted work stay as they are. Run it from an up-to-date checkout, so that you have the newest script.

```sh
node scripts/release.mjs          # 1.0.0 to 1.0.1
node scripts/release.mjs minor    # to 1.1.0
node scripts/release.mjs major    # to 2.0.0
```

It stops if there is nothing new on `dev` or the web tests fail. Otherwise it shows the new version, the commit of `dev` and the changelist: the titles of the pull requests merged into `dev` since the last merge into `main`. Answer `y` to release, `e` to edit the list, or anything else to stop. Up to here nothing is pushed.

After `y` it commits the version and `CHANGELOG.md` to `dev`, merges a pull request from `dev` to `main` with a merge commit, and creates the GitHub release `v<version>`. The merge uses `--admin`, because the rules for `main` ask for a review by someone else. The live page follows in about five minutes.

### In a chat with Hermes

A chat can't answer in a terminal, so it takes two commands. The first shows the plan and the command for the second:

```sh
node scripts/release.mjs --plan                        # or: minor --plan
node scripts/release.mjs --release <dev> --main <main> --confirm <fingerprint>  # only after Mat's OK
```

Use the full commits and fingerprint printed by the preview. The script stops if either branch moves or the version, action, publication target or changelist changes. A command to finish publishing one version cannot start the next.

If Mat edits the list, save it to a file, one `- ` line per change. Preview again with `--plan --notes <file>` and show Mat the revised plan. After his OK, use the new command and append `--notes <file>` with that same file. Once merged, the list is fixed.

### If it breaks off

Run it again (in a chat: the plan, then the release). It finishes the same release: the version is not raised twice, and there is no second pull request or release. If more was merged into `dev` before `main` got the release, it is added to the list of the same version.

The version is in `web/index.html`, `src/luma.rc` and the top of `CHANGELOG.md`. The script changes all three and stops if they differ.

## The live version

`main` gets a new version only by a [release](#release). Merging the installer into `main` doesn't switch it on. After that merge, do the following once on the web server, **outside Hermes**.

### Install

Use a Linux host with running cron (`/etc/cron.d`), Git, Python 3.10+, `useradd` and Node.js 22+ on the system PATH. No npm packages or GitHub credentials. Use a trusted web root that neither Hermes nor the build account can write to. An existing `lightshow/index.html` is fine.

```sh
git clone -b main https://github.com/amtivey/lightshow.git ~/lightshow
cd ~/lightshow
sudo grep -r 'root ' /etc/nginx/sites-enabled/
```

Replace `/path/to/webroot` with the absolute directory for virtualarenas.com, **not** the `lightshow` subdirectory. Use the real path, not a symlink.

```sh
sudo scripts/install.sh /path/to/webroot
```

This creates a non-login `lightshow-build` account and one job in `/etc/cron.d/lightshow`. Every minute the job asks GitHub for `main`. For a new SHA it fetches just that revision into a fresh directory, runs `node --test tests/sequence.test.mjs` and then `node web.mjs --pack`, all unprivileged. Root checks `Luma.html` and `version.json` (plain, no links, nonempty, at most 16 MiB), renames a staged copy of the page over `lightshow/index.html`, and then puts `version.json` next to it. In between there is no `version.json`, so it never belongs to another page. The first update saves the existing page as `manual`.

**Changes to the deploy code need a reinstall.** Cron runs only the root-owned copy in `/var/lib/lightshow`, never a script from the build or Hermes. Review changes on `main`, then run:

```sh
cd ~/lightshow
git pull --ff-only origin main
sudo scripts/install.sh /path/to/webroot
```

A reinstall doesn't build the same commit again. What changed takes effect with the next merge into `main`.

### Cache headers

Once, in the nginx `server` block for virtualarenas.com:

```nginx
location = /lightshow/index.html { add_header Cache-Control no-cache; }
location = /lightshow/version.json { add_header Cache-Control no-store; }
```

This works if `root` is set in the `server` block. If it is inside a `location`, repeat it in both rules. Then:

```sh
sudo nginx -t && sudo systemctl reload nginx
curl -fsSI https://virtualarenas.com/lightshow/ | grep -i cache-control
curl -fsSI https://virtualarenas.com/lightshow/version.json | grep -i cache-control
```

Without these rules, browsers decide for themselves how long to keep the page.

### Check the live commit

Allow up to five minutes. Check the installed SHA, log and public response:

```sh
sudo cat /var/lib/lightshow/live
sudo tail -40 /var/lib/lightshow/log
curl -fsSI https://virtualarenas.com/lightshow/
curl -fsS https://virtualarenas.com/lightshow/version.json
```

**About** on the page shows the same version and build as `version.json`.

A failed fetch, test or build leaves the page alone. The job remembers the attempted SHA even on failure. It waits for another merge; to retry after fixing a transient problem, clear just that marker (this also cancels a rollback hold):

```sh
sudo rm -f /var/lib/lightshow/attempt
```

### Go back one version

From `~/lightshow`, restore the saved page and its `version.json`, if it had one. The job won't put the same SHA back; the next merge resumes updates.

```sh
sudo scripts/install.sh --back
```

### Stop updates

This removes the cron job, the installed script and the backup, so going back is no longer possible. The live page, its `version.json`, log and build account stay. Installing again, for the same or another web root, puts the current `main` online, also after a rollback. To change the web root, remove first, then install.

```sh
sudo scripts/install.sh --remove
```

### Test locally

Run `bash tests/hosting.sh` as an ordinary user from the repo. It installs under a temporary directory and polls a local Git repo, not GitHub or the web server.
