# Broker IVR: an Amazon Lex V2 demo

A small voice and text bot for the demo brokerage account. Callers serve themselves or are routed to
an advisor. The web app in the rest of this repository offers it as a "Call assistant" panel.

```
caller --> Amazon Lex V2 (BrokerIvr, en_US) --> Lambda (lambda/handler.ts)
web panel --> Next.js /api/ivr --> the bot's "web" alias
```

| Intent | Try saying | What happens |
| --- | --- | --- |
| `ViewHoldings` | "What do I own?" | Reads out shares, current value and the total |
| `CheckPerformance` | "How is Apple doing?" or "How am I doing?" | Gain or loss against average cost, for one stock or the portfolio |
| `Welcome` | "Hi" or "Hello" | Replies "Hi, how can I help you today?". `pnpm chat` starts the conversation with it |
| `TalkToAdvisor` | "Talk to an advisor" | Sets the session attributes `route=advisor` and `reason=caller_request` |
| `FallbackIntent` | "Order me a pizza" | Re-prompts once. A second miss in a row routes with `reason=not_understood` |

A contact centre flow would branch on `route` and `reason`. No phone system is connected, so the
reply that routes to an advisor says the transfer is a demo, and says goodbye. `pnpm chat` then
exits. The console Test window stays open and answers later messages as usual.
Holdings and prices are fixed sample data, and the bot cannot place orders.

## Buttons

The greeting, each answer and the first re-prompt carry a response card with buttons: holdings,
performance and advisor. After a performance answer they are Apple, Nvidia, holdings and advisor. A button sends a phrase
as if the caller had typed it. A reply that routes to an advisor has none. `pnpm chat` lists the
buttons with numbers; type a number to press one.

## How the bot picks an intent

The bot uses Lex's Assisted NLU in primary mode: a model on Amazon Bedrock matches the caller's words
against each intent's description. With only a few sample utterances, classic matching sent "what is
the weather" to `ViewHoldings`. It is included in the Lex price, but AWS may process the words in
another Region, which matters for real customer data.

## Check it without an AWS account

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm synth
```

## Deploy

You need an AWS account that can use Lex in `ca-central-1`, signed in as the `lex-demo` profile:

```bash
aws login --profile lex-demo
aws configure set region ca-central-1 --profile lex-demo
pnpm exec cdk bootstrap --profile lex-demo   # once per account and Region
pnpm exec cdk deploy --profile lex-demo
```

If CDK cannot read the `aws login` credentials, add this profile to `~/.aws/config` and use
`--profile lex-demo-cdk` for the `cdk` commands:

```ini
[profile lex-demo-cdk]
credential_process = aws configure export-credentials --profile lex-demo --format process
region = ca-central-1
```

Then open the Amazon Lex console in `ca-central-1`, choose **BrokerIvr**, open the `en_US` locale and
choose **Test**. Type, or use the microphone. The Lambda writes one log line per turn with the intent
and route, and leaves out the caller's words.

## Use it from the web app

The stack also publishes a `web` alias and an IAM role that the Fly app named in [cdk.json](cdk.json) can assume with its own identity, so no access keys are stored. After a deploy, give the app the outputs:

1. Put `WebRoleArn` in `fly.toml` under `[env]` as `AWS_ROLE_ARN`.
2. `flyctl secrets set IVR_BOT_ID=<BotId> IVR_BOT_ALIAS_ID=<BotAliasId> -a <app>`, then deploy the app.

Switching the bot off and on again gives it new IDs, so repeat step 2.

## Chat in the terminal

Lex only speaks first when the client starts the session, and the console Test window waits for you
to type. `pnpm chat` starts the session on the `Welcome` intent, so the bot greets first, then it
takes typed lines until a handoff to an advisor. Pass the `BotId` output of the stack (it is printed by `cdk deploy`). Ctrl+D quits.

```bash
AWS_PROFILE=lex-demo pnpm chat <BotId>
```

## Feature flag

`enabled` in [cdk.json](cdk.json) switches the whole bot on or off.

```bash
pnpm exec cdk deploy --profile lex-demo -c enabled=false   # off
pnpm exec cdk deploy --profile lex-demo                    # back to what cdk.json says
```

- **Off deletes the deployed stack, without asking for confirmation.**
- Turning it on again creates a new bot with a new ID.
- To keep it off, set `"enabled": false` in `cdk.json`.

## Cost and teardown

Lex charges per request: $0.00075 for text and $0.004 for speech, so 200 spoken turns are about
$0.80. An idle bot costs nothing. Lambda and log costs are negligible at demo volume.

```bash
pnpm exec cdk destroy --profile lex-demo
```
