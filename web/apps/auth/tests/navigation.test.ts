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

test("the navigation entries are codes, data sources, export and settings", () => {
    expect(navDestinations.map((entry) => entry.href)).toEqual([
        "/vault",
        "/data-sources",
        "/export",
        "/settings",
    ]);
});

test("every back control goes one level up", () => {
    expect(backTargetFor("/vault")).toBeUndefined();
    expect(backTargetFor("/")).toBe("/vault");
    expect(backTargetFor("/settings")).toBe("/vault");
    expect(backTargetFor("/data-sources")).toBe("/settings");
    expect(backTargetFor("/export")).toBe("/settings");
    expect(backTargetFor("/about")).toBe("/settings");
    // The old settings URL is not a level of its own any more.
    expect(backTargetFor("/welcome")).toBeUndefined();
});

test("the current page is highlighted, and nested screens highlight their section", () => {
    expect(activeNavRoute("/vault")).toBe("/vault");
    expect(activeNavRoute("/")).toBe("/vault");
    expect(activeNavRoute("/settings")).toBe("/settings");
    expect(activeNavRoute("/data-sources")).toBe("/data-sources");
    expect(activeNavRoute("/export")).toBe("/export");
    // About has no entry of its own, so settings reads as current.
    expect(activeNavRoute("/about")).toBe("/settings");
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
