/*
 * Layout checks for Mobile-qbit, run in the page by tour.js at every screenshot.
 *
 * Returns the problems of the phone layout as an array of strings (empty: fine):
 *  - gaps or overlaps between the header, the page and the status bar
 *  - blank space below the panels of a tab
 *  - controls covered by something else, unless a window, a menu or the filters
 *    drawer is open on top of them
 *  - windows and menus that reach out of the screen
 *  - controls in the strip that iOS keeps for the home indicator
 *
 * The function is turned into text and evaluated in the page, so it can't use anything
 * outside of itself. MooTools replaces Array.from() there: no second argument.
 */

"use strict";

const checkLayout = () => {
    if (!window.matchMedia("(width <= 767px), (pointer: coarse) and (height <= 500px)").matches)
        return [];

    const problems = [];
    const rectOf = (selector) => document.querySelector(selector)?.getBoundingClientRect();
    const isShown = (element) => element.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    const describe = (element) => {
        const id = (element.id !== "") ? `#${element.id}` : "";
        const classes = (typeof element.className === "string") ? element.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
        const parent = ((id === "") && (element.closest("[id]") !== null)) ? `#${element.closest("[id]").id} ` : "";
        return `${parent}${element.localName}${id}${(classes !== "") ? `.${classes}` : ""}`;
    };

    /* Header, page and status bar */

    const header = rectOf("#desktopHeader");
    const page = rectOf("#pageWrapper");
    const footer = rectOf("#desktopFooterWrapper");
    if ((header === undefined) || (page === undefined) || (footer === undefined))
        return []; // another page, e.g. the login page

    const compare = (name, actual, expected, tolerance) => {
        if (Math.abs(actual - expected) > tolerance)
            problems.push(`${name}: ${Math.round(actual)}px instead of ${Math.round(expected)}px`);
    };
    const footerTop = (footer.height > 0) ? footer.top : window.innerHeight;
    compare("top of the header", header.top, 0, 1);
    compare("top of the page (bottom of the header)", page.top, header.bottom, 1);
    compare("bottom of the page (top of the status bar)", page.bottom, footerTop, 3);
    if (footer.height > 0)
        compare("bottom of the status bar", footer.bottom, window.innerHeight, 1);

    // the panels of the open tab fill the page
    let panelsBottom = 0;
    for (const panel of document.querySelectorAll("#pageWrapper .panelWrapper, #pageWrapper .panel")) {
        const rect = panel.getBoundingClientRect();
        const isInPage = (rect.right > 0) && (rect.left < window.innerWidth);
        if (isShown(panel) && isInPage && (rect.height > 0) && (panel.closest("#filtersColumn, .mobileOpen") === null))
            panelsBottom = Math.max(panelsBottom, rect.bottom);
    }
    if (panelsBottom > 0)
        compare("bottom of the panels", panelsBottom, page.bottom, 4);

    /* Controls */

    const LAYERS = ".mocha, .contextMenu, #contextMenuBackdrop, #modalOverlay, #mobileBackdrop, #desktopNavbar.mobileOpen, #filtersColumn, dialog, .vsb-menu";
    const bottomInset = Number.parseFloat(window.getComputedStyle(document.getElementById("desktopFooterWrapper")).paddingBottom) || 0;

    // the part of an element that isn't scrolled or cut off
    const visibleRect = (element) => {
        const rect = element.getBoundingClientRect();
        const visible = { left: Math.max(rect.left, 0), top: Math.max(rect.top, 0), right: Math.min(rect.right, window.innerWidth), bottom: Math.min(rect.bottom, window.innerHeight) };
        for (let parent = element.parentElement; (parent !== null) && (parent !== document.body); parent = parent.parentElement) {
            const style = window.getComputedStyle(parent);
            if ((style.overflowX !== "visible") || (style.overflowY !== "visible")) {
                const clip = parent.getBoundingClientRect();
                visible.left = Math.max(visible.left, clip.left);
                visible.top = Math.max(visible.top, clip.top);
                visible.right = Math.min(visible.right, clip.right);
                visible.bottom = Math.min(visible.bottom, clip.bottom);
            }
            if (style.position === "fixed")
                break;
        }
        return visible;
    };

    const covered = new Map();
    for (const control of document.querySelectorAll("button, a, input, select, textarea, th, summary, [role='button'], [role='tab'], #desktopFooter td")) {
        if (!isShown(control) || (window.getComputedStyle(control).pointerEvents === "none"))
            continue;

        const { left, top, right, bottom } = visibleRect(control);
        if (((right - left) < 8) || ((bottom - top) < 8))
            continue;
        // mostly scrolled out: what is left may only be the edge that touches its neighbour
        const { height, width } = control.getBoundingClientRect();
        if (((right - left) < (width * 0.6)) || ((bottom - top) < (height * 0.6)))
            continue;

        // (menus scroll through that strip, their last entry ends above it)
        const x = (left + right) / 2;
        const y = (top + bottom) / 2;
        if ((bottomInset > 0) && (y > (window.innerHeight - bottomInset)) && (control.closest("#pageWrapper, #desktopFooterWrapper") !== null) && (control.closest(".contextMenu") === null))
            problems.push(`${describe(control)} is in the strip of the home indicator`);

        const hit = document.elementFromPoint(x, y);
        if ((hit === null) || control.contains(hit) || hit.contains(control))
            continue;
        if ([...(control.labels ?? [])].some((label) => label.contains(hit)))
            continue;
        // an open window or menu may cover what is below it, but not itself
        const layer = hit.closest(LAYERS);
        if ((layer !== null) && !layer.contains(control))
            continue;

        const by = describe(hit);
        if (!covered.has(by))
            covered.set(by, []);
        covered.get(by).push(describe(control));
    }
    for (const [by, controls] of covered)
        problems.push(`${by} covers ${controls.slice(0, 3).join(", ")}${(controls.length > 3) ? ` and ${controls.length - 3} more` : ""}`);

    /* Windows and menus */

    for (const layer of document.querySelectorAll(".mocha, .contextMenu")) {
        const rect = layer.getBoundingClientRect();
        if (!isShown(layer) || (rect.width === 0) || (rect.height === 0) || (rect.left <= -1000) || (rect.top <= -1000))
            continue;
        if ((rect.left < -1) || (rect.top < -1) || (rect.right > (window.innerWidth + 1)) || (rect.bottom > (window.innerHeight + 1)))
            problems.push(`${describe(layer)} reaches out of the screen`);
    }

    return problems;
};

module.exports = { checkLayout };
