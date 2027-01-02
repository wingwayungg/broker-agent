import { App } from 'aws-cdk-lib'
import { IvrStack } from '../lib/ivr-stack.ts'

// analyticsReporting would add a metadata resource, and a switched-off stack must have none.
const app = new App({ analyticsReporting: false })

new IvrStack(app, 'BrokerIvr', {
  // "enabled" in cdk.json, or `-c enabled=false` (which arrives as a string).
  enabled: String(app.node.tryGetContext('enabled')) !== 'false',
  flyOrg: app.node.getContext('flyOrg'),
  flyApp: app.node.getContext('flyApp'),
  env: { region: 'ca-central-1' },
})
