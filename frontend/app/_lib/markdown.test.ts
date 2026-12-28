import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./markdown";

const html = (text: string) => renderToStaticMarkup(renderMarkdown(text));

describe("renderMarkdown", () => {
    it("renders paragraphs, emphasis, code and lists", () => {
        expect(html("Hello **you**,\nthis is *it* with `code`.\n\n- a\n- b\n\n1. one")).toBe(
            "<p>Hello <strong>you</strong>,<br/>this is <em>it</em> with <code>code</code>.</p><ul><li>a</li><li>b</li></ul><ol><li>one</li></ol>",
        );
    });

    it("nests code in bold but leaves markers inside code literal", () => {
        expect(html("**`AAPL` up** and `**x**`")).toBe("<p><strong><code>AAPL</code> up</strong> and <code>**x**</code></p>");
    });

    it("escapes the model's text", () => {
        expect(html('<script>alert("x")</script> & **<b>**')).toBe(
            "<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; <strong>&lt;b&gt;</strong></p>",
        );
    });

    it("rewrites the model's citation markers to [n]", () => {
        expect(html("Revenue grew 【2†L10-L12】 and 【3】.")).toBe("<p>Revenue grew [2] and [3].</p>");
    });

    it("renders a fenced table as a table, right-aligning figures and coloring signs", () => {
        const out = html(
            ["```markdown", "| Symbol | Qty | P&L % |", "|---|---|:--|", "| AAPL | 10 | +81.0% |", "| NVDA | 1,200 | -3.5% |", "```"].join("\n"),
        );
        expect(out).toContain('<div class="table-wrap"><table>');
        expect(out).toContain('<th style="text-align:left">Symbol</th><th style="text-align:right">Qty</th><th style="text-align:left">P&amp;L %</th>');
        expect(out).toContain('<td class="gain" style="text-align:left">+81.0%</td>');
        expect(out).toContain('<td class="loss" style="text-align:left">-3.5%</td>');
        expect(out).not.toContain("```");
    });

    it("leaves trade-cost columns uncolored, where positive is worse", () => {
        const out = html(["| Slippage (bps) | VWAP (bps) | Cost ($) | P&L % |", "|---|---|---|---|", "| +9.52 | -1.66 | +5.20 | +1.0% |"].join("\n"));
        expect(out).toContain('<td style="text-align:right">+9.52</td><td style="text-align:right">-1.66</td><td style="text-align:right">+5.20</td>');
        expect(out).toContain('<td class="gain" style="text-align:right">+1.0%</td>');
    });
});
