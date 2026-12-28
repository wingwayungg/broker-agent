"""
Tests against the mock broker client. These should keep passing unmodified
once you wire up the real client, as long as get_positions() etc. still
return the Pydantic models defined in app/models.py — that's the whole
point of the contract.
"""

from unittest.mock import patch

import httpx
import pytest
from langchain_core.messages import AIMessage, HumanMessage, ToolMessage
from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import MessagesState, StateGraph
from langgraph.prebuilt import ToolNode
from langgraph.types import Command

from app.tools import (
    ALL_TOOLS,
    buy_stock,
    compact_earlier_tool_results,
    get_account_summary,
    get_bracket_order_status,
    get_execution_quality,
    get_open_orders,
    get_positions,
    get_recent_fills,
    normalize_citations,
    research_stock,
)


@pytest.fixture(autouse=True)
def _no_live_price_lookups():
    """These are unit tests against the mock broker client, not integration
    tests against Yahoo Finance — keep them offline and fast by always
    falling back to the static mock quotes."""
    with patch("app.broker_client.fetch_current_price", return_value=None):
        yield


def test_get_positions_returns_expected_symbols():
    result = get_positions.invoke({})
    assert "AAPL" in result
    assert "NVDA" in result
    assert "MSFT" in result


def test_get_account_summary_includes_net_liquidation():
    result = get_account_summary.invoke({})
    assert "Net liquidation" in result


def test_get_open_orders_lists_tsla_order():
    result = get_open_orders.invoke({})
    assert "TSLA" in result
    assert "Submitted" in result


def test_get_recent_fills_lists_the_three_orders():
    result = get_recent_fills.invoke({})
    assert "BUY 150.0 AAPL @ $341.74" in result
    assert "BUY 60.0 MSFT @ $457.49" in result
    assert "BUY 40.0 NVDA @ $136.72" in result


def _executions(*symbols):
    def result(strategy, slippage):
        return {
            "strategy": strategy,
            "filled": 40,
            "avg_price": 136.715,
            "slippage_bps": slippage,
            "vwap_bps": None if strategy == "immediate" else -1.66,
            "cost": 5.2,
        }

    return {
        "synthetic_ticks": False,
        "orders": [
            {
                "symbol": symbol,
                "side": "buy",
                "qty": 40,
                "arrival": "2026-12-23T17:30:00Z",
                "results": [result("immediate", 0.37), result("TWAP", 9.52)],
                "note": None,
            }
            for symbol in symbols
        ],
        "summary": [
            {
                "strategy": "TWAP",
                "orders": len(symbols),
                "vwap_orders": len(symbols),
                "slippage_bps": 3.1,
                "vwap_bps": 0.4,
                "cost": 23.83,
            }
        ],
    }


def _api_returns(body):
    request = httpx.Request("GET", "http://test/executions")
    response = httpx.Response(200, json=body, request=request)
    return patch("app.tools.httpx.get", return_value=response)


def test_execution_quality_for_one_symbol_shows_only_twap():
    with _api_returns(_executions("NVDA")) as get:
        result = get_execution_quality.invoke({"symbol": " nvda "})
    assert get.call_args.kwargs["params"] == {"symbol": "NVDA"}
    assert "SIMULATED" in result
    assert "slippage +9.52 bps, VWAP -1.66 bps" in result
    assert "+0.37" not in result
    assert "Total" not in result


def test_execution_quality_for_all_orders_adds_the_api_total():
    with _api_returns(_executions("AAPL", "NVDA")) as get:
        result = get_execution_quality.invoke({})
    assert get.call_args.kwargs["params"] == {}
    assert "Total: slippage +3.10 bps over 2 orders" in result
    assert "cost $ +23.83" in result


def test_execution_quality_reports_an_unreachable_api():
    with patch("app.tools.httpx.get", side_effect=httpx.ConnectError("refused")):
        result = get_execution_quality.invoke({})
    assert "unavailable" in result


def test_get_bracket_order_status_returns_symbol():
    result = get_bracket_order_status.invoke({"symbol": "NVDA"})
    assert "NVDA" in result
    assert "parent" in result.lower()


class _FakeLLM:
    def invoke(self, messages):
        # Sub-agent calls carry the ticker in the human message; the final
        # synthesis call carries "Analyst notes" instead.
        last = messages[-1].content
        if "Analyst notes" in last:
            return AIMessage("Para 1.\n\nPara 2.\n\nPara 3.")
        return AIMessage("mock analyst note")


def test_research_stock_returns_three_paragraph_summary():
    with (
        patch("app.research.get_llm", return_value=_FakeLLM()),
        patch("app.research.fetch_company_name", return_value="Apple Inc."),
        patch("app.research.fetch_price_snapshot", return_value="mock price snapshot"),
        patch("app.research.fetch_web_context", return_value="mock web context") as mock_web,
    ):
        result = research_stock.invoke({"symbol": "aapl"})
    paragraphs = [p for p in result.split("\n\n") if p.strip()]
    assert len(paragraphs) == 3

    # Both web-backed researchers must search by company name, not just the
    # ticker, and fundamentals must not be restricted to a recent-news window.
    # Keyed on the stable topic word so rewording a query doesn't break this.
    calls = {c.args[1]: c.kwargs for c in mock_web.call_args_list}
    assert all(kw["company_name"] == "Apple Inc." for kw in calls.values())
    fundamentals = next(kw for q, kw in calls.items() if "earnings" in q)
    news = next(kw for q, kw in calls.items() if "news" in q)
    assert fundamentals["recent_days"] is None
    assert "recent_days" not in news


def test_buy_stock_is_the_only_order_placing_tool():
    assert buy_stock in ALL_TOOLS
    assert not any(t.name in {"sell_stock", "cancel_order", "modify_order"} for t in ALL_TOOLS)


def _build_tool_graph():
    """A minimal graph (no LLM) so buy_stock's interrupt()/resume flow can
    be tested against the real LangGraph engine, not a mock of it."""
    graph = StateGraph(MessagesState)
    graph.add_node("tools", ToolNode([buy_stock]))
    graph.set_entry_point("tools")
    graph.set_finish_point("tools")
    return graph.compile(checkpointer=MemorySaver())


def _buy_call(symbol: str, quantity: float) -> dict:
    return {
        "messages": [
            AIMessage(
                content="",
                tool_calls=[
                    {
                        "name": "buy_stock",
                        "args": {"symbol": symbol, "quantity": quantity},
                        "id": "call1",
                    }
                ],
            )
        ]
    }


def test_buy_stock_requires_two_affirmative_confirmations_before_submitting():
    graph = _build_tool_graph()
    config = {"configurable": {"thread_id": "buy-1"}}

    result = graph.invoke(_buy_call("AAPL", 10), config=config)
    assert "__interrupt__" in result
    assert result["__interrupt__"][0].value["step"] == 1

    result = graph.invoke(Command(resume="yes"), config=config)
    assert "__interrupt__" in result
    assert result["__interrupt__"][0].value["step"] == 2

    result = graph.invoke(Command(resume="yes"), config=config)
    final = result["messages"][-1].content
    assert "Order submitted" in final
    assert "AAPL" in final


def test_buy_stock_aborts_without_placing_order_on_first_no():
    graph = _build_tool_graph()
    config = {"configurable": {"thread_id": "buy-2"}}

    graph.invoke(_buy_call("AAPL", 10), config=config)
    result = graph.invoke(Command(resume="no"), config=config)
    final = result["messages"][-1].content
    assert "cancelled" in final.lower()
    assert "Order submitted" not in final


def test_buy_stock_aborts_without_placing_order_on_second_no():
    graph = _build_tool_graph()
    config = {"configurable": {"thread_id": "buy-3"}}

    graph.invoke(_buy_call("AAPL", 10), config=config)
    graph.invoke(Command(resume="yes"), config=config)
    result = graph.invoke(Command(resume="no"), config=config)
    final = result["messages"][-1].content
    assert "cancelled" in final.lower()
    assert "Order submitted" not in final


def test_buy_stock_rejects_order_exceeding_buying_power_before_any_confirmation():
    graph = _build_tool_graph()
    config = {"configurable": {"thread_id": "buy-4"}}

    result = graph.invoke(_buy_call("AAPL", 100_000), config=config)
    assert "__interrupt__" not in result
    final = result["messages"][-1].content
    assert "exceeds available buying power" in final


def _tool_turn(question, call_id, tool_name, result):
    return [
        HumanMessage(question),
        AIMessage("", tool_calls=[{"name": tool_name, "args": {}, "id": call_id}]),
        ToolMessage(result, tool_call_id=call_id, name=tool_name),
        AIMessage(f"answer to {question}"),
    ]


def test_compact_earlier_tool_results_stubs_only_bulky_results_from_earlier_turns():
    messages = (
        _tool_turn("q1", "c1", "search_filings", "EXCERPTS 2025")
        + _tool_turn("q2", "c2", "get_positions", "POSITIONS TABLE")
        + _tool_turn("q3", "c3", "search_filings", "EXCERPTS 2026")[:3]
    )

    compacted = compact_earlier_tool_results(messages)

    old_filings, positions, current_filings = (m for m in compacted if m.type == "tool")
    assert "EXCERPTS" not in old_filings.content
    assert old_filings.tool_call_id == "c1"  # still pairs with its tool call
    assert positions.content == "POSITIONS TABLE"  # follow-ups resolve against these
    assert current_filings.content == "EXCERPTS 2026"
    assert messages[2].content == "EXCERPTS 2025"  # input (checkpointed state) untouched


def test_normalize_citations_rewrites_gpt_oss_markers_to_bracketed_numbers():
    text = "Azure grew 34%【5†L1-L7】【2†L3】 and margins held【1】; see [3]."
    assert normalize_citations(text) == "Azure grew 34%[5][2] and margins held[1]; see [3]."


LIVE = {
    "synthetic_ticks": False,
    "positions": [
        {
            "symbol": "AAPL",
            "quantity": 150,
            "avg_cost": 341.741,
            "price": 341.73,
            "market_value": 51259.5,
            "unrealized_pnl_pct": -0.0032,
        },
        {"symbol": "MSFT", "quantity": 60, "avg_cost": 457.488, "price": None},
    ],
}


def _get_positions_message(**get):
    call = {"name": "get_positions", "args": {}, "id": "c1", "type": "tool_call"}
    with (
        patch("app.tools.settings.trade_quality_url", "http://test"),
        patch("app.tools.httpx.get", **get),
        patch("app.broker_client.fetch_current_price", return_value=None),
    ):
        return get_positions.invoke(call)


def test_positions_come_from_the_replay_when_it_runs():
    request = httpx.Request("GET", "http://test/positions")
    message = _get_positions_message(return_value=httpx.Response(200, json=LIVE, request=request))
    assert message.artifact == {"live": True}
    assert "SIMULATED" in message.content and "live table" in message.content
    assert "current $341.73, unrealized P&L -0.00%, market value $51,259.50" in message.content
    assert "MSFT: 60 shares, avg cost $457.49, no price yet" in message.content


def test_positions_fall_back_to_the_broker_without_a_replay():
    message = _get_positions_message(side_effect=httpx.ConnectError("refused"))
    assert message.artifact == {"live": False}
    assert "NVDA: 40.0 shares" in message.content and "SIMULATED" not in message.content
