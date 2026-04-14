/**
 * WiFi Auto Reconnect - GNOME Shell Extension
 * UUID: wifi-reconnect@extension
 *
 * Automatically checks and reconnects to a specified WiFi network
 * using NetworkManager (nmcli). Works on both Xorg and Wayland.
 */

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

// ──────────────────────────────────────────────
// Helper: run a command async and return stdout
// ──────────────────────────────────────────────
function execCommand(argv) {
    return new Promise((resolve, reject) => {
        try {
            let [, pid, stdin, stdout, stderr] = GLib.spawn_async_with_pipes(
                null, argv, null,
                GLib.SpawnFlags.SEARCH_PATH | GLib.SpawnFlags.DO_NOT_REAP_CHILD,
                null
            );

            let stdoutStream = new Gio.DataInputStream({
                base_stream: new Gio.UnixInputStream({ fd: stdout, close_fd: true })
            });
            new Gio.UnixOutputStream({ fd: stdin,  close_fd: true }).close(null);
            new Gio.UnixInputStream ({ fd: stderr, close_fd: true }).close(null);

            let outData = '';
            function readOut() {
                stdoutStream.read_line_async(GLib.PRIORITY_DEFAULT, null, (src, res) => {
                    try {
                        let [line] = src.read_line_finish_utf8(res);
                        if (line !== null) { outData += line + '\n'; readOut(); }
                        else               { resolve(outData.trim()); }
                    } catch (_) { resolve(outData.trim()); }
                });
            }
            readOut();

            GLib.child_watch_add(GLib.PRIORITY_DEFAULT, pid, () => GLib.spawn_close_pid(pid));
        } catch (e) {
            reject(e);
        }
    });
}

// ──────────────────────────────────────────────
// WiFiReconnectIndicator — panel button + menu
// GObject.registerClass is REQUIRED for GNOME 45+
// ──────────────────────────────────────────────
const WiFiReconnectIndicator = GObject.registerClass(
class WiFiReconnectIndicator extends PanelMenu.Button {

    _init(settings) {
        super._init(0.0, 'WiFi Auto Reconnect');

        this._settings  = settings;
        this._timer     = null;
        this._ssidList  = [];
        this._failCount = 0;

        this._icon = new St.Icon({
            icon_name:   'emblem-synchronizing-symbolic',
            style_class: 'system-status-icon',
        });
        this.add_child(this._icon);

        this._buildMenu();

        // Start timer only if enabled
        if (this._settings.get_boolean('enabled')) {
            this._startTimer();
        } else {
            this._updateStatus('⏸ Disabled');
            this._icon.icon_name = 'media-playback-pause-symbolic';
        }
    }

    _buildMenu() {
        this.menu.removeAll();

        let titleItem = new PopupMenu.PopupMenuItem('📶  WiFi Auto Reconnect', { reactive: false });
        titleItem.label.style = 'font-weight: bold;';
        this.menu.addMenuItem(titleItem);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // ── Enable / Disable toggle ──
        this._enableToggle = new PopupMenu.PopupSwitchMenuItem(
            'Enable Auto Reconnect',
            this._settings.get_boolean('enabled')
        );
        this._enableToggle.connect('toggled', (item) => {
            this._settings.set_boolean('enabled', item.state);
            if (item.state) {
                this._startTimer();
                this._updateStatus('▶ Enabled — monitoring…');
                this._icon.icon_name = 'emblem-synchronizing-symbolic';
                if (this._settings.get_boolean('show-notifications'))
                    this._notify('WiFi Auto Reconnect', 'Auto reconnect enabled.');
            } else {
                this._stopTimer();
                this._updateStatus('⏸ Disabled');
                this._icon.icon_name = 'media-playback-pause-symbolic';
                if (this._settings.get_boolean('show-notifications'))
                    this._notify('WiFi Auto Reconnect', 'Auto reconnect disabled.');
            }
        });
        this.menu.addMenuItem(this._enableToggle);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._statusItem = new PopupMenu.PopupMenuItem('Status: Idle', { reactive: false });
        this.menu.addMenuItem(this._statusItem);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        let ssidLabel = new PopupMenu.PopupMenuItem('Target Network (SSID):', { reactive: false });
        ssidLabel.label.style = 'font-size: 0.85em; color: #aaaaaa;';
        this.menu.addMenuItem(ssidLabel);

        this._ssidSubMenu = new PopupMenu.PopupSubMenuMenuItem('Loading SSIDs…');
        this.menu.addMenuItem(this._ssidSubMenu);

        let intervalLabel = new PopupMenu.PopupMenuItem('Check Interval:', { reactive: false });
        intervalLabel.label.style = 'font-size: 0.85em; color: #aaaaaa;';
        this.menu.addMenuItem(intervalLabel);

        this._intervalSubMenu = new PopupMenu.PopupSubMenuMenuItem(
            `Every ${this._settings.get_int('check-interval')}s`
        );
        this.menu.addMenuItem(this._intervalSubMenu);

        const intervals = [
            { label: 'Every 10 seconds', value: 10  },
            { label: 'Every 30 seconds', value: 30  },
            { label: 'Every 60 seconds', value: 60  },
            { label: 'Every 2 minutes',  value: 120 },
            { label: 'Every 5 minutes',  value: 300 },
        ];
        for (let opt of intervals) {
            let item = new PopupMenu.PopupMenuItem(opt.label);
            item.connect('activate', () => {
                this._settings.set_int('check-interval', opt.value);
                this._intervalSubMenu.label.text = opt.label;
                if (this._settings.get_boolean('enabled'))
                    this._restartTimer();
            });
            this._intervalSubMenu.menu.addMenuItem(item);
        }

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // ── Check Availability toggle ──
        this._availabilityToggle = new PopupMenu.PopupSwitchMenuItem(
            'Only If WiFi In Range',
            this._settings.get_boolean('check-availability')
        );
        this._availabilityToggle.connect('toggled', (item) => {
            this._settings.set_boolean('check-availability', item.state);
        });
        this.menu.addMenuItem(this._availabilityToggle);

        // ── Auto Restart NM toggle ──
        this._restartNmToggle = new PopupMenu.PopupSwitchMenuItem(
            'Auto Restart WiFi Radio',
            this._settings.get_boolean('auto-restart-nm')
        );
        this._restartNmToggle.connect('toggled', (item) => {
            this._settings.set_boolean('auto-restart-nm', item.state);
        });
        this.menu.addMenuItem(this._restartNmToggle);

        // ── Restart Threshold submenu ──
        let thresholdLabel = new PopupMenu.PopupMenuItem('Restart Threshold:', { reactive: false });
        thresholdLabel.label.style = 'font-size: 0.85em; color: #aaaaaa;';
        this.menu.addMenuItem(thresholdLabel);

        let currentThreshold = this._settings.get_int('restart-threshold');
        this._thresholdSubMenu = new PopupMenu.PopupSubMenuMenuItem(
            `After ${currentThreshold} failures`
        );
        this.menu.addMenuItem(this._thresholdSubMenu);

        const thresholds = [
            { label: 'After 1 failure',   value: 1  },
            { label: 'After 2 failures',  value: 2  },
            { label: 'After 3 failures',  value: 3  },
            { label: 'After 5 failures',  value: 5  },
            { label: 'After 10 failures', value: 10 },
        ];
        for (let opt of thresholds) {
            let item = new PopupMenu.PopupMenuItem(opt.label);
            item.connect('activate', () => {
                this._settings.set_int('restart-threshold', opt.value);
                this._thresholdSubMenu.label.text = opt.label;
            });
            this._thresholdSubMenu.menu.addMenuItem(item);
        }

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._notifToggle = new PopupMenu.PopupSwitchMenuItem(
            'Show Notifications',
            this._settings.get_boolean('show-notifications')
        );
        this._notifToggle.connect('toggled', (item) => {
            this._settings.set_boolean('show-notifications', item.state);
        });
        this.menu.addMenuItem(this._notifToggle);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        let refreshItem = new PopupMenu.PopupMenuItem('🔄  Refresh SSID List');
        refreshItem.connect('activate', () => this._loadSSIDs());
        this.menu.addMenuItem(refreshItem);

        let connectNowItem = new PopupMenu.PopupMenuItem('⚡  Connect Now');
        connectNowItem.connect('activate', () => this._checkAndReconnect());
        this.menu.addMenuItem(connectNowItem);

        this._loadSSIDs();
    }

    async _loadSSIDs() {
        this._ssidSubMenu.label.text = 'Loading…';
        this._ssidSubMenu.menu.removeAll();

        try {
            let output = await execCommand([
                'nmcli', '-t', '-f', 'NAME,TYPE', 'connection', 'show'
            ]);

            this._ssidList = [];
            for (let line of output.split('\n')) {
                // Find first unescaped colon as delimiter
                let idx = line.search(/(?<!\\):/);
                if (idx === -1) continue;
                let name = line.slice(0, idx).replace(/\\:/g, ':');
                let type = line.slice(idx + 1);
                if (type.includes('wireless'))
                    this._ssidList.push(name);
            }

            let currentTarget = this._settings.get_string('target-ssid');

            if (this._ssidList.length === 0) {
                this._ssidSubMenu.menu.addMenuItem(
                    new PopupMenu.PopupMenuItem('No saved WiFi networks', { reactive: false })
                );
                this._ssidSubMenu.label.text = 'No networks found';
                return;
            }

            for (let ssid of this._ssidList) {
                let item = new PopupMenu.PopupMenuItem(ssid);
                if (ssid === currentTarget)
                    item.setOrnament(PopupMenu.Ornament.DOT);

                item.connect('activate', () => {
                    this._settings.set_string('target-ssid', ssid);
                    this._ssidSubMenu.menu._getMenuItems().forEach(i =>
                        i.setOrnament(PopupMenu.Ornament.NONE));
                    item.setOrnament(PopupMenu.Ornament.DOT);
                    this._ssidSubMenu.label.text = ssid;
                    this._updateStatus(`Target set: ${ssid}`);
                });
                this._ssidSubMenu.menu.addMenuItem(item);
            }

            this._ssidSubMenu.label.text = currentTarget || 'Select a network…';
        } catch (e) {
            console.error('WiFiReconnect: Failed to load SSIDs', e);
            this._ssidSubMenu.label.text = 'Error loading SSIDs';
        }
    }

    // Improved: Returns {ssid, connection} for the active WiFi connection using nmcli connection show --active
    async _getCurrentSSIDandConnection() {
        try {
            // Get all active connections
            let output = await execCommand([
                'nmcli', '-t', '-f', 'NAME,TYPE,DEVICE,STATE', 'connection', 'show', '--active'
            ]);
            for (let line of output.split('\n')) {
                let [name, type, device, state] = line.split(':');
                if (type === '802-11-wireless' && state === 'activated') {
                    // Get SSID for this device
                    let ssidOut = await execCommand([
                        'nmcli', '-t', '-f', 'SSID', 'device', 'wifi', 'list', 'ifname', device
                    ]);
                    // The first SSID in the list is usually the connected one
                    let ssid = ssidOut.split('\n')[0] || '';
                    return { ssid: ssid.trim(), connection: (name || '').trim() };
                }
            }
        } catch (e) {
            console.error('WiFiReconnect: Failed to get current SSID/connection', e);
        }
        return { ssid: '', connection: '' };
    }

    /**
     * Check if the target WiFi network is currently visible / in range.
     * Uses `nmcli -t -f SSID device wifi list` to scan nearby networks.
     * Returns true if the target SSID appears in the scan results.
     */
    async _isWifiAvailable(targetSSID) {
        try {
            let output = await execCommand([
                'nmcli', '-t', '-f', 'SSID', 'device', 'wifi', 'list', '--rescan', 'auto'
            ]);
            let visibleSSIDs = output.split('\n').map(s => s.trim()).filter(s => s.length > 0);
            return visibleSSIDs.includes(targetSSID);
        } catch (e) {
            console.error('WiFiReconnect: Failed to scan WiFi networks', e);
            // If we can't scan, assume it might be available to avoid blocking reconnect
            return true;
        }
    }

    async _checkAndReconnect() {
        let target = this._settings.get_string('target-ssid');
        if (!target) {
            this._updateStatus('No target SSID selected');
            return;
        }

        // If the extension is disabled, don't proceed (except when triggered manually via "Connect Now")
        // Note: "Connect Now" button always calls this directly, so we allow it regardless

        let current = await this._getCurrentSSIDandConnection();

        // Accept either a match by connection profile name OR SSID

        if (current.connection === target || current.ssid === target) {
            this._failCount = 0;
            this._updateStatus(`✅ Connected to ${target}`);
            this._icon.icon_name = 'emblem-synchronizing-symbolic';
            return;
        }

        // ── Check WiFi availability if enabled ──
        if (this._settings.get_boolean('check-availability')) {
            this._updateStatus(`🔍 Scanning for ${target}…`);
            let available = await this._isWifiAvailable(target);
            if (!available) {
                this._updateStatus(`📡 ${target} not in range — skipped`);
                this._icon.icon_name = 'network-wireless-signal-none-symbolic';
                if (this._settings.get_boolean('show-notifications'))
                    this._notify('WiFi Auto Reconnect', `"${target}" is not in range. Skipping reconnect.`);
                return;
            }
        }

        this._updateStatus(`⚡ Reconnecting to ${target}…`);
        this._icon.icon_name = 'view-refresh-symbolic';

        if (this._settings.get_boolean('show-notifications'))
            this._notify('WiFi Auto Reconnect', `Attempting to connect to "${target}"…`);

        try {
            await execCommand(['nmcli', 'connection', 'up', target]);
            // Wait briefly for connection to complete before checking again
            await new Promise(res => setTimeout(res, 2500));
            let newCurrent = await this._getCurrentSSIDandConnection();
            if (newCurrent.connection === target || newCurrent.ssid === target) {
                this._failCount = 0;
                this._updateStatus(`✅ Connected to ${target}`);
                this._icon.icon_name = 'emblem-synchronizing-symbolic';
                if (this._settings.get_boolean('show-notifications'))
                    this._notify('WiFi Auto Reconnect', `Connected to "${target}".`);
            } else {
                this._failCount++;
                let threshold = Math.max(1, this._settings.get_int('restart-threshold'));
                this._updateStatus(`❌ Failed (${this._failCount}/${threshold}) to connect to ${target}`);
                this._icon.icon_name = 'dialog-error-symbolic';
                if (this._settings.get_boolean('show-notifications'))
                    this._notify('WiFi Auto Reconnect', `Failed to connect to "${target}" (attempt ${this._failCount}/${threshold}).`);
                await this._maybeRestartWifiRadio(target);
            }
        } catch (e) {
            console.error('WiFiReconnect: nmcli up failed', e);
            this._failCount++;
            let threshold = Math.max(1, this._settings.get_int('restart-threshold'));
            this._updateStatus(`❌ Error connecting (${this._failCount}/${threshold})`);
            this._icon.icon_name = 'dialog-error-symbolic';
            await this._maybeRestartWifiRadio(target);
        }
    }

    _updateStatus(text) {
        let time = new Date().toLocaleTimeString([], {
            hour: '2-digit', minute: '2-digit', second: '2-digit'
        });
        this._statusItem.label.text = `${text}  [${time}]`;
    }

    _notify(title, body) {
        try { Main.notify(title, body); } catch (_) {}
    }

    /**
     * If auto-restart is enabled and the failure count has reached the threshold,
     * restart the WiFi radio by cycling `nmcli radio wifi off` then `on`.
     * This clears internal NM state and often fixes stubborn connection issues.
     */
    async _maybeRestartWifiRadio(target) {
        if (!this._settings.get_boolean('auto-restart-nm'))
            return;

        let threshold = Math.max(1, this._settings.get_int('restart-threshold'));
        if (this._failCount < threshold)
            return;

        this._failCount = 0;
        this._updateStatus(`🔃 Restarting WiFi radio…`);
        this._icon.icon_name = 'system-reboot-symbolic';

        if (this._settings.get_boolean('show-notifications'))
            this._notify('WiFi Auto Reconnect',
                `${threshold} consecutive failures. Restarting WiFi radio…`);

        try {
            console.log('WiFiReconnect: Restarting WiFi radio after threshold reached');
            await execCommand(['nmcli', 'radio', 'wifi', 'off']);
            // Wait for the radio to fully power down
            await new Promise(res => setTimeout(res, 2000));
            await execCommand(['nmcli', 'radio', 'wifi', 'on']);
            // Wait for the radio to come back up and scan
            await new Promise(res => setTimeout(res, 5000));

            this._updateStatus(`🔃 WiFi radio restarted — retrying…`);

            // Attempt one more reconnect after the restart
            try {
                await execCommand(['nmcli', 'connection', 'up', target]);
                await new Promise(res => setTimeout(res, 3000));
                let postRestart = await this._getCurrentSSIDandConnection();
                if (postRestart.connection === target || postRestart.ssid === target) {
                    this._updateStatus(`✅ Connected to ${target} after radio restart`);
                    this._icon.icon_name = 'emblem-synchronizing-symbolic';
                    if (this._settings.get_boolean('show-notifications'))
                        this._notify('WiFi Auto Reconnect',
                            `Connected to "${target}" after WiFi radio restart.`);
                } else {
                    this._updateStatus(`❌ Still failed after radio restart`);
                    this._icon.icon_name = 'dialog-error-symbolic';
                }
            } catch (retryErr) {
                console.error('WiFiReconnect: Post-restart reconnect failed', retryErr);
                this._updateStatus(`❌ Still failed after radio restart`);
                this._icon.icon_name = 'dialog-error-symbolic';
            }
        } catch (e) {
            console.error('WiFiReconnect: Failed to restart WiFi radio', e);
            this._updateStatus(`❌ Failed to restart WiFi radio`);
            this._icon.icon_name = 'dialog-error-symbolic';
        }
    }

    _startTimer() {
        this._stopTimer();
        let interval = this._settings.get_int('check-interval');
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, interval, () => {
            // Only run automatic checks if enabled
            if (this._settings.get_boolean('enabled'))
                this._checkAndReconnect();
            return GLib.SOURCE_CONTINUE;
        });
        this._checkAndReconnect();
    }

    _stopTimer() {
        if (this._timer !== null) {
            GLib.Source.remove(this._timer);
            this._timer = null;
        }
    }

    _restartTimer() {
        this._stopTimer();
        this._startTimer();
    }

    destroy() {
        this._stopTimer();
        super.destroy();
    }
}); // end GObject.registerClass

// ──────────────────────────────────────────────
// Extension entry point
// ──────────────────────────────────────────────
export default class WiFiReconnectExtension extends Extension {
    enable() {
        this._settings  = this.getSettings('org.gnome.shell.extensions.wifi-reconnect');
        this._indicator = new WiFiReconnectIndicator(this._settings);
        Main.panel.addToStatusArea(this.uuid, this._indicator);
    }

    disable() {
        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }
        this._settings = null;
    }
}