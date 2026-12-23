/*
 * Bittorrent Client using Qt and libtorrent.
 * Copyright (C) 2019-2024  Mike Tzou (Chocobo1)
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

// "Keep me logged in" (Mobile-qbit): qBittorrent forgets every login when it restarts and when
// the session timeout passes without requests, e.g. while the phone is locked. The username and
// password are saved in this browser and sent again when the login page shows up.
// Logging out forgets them (mocha-init.js).
//
// They are saved encrypted: the encrypted login is in localStorage, its key in IndexedDB. The key
// is not extractable, so scripts can use it but can't read it. Browsers only offer this on
// secure pages (HTTPS or localhost). Elsewhere nothing is saved and the check box stays hidden.
const SAVED_LOGIN_KEY = "qbt_mobileSavedLogin";
const KEY_DATABASE = "qbt_mobileSavedLogin";
const KEY_STORE = "keys";
// The time of this tab's last login. The login page showing up again right after a login means
// that the browser didn't keep qBittorrent's cookie: logging in again would reload forever.
const LAST_LOGIN_KEY = "qbt_mobileLastLogin";
const LOGIN_LOOP_TIME = 10000;
// A server that can't be reached may not refuse the connection, but never answer
const LOGIN_TIMEOUT = 15000;
// The browser's key storage may never answer either (seen in Safari), logging in goes on without it
const KEY_STORE_TIMEOUT = 3000;

const canSaveLogin = () => window.isSecureContext && (window.crypto?.subtle !== undefined) && (window.indexedDB !== undefined);

// Runs one request on the store of the encryption key and returns its result
const accessKeyStore = (mode, makeRequest) => new Promise((resolve, reject) => {
    setTimeout(() => {
        reject(new Error("The key storage doesn't answer"));
    }, KEY_STORE_TIMEOUT);
    const openRequest = indexedDB.open(KEY_DATABASE, 1);
    openRequest.onupgradeneeded = () => {
        openRequest.result.createObjectStore(KEY_STORE);
    };
    openRequest.onerror = () => {
        reject(openRequest.error);
    };
    openRequest.onsuccess = () => {
        const database = openRequest.result;
        const transaction = database.transaction(KEY_STORE, mode);
        const request = makeRequest(transaction.objectStore(KEY_STORE));
        transaction.oncomplete = () => {
            database.close();
            resolve(request.result);
        };
        transaction.onabort = () => {
            database.close();
            reject(transaction.error);
        };
    };
});

const readSavedLogin = async () => {
    try {
        const saved = JSON.parse(localStorage.getItem(SAVED_LOGIN_KEY));
        if ((saved === null) || !canSaveLogin())
            return null;

        const key = await accessKeyStore("readonly", (store) => store.get("key"));
        const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(saved.iv) }, key, new Uint8Array(saved.data));
        const savedLogin = JSON.parse(new TextDecoder().decode(decrypted));
        if ((typeof savedLogin?.username === "string") && (typeof savedLogin?.password === "string"))
            return savedLogin;
    }
    catch (err) {
        console.error(err);
    }
    return null;
};

const forgetSavedLogin = () => {
    try {
        localStorage.removeItem(SAVED_LOGIN_KEY);
    }
    catch (err) {
        console.error(err);
    }
};

const writeSavedLogin = async (savedLogin) => {
    try {
        // a new key every time, the old one is overwritten
        const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, new TextEncoder().encode(JSON.stringify(savedLogin)));
        await accessKeyStore("readwrite", (store) => store.put(key, "key"));
        localStorage.setItem(SAVED_LOGIN_KEY, JSON.stringify({ iv: [...iv], data: [...new Uint8Array(data)] }));
    }
    catch (err) {
        console.error(err);
        forgetSavedLogin();
    }
};

const isRightAfterLogin = () => {
    try {
        return (Date.now() - Number(sessionStorage.getItem(LAST_LOGIN_KEY))) < LOGIN_LOOP_TIME;
    }
    catch (err) {
        console.error(err);
        return true;
    }
};

const showMessage = (text) => {
    document.getElementById("error_msg").textContent = text;
};

const setLoginRunning = (running) => {
    const button = document.getElementById("loginButton");
    button.disabled = running;
    button.value = running ? "QBT_TR(Logging in...)QBT_TR[CONTEXT=Login]" : "QBT_TR(Login)QBT_TR[CONTEXT=Login]";
};

const login = async (username, password, keepLoggedIn) => {
    showMessage(""); // clear previous error
    setLoginRunning(true);

    let response;
    let responseText;
    // (not AbortSignal.timeout(), older browsers don't have it)
    const abortController = new AbortController();
    const timeout = setTimeout(() => {
        abortController.abort();
    }, LOGIN_TIMEOUT);
    try {
        response = await fetch("api/v2/auth/login", {
            method: "POST",
            body: new URLSearchParams({
                username: username,
                password: password
            }),
            signal: abortController.signal
        });
        responseText = await response.text();
    }
    catch (err) {
        console.error(err);
        showMessage("QBT_TR(Unable to log in, server is probably unreachable.)QBT_TR[CONTEXT=Login]");
        setLoginRunning(false);
        return;
    }
    finally {
        clearTimeout(timeout);
    }

    if (response.ok) {
        if (keepLoggedIn && canSaveLogin())
            await writeSavedLogin({ username: username, password: password });
        else
            forgetSavedLogin();
        try {
            sessionStorage.setItem(LAST_LOGIN_KEY, Date.now());
        }
        catch (err) {
            console.error(err);
        }

        location.replace(location); // redirect
        location.reload(true);
        return;
    }

    setLoginRunning(false);
    if (response.status === 401) {
        // wrong username or password: the saved ones are outdated
        forgetSavedLogin();
        showMessage("QBT_TR(Invalid Username or Password.)QBT_TR[CONTEXT=Login]");
        document.getElementById("password").select();
    }
    else if (response.status === 403) {
        showMessage(`QBT_TR(Too many failed logins. Try again later.)QBT_TR[CONTEXT=Login]\nQBT_TR(Server response:)QBT_TR[CONTEXT=Login] ${responseText}`);
    }
    else {
        // e.g. a proxy in front of qBittorrent that can't reach it
        showMessage(`QBT_TR(Unable to log in, server is probably unreachable.)QBT_TR[CONTEXT=Login]\nQBT_TR(Server response:)QBT_TR[CONTEXT=Login] ${response.status} ${response.statusText}`);
    }
};

const submitLoginForm = (event) => {
    event.preventDefault();
    if (document.getElementById("loginButton").disabled)
        return;

    // the password stays in the box, so that a failed login can be tried again
    login(document.getElementById("username").value, document.getElementById("password").value, document.getElementById("keepLoggedIn").checked);
};

document.addEventListener("DOMContentLoaded", async () => {
    const loginForm = document.getElementById("loginform");
    loginForm.method = "POST";
    loginForm.addEventListener("submit", submitLoginForm);
    // back from the browser's page cache: a login from before isn't running anymore
    window.addEventListener("pageshow", (event) => {
        if (event.persisted)
            setLoginRunning(false);
    });

    if (isRightAfterLogin())
        showMessage("QBT_TR(The login was lost right away. Try again, or allow cookies for this page.)QBT_TR[CONTEXT=Login]");

    if (!canSaveLogin())
        return;
    document.getElementById("keepLoggedInRow").hidden = false;

    const savedLogin = await readSavedLogin();
    if (savedLogin === null)
        return;

    // filled in, so that the login button works if this login fails, e.g. while offline
    document.getElementById("username").value = savedLogin.username;
    document.getElementById("password").value = savedLogin.password;
    document.getElementById("keepLoggedIn").checked = true;
    if (!isRightAfterLogin())
        login(savedLogin.username, savedLogin.password, true);
});
