#!/bin/sh
# The screen at the size of the owner's phone while they drive it from there, then back to the computer size.
#   screen-size.sh WIDTH HEIGHT   → the screen takes that size (phone held upright: 390x844…); the windows fill it
#   screen-size.sh reset          → back to the size the computer started with (SCREEN_RES); the windows as they were
# Needs a screen server that can change its size: TigerVNC's Xvnc (start-desktop.sh). Its RandR output is VNC-0 and new
# sizes are added as modes (xrandr --newmode / --addmode / --output --mode, `man xrandr`). x11vnc follows the change
# (-xrandr newfbsize, screen-relay.sh) and tells the viewer the new size, which noVNC redraws.
# A watchdog puts the computer size back by itself once no control stream is connected any more (the server or the
# phone went away without saying so), so the bot never keeps working on a phone-sized screen.
export DISPLAY="${DISPLAY:-:1}"
OUT=VNC-0
STATE=/tmp/sklubot-fit
BASE="$(echo "${SCREEN_RES:-1280x800x24}" | cut -dx -f1-2)"

xrandr 2>/dev/null | grep -q "^$OUT connected" || { echo "this screen cannot change its size" >&2; exit 3; }

set_mode() { # WxH
  W=${1%x*}; H=${1#*x}
  xrandr 2>/dev/null | grep -q "^ *$1 " || { xrandr --newmode "$1" 60 "$W" "$W" "$W" "$W" "$H" "$H" "$H" "$H" 2>/dev/null; xrandr --addmode "$OUT" "$1" 2>/dev/null; }
  xrandr --output "$OUT" --mode "$1"
}
normal_windows() { wmctrl -l 2>/dev/null | awk '{print $1}'; }
maximized() { xprop -id "$1" _NET_WM_STATE 2>/dev/null | grep -q _NET_WM_STATE_MAXIMIZED_HORZ; }
wallpaper() { # paint the bot's wallpaper again at the new size (dress.py keeps it in /root/.sklubot)
  img="$(ls -t /root/.sklubot/wallpaper-*.png 2>/dev/null | head -n1)"
  [ -n "$img" ] && feh --no-fehbg --bg-fill "$img" >/dev/null 2>&1
}
# An established connection on the control port (5900, screen-relay.sh) in /proc/net/tcp (port in hex, 01 = established).
PORT_HEX="$(printf '%04X' "${CONTROL_PORT:-5900}")"
driven() { awk -v p=":$PORT_HEX\$" 'NR>1 && $4=="01" && $2 ~ p {f=1} END {exit !f}' /proc/net/tcp 2>/dev/null; }

case "$1" in
  --watch)
    # One watchdog per phone session: windows opened meanwhile fill the screen too; no control stream for ~15 s → reset.
    idle=0
    while [ -f "$STATE/size" ]; do
      sleep 2
      if driven; then idle=0; else idle=$((idle + 1)); fi
      [ "$idle" -ge 7 ] && { "$0" reset; break; }
      for id in $(normal_windows); do maximized "$id" || wmctrl -i -r "$id" -b add,maximized_vert,maximized_horz 2>/dev/null; done
    done
    exit 0 ;;
  reset)
    [ -f "$STATE/size" ] || exit 0
    set_mode "$BASE" || exit 1
    # The windows that were not maximized before the phone size get their own size back.
    if [ -f "$STATE/windows" ]; then
      while read -r id; do wmctrl -i -r "$id" -b remove,maximized_vert,maximized_horz 2>/dev/null; done < "$STATE/windows"
    fi
    rm -rf "$STATE"
    wallpaper
    exit 0 ;;
  ''|*[!0-9]*) echo "usage: screen-size.sh WIDTH HEIGHT | reset" >&2; exit 2 ;;
esac
W="$1"; H="$2"
case "$H" in ''|*[!0-9]*) echo "usage: screen-size.sh WIDTH HEIGHT | reset" >&2; exit 2 ;; esac
[ "$W" -ge 320 ] && [ "$W" -le 1280 ] && [ "$H" -ge 320 ] && [ "$H" -le 1600 ] || { echo "size out of range" >&2; exit 2; }
W=$((W / 2 * 2)); H=$((H / 2 * 2))

first=""
[ -f "$STATE/size" ] || first=1
mkdir -p "$STATE"
if [ -n "$first" ]; then
  : > "$STATE/windows"
  for id in $(normal_windows); do maximized "$id" || echo "$id" >> "$STATE/windows"; done
fi
set_mode "${W}x${H}" || exit 1
echo "${W}x${H}" > "$STATE/size"
for id in $(normal_windows); do wmctrl -i -r "$id" -b add,maximized_vert,maximized_horz 2>/dev/null; done
wallpaper

# One watchdog per phone session (the --watch case above), detached with setsid: it outlives this command, which
# `docker exec` runs and then ends.
[ -n "$first" ] && setsid "$0" --watch >/dev/null 2>&1 < /dev/null &
exit 0
