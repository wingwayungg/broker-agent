# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

`ivr/` is an Amazon Lex V2 voice and text demo for the demo brokerage account (CDK and Lambda, TypeScript). It is a standalone pnpm project that shares no code with `backend/` or `frontend/` (the web app calls the deployed bot from `frontend/app/_lib/lex.ts`), and the root `make test`, `make lint` and CI do not cover it. See `README.md` for the intents, deploy setup, cost and teardown.

## Commands

Run from `ivr/`. There is no linter or build step.

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm test -t "says when the stock is not held"   # one test, by name
pnpm synth                                       # no AWS account needed
pnpm exec cdk diff --profile lex-demo
pnpm exec cdk deploy --profile lex-demo
AWS_PROFILE=lex-demo pnpm chat <BotId>           # text chat; the script starts on the Welcome intent
```

Always pass `--profile lex-demo` to commands that reach AWS. The demo lives in a separate account in `ca-central-1`, and the default account cannot use Lex.

## Architecture

`bin/ivr.ts` → `lib/ivr-stack.ts` (the whole bot as one `CfnBot`: locale, slot type, intents, sample utterances) → `lambda/handler.ts` (fulfills every intent).

- **Intent names tie the stack to the handler.** The handler switches on the name, and its `default` branch is the fallback. An intent added to the stack without a `case` is counted as a miss and can route the caller to an advisor.
- **Intent `description`s drive matching.** Assisted NLU is in primary mode, so a model matches the caller's words against them; sample utterances alone are not enough. The unit tests call the handler directly and never exercise matching, so check that in the Lex console's Test window after deploying.
- **Two aliases.** The built-in `TSTALIASID` (DRAFT) serves the console and `pnpm chat`; `web` serves the web app, pointing at a version whose logical ID carries a hash of the bot definition, so changing the definition publishes a new one. Each alias has its own locale settings and Lambda invoke permission.
- **The web app holds no AWS keys.** The `broker-ivr-web` role trusts the OIDC identity of the one Fly app in `cdk.json` (`flyOrg`, `flyApp`) and may only call the `web` alias.
- **Routing is two session attributes**, `route` and `reason`, for a contact flow to branch on (none is connected). The handler drops them and `fallbackCount` at the start of every turn and sets them again only where they apply, which is what makes "two misses in a row" work.
- **`enabled` in `cdk.json` is the feature flag.** Off means the stack has no resources, so deploying deletes the live bot without asking. Create every resource after the early `return` in `IvrStack`, and keep `analyticsReporting: false`, which stops CDK adding a metadata resource.
- **Holdings are a copy.** `HOLDINGS` repeats the mock positions (symbols, quantities, average costs) in `backend/app/broker_client.py`, with fixed prices that the expected replies in `test/` depend on. A new company also needs a value in the `StockSymbol` slot type (`TSLA` is there, unheld, so the bot can say it isn't held).

## Conventions

- ESM run through `tsx`: relative imports keep the `.ts` extension, and paths use `import.meta.dirname`.
- The Lambda logs the intent, session attributes and action, never the caller's words.
- The bot is read-only by choice: it has no order intent.
