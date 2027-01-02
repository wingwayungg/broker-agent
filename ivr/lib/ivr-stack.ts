import { createHash } from 'node:crypto'
import path from 'node:path'
import { CfnOutput, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib'
import {
  OidcProviderNative,
  PolicyDocument,
  PolicyStatement,
  Role,
  ServicePrincipal,
  WebIdentityPrincipal,
} from 'aws-cdk-lib/aws-iam'
import { Architecture, Runtime } from 'aws-cdk-lib/aws-lambda'
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs'
import { CfnBot, CfnBotAlias, CfnBotVersion } from 'aws-cdk-lib/aws-lex'
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs'
import type { Construct } from 'constructs'

const LOCALE = 'en_US'
// The built-in alias that always points at the DRAFT bot. The console test window and
// `pnpm chat` use it. AWS limits its requests, so the web app has its own alias.
const TEST_ALIAS_ID = 'TSTALIASID'

const utterances = (...phrases: string[]) => phrases.map((utterance) => ({ utterance }))

const stock = (symbol: string, ...names: string[]) => ({
  sampleValue: { value: symbol },
  synonyms: names.map((value) => ({ value })),
})

// Every intent is answered by the Lambda.
const fulfillmentCodeHook = { enabled: true }

type IvrStackProps = StackProps & {
  enabled: boolean
  // The one Fly app that may call the bot.
  flyOrg: string
  flyApp: string
}

export class IvrStack extends Stack {
  constructor(scope: Construct, id: string, props: IvrStackProps) {
    super(scope, id, props)

    // The feature flag. With no resources, `cdk deploy` deletes an existing stack.
    if (!props.enabled) return

    const logGroup = new LogGroup(this, 'HandlerLogs', {
      retention: RetentionDays.ONE_WEEK,
      removalPolicy: RemovalPolicy.DESTROY,
    })

    const handler = new NodejsFunction(this, 'Handler', {
      entry: path.join(import.meta.dirname, '../lambda/handler.ts'),
      runtime: Runtime.NODEJS_24_X,
      architecture: Architecture.ARM_64,
      logGroup,
    })

    const botRole = new Role(this, 'BotRole', {
      assumedBy: new ServicePrincipal('lexv2.amazonaws.com'),
      inlinePolicies: {
        speech: new PolicyDocument({
          statements: [
            new PolicyStatement({ actions: ['polly:SynthesizeSpeech'], resources: ['*'] }),
            // Assisted NLU. Lex picks the model and may route it to another Region.
            new PolicyStatement({
              actions: ['bedrock:InvokeModel'],
              resources: [
                'arn:aws:bedrock:*::foundation-model/*',
                `arn:aws:bedrock:*:${this.account}:inference-profile/*`,
              ],
            }),
          ],
        }),
      },
    })

    const botLocales: CfnBot.BotLocaleProperty[] = [
      {
        localeId: LOCALE,
        nluConfidenceThreshold: 0.4,
        voiceSettings: { voiceId: 'Joanna', engine: 'neural' },
        // An LLM picks the intent. With only a few sample utterances, the classic model
        // matched off-topic requests such as "what is the weather" to ViewHoldings.
        generativeAiSettings: {
          runtimeSettings: {
            nluImprovementSpecification: { enabled: true, assistedNluMode: 'Primary' },
          },
        },
        slotTypes: [
          {
            name: 'StockSymbol',
            valueSelectionSetting: { resolutionStrategy: 'TOP_RESOLUTION' },
            slotTypeValues: [
              stock('AAPL', 'Apple'),
              stock('NVDA', 'Nvidia'),
              stock('MSFT', 'Microsoft'),
              // Not held, so the bot can say so instead of reading out the portfolio.
              stock('TSLA', 'Tesla'),
            ],
          },
        ],
        intents: [
          {
            name: 'ViewHoldings',
            description: 'Intent to hear which stocks the caller owns and what they are worth',
            sampleUtterances: utterances(
              'what do I own',
              'show my holdings',
              'what stocks do I have',
              'list my positions',
              'what is in my portfolio',
            ),
            fulfillmentCodeHook,
          },
          {
            name: 'CheckPerformance',
            description:
              "Intent to hear the gain, loss or return on the caller's portfolio or one stock",
            sampleUtterances: utterances(
              'how is my portfolio doing',
              'how am I doing',
              'check my performance',
              'am I making money',
              'how is {symbol} doing',
              'how is my {symbol} doing',
              'check the performance of {symbol}',
              'did I make money on {symbol}',
            ),
            slots: [
              {
                name: 'symbol',
                slotTypeName: 'StockSymbol',
                description: 'The single company the caller asks about',
                valueElicitationSetting: { slotConstraint: 'Optional' },
              },
            ],
            slotPriorities: [{ priority: 1, slotName: 'symbol' }],
            fulfillmentCodeHook,
          },
          {
            name: 'TalkToAdvisor',
            description: 'Intent to be transferred to a human advisor',
            sampleUtterances: utterances(
              'talk to an advisor',
              'I want to speak to someone',
              'connect me to an agent',
              'I need help from a person',
              'representative',
            ),
            fulfillmentCodeHook,
          },
          {
            name: 'Welcome',
            description: 'Intent to greet the bot or say hello at the start of a conversation',
            sampleUtterances: utterances('hi', 'hello', 'hey', 'good morning'),
            fulfillmentCodeHook,
          },
          {
            name: 'FallbackIntent',
            parentIntentSignature: 'AMAZON.FallbackIntent',
            fulfillmentCodeHook,
          },
        ],
      },
    ]

    const localeSettings = [
      {
        localeId: LOCALE,
        botAliasLocaleSetting: {
          enabled: true,
          codeHookSpecification: {
            lambdaCodeHook: { lambdaArn: handler.functionArn, codeHookInterfaceVersion: '1.0' },
          },
        },
      },
    ]

    const bot = new CfnBot(this, 'Bot', {
      name: 'BrokerIvr',
      description: 'Portfolio self-service, or route to an advisor',
      roleArn: botRole.roleArn,
      dataPrivacy: { ChildDirected: false },
      idleSessionTtlInSeconds: 300,
      autoBuildBotLocales: true,
      testBotAliasSettings: { botAliasLocaleSettings: localeSettings },
      botLocales,
    })

    // A version is a frozen copy of the draft. Its ID carries a hash of the bot's
    // definition, so a changed definition publishes a new one.
    const hash = createHash('sha256').update(JSON.stringify(botLocales)).digest('hex').slice(0, 8)
    const version = new CfnBotVersion(this, `Version${hash}`, {
      botId: bot.attrId,
      botVersionLocaleSpecification: [
        { localeId: LOCALE, botVersionLocaleDetails: { sourceBotVersion: 'DRAFT' } },
      ],
    })

    const webAlias = new CfnBotAlias(this, 'WebAlias', {
      botId: bot.attrId,
      botAliasName: 'web',
      botVersion: version.attrBotVersion,
      botAliasLocaleSettings: localeSettings,
    })

    const aliasArn = (aliasId: string) =>
      this.formatArn({
        service: 'lex',
        resource: 'bot-alias',
        resourceName: `${bot.attrId}/${aliasId}`,
      })

    // Each alias needs its own permission to invoke the Lambda.
    for (const [name, aliasId] of [
      ['LexInvoke', TEST_ALIAS_ID],
      ['LexInvokeWeb', webAlias.attrBotAliasId],
    ] as const) {
      handler.addPermission(name, {
        principal: new ServicePrincipal('lexv2.amazonaws.com'),
        sourceAccount: this.account,
        sourceArn: aliasArn(aliasId),
      })
    }

    // Fly gives each machine a signed identity token, so the web app holds no AWS keys.
    const issuer = `oidc.fly.io/${props.flyOrg}`
    const fly = new OidcProviderNative(this, 'FlyOidc', {
      url: `https://${issuer}`,
      clientIds: ['sts.amazonaws.com'],
    })
    const webRole = new Role(this, 'WebRole', {
      roleName: 'broker-ivr-web',
      description: 'Lets the web app on Fly talk to the IVR bot',
      assumedBy: new WebIdentityPrincipal(fly.oidcProviderArn, {
        StringEquals: { [`${issuer}:aud`]: 'sts.amazonaws.com' },
        StringLike: { [`${issuer}:sub`]: `${props.flyOrg}:${props.flyApp}:*` },
      }),
    })
    webRole.addToPrincipalPolicy(
      new PolicyStatement({
        actions: ['lex:PutSession', 'lex:RecognizeUtterance'],
        resources: [aliasArn(webAlias.attrBotAliasId)],
      }),
    )

    new CfnOutput(this, 'BotId', { value: bot.attrId })
    new CfnOutput(this, 'BotAliasId', { value: webAlias.attrBotAliasId })
    new CfnOutput(this, 'WebRoleArn', { value: webRole.roleArn })
  }
}
