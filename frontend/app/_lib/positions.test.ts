import { describe, expect, it } from "vitest";
import { positionCells, statusLine } from "./positions";

const aapl = { symbol: "AAPL", quantity: 150, avg_cost: 341.741, price: 341.73, market_value: 51259.5, unrealized_pnl_pct: -0.0032 };

describe("live positions table", () => {
    it("formats a position, leaving a P&L that rounds to zero uncoloured", () => {
        expect(positionCells(aapl)).toEqual({ cells: ["AAPL", "150", "$341.74", "$341.73", "0.00%", "$51,259.50"], sign: undefined });
    });

    it("signs and colours gains and losses", () => {
        expect(positionCells({ ...aapl, unrealized_pnl_pct: 1.5 })).toMatchObject({ sign: "gain", cells: expect.arrayContaining(["+1.50%"]) });
        expect(positionCells({ ...aapl, unrealized_pnl_pct: -0.16 })).toMatchObject({ sign: "loss", cells: expect.arrayContaining(["-0.16%"]) });
    });

    it("shows a dash before the first quote", () => {
        const { cells } = positionCells({ ...aapl, price: null, market_value: null, unrealized_pnl_pct: null });
        expect(cells.slice(3)).toEqual(["—", "—", "—"]);
    });

    it("says when the figures are old or made up", () => {
        const data = { synthetic_ticks: false, as_of: "2026-12-23T17:32:05Z", stale: false, positions: [] };
        expect(statusLine(data, false)).toBe("Simulated positions · replay 12:32:05 New York");
        expect(statusLine(data, true)).toContain("stale");
        expect(statusLine({ ...data, stale: true, synthetic_ticks: true }, false)).toBe("Simulated positions · made-up prices · replay 12:32:05 New York · stale: not updating");
    });
});
