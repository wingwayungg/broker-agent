"use client";

import { useEffect, useState } from "react";
import { COLUMNS, positionCells, statusLine } from "@/app/_lib/positions";
import type { LivePositionsData } from "@/app/_lib/types";

export function LivePositions() {
    const [data, setData] = useState<LivePositionsData | null>(null);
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
                    setData(await res.json());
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

    if (!data) return <p className="live-status">{failed ? "Live positions are unavailable." : "Loading live positions…"}</p>;
    return (
        <>
            <div className="table-wrap">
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
                                    {cells.map((cell, i) => (
                                        <td key={i} className={COLUMNS[i] === "P&L %" ? sign : undefined} style={{ textAlign: i ? "right" : "left" }}>
                                            {cell}
                                        </td>
                                    ))}
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
            <p className="live-status">{statusLine(data, failed)}</p>
        </>
    );
}
