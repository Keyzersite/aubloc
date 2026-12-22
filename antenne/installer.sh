#!/bin/sh
# À lancer sur le Raspberry Pi : sudo sh installer.sh https://aubloc.xxx.workers.dev CLE
set -e
[ "$(id -u)" = 0 ] && [ -n "$2" ] || { echo "Usage : sudo sh installer.sh ADRESSE CLE"; exit 1; }
SRC=""
for f in /run/readsb/aircraft.json /run/dump1090-fa/aircraft.json /run/adsb-feeder-ultrafeeder/readsb/aircraft.json; do [ -f "$f" ] && SRC="$f" && break; done
[ -n "$SRC" ] || { SRC="http://localhost/tar1090/data/aircraft.json"; echo "Fichier local introuvable, essai avec $SRC"; }
install -Dm755 "$(dirname "$0")/aubloc_antenne.py" /usr/local/bin/aubloc_antenne.py
umask 077
printf 'AUBLOC_URL=%s\nAUBLOC_CLE=%s\nAUBLOC_SOURCE=%s\n' "$1" "$2" "$SRC" > /etc/aubloc-antenne
cat > /etc/systemd/system/aubloc-antenne.service <<S
[Unit]
Description=AuBloc antenne
After=network-online.target
Wants=network-online.target
[Service]
EnvironmentFile=/etc/aubloc-antenne
ExecStart=/usr/bin/python3 /usr/local/bin/aubloc_antenne.py
Restart=always
RestartSec=10
[Install]
WantedBy=multi-user.target
S
systemctl daemon-reload; systemctl enable --now aubloc-antenne
AUBLOC_URL="$1" AUBLOC_CLE="$2" AUBLOC_SOURCE="$SRC" python3 /usr/local/bin/aubloc_antenne.py --essai
