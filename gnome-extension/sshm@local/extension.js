// SSH Manager — top bar menu. Data comes from the `sshm` CLI
// (sshm ls --json / sshm status --json), so there is a single source of truth.

import GObject from 'gi://GObject';
import St from 'gi://St';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const HOME = GLib.get_home_dir();
const SSHM = GLib.find_program_in_path('sshm') ?? GLib.build_filenamev([HOME, '.local', 'bin', 'sshm']);
const SSH_CONFIG = GLib.build_filenamev([HOME, '.ssh', 'config']);
const PASSWORD_CLEAR_SECONDS = 30;
const VERTICAL = Clutter.Orientation.VERTICAL;
const TOOLTIP_DELAY_MS = 1000;
const UPDATE_FIRST_CHECK_S = 90;            // after login
const UPDATE_INTERVAL_S = 12 * 60 * 60;     // then twice a day
const UPDATE_STALE_MS = 6 * 60 * 60 * 1000; // re-check on menu open if older

function run(argv) {
    return new Promise((resolve, reject) => {
        let proc;
        try {
            proc = Gio.Subprocess.new(argv,
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
        } catch (e) {
            reject(e);
            return;
        }
        proc.communicate_utf8_async(null, null, (p, res) => {
            try {
                const [, out, err] = p.communicate_utf8_finish(res);
                if (p.get_successful())
                    resolve(out);
                else
                    reject(new Error(err?.trim() || 'sshm failed'));
            } catch (e) {
                reject(e);
            }
        });
    });
}

function spawnTerminal(args) {
    // Ptyxis (Ubuntu default), then the standard xdg-terminal-exec
    const candidates = [
        ['ptyxis', ['--new-window', '--', ...args]],
        ['xdg-terminal-exec', args],
        ['gnome-terminal', ['--', ...args]],
        ['kgx', ['-e', ...args]],
    ];
    for (const [bin, rest] of candidates) {
        const path = GLib.find_program_in_path(bin);
        if (!path)
            continue;
        try {
            Gio.Subprocess.new([path, ...rest], Gio.SubprocessFlags.NONE);
            return true;
        } catch (e) {
            console.warn(`sshm: ${bin}: ${e.message}`);
        }
    }
    Main.notifyError('SSH Manager', 'No terminal found.');
    return false;
}

function subsequence(q, t) {
    let pos = 0;
    for (const ch of q) {
        pos = t.indexOf(ch, pos);
        if (pos < 0)
            return false;
        pos++;
    }
    return true;
}

// the substring may be anywhere; "scattered" letters — within one field only
function fuzzy(query, fields) {
    if (!query)
        return true;
    const q = query.toLowerCase();
    const lower = fields.filter(Boolean).map(f => f.toLowerCase());
    return lower.join(' ').includes(q) || lower.some(f => subsequence(q, f));
}

function setClipboard(text) {
    St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
}

const Indicator = GObject.registerClass(
class SshmIndicator extends PanelMenu.Button {
    _init(ext) {
        super._init(0.5, 'SSH Manager');
        this._ext = ext;
        this._hosts = [];
        this._rows = [];
        this._status = {};
        this._timeouts = new Set();

        const iconBox = new St.Widget({layout_manager: new Clutter.BinLayout()});
        iconBox.add_child(new St.Icon({
            gicon: Gio.icon_new_for_string(`${ext.path}/icons/sshm-symbolic.svg`),
            style_class: 'system-status-icon',
        }));
        // small dot on the panel icon when an update is available
        this._badge = new St.Widget({
            style_class: 'sshm-badge',
            visible: false,
            x_align: Clutter.ActorAlign.END,
            y_align: Clutter.ActorAlign.START,
        });
        iconBox.add_child(this._badge);
        this.add_child(iconBox);

        this._update = {state: 'unknown', checkedAt: 0};
        this._updateTimer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, UPDATE_FIRST_CHECK_S, () => {
            this._checkUpdate();
            this._updateTimer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, UPDATE_INTERVAL_S, () => {
                this._checkUpdate();
                return GLib.SOURCE_CONTINUE;
            });
            return GLib.SOURCE_REMOVE;
        });

        this.menu.actor.add_style_class_name('sshm-menu');
        this._buildMenu();

        this.menu.connect('open-state-changed', (_m, open) => {
            if (!open) {
                this._hideTooltip();
                return;
            }
            this._search.set_text('');
            this._reload();
            if (Date.now() - this._update.checkedAt > UPDATE_STALE_MS)
                this._checkUpdate();
            this._later(30, () => this._search.grab_key_focus());
        });
    }

    _later(ms, fn) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            this._timeouts.delete(id);
            fn();
            return GLib.SOURCE_REMOVE;
        });
        this._timeouts.add(id);
    }

    _iconButton(icon, tooltip, cb, extraClass = '') {
        const btn = new St.Button({
            style_class: `sshm-icon-button ${extraClass}`,
            can_focus: true,
            track_hover: true,
            child: new St.Icon({icon_name: icon, icon_size: 16}),
            accessible_name: typeof tooltip === 'string' ? tooltip : '',
        });
        btn.connect('clicked', () => {
            this._hideTooltip();
            cb();
        });
        btn.connect('notify::hover', () => {
            if (btn.hover)
                this._scheduleTooltip(btn, typeof tooltip === 'function' ? tooltip() : tooltip);
            else
                this._hideTooltip();
        });
        return btn;
    }

    // --- hover tooltips ------------------------------------------------------
    _scheduleTooltip(widget, text) {
        this._hideTooltip();
        this._tooltipTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TOOLTIP_DELAY_MS, () => {
            this._tooltipTimer = 0;
            this._showTooltip(widget, text);
            return GLib.SOURCE_REMOVE;
        });
    }

    _showTooltip(widget, text) {
        if (!this.menu.isOpen || !widget.get_stage())
            return;
        if (!this._tooltip) {
            this._tooltip = new St.Label({style_class: 'sshm-tooltip', visible: false});
            Main.uiGroup.add_child(this._tooltip);
        }
        const tip = this._tooltip;
        tip.text = text;
        Main.uiGroup.set_child_above_sibling(tip, null);

        const [x, y] = widget.get_transformed_position();
        const [w, h] = widget.get_transformed_size();
        const [, tw] = tip.get_preferred_width(-1);
        const [, th] = tip.get_preferred_height(tw);
        const mon = Main.layoutManager.findMonitorForActor(widget) ?? Main.layoutManager.primaryMonitor;
        const tx = Math.max(mon.x + 6, Math.min(Math.round(x + w / 2 - tw / 2), mon.x + mon.width - tw - 6));
        let ty = Math.round(y + h + 6);
        if (ty + th > mon.y + mon.height)
            ty = Math.round(y - th - 6);
        tip.set_position(tx, ty);

        tip.remove_all_transitions();
        tip.opacity = 0;
        tip.show();
        tip.ease({opacity: 255, duration: 120, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
    }

    _hideTooltip() {
        if (this._tooltipTimer) {
            GLib.source_remove(this._tooltipTimer);
            this._tooltipTimer = 0;
        }
        if (this._tooltip) {
            this._tooltip.remove_all_transitions();
            this._tooltip.hide();
        }
    }

    _buildMenu() {
        const section = new PopupMenu.PopupMenuSection();
        const root = new St.BoxLayout({orientation: VERTICAL, style_class: 'sshm-root'});
        section.actor.add_child(root);
        this.menu.addMenuItem(section);

        // header
        const header = new St.BoxLayout({style_class: 'sshm-header'});
        const titleBox = new St.BoxLayout({orientation: VERTICAL, x_expand: true});
        titleBox.add_child(new St.Label({text: 'SSH servers', style_class: 'sshm-title'}));
        this._subtitle = new St.Label({text: '', style_class: 'sshm-subtitle'});
        titleBox.add_child(this._subtitle);
        header.add_child(titleBox);
        this._settings = {sort: 'recent'};
        this._sortBtn = this._iconButton('document-open-recent-symbolic', () => this._sortTooltip(),
            () => this._toggleSort());
        header.add_child(this._sortBtn);
        this._updateBtn = this._iconButton('software-update-available-symbolic', () => this._updateTooltip(),
            () => this._onUpdateClicked());
        header.add_child(this._updateBtn);
        header.add_child(this._iconButton('emblem-system-symbolic', 'Settings', () => this._openSettings()));
        header.add_child(this._iconButton('view-refresh-symbolic', 'Check which servers are online', () => this._refreshStatus()));
        header.add_child(this._iconButton('document-edit-symbolic', 'Open ~/.ssh/config in an editor', () => this._openConfig()));
        header.add_child(this._iconButton('list-add-symbolic', 'Add a new server (key + upload + config)', () => this._addServer(), 'sshm-accent'));
        root.add_child(header);

        // search
        this._search = new St.Entry({
            style_class: 'sshm-search',
            hint_text: 'Search by alias, IP, description, tag…',
            can_focus: true,
            x_expand: true,
            primary_icon: new St.Icon({icon_name: 'edit-find-symbolic', style_class: 'sshm-search-icon'}),
        });
        this._search.clutter_text.connect('text-changed', () => this._filter());
        this._search.clutter_text.connect('activate', () => {
            const first = this._rows.find(r => r.widget.visible);
            if (first)
                this._connect(first.host);
        });
        root.add_child(this._search);

        // list
        this._list = new St.BoxLayout({orientation: VERTICAL, style_class: 'sshm-list'});
        this._scroll = new St.ScrollView({
            style_class: 'sshm-scroll',
            overlay_scrollbars: true,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            child: this._list,
        });
        root.add_child(this._scroll);

        this._empty = new St.Label({style_class: 'sshm-empty', text: '', visible: false});
        this._empty.clutter_text.line_wrap = true;
        root.add_child(this._empty);

        const footer = new St.Label({
            style_class: 'sshm-footer',
            text: 'Enter — connect to the first · right-click — options · terminal: sshm or Alt+S',
        });
        root.add_child(footer);
    }

    _sortTooltip() {
        return this._settings.sort === 'alpha'
            ? 'Sort: alphabetical (click → recently used)'
            : 'Sort: recently used (click → alphabetical)';
    }

    _updateSortButton() {
        this._sortBtn.child.icon_name = this._settings.sort === 'alpha'
            ? 'view-sort-ascending-symbolic' : 'document-open-recent-symbolic';
    }

    async _toggleSort() {
        const next = this._settings.sort === 'alpha' ? 'recent' : 'alpha';
        try {
            await run([SSHM, 'set', 'sort', next]);
        } catch (e) {
            Main.notifyError('SSH Manager', e.message);
            return;
        }
        await this._reload();
        this._toast(next === 'alpha' ? 'Sort: alphabetical' : 'Sort: recently used');
    }

    async _togglePin(h) {
        const pin = !h.pinned;
        try {
            await run([SSHM, pin ? 'pin' : 'unpin', h.alias]);
        } catch (e) {
            Main.notifyError('SSH Manager', e.message);
            return;
        }
        await this._reload();
        this._toast(pin ? `${h.alias} pinned ★` : `${h.alias} unpinned`);
    }

    async _reload() {
        try {
            const [out, settings] = await Promise.all([
                run([SSHM, 'ls', '--json']),
                run([SSHM, 'set', '--json']).catch(() => '{}'),
            ]);
            this._hosts = JSON.parse(out);
            this._settings = {sort: 'recent', ...JSON.parse(settings)};
            this._updateSortButton();
        } catch (e) {
            this._hosts = [];
            this._showEmpty(`Cannot run sshm:\n${e.message}`);
            return;
        }
        this._render();
        this._refreshStatus();
    }

    _render() {
        this._openContext = null;
        this._list.destroy_all_children();
        this._rows = [];
        const n = this._hosts.length;
        this._subtitle.text = n === 1 ? '1 server' : `${n} servers`;
        if (!n) {
            this._showEmpty('No servers yet.\nPress + or run: sshm add user@host');
            return;
        }
        this._empty.visible = false;
        this._scroll.visible = true;
        for (const h of this._hosts)
            this._rows.push({host: h, widget: this._makeRow(h)});
        this._applyStatus();
        this._filter();
    }

    _showEmpty(text) {
        this._scroll.visible = false;
        this._empty.text = text;
        this._empty.visible = true;
    }

    _makeRow(h) {
        // item = the row + its (hidden) right-click menu right under it
        const item = new St.BoxLayout({orientation: VERTICAL, x_expand: true});
        const row = new St.BoxLayout({style_class: 'sshm-row', x_expand: true});
        item.add_child(row);

        const main = new St.Button({
            style_class: 'sshm-row-main',
            x_expand: true,
            can_focus: true,
            track_hover: true,
            // left click connects, right click opens the server's menu
            button_mask: St.ButtonMask.ONE | St.ButtonMask.THREE,
        });
        const mainBox = new St.BoxLayout({x_expand: true});
        const dot = new St.Widget({style_class: 'sshm-dot', y_align: Clutter.ActorAlign.CENTER});
        mainBox.add_child(dot);

        const text = new St.BoxLayout({orientation: VERTICAL, x_expand: true});
        const line1 = new St.BoxLayout();
        if (h.pinned)
            line1.add_child(new St.Label({text: '★', style_class: 'sshm-star'}));
        line1.add_child(new St.Label({text: h.alias, style_class: 'sshm-alias'}));
        // prod = red, dev = green, others = purple (classified by sshm, see `sshm set`)
        (h.tags ?? []).forEach((t, i) => {
            const kind = h.tag_kinds?.[i] ?? 'other';
            line1.add_child(new St.Label({
                text: t,
                style_class: `sshm-tag sshm-tag-${kind}`,
                y_align: Clutter.ActorAlign.CENTER,
            }));
        });
        text.add_child(line1);

        const user = h.user ? `${h.user}@` : '';
        const port = h.port && h.port !== '22' ? `:${h.port}` : '';
        const via = h.proxyjump ? `  ⤷ ${h.proxyjump}` : '';
        text.add_child(new St.Label({text: `${user}${h.hostname}${port}${via}`, style_class: 'sshm-target'}));
        if (h.desc) {
            const d = new St.Label({text: h.desc, style_class: 'sshm-desc'});
            d.clutter_text.ellipsize = 3; // Pango.EllipsizeMode.END
            text.add_child(d);
        }
        mainBox.add_child(text);
        main.set_child(mainBox);
        main.connect('clicked', (_b, button) => {
            this._hideTooltip();
            if (button === Clutter.BUTTON_SECONDARY)
                this._toggleContextMenu(h, item);
            else
                this._connect(h);
        });
        main.connect('notify::hover', () => {
            if (main.hover)
                this._scheduleTooltip(main, `Click: connect to ${h.alias} · Right-click: more options`);
            else
                this._hideTooltip();
        });
        // keyboard: Menu key / Shift+F10 opens the same menu
        main.connect('popup-menu', () => this._toggleContextMenu(h, item));
        row.add_child(main);

        const actions = new St.BoxLayout({style_class: 'sshm-actions', y_align: Clutter.ActorAlign.CENTER});
        actions.add_child(this._iconButton('edit-copy-symbolic', `Copy command: ssh ${h.alias}`, () => {
            setClipboard(`ssh ${h.alias}`);
            this._toast(`Copied: ssh ${h.alias}`);
        }));
        actions.add_child(this._iconButton('utilities-terminal-symbolic', `Copy full command: ${h.full_command}`, () => {
            setClipboard(h.full_command);
            this._toast(`Copied: ${h.full_command}`);
        }));
        if (h.has_password) {
            actions.add_child(this._iconButton('dialog-password-symbolic', `Copy password (clipboard clears after ${PASSWORD_CLEAR_SECONDS} s)`,
                () => this._copyPassword(h), 'sshm-key'));
        }
        row.add_child(actions);

        item._dot = dot;
        item._haystack = [h.alias, ...(h.aliases ?? []), h.hostname, h.user, h.desc, ...(h.tags ?? [])];
        item._row = row;
        item._context = null;
        this._list.add_child(item);
        return item;
    }

    // --- right-click menu ---------------------------------------------------------
    // GNOME can't open a second popup while this one is open, so — like the
    // system menu's submenus — the menu unfolds inline under the server.
    // To add an option, add an entry here: {label, action} (optionally icon).
    _contextItems(h) {
        return [
            {label: h.pinned ? 'Unpin' : 'Pin to top', action: () => this._togglePin(h)},
        ];
    }

    _toggleContextMenu(h, item) {
        const wasOpen = this._openContext === item;
        this._closeContextMenu();
        if (wasOpen)
            return;

        const menu = new St.BoxLayout({orientation: VERTICAL, style_class: 'sshm-context'});
        for (const entry of this._contextItems(h)) {
            const box = new St.BoxLayout({style_class: 'sshm-context-item-box'});
            if (entry.icon)
                box.add_child(new St.Icon({icon_name: entry.icon, icon_size: 16, style_class: 'sshm-context-icon'}));
            box.add_child(new St.Label({text: entry.label, y_align: Clutter.ActorAlign.CENTER}));
            const btn = new St.Button({style_class: 'sshm-context-item', can_focus: true, x_expand: true, child: box});
            btn.connect('clicked', () => {
                this._closeContextMenu();   // hide the menu first, then do the action
                entry.action();
            });
            menu.add_child(btn);
        }
        item.add_child(menu);
        item._context = menu;
        item._row.add_style_pseudo_class('checked');
        this._openContext = item;
        menu.get_first_child()?.grab_key_focus();
    }

    _closeContextMenu() {
        const item = this._openContext;
        this._openContext = null;
        if (!item)
            return;
        item._context?.destroy();
        item._context = null;
        item._row?.remove_style_pseudo_class('checked');
    }

    _filter() {
        const q = this._search.get_text().trim();
        let shown = 0;
        for (const r of this._rows) {
            r.widget.visible = fuzzy(q, r.widget._haystack);
            if (r.widget.visible)
                shown++;
        }
        if (this._rows.length) {
            this._empty.visible = shown === 0;
            this._empty.text = 'No matches.';
        }
    }

    async _refreshStatus() {
        for (const r of this._rows) {
            r.widget._dot.style_class = 'sshm-dot sshm-checking';
        }
        try {
            const out = await run([SSHM, 'status', '--json', '--timeout', '1.5']);
            this._status = JSON.parse(out);
        } catch (e) {
            console.warn(`sshm status: ${e.message}`);
        }
        this._applyStatus();
    }

    _applyStatus() {
        let up = 0;
        for (const r of this._rows) {
            const s = this._status[r.host.alias]?.status ?? 'unknown';
            if (s === 'up')
                up++;
            r.widget._dot.style_class = `sshm-dot sshm-${s}`;
        }
        if (this._rows.length && Object.keys(this._status).length)
            this._subtitle.text = `${this._rows.length} servers · ${up} online`;
    }

    // `sshm open` picks the terminal and "after disconnect" behaviour from the settings;
    // if sshm itself fails, fall back to launching a terminal directly.
    async _openInTerminal(args, fallback) {
        try {
            await run([SSHM, 'open', ...args]);
        } catch (e) {
            console.warn(`sshm open: ${e.message}`);
            spawnTerminal(fallback);
        }
    }

    _connect(h) {
        this.menu.close();
        this._openInTerminal([h.alias], [SSHM, 'connect', '--hold', h.alias]);
    }

    _addServer() {
        this.menu.close();
        const script = `"$0" add; printf '\\nPress Enter to close… '; read _`;
        this._openInTerminal(['--add'], ['sh', '-c', script, SSHM]);
    }

    _openSettings() {
        this.menu.close();
        try {
            this._ext.openPreferences();
        } catch (e) {
            Main.notifyError('SSH Manager', e.message);
        }
    }

    _openConfig() {
        this.menu.close();
        try {
            Gio.AppInfo.launch_default_for_uri(Gio.File.new_for_path(SSH_CONFIG).get_uri(), null);
        } catch (e) {
            Main.notifyError('SSH Manager', e.message);
        }
    }

    async _copyPassword(h) {
        try {
            const pw = (await run([SSHM, 'pass', h.alias, '--print'])).replace(/\n$/, '');
            setClipboard(pw);
            this._toast(`Password for ${h.alias} copied (${PASSWORD_CLEAR_SECONDS} s)`);
            this._later(PASSWORD_CLEAR_SECONDS * 1000, () => {
                St.Clipboard.get_default().get_text(St.ClipboardType.CLIPBOARD, (_c, cur) => {
                    if (cur === pw)
                        setClipboard('');
                });
            });
        } catch (e) {
            Main.notifyError('SSH Manager', e.message);
        }
    }

    // --- updates ----------------------------------------------------------------
    _updateTooltip() {
        const u = this._update;
        switch (u.state) {
        case 'checking': return 'Checking for updates…';
        case 'updating': return 'Updating…';
        case 'available': return `Update available: ${u.behind} new change(s) — click to install`;
        case 'updated': return 'Updated — log out and back in to load the new menu';
        case 'current': return `Up to date (${u.current}) — click to check again`;
        case 'error': return `Update check failed: ${u.error} — click to retry`;
        default: return 'Check for updates';
        }
    }

    _setUpdate(patch) {
        Object.assign(this._update, patch);
        const s = this._update.state;
        const highlight = s === 'available' || s === 'updated';
        this._badge.visible = highlight;
        if (highlight)
            this._updateBtn.add_style_class_name('sshm-accent');
        else
            this._updateBtn.remove_style_class_name('sshm-accent');
        this._updateBtn.child.icon_name = s === 'error'
            ? 'dialog-warning-symbolic' : 'software-update-available-symbolic';
    }

    async _checkUpdate() {
        if (['checking', 'updating', 'updated'].includes(this._update.state))
            return;
        this._setUpdate({state: 'checking'});
        try {
            const st = JSON.parse(await run([SSHM, 'update', '--check', '--json']));
            if (st.error)
                this._setUpdate({state: 'error', error: st.error, checkedAt: Date.now()});
            else
                this._setUpdate({state: st.available ? 'available' : 'current', ...st, checkedAt: Date.now()});
        } catch (e) {
            this._setUpdate({state: 'error', error: e.message, checkedAt: Date.now()});
        }
    }

    async _onUpdateClicked() {
        const u = this._update;
        if (u.state === 'checking' || u.state === 'updating')
            return;
        if (u.state === 'updated') {
            this._toast('Log out and back in to load the new menu');
            return;
        }
        if (u.state !== 'available') {
            await this._checkUpdate();
            this._toast(this._update.state === 'available'
                ? `Update available: ${this._update.behind} new change(s)`
                : this._update.state === 'current' ? 'sshm is up to date' : 'Update check failed');
            return;
        }
        this._setUpdate({state: 'updating'});
        this._toast('Updating sshm…');
        try {
            await run([SSHM, 'update']);
            this._setUpdate({state: 'updated'});
            Main.notify('SSH Manager updated',
                'The command line tool is updated. Log out and back in to load the new menu.');
        } catch (e) {
            this._setUpdate({state: 'error', error: e.message});
            Main.notifyError('SSH Manager: update failed', e.message);
        }
    }

    _toast(msg) {
        this._subtitle.text = msg;
        this._later(2500, () => this._applyStatus());
    }

    destroy() {
        if (this._updateTimer) {
            GLib.source_remove(this._updateTimer);
            this._updateTimer = 0;
        }
        this._hideTooltip();
        this._tooltip?.destroy();
        this._tooltip = null;
        for (const id of this._timeouts)
            GLib.source_remove(id);
        this._timeouts.clear();
        super.destroy();
    }
});

export default class SshmExtension extends Extension {
    enable() {
        this._indicator = new Indicator(this);
        Main.panel.addToStatusArea(this.uuid, this._indicator);
    }

    disable() {
        this._indicator?.destroy();
        this._indicator = null;
    }
}
