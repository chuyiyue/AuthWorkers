import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
    activeNavRoute,
    backTargetFor,
    enteFlowBackTarget,
    homeRoute,
    navDestinations,
} from "../src/components/auth-workers/navigation";

/**
 * The hierarchy the brief asks for, asserted as data: home is the code list,
 * settings hangs off home, and the three maintenance screens hang off settings.
 */

test("home is the code list", () => {
    expect(homeRoute).toBe("/vault");
});

test("the menu destinations are codes, data sources, export and about", () => {
    // Round two flattened the tree: no settings hub in the middle, and the
    // entries are the four real screens (sign-out is the menu's own last item).
    expect(navDestinations.map((entry) => entry.href)).toEqual([
        "/vault",
        "/data-sources",
        "/export",
        "/about",
    ]);
});

test("every back control goes one level up, and that level is home", () => {
    expect(backTargetFor("/vault")).toBeUndefined();
    expect(backTargetFor("/")).toBe("/vault");
    expect(backTargetFor("/settings")).toBe("/vault");
    expect(backTargetFor("/data-sources")).toBe("/vault");
    expect(backTargetFor("/export")).toBe("/vault");
    expect(backTargetFor("/about")).toBe("/vault");
    // The old settings URL is not a level of its own any more.
    expect(backTargetFor("/welcome")).toBeUndefined();
});

test("the current page is highlighted, and nested screens highlight their section", () => {
    expect(activeNavRoute("/vault")).toBe("/vault");
    expect(activeNavRoute("/")).toBe("/vault");
    expect(activeNavRoute("/data-sources")).toBe("/data-sources");
    expect(activeNavRoute("/export")).toBe("/export");
    expect(activeNavRoute("/about")).toBe("/about");
    // A screen that is not a destination (settings, the guide) reads as home.
    expect(activeNavRoute("/settings")).toBe("/vault");
    expect(activeNavRoute("/welcome")).toBe("/vault");
});

test("the Ente binding flow returns to data sources", () => {
    expect(enteFlowBackTarget).toBe("/data-sources");
});

test("the bundled Ente logo the data source card renders exists", () => {
    const svg = readFileSync(
        join(
            __dirname,
            "../public/images/app-icons/auth.svg",
        ),
        "utf8",
    );
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("viewBox");
});
