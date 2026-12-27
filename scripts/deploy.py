"""Host-side installer and cron entry point. Never import from the checkout."""
import fcntl
import os
from pathlib import Path
import pwd
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time

if sys.version_info < (3, 10):
    sys.exit('Need Python 3.10 or newer')
test = os.geteuid() != 0
if test and not os.getenv('LIGHTSHOW_TEST_ROOT'):
    sys.exit('Run with sudo')
root = Path(os.environ['LIGHTSHOW_TEST_ROOT'] if test else '/')
lib = root / 'var/lib/lightshow'
cron = root / 'etc/cron.d/lightshow'
repo = str(root / 'repo') if test else 'https://github.com/amtivey/lightshow.git'
user = 'lightshow-build'
limit = 16 * 1024 * 1024


def replace(path, data, mode=0o600):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as out:
        try:
            out.write(data)
            out.flush()
            os.fchmod(out.fileno(), mode)
            os.replace(out.name, path)
        except OSError:
            Path(out.name).unlink(missing_ok=True)
            raise


def run(*args, cwd='/', log=None, account=user):
    # Drop all groups before exec, including for Git. No inherited credentials.
    identity = {}
    if not test:
        entry = pwd.getpwnam(account)
        if not entry.pw_uid or not entry.pw_gid:
            raise ValueError('Refusing privileged build account')
        identity = dict(user=entry.pw_uid, group=entry.pw_gid, extra_groups=[])
    env = dict(PATH=os.environ['PATH'], HOME=str(cwd), GIT_CONFIG_NOSYSTEM='1',
               GIT_TERMINAL_PROMPT='0')
    return subprocess.run(args, **identity, cwd=cwd, env=env, check=True, timeout=60,
                          stdin=subprocess.DEVNULL, stdout=log or subprocess.PIPE,
                          stderr=log or subprocess.PIPE, text=True).stdout


def head():
    try:
        ref = run('git', 'ls-remote', '--exit-code', repo, 'refs/heads/main', account='nobody')
    except (OSError, subprocess.SubprocessError) as error:
        # One line, because the job can fail like this every minute.
        reason = str(getattr(error, 'stderr', None) or error).strip().splitlines()[0]
        raise ValueError(f"Can't read main from GitHub: {reason}")
    if not re.fullmatch(r'[0-9a-f]{40}\trefs/heads/main\n', ref):
        raise ValueError('Invalid main ref')
    return ref[:40]


def page(path, owner=None):
    # The checkout directory has a root-owned parent. Check the open descriptor,
    # not a pathname that the builder could swap before we read it.
    with open(path, 'rb', opener=lambda p, f: os.open(p, f | os.O_NOFOLLOW | os.O_NONBLOCK)) as src:
        info = os.fstat(src.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or (
                owner is not None and info.st_uid != owner):
            raise ValueError(f'Not a plain file: {path}')
        data = src.read(limit + 1)
        if not 0 < len(data) <= limit:
            raise ValueError(f'Empty or over 16 MiB: {path}')
        return data


def optional(path, owner=None):
    try:
        return page(path, owner)
    except FileNotFoundError:
        return None


def put(path, data, version_path, version, mode=0o600):
    # In between there is no version.json, rather than the one of another page.
    version_path.unlink(missing_ok=True)
    replace(path, data, mode)
    if version:
        replace(version_path, version, mode)


def install(folder):
    web = Path(folder) / 'lightshow'
    if not web.is_absolute() or web.resolve() != web or not web.parent.is_dir():
        sys.exit('Give an existing absolute web root without links')
    for directory in (web.parent, web, lib.parent, lib, cron.parent):
        if directory in (web, lib) and not directory.exists():
            continue
        if (directory.resolve() != directory or not directory.is_dir()
                or directory.stat().st_mode & 0o002 or not os.access(directory, os.W_OK | os.X_OK)):
            sys.exit(f'Need a writable plain directory: {directory}')
    if lib.exists() and (lib.stat().st_uid != os.geteuid() or lib.stat().st_mode & 0o022):
        sys.exit(f'Unsafe ownership or permissions: {lib}')
    state = ('site', 'deploy.py', 'log', 'attempt', 'live', 'previous', 'previous-sha',
             'previous-version')
    for path in [cron, web / 'index.html', web / 'version.json'] + [lib / name for name in state]:
        if path.is_symlink() or (path.exists() and not path.is_file()):
            sys.exit(f'Not a plain file: {path}')
        if path.parent == lib and path.exists():
            info = path.stat()
            if info.st_uid != os.geteuid() or info.st_mode & 0o022 or info.st_nlink != 1:
                sys.exit(f'Unsafe state file: {path}')
    optional(web / 'index.html')
    optional(web / 'version.json')
    if (lib / 'site').exists() and (lib / 'site').read_text() != str(web):
        sys.exit('Already installed for another web root')
    try:
        major = run('node', '-p', 'process.versions.node.split(".")[0]', account='nobody')
        if int(major) < 22:
            raise ValueError
    except (OSError, subprocess.SubprocessError, ValueError):
        sys.exit('Need Node.js 22 or newer on the cron PATH')
    if not test and not (shutil.which('cron') or shutil.which('crond')):
        sys.exit('Need cron')
    if not shutil.which('git'):
        sys.exit('Need Git on the cron PATH')
    try:
        head()  # Check Git, network and main before creating anything.
    except ValueError as error:
        sys.exit(str(error))
    script = Path(__file__).read_bytes()
    if not test:
        try:
            entry = pwd.getpwnam(user)
        except KeyError:
            subprocess.run(['useradd', '--system', '--user-group', '--no-create-home', '--home-dir',
                            '/nonexistent', '--shell', '/usr/sbin/nologin', user], check=True)
        else:
            if not entry.pw_uid or not entry.pw_gid or entry.pw_shell != '/usr/sbin/nologin':
                sys.exit('Need a dedicated unprivileged lightshow-build account')
            for directory in (web.parent, web):
                if directory.exists():
                    info = directory.stat()
                    if info.st_uid == entry.pw_uid or (info.st_gid == entry.pw_gid and info.st_mode & 0o020):
                        sys.exit(f'Build account must not control {directory}')
    lib.mkdir(mode=0o711, exist_ok=True)
    lib.chmod(0o711)
    web.mkdir(mode=0o755, exist_ok=True)
    replace(lib / 'site', os.fsencode(web))
    replace(lib / 'deploy.py', script)
    job = f'PATH={os.environ["PATH"]}\n* * * * * root umask 077; python3 -I {lib}/deploy.py >>{lib}/log 2>&1\n'
    replace(cron, job.encode(), 0o644)


def build(sha):
    with tempfile.TemporaryDirectory(dir=lib) as work:
        uid = os.geteuid() if test else pwd.getpwnam(user).pw_uid
        os.chown(work, uid, -1)
        for command in [('git', 'init', '-q'), ('git', 'fetch', '--depth=1', repo, sha),
                        ('git', 'checkout', '-q', '--detach', sha),
                        ('node', '--test', 'tests/sequence.test.mjs'), ('node', 'web.mjs', '--pack')]:
            run(*command, cwd=work, log=sys.stderr)
        return page(Path(work) / 'Luma.html', uid), optional(Path(work) / 'version.json', uid)


def deploy(action):
    if action == '--remove':
        cron.unlink(missing_ok=True)
        # Keep the log. deploy.py goes last, so an interrupted removal can be repeated.
        for name in ('attempt', 'live', 'previous', 'previous-sha', 'previous-version', 'site', 'deploy.py'):
            (lib / name).unlink(missing_ok=True)
        return
    target = Path((lib / 'site').read_text()) / 'index.html'
    if target.parent.resolve() != target.parent:
        raise ValueError('Site directory changed')
    target_version = target.parent / 'version.json'
    live = lib / 'live'
    previous = lib / 'previous'
    previous_version = lib / 'previous-version'
    if action == '--back':
        if not previous.exists():
            sys.exit('No previous page')
        sha = (lib / 'previous-sha').read_text().strip()
        data, version = page(previous), optional(previous_version)
    else:
        try:
            sha = head()
        except ValueError as error:
            sys.exit(f'{time.ctime()} {error}')
        attempt = lib / 'attempt'
        if attempt.exists() and attempt.read_text() == sha:
            return
        replace(attempt, sha.encode())
        print(time.ctime(), 'Building', sha, flush=True)
        data, version = build(sha)
        if target.exists():
            put(previous, page(target), previous_version, optional(target_version))
            replace(lib / 'previous-sha', live.read_bytes() if live.exists() else b'manual\n')
    put(target, data, target_version, version, 0o644)
    replace(live, (sha + '\n').encode())
    print(time.ctime(), 'Live:', sha)


os.umask(0o022)
if len(sys.argv) == 3 and sys.argv[1] == 'install' and sys.argv[2] not in ('--back', '--remove'):
    install(sys.argv[2])
else:
    if sys.argv[1:] not in ([], ['install', '--back'], ['install', '--remove']):
        sys.exit('Usage: install.sh <web root> | --back | --remove')
    lock = os.open(lib, os.O_DIRECTORY)
    fcntl.flock(lock, fcntl.LOCK_EX)
    if len(sys.argv) == 1:
        if not cron.exists():
            sys.exit(0)
        with (lib / 'log').open('a') as log:
            os.dup2(log.fileno(), 1)
            os.dup2(log.fileno(), 2)
    deploy(sys.argv[-1])
