# Hosting Luma

Only Mat promotes `dev` to `main`, with a merge commit. Merging the installer doesn't switch it on. After that merge, do the following once on the web server, **outside Hermes**.

## Install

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

This creates a non-login `lightshow-build` account and one job in `/etc/cron.d/lightshow`. Every minute the job asks GitHub for `main`. For a new SHA it fetches just that revision into a fresh directory, runs `node --test tests/sequence.test.mjs` and then `node web.mjs --pack`, all unprivileged. Root checks `Luma.html` (plain, no links, nonempty, at most 16 MiB) and renames a staged copy over `lightshow/index.html`. The first update saves the existing page as `manual`.

**Changes to the deploy code need a reinstall.** Cron runs only the root-owned copy in `/var/lib/lightshow`, never a script from the build or Hermes. Review changes on `main`, then run:

```sh
cd ~/lightshow
git pull --ff-only origin main
sudo scripts/install.sh /path/to/webroot
```

## Check the live commit

Allow up to five minutes. Check the installed SHA, log and public response:

```sh
sudo cat /var/lib/lightshow/live
sudo tail -40 /var/lib/lightshow/log
curl -fsSI https://virtualarenas.com/lightshow/
```

A failed fetch, test or build leaves the page alone. The job remembers the attempted SHA even on failure. It waits for another merge; to retry after fixing a transient problem, clear just that marker (this also cancels a rollback hold):

```sh
sudo rm -f /var/lib/lightshow/attempt
```

## Go back one version

From `~/lightshow`, restore the saved page. The job won't put the same SHA back; the next merge resumes updates.

```sh
sudo scripts/install.sh --back
```

## Stop updates

This removes the cron job, the installed script and the backup, so going back is no longer possible. The live page, log and build account stay. Installing again, for the same or another web root, puts the current `main` online, also after a rollback. To change the web root, remove first, then install.

```sh
sudo scripts/install.sh --remove
```

## Test locally

Run `bash tests/hosting.sh` as an ordinary user from the repo. It installs under a temporary directory and polls a local Git repo, not GitHub or the web server.
