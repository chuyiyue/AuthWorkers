import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
    backTargetFor,
    enteFlowBackTarget,
    homeRoute,
    settingsDestinations,
} from "../src/components/auth-workers/navigation";

/**
 * The hierarchy the brief asks for, asserted as data: home is the code list,
 * settings hangs off home, and the three maintenance screens hang off settings.
 */

test("home is the code list", () => {
    expect(homeRoute).toBe("/vault");
});

test("settings is the one list of destinations, and each function appears once", () => {
    // Roye 2026-12-22 17:24 merged the sync history into the data sources
    // screen: no second row for it, and no `?panel=sync` panel to open.
    expect(
        settingsDestinations
            .filter((entry) => !entry.secondary)
            .map((entry) => entry.href),
    ).toEqual([
        "/vault",
        "/vault?panel=trash",
        "/data-sources",
        "/export",
        "/about",
    ]);
    // The quick-nav row above the content is gone; nothing lists the screens a
    // second time beside settings.
    expect(settingsDestinations.filter((entry) => entry.href == "/data-sources"))
        .toHaveLength(1);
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
