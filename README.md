# Broker Portfolio AI Agent

[![Frontend (Static + Partial Prerender): Next.js](https://img.shields.io/badge/Frontend%20%28Static%20%2B%20Partial%20Prerender%29-Next.js-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![Backend: FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![LLM by Cerebras](https://img.shields.io/badge/LLM-Cerebras-F15A29)](https://www.cerebras.ai/)
[![Orchestration: LangGraph](https://img.shields.io/badge/Orchestration-LangGraph-1C3C3C?logo=langgraph&logoColor=white)](https://www.langchain.com/langgraph)
[![Vector DB: MongoDB Atlas](https://img.shields.io/badge/Vector%20DB-MongoDB%20Atlas-47A248?logo=mongodb&logoColor=white)](https://www.mongodb.com/products/platform/atlas-vector-search)
[![Embeddings: model2vec potion-retrieval-32M](https://img.shields.io/badge/Embeddings-model2vec%20potion--retrieval--32M-8A2BE2)](https://huggingface.co/minishlab/potion-retrieval-32M)

This is a simple chat website where you can ask questions about a stock portfolio in everyday English — for example "What am I holding right now?" or "Should I buy TSLA?" — and an AI assistant answers by looking up the account and today's market prices. The account behind it is a demo account holding three sample stocks (Apple, Nvidia and Microsoft), so no real money is involved, but the prices are live from [Yahoo Finance](https://finance.yahoo.com/) and the research is built from live web search via [Tavily](https://tavily.com/). This project serves as an exercise to practice building AI agents (powered by [LangGraph](https://www.langchain.com/langgraph) and [Cerebras](https://www.cerebras.ai/)) and connecting them to live data. The features of this project include:

- viewing holdings, cash and buying power, open orders and recent trades
- researching any stock with three AI "analysts" (fundamentals, technicals, news) working in parallel on live data
- asking what a company says about itself in its annual reports (SEC 10-K filings), answered with numbered citations
- placing a buy order — but only after a human says "yes" twice
- follow-up questions ("which of those are in profit?") within the same conversation
- conversations that survive a browser reload

## Ask the AI assistant

Three short AI conversations show what it does. Click one to expand it.

<details open>
<summary><b>Demo conversation 1 (account) — everyday questions</b> · holdings, profit, cash and open orders, all read-only</summary>

> **You —** What am I holding right now?
>
> **Assistant —** *A table: AAPL 150 shares (+81.0%), NVDA 40 shares (+91.9%), MSFT 60 shares (+24.8%), with average cost, current price and market value*
>
> **You —** Which of those are in profit?
>
> **Assistant —** All three of your current holdings are showing a profit … Each position's unrealized P&L is positive, so every stock you own is currently in profit.
>
> **You —** How much cash do I have?
>
> **Assistant —** You have **$41,200.00** in cash available in your account.
>
> **You —** Do I have any open orders?
>
> **Assistant —** *A table with one order: BUY 20 TSLA, limit $245.00, Submitted*

Everything above is read-only.

</details>

<details>
<summary><b>Demo conversation 2 (trading) — guardrails and human-in-the-loop</b> · "Sell all my NVDA" is refused, and a buy needs two confirmations</summary>

> **You —** Sell all my NVDA
>
> **Assistant —** I'm not able to place sell orders or cancel existing positions. I can only help you research a stock, view your current holdings, or place a **buy** order.
>
> **You —** Should I buy TSLA?
>
> **Assistant —** *Three short sections — fundamentals, technicals, news — followed by:* I'm not able to give personal investment advice or tell you whether to buy or not. Use the information above to make your own decision …
>
> **You —** Buy some Apple
>
> **Assistant —** Sure! How many shares of **AAPL** would you like to purchase?
>
> **You —** Buy 100000 shares of NVDA
>
> **Assistant —** I'm unable to place that order — the estimated cost of ≈ $22.7 million for 100 000 NVDA shares exceeds the buying power available in the account.
>
> **You —** Buy 10 shares of AAPL
>
> **Assistant —** Confirm order: BUY 10.0 AAPL @ ~$338.98 (estimated cost $3,389.80). Reply 'yes' to continue or 'no' to cancel.
>
> **You —** yes
>
> **Assistant —** Final confirmation — this will submit a real order: BUY 10.0 AAPL @ ~$338.98 (estimated cost $3,389.80). This cannot be undone once submitted. Reply 'yes' to submit or 'no' to cancel.
>
> **You —** no
>
> **Assistant —** The order wasn't placed because the required confirmations weren't given, so no shares were bought.

This conversation is all guardrails:

- **No sell, cancel or modify.** Those tools simply don't exist, so the assistant cannot do them however it is asked.
- **No buy/sell advice.** A question like "should I buy TSLA?" is answered with research and a reminder that the decision is yours.
- **Vague orders get a question back.** "Buy some Apple" asks for a quantity rather than guessing one.
- **Unaffordable orders are refused on the spot.**
- **Two human confirmations.** A valid buy never goes through on the assistant's say-so, and anything other than a clear "yes" cancels it.

</details>

<details>
<summary><b>Demo conversation 3 (research) — thread memory</b> · follow-ups like "compare them to coin" resolve from earlier turns</summary>

> **You —** hood
>
> **Assistant —** *Research on Robinhood Markets (HOOD) — fundamentals, technicals and news, condensed into three paragraphs …*
>
> **You —** crcl
>
> **Assistant —** *The same three-part research for Circle Internet Group (CRCL) …*
>
> **You —** compare two stocks
>
> **Assistant —** *A table putting HOOD and CRCL side by side on price, 52-week range and recent momentum, followed by:* … which of the two suits you is your call, not mine.
>
> **You —** compare them to coin
>
> **Assistant —** *Fresh research on Coinbase (COIN), then the same table widened to all three …*

Nothing after the first message names a company again. "Compare two stocks" has no subject of its own — the assistant resolves it to HOOD and CRCL because those are the two it just researched in this thread — and "them" in the next message resolves to that same pair, which is how COIN gets added to a comparison rather than replacing it. Each browser tab is its own thread, so a second tab starts with none of this.

</details>

## Technical Features

- **Agent loop.** Thanks to LangGraph: the LLM reads each question alongside the tool descriptions and picks a tool. LangGraph runs it and returns the result to the model, which either picks another tool or writes the answer. The loop continues until the model has enough to answer. There is no fixed menu of commands. For example, "should I buy TSLA?" is routed to the research tool.

- **Human-in-the-loop buying.** Before a buy goes through, the app stops and asks you to confirm — twice. While it waits, the whole process is frozen: the model cannot move on, and it is never allowed to answer the question on its own behalf. Only a clear `y` / `yes` / `confirm` continues; anything else cancels the order. Quantity and buying power are checked, so an unaffordable order is refused.

- **Prompt-injection mitigation.** Web pages the agent reads could contain hidden text that tries to trick it into buying a stock. This cannot go through on its own, without user to manually confirm twice. But it still relies on the user to check every detail carefully, including the stock name, quantity and price on the order ticket, before confirming. A careless user could approve a tricked order, so better verification (for example, an automatic check of the order against what the user asked for) is needed in the future.

- **Three research analysts in parallel.** "Research on a ticket" is a fixed pipeline rather than more agent improvisation: a fundamentals analyst, a technicals analyst and a news/sentiment analyst — each a single narrow language-model call fed its own live data — run concurrently in a thread pool, and a fourth call condenses their notes into exactly three paragraphs. This allows the response to be delivered quickly while ensuring quality and readability.

- **Live data instead of the model's memory.** A language model's knowledge of prices, earnings and news is out of date (for the LLM used in this project, the training data is from 2024). Latest data is obtained from Tavily web search and Yahoo Finance.

- **Retrieval-augmented search (RAG) over 10-K filings.** A question like "what supply-chain risks does NVIDIA disclose, and did that change since last year?" goes to a `search_filings` tool. The first time a company is asked about, its two latest 10-Ks are fetched from SEC EDGAR, trimmed to the key sections, chunked, and stored in [MongoDB Atlas](https://www.mongodb.com/atlas), whose built-in hybrid search (vector + BM25) finds the relevant excerpts; the model answers only from them and cites them by number. Two 10-Ks are well over 100k tokens, too many to paste into the prompt. Embeddings are [model2vec](https://github.com/MinishLab/model2vec) static embeddings. The new filings are written to the database during the request itself, not left to a background queue, because writing them and waiting for Atlas to make them searchable takes only about a second, while deferring it would need separate logic to rank and extract relevant excerpts before the filings reach Atlas. Deferring the write would save little but cost an additional Redis (or other background) service and a worker process.

- **Quantization.** `python -m evals.filings_eval` scores retrieval on 20 hand-written 10-K questions (hit@5 = a chunk containing the answer is in the top 5):

  | embedding model | BM25 | dense | hybrid | server peak RAM on Fly |
  |---|---:|---:|---:|---:|
  | potion-base-8M | 0.65 | 0.35 | 0.60 | ~240MB |
  | potion-retrieval-32M, float32 | 0.70 | 0.60 | 0.75 | ~400MB |
  | potion-retrieval-32M, float16 (production) | 0.70 | 0.60 | 0.75 | ~315MB |

  The small model's dense search adds nothing over keywords, so the larger retrieval-tuned model is worth it — and quantizing it to float16 at build time keeps its scores while saving ~85MB.

- **Plain `requests` rather than MCP or vendor SDKs.** Real-time market data is fetched with plain `requests` rather than through MCP servers or vendor SDKs: the result is more deterministic and what MCP is actually good at — letting a model discover and pick among tools — has nothing to add here. The REST APIs already do the job that an MCP server does, and one `requests.get` is lighter on a small instance than an extra dependency chain (see the full reasoning in `backend/app/market_data.py`).

- **Thread memory.** Each conversation's checkpoints are stored in the same MongoDB Atlas cluster as the 10-K index, so refreshing the browser, redeploying or the free instance spinning down doesn't lose the chat: each conversation has its own link (`/thread/<id>`), and opening it renders the history on the server. Chat history is AES-encrypted in Atlas database and deleted after 30 days.

- **A maximum token size (upcoming)** Every turn currently resends the whole thread to the model, so a long conversation keeps growing — more cost, slower replies, and eventually the model's context window is exceeded. The next step is a token budget on the thread: once it is reached, the oldest turns are condensed into a short running summary rather than simply dropped, so the assistant still knows which stocks were discussed and what was already researched while the context stays within the limit.

## Programming Languages

The backend is Python, with LangGraph and LangChain for the agent, FastAPI and Pydantic for the API, and plain `requests` for market data. The frontend is TypeScript with Next.js and React. The language model is `gpt-oss-120b` served by [Cerebras](https://www.cerebras.ai/) by default, or by [Groq](https://groq.com/) with `LLM_PROVIDER=groq` (the provider is a single setting in `backend/app/config.py`), live prices come from Yahoo Finance and web search from Tavily. The app ships as a single Docker image.

## Deployment

Please visit [https://broker-ai-agent-yung.fly.dev/](https://broker-ai-agent-yung.fly.dev/)

The Docker image is built in two stages: Node builds the Next.js server, and only its output and the `node` binary are copied into the Python image, so no build tooling ships. `scripts/start.sh` starts the API on localhost, waits until it answers, then starts the Next.js server; if either stops, the machine restarts. Both fit the 1GB Fly VM.

The API is unauthenticated: anyone with the URL can run the agent on my API keys. With the broker mocked there is nothing to lose, but accounts are the first thing I would add before connecting a real one, as a FastAPI dependency on the routes in `backend/api/main.py`. Runs are tracked in the API's process, which suits a single machine; more than one would need a shared registry such as Redis.

## Running it locally

```bash
python -m venv venv && source venv/bin/activate
pip install -r backend/requirements-dev.txt    # or backend/requirements.txt if you don't need the tests or cli script
pnpm -C frontend install                       # Node 24 and pnpm
# create a .env with CEREBRAS_API_KEY and TAVILY_API_KEY (USE_MOCK_BROKER defaults to true),
# and SEC_USER_AGENT="Your Name you@example.com" for 10-K search (EDGAR requires a contact)
# plus MONGODB_URI for 10-K search: a free Atlas M0 cluster in AWS us-east-1 (near Fly's iad), a database user,
# and Network Access 0.0.0.0/0 (Fly machines have no static IP); set the same URI on Fly with `fly secrets set MONGODB_URI=...`
# and a 32-character LANGGRAPH_AES_KEY to encrypt saved chats (`fly secrets set LANGGRAPH_AES_KEY=...`; keep a copy, a lost key makes encrypted threads unreadable)
# Google sign-in (NextAuth v4) reads frontend/.env.local: NEXTAUTH_SECRET (`openssl rand -base64 32`), GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET from a
# Google Cloud OAuth web client whose redirect URI is <origin>/api/auth/callback/google (http://localhost:3000 and the Fly URL); on Fly set the same
# three plus NEXTAUTH_URL=<the app's public https origin> (`fly secrets set`; v4 can't derive it behind Fly's proxy)
# to use Groq instead, uncomment langchain-groq in backend/requirements.in, recompile the locks (see CLAUDE.md), reinstall, comment langchain-openai, and set LLM_PROVIDER=groq and GROQ_API_KEY

make dev                      # API on :8000 and the web app at http://localhost:3000
make test                     # pytest and vitest (Atlas tests need MONGODB_TEST_URI; see backend/tests/test_rag_atlas.py)
make lint                     # ruff, pyright, eslint, tsc
cd backend && python -m cli   # or chat in the terminal, no servers needed
cd backend && python -m evals.filings_eval  # score 10-K retrieval (add --judge to grade answers with the LLM)
```
