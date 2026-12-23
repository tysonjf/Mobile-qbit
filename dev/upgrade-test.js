/*
 * Update test for Mobile-qbit: an update must never leave a browser with a mix of old
 * and new files.
 *
 * qBittorrent lets browsers keep scripts and styles for 12 hours, and ${CACHEID} in
 * their URLs only changes when it restarts. So this opens an old release and then the
 * new version in the same browser profile, in three ways:
 *   update     the page is opened after the update
 *   unknown    the same, but the browser doesn't remember which version it had
 *   closed     the app is closed while it replaces the files it has cached
 * and then compares every script, style and page the browser uses with what qBittorrent
 * serves, and runs the checks of layout-check.js.
 *
 * Usage: node upgrade-test.js [old] [new]
 *   old  tag or commit to update from, default: the latest release before this version
 *   new  tag or commit to update to, default: the working tree
 *
 * Needs qbittorrent-nox (start-qbittorrent.sh) and the git history with its tags. At the
 * end qBittorrent serves the working tree again.
 */

"use strict";

const { execFileSync, execSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { checkLayout } = require("./layout-check.js");

const loadPlaywright = () => {
    try {
        return require("playwright");
    }
    catch {
        // Claude Code cloud environments have a global installation
        return require("/opt/node-tools/node_modules/playwright");
    }
};

const URL_BASE = process.env.URL || "http://127.0.0.1:8080/";
const REPO_DIR = path.dirname(__dirname);
const WORK_DIR = path.join(__dirname, ".cache", "upgrade");
const git = (...args) => execFileSync("git", ["-C", REPO_DIR, ...args], { encoding: "utf8" }).trim();

const latestRelease = () => {
    const version = JSON.parse(fs.readFileSync(path.join(REPO_DIR, "private", "version.json"), "utf8")).version;
    const tag = git("tag", "--list", "v*", "--merged", "HEAD", "--sort=-v:refname").split("\n").find((name) => name !== `v${version}`);
    if (!tag)
        throw new Error("no release tags, fetch them first (git fetch --tags)");
    return tag;
};

const exportVersion = (ref) => {
    const dir = path.join(WORK_DIR, ref.replaceAll("/", "-"));
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    execSync(`git -C "${REPO_DIR}" archive "${ref}" private public translations | tar -x -C "${dir}"`);
    return dir;
};

const serve = async (dir) => {
    const response = await fetch(new URL("api/v2/app/setPreferences", URL_BASE), {
        method: "POST",
        body: new URLSearchParams({ json: JSON.stringify({ alternative_webui_enabled: true, alternative_webui_path: dir }) })
    });
    if (!response.ok)
        throw new Error(`setPreferences: ${response.status}`);
};

// what the browser would use from its cache against what qBittorrent serves now
const findStaleFiles = async () => {
    const urls = new Set(performance.getEntriesByType("resource")
        .map((entry) => entry.name)
        .filter((name) => name.startsWith(location.origin) && /\.(?:css|html|js)(?:\?|$)/.test(name)));
    const stale = [];
    for (const url of urls) {
        const cached = await (await fetch(url, { cache: "force-cache" })).text();
        const served = await (await fetch(url, { cache: "no-store" })).text();
        if (cached !== served)
            stale.push(new URL(url).pathname);
    }
    return stale;
};

(async () => {
    const [oldRef = latestRelease(), newRef] = process.argv.slice(2);
    const oldDir = exportVersion(oldRef);
    const newDir = (newRef === undefined) ? REPO_DIR : exportVersion(newRef);
    const { chromium } = loadPlaywright();
    let failures = 0;

    for (const way of ["update", "unknown", "closed"]) {
        const profile = path.join(WORK_DIR, `profile-${way}`);
        fs.rmSync(profile, { recursive: true, force: true });
        const open = () => chromium.launchPersistentContext(profile, {
            viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true
        });
        const problems = [];

        await serve(oldDir);
        let context = await open();
        let page = await context.newPage();
        await page.goto(URL_BASE);
        await page.waitForTimeout(3000);
        if (way === "unknown")
            await page.evaluate(() => localStorage.removeItem("qbt_mobileQbitVersion"));

        await serve(newDir);
        if (way === "closed") {
            // some of the files are replaced, the rest never arrives
            let count = 0;
            await page.route((url) => /\.(?:css|js)$/.test(url.pathname), (route) => {
                if (route.request().resourceType() !== "fetch")
                    return route.continue();
                ++count;
                return (count <= 7) ? route.continue() : undefined;
            });
        }
        await page.goto(URL_BASE);
        await page.waitForTimeout(5000);
        await context.close();

        context = await open();
        page = await context.newPage();
        page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
        await page.goto(URL_BASE);
        await page.waitForTimeout(5000);
        const stale = await page.evaluate(findStaleFiles);
        if (stale.length > 0)
            problems.push(`old files: ${stale.join(", ")}`);
        problems.push(...await page.evaluate(checkLayout));
        fs.mkdirSync(path.join(__dirname, ".cache", "shots", "upgrade"), { recursive: true });
        await page.screenshot({ path: path.join(__dirname, ".cache", "shots", "upgrade", `${way}.png`) });
        await context.close();

        failures += problems.length;
        console.log(`${oldRef} to ${newRef ?? "the working tree"}, ${way}: ${(problems.length > 0) ? problems.join(" | ") : "ok"}`);
    }

    await serve(REPO_DIR);
    process.exit((failures > 0) ? 1 : 0);
})();
