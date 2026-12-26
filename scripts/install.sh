#!/bin/sh
set -eu
if [ "$(id -u)" = 0 ]; then
    export PATH=/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin
    unset LIGHTSHOW_TEST_ROOT
elif [ -z "${LIGHTSHOW_TEST_ROOT:-}" ]; then
    echo 'Run with sudo.' >&2
    exit 1
fi
command -v python3 >/dev/null || { echo 'Need Python 3.10 or newer.' >&2; exit 1; }
case ${1:-} in
    --back|--remove)
        script=${LIGHTSHOW_TEST_ROOT:-}/var/lib/lightshow/deploy.py
        [ -f "$script" ] || { echo 'Nothing is installed.' >&2; exit 1; } ;;
    *) script=$(dirname "$0")/deploy.py ;;
esac
exec python3 -I "$script" install "$@"
