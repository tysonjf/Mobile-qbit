/*
 * Login test for Mobile-qbit: whatever the server answers, the login page says so and
 * keeps the password in the box.
 *
 * Uses the second qbittorrent-nox (the "peer" of start-qbittorrent.sh, port 8081): it
 * needs a login during the test, and serves the WebUI of the working tree.
 *
 * Usage: node login-test.js
 *   URL=...      WebUI address of the second qbittorrent-nox, default http://127.0.0.1:8081/
 */

"use strict";

const fs = require("node:fs");
const path = require("node:path");

const loadPlaywright = () => {
    try {
        return require("playwright");
    }
    catch {
        // Claude Code cloud environments have a global installation
        return require("/opt/node-tools/node_modules/playwright");
    }
};

const URL_BASE = process.env.URL || "http://127.0.0.1:8081/";
const USERNAME = "admin";
const PASSWORD = "mobile-qbit-test";
const UNREACHABLE = /server is probably unreachable/;

const setPreferences = async (preferences, headers = {}) => {
    const response = await fetch(new URL("api/v2/app/setPreferences", URL_BASE), {
        method: "POST",
        headers: headers,
        body: new URLSearchParams({ json: JSON.stringify(preferences) })
    });
    if (!response.ok)
        throw new Error(`setPreferences: ${response.status}`);
};

const cases = [
    { name: "never-answers", answer: () => {}, wait: 16000, message: UNREACHABLE },
    { name: "no-connection", answer: (route) => route.abort("internetdisconnected"), message: UNREACHABLE },
    { name: "proxy-error", answer: (route) => route.fulfill({ status: 502, body: "Bad Gateway" }), message: UNREACHABLE },
    { name: "banned", answer: (route) => route.fulfill({ status: 403, body: "Your IP address has been banned" }), message: /Too many failed logins/ },
    { name: "wrong-password", password: "wrong", message: /Invalid Username or Password/ },
    { name: "no-cookie", answer: (route) => route.fulfill({ status: 204 }), message: /login was lost right away/, isReloaded: true },
    { name: "login", isLoggedIn: true },
    { name: "login-saved", isLoggedIn: true, keep: true },
    // Safari's key storage sometimes never answers
    { name: "login-no-key-storage", isLoggedIn: true, keep: true, wait: 6000, init: () => { IDBFactory.prototype.open = () => ({}); } }
];

(async () => {
    const outDir = path.join(__dirname, ".cache", "shots", "login");
    fs.mkdirSync(outDir, { recursive: true });
    await setPreferences({
        alternative_webui_enabled: true,
        alternative_webui_path: path.dirname(__dirname),
        bypass_local_auth: false,
        web_ui_password: PASSWORD,
        web_ui_username: USERNAME
    });

    const { chromium } = loadPlaywright();
    const browser = await chromium.launch();
    let failures = 0;
    for (const { name, answer, init, isLoggedIn = false, isReloaded = false, keep = false, message, password = PASSWORD, wait = 2500 } of cases) {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
        const page = await context.newPage();
        const problems = [];
        page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
        if (init)
            await page.addInitScript(init);
        if (answer)
            await page.route("**/api/v2/auth/login", answer);

        await page.goto(URL_BASE);
        await page.fill("#username", USERNAME);
        await page.fill("#password", password);
        if (keep)
            await page.check("#keepLoggedIn");
        await page.tap("#loginButton");
        if (name === "never-answers") {
            await page.waitForTimeout(500);
            if (await page.inputValue("#loginButton") !== "Logging in...")
                problems.push("nothing shows that the login is running");
        }
        await page.waitForTimeout(wait);
        await page.screenshot({ path: path.join(outDir, `${name}.png`) });

        const state = await page.evaluate(() => ({
            button: document.getElementById("loginButton")?.disabled,
            isLoggedIn: document.getElementById("mobileMenuButton") !== null,
            message: document.getElementById("error_msg")?.textContent ?? "",
            password: document.getElementById("password")?.value
        }));
        if (state.isLoggedIn !== isLoggedIn)
            problems.push(isLoggedIn ? `not logged in: "${state.message}"` : "logged in");
        if (!isLoggedIn) {
            if (!message.test(state.message))
                problems.push(`wrong message: "${state.message}"`);
            if (state.button)
                problems.push("the button stays disabled");
            if (!isReloaded && (state.password !== password))
                problems.push("the password is gone");
        }
        failures += problems.length;
        console.log(`${name}: ${(problems.length > 0) ? problems.join(" | ") : "ok"}`);
        await context.close();
    }
    await browser.close();

    // without a login again, as the other tests expect it
    const response = await fetch(new URL("api/v2/auth/login", URL_BASE), {
        method: "POST",
        body: new URLSearchParams({ username: USERNAME, password: PASSWORD })
    });
    await setPreferences({ bypass_local_auth: true }, { Cookie: response.headers.get("set-cookie").split(";")[0] });
    process.exit((failures > 0) ? 1 : 0);
})();
