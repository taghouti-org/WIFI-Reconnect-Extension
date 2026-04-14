# 📶 WiFi Auto Reconnect — GNOME Shell Extension

Automatically monitors your WiFi connection and reconnects to a chosen network
whenever you get disconnected. Works on both **Xorg** and **Wayland**.

---

## Features

| Feature | Details |
|---|---|
| **Enable / Disable toggle** | Turn auto-reconnect on/off without uninstalling the extension |
| **SSID dropdown** | Lists all saved WiFi networks from NetworkManager |
| **Check WiFi availability** | Optionally scans for the target network before reconnecting — if it's not in range, no attempt is made |
| **Auto restart WiFi radio** | After N consecutive failures (configurable), cycles the WiFi radio off/on to clear stuck NM state |
| **Interval options** | 10s / 30s / 60s / 2 min / 5 min |
| **Status display** | Live status with timestamp in the panel menu |
| **Panel icon** | Quick-access WiFi icon in the top bar (changes to reflect state) |
| **Notifications** | Optional desktop notifications on connect attempts |
| **Refresh button** | Re-scan saved networks without restarting |
| **Connect Now** | Manually trigger a reconnect check instantly |

---

## Requirements

- GNOME Shell **45, 46, 47, or 48**
- `nmcli` (NetworkManager command-line tool) — usually pre-installed
- The WiFi network must already be **saved** in NetworkManager

---

## Installation

```bash
cd wifi-reconnect@extension
chmod +x install.sh
./install.sh
```

Then:

**On Xorg:** Press `Alt+F2`, type `r`, press `Enter` to restart GNOME Shell.  
**On Wayland:** Log out and log back in.

Enable the extension:
```bash
gnome-extensions enable wifi-reconnect@extension
```

Or use the **GNOME Extensions** app or **GNOME Tweaks**.

---

## Manual Installation (without script)

```bash
UUID="wifi-reconnect@extension"
DEST="$HOME/.local/share/gnome-shell/extensions/$UUID"

mkdir -p "$DEST/schemas"
cp metadata.json extension.js "$DEST/"
cp schemas/*.xml "$DEST/schemas/"
glib-compile-schemas "$DEST/schemas/"
```

---

## Usage

1. Click the **WiFi icon** (📶) in the top bar.
2. Toggle **Enable Auto Reconnect** on/off to control monitoring.
3. Under **Target Network (SSID)**, select the network you want to auto-connect to.
4. Under **Check Interval**, choose how often to check the connection.
5. Toggle **Only If WiFi In Range** to skip reconnect attempts when the target network isn't visible.
6. Toggle **Auto Restart WiFi Radio** to enable/disable automatic radio restart on persistent failures.
7. Under **Restart Threshold**, choose how many consecutive failures trigger a radio restart (1 / 2 / 3 / 5 / 10).
8. Toggle **Show Notifications** on/off as preferred.
9. The extension will automatically reconnect whenever you drop off that network.

### Icon States

| Icon | Meaning |
|---|---|
| 🔄 Sync icon | Monitoring active, connected |
| ⏸ Pause icon | Auto reconnect is disabled |
| 📡 No-signal icon | Target network not in range |
| 🔃 Reboot icon | WiFi radio is restarting |
| ❌ Error icon | Connection attempt failed |

---

## How It Works

Every configured interval, the extension:

1. **Checks if enabled** — if disabled, does nothing.
2. **Checks current connection** — if already connected to the target, resets the failure counter.
3. **Checks availability** (if "Only If WiFi In Range" is on) — runs:
   ```
   nmcli -t -f SSID device wifi list --rescan auto
   ```
   If the target SSID is not visible, it skips the reconnect attempt.
4. **Reconnects** — runs:
   ```
   nmcli connection up <target-ssid>
   ```
5. **Tracks failures** — if the connection attempt fails, increments a counter.
6. **Restarts WiFi radio** (if "Auto Restart WiFi Radio" is on and the failure count reaches the threshold) — runs:
   ```
   nmcli radio wifi off
   # waits 2 seconds
   nmcli radio wifi on
   # waits 5 seconds, then retries connection
   ```
   The failure counter resets after a restart.

This uses your already-saved credentials — no passwords are stored by the extension.

---

## Settings (GSettings)

Settings are persisted via GSettings at:
`/org/gnome/shell/extensions/wifi-reconnect/`

| Key | Type | Default | Description |
|---|---|---|---|
| `target-ssid` | string | `''` | Target WiFi network name |
| `check-interval` | int | `30` | Check interval in seconds |
| `show-notifications` | bool | `true` | Show desktop notifications |
| `enabled` | bool | `true` | Enable/disable auto reconnect |
| `check-availability` | bool | `true` | Check if WiFi is in range before reconnecting |
| `auto-restart-nm` | bool | `true` | Auto restart WiFi radio after threshold failures |
| `restart-threshold` | int | `3` | Consecutive failures before restarting WiFi radio |

You can also read/write them via CLI:
```bash
gsettings --schemadir ~/.local/share/gnome-shell/extensions/wifi-reconnect@extension/schemas \
  set org.gnome.shell.extensions.wifi-reconnect target-ssid "MyNetwork"

# Disable auto reconnect via CLI
gsettings --schemadir ~/.local/share/gnome-shell/extensions/wifi-reconnect@extension/schemas \
  set org.gnome.shell.extensions.wifi-reconnect enabled false

# Toggle availability check off
gsettings --schemadir ~/.local/share/gnome-shell/extensions/wifi-reconnect@extension/schemas \
  set org.gnome.shell.extensions.wifi-reconnect check-availability false
```

---

## Uninstalling

```bash
gnome-extensions disable wifi-reconnect@extension
rm -rf ~/.local/share/gnome-shell/extensions/wifi-reconnect@extension
```

---

## Troubleshooting

**Extension doesn't appear after install:**  
Make sure you restarted GNOME Shell and ran `gnome-extensions enable wifi-reconnect@extension`.

**No SSIDs listed:**  
Only *saved* (previously connected) WiFi networks appear. Connect manually once first, then the network will appear in the list.

**Connection attempts fail:**  
Ensure `nmcli connection up <name>` works in your terminal. The connection profile name must exactly match what's in NetworkManager.

**Schema errors on enable:**  
Run `glib-compile-schemas ~/.local/share/gnome-shell/extensions/wifi-reconnect@extension/schemas/` again.

**"Not in range" but the network should be visible:**  
Try clicking **🔄 Refresh SSID List** or **⚡ Connect Now**. The availability scan uses `--rescan auto`, which may cache results for a few seconds.
