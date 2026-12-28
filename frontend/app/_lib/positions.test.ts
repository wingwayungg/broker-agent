import { describe, expect, it } from "vitest";
import { nextTicks, positionCells, statusLine } from "./positions";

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

    it("remembers which way each price last moved", () => {
        const first = nextTicks({}, [aapl]);
        expect(first.AAPL).toEqual({ price: 341.73 });
        const up = nextTicks(first, [{ ...aapl, price: 342 }]);
        expect(up.AAPL).toEqual({ price: 342, move: "up" });
        expect(nextTicks(up, [{ ...aapl, price: 342 }])).toEqual(up);
        expect(nextTicks(up, [{ ...aapl, price: null }])).toEqual(up);
        expect(nextTicks(up, [{ ...aapl, price: 341 }]).AAPL.move).toBe("down");
    });

    it("says when the figures are old or made up", () => {
        const data = { synthetic_ticks: false, as_of: "2026-12-23T17:32:05Z", stale: false, positions: [] };
        expect(statusLine(data, false)).toBe("Simulated positions · live figures replay market data from Dec 23, 2026 at 12:32:05 New York, streamed through a tickerplant and RDB");
        expect(statusLine(data, true)).toContain("stale");
        expect(statusLine({ ...data, stale: true, synthetic_ticks: true }, false)).toBe("Simulated positions · live figures replay made-up market data from Dec 23, 2026 at 12:32:05 New York, streamed through a tickerplant and RDB · stale: not updating");
    });
});
