#!/bin/sh
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js n'est pas installé : https://nodejs.org"; exit 1; }
exec node server.js "$@"
