"""
This is the ONLY file you should need to touch to go from mock to live.

Every method below currently returns mock data so the agent is fully
runnable and demoable without a real brokerage connection. Replace each
method body with a call into your broker's API client, keeping the same
signature and return type (the Pydantic models in app/models.py). As long
as the contract holds, app/tools.py and app/agent.py don't change at all.

If you already have a class wrapping your broker's SDK, the cleanest path
is usually to import it here and call its methods from inside these
wrappers, translating its raw responses into the Pydantic models below.
"""

from concurrent.futures import ThreadPoolExecutor

from app.config import settings
from app.market_data import fetch_current_price
from app.models import AccountSummary, BracketOrderStatus, Fill, OpenOrder, Position

# Fallback prices used only when a live quote can't be fetched (e.g. no
# network), so the mock client still demos something reasonable.
_MOCK_QUOTES = {
    "AAPL": 194.10,
    "NVDA": 131.20,
    "MSFT": 398.55,
    "TSLA": 248.50,
}


def _live_or_fallback_price(symbol: str) -> float:
    price = fetch_current_price(symbol)
    return price if price is not None else _MOCK_QUOTES.get(symbol.upper(), 100.00)


class BrokerClient:
    def __init__(self) -> None:
        self._mock_order_id_counter = 2000

    def get_positions(self) -> list[Position]:
        if settings.use_mock_broker:
            holdings = [
                ("AAPL", 150, 187.32),
                ("NVDA", 40, 118.50),
                ("MSFT", 60, 402.10),
            ]
            with ThreadPoolExecutor(max_workers=len(holdings)) as pool:
                prices = pool.map(_live_or_fallback_price, [symbol for symbol, _, _ in holdings])
            return [
                Position(symbol=symbol, quantity=quantity, avg_cost=avg_cost, current_price=price)
                for (symbol, quantity, avg_cost), price in zip(holdings, prices, strict=True)
            ]
        raise NotImplementedError("Wire up a live broker connection here")

    def get_account_summary(self) -> AccountSummary:
        if settings.use_mock_broker:
            return AccountSummary(
                net_liquidation=182_450.00,
                total_cash=41_200.00,
                buying_power=82_400.00,
                unrealized_pnl=3_115.50,
                realized_pnl_today=-210.00,
            )
        raise NotImplementedError("Wire up a live broker connection here")

    def get_open_orders(self) -> list[OpenOrder]:
        if settings.use_mock_broker:
            return [
                OpenOrder(
                    order_id=1001,
                    symbol="TSLA",
                    action="BUY",
                    order_type="LMT",
                    quantity=20,
                    limit_price=245.00,
                    status="Submitted",
                ),
            ]
        raise NotImplementedError("Wire up a live broker connection here")

    def get_recent_fills(self) -> list[Fill]:
        if settings.use_mock_broker:
            # The simulated orders in wingwayungg/kdb-trade-quality: bought at
            # 12:30 New York on 2026-12-23. Its tick data is not in Git, so the
            # prices here are the mock positions' average costs, not its fills.
            arrival = "2026-12-23T17:30:00+00:00"
            return [
                Fill(symbol=symbol, action="BUY", quantity=quantity, price=price, timestamp=arrival)
                for symbol, quantity, price in (
                    ("AAPL", 150, 187.32),
                    ("MSFT", 60, 402.10),
                    ("NVDA", 40, 118.50),
                )
            ]
        raise NotImplementedError("Wire up a live broker connection here")

    def get_bracket_order_status(self, symbol: str) -> BracketOrderStatus:
        if settings.use_mock_broker:
            return BracketOrderStatus(
                symbol=symbol,
                parent_status="Filled",
                take_profit_status="Submitted",
                stop_loss_status="Submitted",
            )
        raise NotImplementedError("Wire up a live broker connection here")

    def get_quote(self, symbol: str) -> float:
        """Current price for a symbol, used to size an order before it's
        placed. Not tied to use_mock_broker's positions list — any symbol can
        be quoted, not just ones already held."""
        if settings.use_mock_broker:
            return _live_or_fallback_price(symbol)
        raise NotImplementedError("Wire up a live broker connection here")

    def place_order(
        self,
        symbol: str,
        quantity: float,
        action: str = "BUY",
        order_type: str = "MKT",
        limit_price: float | None = None,
    ) -> OpenOrder:
        if settings.use_mock_broker:
            self._mock_order_id_counter += 1
            return OpenOrder(
                order_id=self._mock_order_id_counter,
                symbol=symbol,
                action=action,
                order_type=order_type,
                quantity=quantity,
                limit_price=limit_price,
                status="Submitted",
            )
        raise NotImplementedError("Wire up a live broker connection here")


broker_client = BrokerClient()
