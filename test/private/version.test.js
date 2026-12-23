/*
 * MIT License
 * Copyright (C) 2026  Mobile-qbit contributors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */

import { expect, test } from "vitest";

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const repoDir = join(import.meta.dirname, "..", "..");

// Browsers keep scripts and styles for hours. Without the version in every URL a browser
// can mix the files of two releases, see tools/bump-version.py.
test("Every ${CACHEID} is followed by the version", () => {
    const { version } = JSON.parse(readFileSync(join(repoDir, "private", "version.json"), "utf8"));
    const stamp = `\${CACHEID}_${version.replaceAll(".", "_")}`;
    const wrong = [];
    for (const folder of ["private", "public"]) {
        for (const file of readdirSync(join(repoDir, folder), { recursive: true })) {
            if (!/\.(?:html|js)$/.test(file))
                continue;
            const text = readFileSync(join(repoDir, folder, file), "utf8");
            for (const [found] of text.matchAll(/\$\{CACHEID\}\w*/g)) {
                if (found !== stamp)
                    wrong.push(`${folder}/${file}: ${found}`);
            }
        }
    }
    expect(wrong, "run python3 tools/bump-version.py --stamp").toEqual([]);
});
