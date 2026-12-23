/*
 * Screenshot tour for Mobile-qbit.
 *
 * Opens the WebUI in Chromium for every scenario of a scenario file, runs its
 * steps and takes screenshots. Reports JavaScript errors, failed steps, horizontal
 * overflow of the page and, at every screenshot, the problems layout-check.js finds
 * (covered controls, blank gaps...).
 *
 * Usage:
 *   node tour.js <scenarios.json> [sizes] [name filter]
 *     sizes: comma separated, default "390x844" (phone). Widths below 800px or
 *            heights below 500px get a touch screen (isMobile, hasTouch).
 *     name filter: regular expression matched against the scenario names
 *
 *   SCHEME=dark  use the dark color scheme
 *   TOUCH=1      a touch screen at every size (e.g. a tablet in landscape),
 *   TOUCH=0      at none
 *   REDUCED_MOTION=1  prefer reduced motion
 *   IOS=1        the styles of the app on an iPhone's home screen (space for the home
 *                indicator and the rounded corners), which other browsers don't apply
 *   URL=...      WebUI address, default http://127.0.0.1:8080/
 *
 * Screenshots go to dev/.cache/shots/<size>/<scenario>[-<shot>].png
 *
 * Scenario file: an array of { "name": "...", "steps": [ ... ] }. A scenario
 * may also set "url" (page to open) and "dialogs": "accept" (answer alert,
 * confirm and prompt dialogs with OK instead of Cancel). Steps:
 *   { "route": [from, to] }     requests of the page to URLs starting with
 *                               "from" go to "to" + the rest of the URL instead
 *   { "click": selector }       mouse click
 *   { "tap": selector }         touch tap
 *   { "tapxy": [x, y] }         touch tap at a position
 *   { "drag": [selector, dx, dy, ox, oy] }
 *                               touch drag by dx, dy, starting in the middle of
 *                               the element, moved by ox, oy (optional)
 *   { "longpress": selector }   touch and hold for 800ms
 *   "frame": selector           in a "tap" or "longpress" step: the element is in
 *                               this iframe, e.g. "iframe[src*='addtorrent.html']"
 *   { "js": "code" }            run code in the page
 *   { "eval": "code" }          run code and print its result
 *   { "fill": [selector, text] }
 *   { "press": key }            press a key, e.g. "Tab", "Shift+Tab", "Enter"
 *   { "files": [selector, file, ...] }
 *   { "resize": [width, height] } or { "resize": "rotate" }
 *                               the size at the start comes back after the scenario
 *   { "wait": ms }
 *   { "shot": true | "suffix" }
 *
 * In "js", "eval" and "files", "$TORRENTS" is replaced by the path of
 * dev/.cache/torrents, "$CACHE" by dev/.cache and "$REPO" by the repository.
 */

"use strict";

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

(async () => {
    const [scenarioFile, sizesArg = "390x844", filter] = process.argv.slice(2);
    if (!scenarioFile) {
        console.error("Usage: node tour.js <scenarios.json> [sizes] [name filter]");
        process.exit(1);
    }

    const { chromium } = loadPlaywright();
    const expand = (text) => text
        .replaceAll("$TORRENTS", path.join(__dirname, ".cache", "torrents"))
        .replaceAll("$CACHE", path.join(__dirname, ".cache"))
        .replaceAll("$REPO", path.dirname(__dirname));
    const scenarios = JSON.parse(fs.readFileSync(scenarioFile, "utf8"))
        .filter((scenario) => !filter || new RegExp(filter).test(scenario.name));
    const browser = await chromium.launch();
    let failures = 0;

    for (const size of sizesArg.split(",")) {
        const [width, height] = size.split("x").map(Number);
        const touch = (process.env.TOUCH === undefined) ? ((width < 800) || (height < 500)) : (process.env.TOUCH === "1");
        const outDir = path.join(__dirname, ".cache", "shots", size);
        fs.mkdirSync(outDir, { recursive: true });
        const context = await browser.newContext({
            viewport: { width, height },
            deviceScaleFactor: touch ? 2 : 1,
            isMobile: touch,
            hasTouch: touch,
            colorScheme: process.env.SCHEME || "light",
            reducedMotion: process.env.REDUCED_MOTION ? "reduce" : "no-preference"
        });

        for (const scenario of scenarios) {
            const page = await context.newPage();
            const problems = [];
            page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
            page.on("dialog", (dialog) => {
                console.log(`  ${scenario.name}: ${dialog.type()} "${dialog.message().replaceAll("\n", " ")}"`);
                return (scenario.dialogs === "accept") ? dialog.accept() : dialog.dismiss();
            });
            for (const step of scenario.steps.filter((step) => step.route)) {
                const [from, to] = step.route;
                await page.route((url) => url.href.startsWith(from), async (route) => {
                    const response = await route.fetch({ url: to + route.request().url().slice(from.length) });
                    await route.fulfill({ response });
                });
            }
            if (process.env.IOS) {
                await page.route(/\/css\/mobile\.css/, async (route) => {
                    const response = await route.fetch();
                    const body = (await response.text())
                        .replaceAll("@supports (-webkit-touch-callout: none)", "@supports (display: block)")
                        .replaceAll("(display-mode: standalone) and ", "");
                    await route.fulfill({ response, body });
                });
            }
            await page.goto(scenario.url || process.env.URL || "http://127.0.0.1:8080/", { waitUntil: "load" });
            await page.mouse.move(width - 2, height - 2).catch(() => {});
            await page.waitForTimeout(scenario.initialWait ?? 2000);

            for (const step of scenario.steps) {
                const locate = (selector) => (step.frame ? page.frameLocator(step.frame) : page).locator(selector).first();
                try {
                    if (step.click)
                        await page.click(step.click, { timeout: 4000 });
                    if (step.tap)
                        await locate(step.tap).tap({ timeout: 4000 });
                    if (step.tapxy)
                        await page.touchscreen.tap(step.tapxy[0], step.tapxy[1]);
                    if (step.js)
                        await page.evaluate(expand(step.js));
                    if (step.fill)
                        await page.fill(step.fill[0], step.fill[1]);
                    if (step.press)
                        await page.keyboard.press(step.press);
                    if (step.files)
                        await page.setInputFiles(step.files[0], step.files.slice(1).map(expand));
                    if (step.longpress) {
                        // lists that refresh (e.g. the Torrent Creator) can replace the element meanwhile
                        let box = null;
                        for (let attempt = 0; (box === null) && (attempt < 3); ++attempt) {
                            await locate(step.longpress).scrollIntoViewIfNeeded({ timeout: 4000 }).catch(() => {});
                            box = await locate(step.longpress).boundingBox({ timeout: 4000 });
                        }
                        if (box === null)
                            throw new Error(`${step.longpress} is not visible`);
                        const x = box.x + Math.min(box.width / 2, 60);
                        const y = box.y + (box.height / 2);
                        const cdp = await context.newCDPSession(page);
                        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
                        await page.waitForTimeout(800);
                        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
                    }
                    if (step.drag) {
                        const [selector, dx, dy, ox = 0, oy = 0] = step.drag;
                        const box = await page.locator(selector).first().boundingBox({ timeout: 4000 });
                        if (box === null)
                            throw new Error(`${selector} is not visible`);
                        const x = box.x + (box.width / 2) + ox;
                        const y = box.y + (box.height / 2) + oy;
                        const cdp = await context.newCDPSession(page);
                        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
                        for (let i = 1; i <= 10; ++i) {
                            await page.waitForTimeout(16);
                            await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + ((dx * i) / 10), y: y + ((dy * i) / 10) }] });
                        }
                        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
                    }
                    if (step.resize) {
                        const { width: w, height: h } = page.viewportSize();
                        const [newWidth, newHeight] = (step.resize === "rotate") ? [h, w] : step.resize;
                        await page.setViewportSize({ width: newWidth, height: newHeight });
                    }
                    if (step.wait)
                        await page.waitForTimeout(step.wait);
                    if (step.eval)
                        console.log(`  ${scenario.name}: ${JSON.stringify(await page.evaluate(expand(step.eval)))}`);
                    if (step.shot) {
                        const found = await page.evaluate(checkLayout);
                        problems.push(...found.map((problem) => `layout${(step.shot === true) ? "" : ` (${step.shot})`}: ${problem}`));
                        const suffix = (step.shot === true) ? "" : `-${step.shot}`;
                        await page.screenshot({ path: path.join(outDir, `${scenario.name}${suffix}.png`) });
                    }
                }
                catch (error) {
                    problems.push(`step ${JSON.stringify(step).slice(0, 80)}: ${error.message.split("\n")[0]}`);
                }
            }

            const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
            if (overflow > 0)
                problems.push(`page is ${overflow}px wider than the screen`);

            failures += problems.length;
            console.log(`[${size}] ${scenario.name}: ${(problems.length > 0) ? problems.join(" | ") : "ok"}`);
            await page.close();
        }
        await context.close();
    }

    await browser.close();
    process.exit((failures > 0) ? 1 : 0);
})();
