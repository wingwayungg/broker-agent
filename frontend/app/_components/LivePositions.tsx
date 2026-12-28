"use client";

import { useEffect, useState } from "react";
import { COLUMNS, nextTicks, positionCells, statusLine, type Ticks } from "@/app/_lib/positions";
import type { LivePositionsData } from "@/app/_lib/types";

export function LivePositions() {
    const [live, setLive] = useState<{ data: LivePositionsData; ticks: Ticks } | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout>;
        // Each poll waits for the last one, so a slow API is never piled up on.
        // A hidden tab keeps the timer but asks for nothing.
        async function poll() {
            if (!document.hidden) {
                try {
                    const res = await fetch("/api/positions", { signal: controller.signal, cache: "no-store" });
                    if (!res.ok) throw new Error(`GET /api/positions ${res.status}`);
                    const data: LivePositionsData = await res.json();
                    setLive((prev) => ({ data, ticks: nextTicks(prev?.ticks ?? {}, data.positions) }));
                    setFailed(false);
                } catch {
                    if (controller.signal.aborted) return;
                    setFailed(true);
                }
            }
            timer = setTimeout(poll, 1000);
        }
        poll();
        return () => {
            controller.abort();
            clearTimeout(timer);
        };
    }, []);

    if (!live) return <p className="live-status">{failed ? "Live positions are unavailable." : "Loading live positions…"}</p>;
    const { data, ticks } = live;
    const stale = failed || data.stale;
    return (
        <>
            <div className={stale ? "table-wrap stale" : "table-wrap"}>
                <table>
                    <thead>
                        <tr>
                            {COLUMNS.map((column, i) => (
                                <th key={column} style={{ textAlign: i ? "right" : "left" }}>
                                    {column}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {data.positions.map((p) => {
                            const { cells, sign } = positionCells(p);
                            return (
                                <tr key={p.symbol}>
                                    {cells.map((cell, i) => {
                                        const move = COLUMNS[i] === "Current Price" ? ticks[p.symbol]?.move : undefined;
                                        return (
                                            <td key={i} style={{ textAlign: i ? "right" : "left" }}>
                                                {move && (
                                                    <span className={move === "up" ? "tick gain" : "tick loss"} role="img" aria-label={move}>
                                                        {move === "up" ? "▲" : "▼"}
                                                    </span>
                                                )}
                                                {COLUMNS[i] === "P&L %" && sign ? <span className={`pill ${sign}`}>{cell}</span> : cell}
                                            </td>
                                        );
                                    })}
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
            <p className="live-status">
                <span className={stale ? "live-dot stale" : "live-dot"} aria-hidden="true" />
                {statusLine(data, failed)}
            </p>
        </>
    );
}
