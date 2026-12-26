# Hosting

| Version | Branch | Where |
| --- | --- | --- |
| Live | `main` | <https://virtualarenas.com/lightshow/> |
| Test | `dev` | <https://amtivey.github.io/lightshow/> |

## The test version

A Hermes job without an agent looks for a new commit on `dev` every 2 minutes. It runs `node --test tests/sequence.test.mjs`, builds the page and pushes it to the `gh-pages` branch, which GitHub Pages publishes. If the tests or the build fail, the page stays as it is.

The tab title and **About** say that it is the test version, and which commit. If you still see the old one, reload after a few minutes: browsers may keep the page for 10 minutes.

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

Only Mat does this, after trying the test version:

1. Open a [pull request from `dev` to `main`](https://github.com/amtivey/lightshow/compare/main...dev).
2. Tick the box to bypass the rules. GitHub otherwise asks for a review by someone else.
3. Choose **Create a merge commit**, and merge. The rules for `main` don't allow squash or rebase.
