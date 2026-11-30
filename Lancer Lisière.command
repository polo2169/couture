#!/bin/zsh
# Point d’entrée macOS, compatible Finder et Terminal.
set -e
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
port="${LISIERE_PORT:-8765}"
if [[ "$port" != <1-65535> ]]; then
  print -u2 "Le port doit être un entier compris entre 1 et 65535."
  exit 1
fi

if ! command -v python3 >/dev/null || ! python3 -c 'import sys; raise SystemExit(sys.version_info < (3,10))'; then
  print -u2 "Installez Python 3.10 ou plus récent, puis relancez Lisière."
  exit 1
fi

mac_url="http://127.0.0.1:$port"
# Plusieurs doubles-clics réutilisent le même atelier. Détecter les autres services
# avant de proposer leur adresse comme celle de Lisière.
service_state() {
  python3 - "$port" "${1:-127.0.0.1}" <<'PY'
import json
import socket
import sys
import urllib.request

port = int(sys.argv[1])
address = sys.argv[2]
try:
    with socket.create_connection((address, port), timeout=0.4):
        pass
except OSError:
    print("libre")
    exit()
request = urllib.request.build_opener(urllib.request.ProxyHandler({}))
try:
    with request.open(f"http://{address}:{port}/openapi.json", timeout=2) as reply:
        same = json.load(reply).get("info", {}).get("title") == "Lisière"
except (OSError, ValueError):
    same = False
print("lisiere" if same else "occupe")
PY
}

host=0.0.0.0
if [[ "${LISIERE_LAN:-1}" == 0 ]]; then
  host=127.0.0.1
fi
show_addresses() {
  print "Sur ce Mac     $mac_url"
  if [[ "$host" == "0.0.0.0" || "$1" == "existing" ]]; then
    local lan_if lan_ip
    lan_if="$(/sbin/route -n get default 2>/dev/null | awk '/interface:/{print $2; exit}')"
    lan_ip=""
    if [[ -n "$lan_if" ]]; then
      lan_ip="$(/usr/sbin/ipconfig getifaddr "$lan_if" 2>/dev/null || true)"
    fi
    if [[ -z "$lan_ip" ]]; then
      lan_ip="$(/usr/sbin/scutil --get LocalHostName 2>/dev/null || true)"
      [[ -z "$lan_ip" ]] || lan_ip="$lan_ip.local"
    fi
    if [[ -n "$lan_ip" ]]; then
      if [[ "$1" != "existing" ]] || [[ "$(service_state "$lan_ip")" == "lisiere" ]]; then
        print "Sur le Wi-Fi   http://$lan_ip:$port"
      fi
    fi
  fi
}

state="$(service_state)"
if [[ "$state" == "lisiere" ]]; then
  print "L’atelier est déjà ouvert."
  show_addresses existing
  if [[ "${LISIERE_OPEN:-1}" != 0 ]]; then open "$mac_url"; fi
  exit 0
elif [[ "$state" == "occupe" ]]; then
  print -u2 "Le port $port est déjà utilisé. Choisissez un autre port avec LISIERE_PORT."
  exit 1
fi
# Un deuxième lancement peut aussi arriver pendant la première installation.
zmodload zsh/system
lock_file="${TMPDIR:-/tmp}/lisiere-$UID-$port.lock"
: >> "$lock_file"
if ! zsystem flock -e -t 0 -f launch_fd "$lock_file"; then
  print "L’atelier est en cours de démarrage dans la première fenêtre."
  exit 0
fi

if ! command -v node >/dev/null && [[ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]]; then
  source "${NVM_DIR:-$HOME/.nvm}/nvm.sh"
fi
# Finder does not inherit Terminal's nvm or keg-only Homebrew PATH.
node_engine=""
for candidate in "${ATELIER_NODE:-}" "$(command -v node)" \
    /opt/homebrew/opt/node@{24,22,20}/bin/node /usr/local/opt/node@{24,22,20}/bin/node \
    "${NVM_DIR:-$HOME/.nvm}"/versions/node/v*/bin/node(NOn); do
  if [[ -x "$candidate" ]] && "$candidate" -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>=22 || (a===20 && b>=19) ? 0 : 1)'; then
    node_engine="$candidate"
    break
  fi
done
if [[ -z "$node_engine" ]]; then
  print -u2 "Installez Node.js 22 ou plus récent avec npm, puis relancez Lisière."
  exit 1
fi
export ATELIER_NODE="$node_engine"
export PATH="${node_engine:h}:$PATH"
if ! command -v npm >/dev/null; then
  print -u2 "Installez npm avec Node.js, puis relancez Lisière."
  exit 1
fi

if [[ ! -x .venv/bin/python ]]; then
  python3 -m venv .venv
fi
if [[ ! -f .venv/.lisiere-requirements || requirements.txt -nt .venv/.lisiere-requirements ]] ||
   ! .venv/bin/python -c 'import fastapi, uvicorn, reportlab, PIL' 2>/dev/null; then
  print "Préparation de Python…"
  .venv/bin/python -m pip --disable-pip-version-check install -r requirements.txt
  touch .venv/.lisiere-requirements
fi
if [[ ! -x node_modules/.bin/vite || ! -f node_modules/.package-lock.json ||
      package-lock.json -nt node_modules/.package-lock.json || package.json -nt node_modules/.package-lock.json ]]; then
  print "Installation des outils de l’atelier…"
  npm ci --no-audit --no-fund
fi
if [[ ! -f dist/index.html || index.html -nt dist/index.html || vite.config.js -nt dist/index.html ||
      atelier/fabric_zones.json -nt dist/index.html || atelier/cloth_profiles.json -nt dist/index.html ||
      package-lock.json -nt dist/index.html || package.json -nt dist/index.html ]] ||
   [[ -n "$(find web public -type f -newer dist/index.html -print -quit)" ]]; then
  print "Construction de l’interface…"
  npm run build
fi

print
print "Lisière — Atelier de couture"
show_addresses
print "Gardez le Mac éveillé et cette fenêtre ouverte. Ctrl+C arrête l’atelier."
if [[ "${LISIERE_OPEN:-1}" != 0 ]]; then
  (
    for attempt in {1..35}; do
      if [[ "$(service_state)" == "lisiere" ]]; then
        open "$mac_url"
        exit
      fi
      sleep 0.25
    done
  ) &
fi
exec .venv/bin/python -m uvicorn atelier.server:app --host "$host" --port "$port" --no-access-log
