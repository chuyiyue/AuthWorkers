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
    expect(settingsDestinations.map((entry) => entry.href)).toEqual([
        "/data-sources",
        "/export",
        "/cloud-sync",
        "/vault?panel=trash",
        // MCP is the other way this account's codes leave the browser; it sits
        // in the same flat list as the rest, one level under settings. The
        // screen is `/mcp-settings`: `/mcp` is the protocol endpoint itself.
        "/mcp-settings",
    ]);
});

test("every back control goes one level up, and that level is home", () => {
    expect(backTargetFor("/vault")).toBeUndefined();
    expect(backTargetFor("/")).toBe("/vault");
    expect(backTargetFor("/settings")).toBe("/vault");
    expect(backTargetFor("/data-sources")).toBe("/vault");
    expect(backTargetFor("/export")).toBe("/vault");
    // Cloud sync is one level down from settings, not from home.
    expect(backTargetFor("/cloud-sync")).toBe("/settings");
    // The MCP settings screen is one level down from settings; `/mcp` is the
    // protocol endpoint the Worker owns, not a screen of this app.
    expect(backTargetFor("/mcp-settings")).toBe("/settings");
    expect(backTargetFor("/mcp")).toBeUndefined();
    expect(backTargetFor("/about")).toBeUndefined();
    // The old settings URL is not a level of its own any more.
    expect(backTargetFor("/welcome")).toBeUndefined();
});

test("the Ente binding flow returns to data sources", () => {
    expect(enteFlowBackTarget).toBe("/data-sources");
});

test("the bundled Ente logo the data source card renders exists", () => {
    const svg = readFileSync(
        join(__dirname, "../public/images/app-icons/auth.svg"),
        "utf8",
    );
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("viewBox");
});
