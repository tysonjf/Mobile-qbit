/*
 * Bittorrent Client using Qt and libtorrent.
 * Copyright (C) 2024  sledgehammer999 <hammered999@gmail.com>
 *
 * This program is free software; you can redistribute it and/or
 * modify it under the terms of the GNU General Public License
 * as published by the Free Software Foundation; either version 2
 * of the License, or (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program; if not, write to the Free Software
 * Foundation, Inc., 51 Franklin Street, Fifth Floor, Boston, MA  02110-1301, USA.
 *
 * In addition, as a special exception, the copyright holders give permission to
 * link this program with the OpenSSL project's "OpenSSL" library (or with
 * modified versions of it that use the same license as the "OpenSSL" library),
 * and distribute the linked executables. You must obey the GNU General Public
 * License in all respects for all of the code used other than "OpenSSL".  If you
 * modify file(s), you may extend this exception to your version of the file(s),
 * but you are not obligated to do so. If you do not wish to do so, delete this
 * exception statement from your version.
 */

"use strict";

window.qBittorrent ??= {};
window.qBittorrent.ColorScheme ??= (() => {
    const exports = () => {
        return {
            getSkin,
            setSkin,
            skins,
            update,
        };
    };

    const colorSchemeQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const clientData = window.parent.qBittorrent.ClientData;

    // Skins (style.css): each has its own colors and is either light or dark, whatever the
    // color scheme is set to. Saved in this browser, so every device can have its own.
    const SKIN_KEY = "qbt_mobileSkin";
    const skins = Object.freeze({
        midnight: { isDark: true },
        ocean: { isDark: true },
        grape: { isDark: true },
        forest: { isDark: true },
        sand: { isDark: false }
    });

    // "" is the default look, which follows the color scheme
    const getSkin = () => {
        try {
            const skin = localStorage.getItem(SKIN_KEY) ?? "";
            return Object.hasOwn(skins, skin) ? skin : "";
        }
        catch {
            return "";
        }
    };

    const setSkin = (skin) => {
        try {
            if (skin === "")
                localStorage.removeItem(SKIN_KEY);
            else
                localStorage.setItem(SKIN_KEY, skin);
        }
        catch (error) {
            console.error(error);
        }
        update();
    };

    const update = () => {
        const root = document.documentElement;
        const skin = getSkin();
        if (skin !== "") {
            root.dataset.skin = skin;
            root.classList.toggle("dark", skins[skin].isDark);
            return;
        }
        delete root.dataset.skin;

        const colorScheme = clientData.get("color_scheme");
        const validScheme = (colorScheme === "light") || (colorScheme === "dark");
        const isDark = colorSchemeQuery.matches;
        root.classList.toggle("dark", ((!validScheme && isDark) || (colorScheme === "dark")));
    };

    colorSchemeQuery.addEventListener("change", update);
    // changed in the main window or in another tab
    window.addEventListener("storage", (event) => {
        if (event.key === SKIN_KEY)
            update();
    });
    // Apply immediately: framed windows already have parent's ClientData loaded;
    // main window falls back to system preference until client.js calls update() after fetch
    update();

    return exports();
})();
Object.freeze(window.qBittorrent.ColorScheme);
