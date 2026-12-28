// How the live positions table reads; LivePositions.tsx only polls and draws.

import type { LivePosition, LivePositionsData } from "./types";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" });
const newYorkDay = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" });
const newYork = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });

export const COLUMNS = ["Symbol", "Quantity", "Avg Cost", "Current Price", "P&L %", "Market Value"];

export function positionCells(p: LivePosition) {
    const pct = p.unrealized_pnl_pct;
    return {
        cells: [
            p.symbol,
            String(p.quantity),
            money.format(p.avg_cost),
            p.price === null ? "—" : money.format(p.price),
            pct === null ? "—" : `${percent.format(pct)}%`,
            p.market_value === null ? "—" : money.format(p.market_value),
        ],
        // For the P&L cell, by the figure as shown: -0.001% reads 0.00%.
        sign: pct === null || Math.abs(pct) < 0.005 ? undefined : pct > 0 ? "gain" : "loss",
    };
}

// Each symbol's last price and the way it last moved, for the arrow beside it.
export type Ticks = Record<string, { price: number; move?: "up" | "down" }>;

// An unchanged or missing price keeps the arrow it had.
export function nextTicks(ticks: Ticks, positions: LivePosition[]): Ticks {
    const next: Ticks = {};
    for (const { symbol, price } of positions) {
        const last = ticks[symbol];
        if (price === null || price === last?.price) {
            if (last) next[symbol] = last;
        } else {
            next[symbol] = { price, move: last && (price > last.price ? "up" : "down") };
        }
    }
    return next;
}

// `failed`: the last poll got nothing, so `data` is from an earlier one.
export function statusLine(data: LivePositionsData, failed: boolean) {
    const parts = ["Simulated positions"];
    if (data.as_of) {
        const at = new Date(data.as_of);
        const source = data.synthetic_ticks ? "made-up market data" : "market data";
        parts.push(`live figures replay ${source} from ${newYorkDay.format(at)} at ${newYork.format(at)} New York, streamed through a tickerplant and RDB`);
    } else if (data.synthetic_ticks) {
        parts.push("made-up prices");
    }
    if (failed || data.stale) parts.push("stale: not updating");
    return parts.join(" · ");
}
