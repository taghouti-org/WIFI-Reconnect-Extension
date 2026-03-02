# 📶 WiFi Auto Reconnect — GNOME Shell Extension

Automatically monitors your WiFi connection and reconnects to a chosen network
whenever you get disconnected. Works on both **Xorg** and **Wayland**.

---

## Features

| Feature | Details |
|---|---|
| **SSID dropdown** | Lists all saved WiFi networks from NetworkManager |
| **Interval options** | 10s / 30s / 60s / 2 min / 5 min |
| **Status display** | Live status with timestamp in the panel menu |
| **Panel icon** | Quick-access WiFi icon in the top bar |
| **Notifications** | Optional desktop notifications on connect attempts |
| **Refresh button** | Re-scan saved networks without restarting |
| **Connect Now** | Manually trigger a reconnect check instantly |

---

## Requirements

- GNOME Shell **45, 46, or 47**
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
2. Under **Target Network (SSID)**, select the network you want to auto-connect to.
3. Under **Check Interval**, choose how often to check the connection.
4. Toggle **Show Notifications** on/off as preferred.
5. The extension will automatically reconnect whenever you drop off that network.

---

## How It Works

Every configured interval, the extension runs:

```
nmcli -t -f ACTIVE,SSID dev wifi
```

If the active SSID doesn't match your target, it runs:

```
nmcli connection up <target-ssid>
```

This uses your already-saved credentials — no passwords are stored by the extension.

---

## Settings (GSettings)

Settings are persisted via GSettings at:
`/org/gnome/shell/extensions/wifi-reconnect/`

| Key | Type | Default |
|---|---|---|
| `target-ssid` | string | `''` |
| `check-interval` | int | `30` |
| `show-notifications` | bool | `true` |

You can also read/write them via CLI:
```bash
gsettings --schemadir ~/.local/share/gnome-shell/extensions/wifi-reconnect@extension/schemas \
  set org.gnome.shell.extensions.wifi-reconnect target-ssid "MyNetwork"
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
