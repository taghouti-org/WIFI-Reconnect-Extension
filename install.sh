#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────────────────
# install.sh — Install WiFi Auto Reconnect GNOME Shell Extension
# ──────────────────────────────────────────────────────────────────────────────

set -e

UUID="wifi-reconnect@extension"
DEST="$HOME/.local/share/gnome-shell/extensions/$UUID"
SCHEMA_DIR="$DEST/schemas"

echo "═══════════════════════════════════════════════"
echo "  WiFi Auto Reconnect — GNOME Shell Extension  "
echo "═══════════════════════════════════════════════"
echo ""

# 1. Remove existing installation (if any) and copy extension files
if [ -d "$DEST" ]; then
	echo "▶ Removing existing installation at $DEST ..."
	rm -rf "$DEST"
fi
echo "▶ Installing extension files to $DEST ..."
mkdir -p "$DEST"
cp metadata.json extension.js "$DEST/"

# 2. Install and compile GSettings schema
echo "▶ Compiling GSettings schema ..."
mkdir -p "$SCHEMA_DIR"
cp schemas/org.gnome.shell.extensions.wifi-reconnect.gschema.xml "$SCHEMA_DIR/"
glib-compile-schemas "$SCHEMA_DIR"

echo ""
echo "✅ Installation complete!"
echo ""
echo "Next steps:"
echo "  1. Restart GNOME Shell:"
echo "       • On Xorg:   press Alt+F2, type 'r', press Enter"
echo "       • On Wayland: log out and log back in"
echo ""
echo "  2. Enable the extension:"
echo "       gnome-extensions enable $UUID"
echo "     or use GNOME Extensions app / gnome-tweaks"
echo ""
echo "  3. Click the WiFi icon in the top bar to configure."
echo ""
