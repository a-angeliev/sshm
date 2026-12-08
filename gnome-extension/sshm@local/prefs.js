// SSH Manager — settings window (Extensions app / ⚙ button in the menu).
// Settings live in sshm's own file (~/.config/sshm/settings.json) and are read and
// written through the CLI, so the menu, the terminal and this window always agree.

import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const SSHM = GLib.find_program_in_path('sshm') ??
    GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin', 'sshm']);

function sshm(...args) {
    const proc = Gio.Subprocess.new([SSHM, ...args],
        Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
    const [, out, err] = proc.communicate_utf8(null, null);
    if (!proc.get_successful())
        throw new Error((err ?? '').trim() || `sshm ${args.join(' ')} failed`);
    return out;
}

function comboRow({title, subtitle, items, current, onChange}) {
    const row = new Adw.ComboRow({
        title,
        subtitle,
        model: Gtk.StringList.new(items.map(i => i.name)),
        selected: Math.max(0, items.findIndex(i => i.id === current)),
    });
    // connected after the initial selection, so opening the window never saves anything
    row.connect('notify::selected', () => onChange(items[row.selected].id));
    return row;
}

export default class SshmPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        window.set_default_size(620, 720);
        const page = new Adw.PreferencesPage({title: 'Settings', icon_name: 'preferences-system-symbolic'});
        window.add(page);

        let info, settings;
        try {
            info = JSON.parse(sshm('terminals', '--json'));
            settings = JSON.parse(sshm('set', '--json'));
        } catch (e) {
            const group = new Adw.PreferencesGroup({
                title: 'Cannot read the sshm settings',
                description: `${e.message}\n\nIs sshm installed? Try running "sshm doctor" in a terminal.`,
            });
            page.add(group);
            return;
        }

        const toast = msg => window.add_toast(new Adw.Toast({title: msg, timeout: 2}));
        const save = (key, value) => {
            try {
                sshm('set', key, value);
                toast('Saved');
                return true;
            } catch (e) {
                toast(e.message);
                return false;
            }
        };

        // --- opening connections ---------------------------------------------------
        const open = new Adw.PreferencesGroup({
            title: 'Opening connections',
            description: 'Used when you click a server in the menu. Your system-wide default terminal is not changed.',
        });
        page.add(open);

        const terminals = [
            {id: 'default', name: `System default (${info.default?.name ?? 'none found'})`},
            ...info.terminals.filter(t => t.installed),
        ];
        if (!terminals.some(t => t.id === info.terminal)) {
            const t = info.terminals.find(x => x.id === info.terminal);
            terminals.push({id: info.terminal, name: `${t?.name ?? info.terminal} (not installed)`});
        }
        open.add(comboRow({
            title: 'Terminal',
            subtitle: 'The app the connection opens in',
            items: terminals,
            current: info.terminal,
            onChange: id => save('terminal', id),
        }));

        const loginShell = GLib.path_get_basename(info.login_shell || 'shell');
        const after = [
            {id: 'close', name: 'Close the window'},
            {id: 'shell', name: `Stay open in my shell (${loginShell})`},
            // the login shell is already offered above
            ...info.shells.filter(s => s.path && s.id !== loginShell)
                .map(s => ({id: s.id, name: `Stay open in ${s.id}`})),
        ];
        open.add(comboRow({
            title: 'When the connection ends',
            subtitle: 'Close the window, or return to a local shell in it',
            items: after,
            current: info.after_disconnect,
            onChange: id => save('after_disconnect', id),
        }));

        // --- list --------------------------------------------------------------------
        const list = new Adw.PreferencesGroup({title: 'Server list'});
        page.add(list);
        list.add(comboRow({
            title: 'Sort order',
            subtitle: 'Favorites ★ are always first',
            items: [{id: 'recent', name: 'Recently used first'}, {id: 'alpha', name: 'Alphabetical'}],
            current: settings.sort,
            onChange: id => save('sort', id),
        }));

        // --- tag colors --------------------------------------------------------------
        const tags = new Adw.PreferencesGroup({
            title: 'Tag colors',
            description: 'Comma-separated words, case doesn\'t matter. Variants like "prod-eu" or "dev2" match too. ' +
                'All other tags are purple. Press Enter (or ✓) to save.',
        });
        page.add(tags);

        for (const [key, title] of [['prod_tags', 'Production tags (red)'], ['dev_tags', 'Development tags (green)']]) {
            const row = new Adw.EntryRow({title, text: settings[key].join(', '), show_apply_button: true});
            row.connect('apply', () => {
                const words = row.text.split(',').map(w => w.trim()).filter(Boolean);
                if (!words.length) {
                    toast('Enter at least one word, or use ↺ to restore the defaults');
                    return;
                }
                save(key, words.join(','));
            });
            const reset = new Gtk.Button({
                icon_name: 'edit-undo-symbolic',
                tooltip_text: 'Restore the default list',
                valign: Gtk.Align.CENTER,
                css_classes: ['flat'],
            });
            reset.connect('clicked', () => {
                if (!save(key, 'default'))
                    return;
                try {
                    row.text = JSON.parse(sshm('set', '--json'))[key].join(', ');
                } catch (e) {
                    toast(e.message);
                }
            });
            row.add_suffix(reset);
            tags.add(row);
        }
    }
}
