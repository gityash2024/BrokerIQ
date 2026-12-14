# Social Publishing / Metricool — implementation started

The preceding approved Co-broking release is v2.3.104 / Build145 on application pin `a5b1f6272f1f69b3b874942b0decb99715be0fb2`. This module is being developed in its own checkout. **No Social module deployment or external publication has been performed.** Actual Web/Android screenshots will return to the user's normal approval process before deployment.

## Initial checkpoint

Added the organization-scoped Metricool connection definition, encrypted secret metadata and setup guidance. This is connection setup only; publishing and connection verification are not marked complete. No caller-editable brand identifier field is exposed in this initial setup. `SettingsService.resolve('metricool', firmId)` only uses that firm's saved enabled connection; platform and environment credentials cannot supply a different publishing identity. Existing Meta Page/Instagram integration and its optional listing autopost remain intact.

Shared registry tests verify the secret cannot be public, the setup belongs to Broker Connectors, no arbitrary brand field is accepted as configuration and existing Meta fields remain unchanged. Settings tests exercise absent firm scope, missing firm credentials, a platform-only credential, the current firm's encrypted identity and disabling the connection. Shared262 tests and21 adapter/settings/adjacent tests pass; API typecheck and scoped lint pass with existing source warnings. No test sends a post or authenticates to a real provider.

The read-only provider adapter now discovers brand IDs/names through the documented fixed HTTPS endpoint. It sends the token only in its authentication header, forbids redirects, bounds timeout/response bytes and strips unrelated provider account metadata from its result. Invalid account identity, provider authorization errors, duplicate/invalid brand metadata, oversized responses and transport failures fail closed without exposing the token or making a publishing request. This adapter is not yet wired to a public controller or automatic job; the connection definition remains non-testable until its authorized role-scoped route is complete.

## Provider reference

Metricool's [integration guide](https://help.metricool.com/basic-guide-for-api-integration-r97af) documents server authentication with `X-Mc-Auth` and account/brand scope, plus scheduler drafts, approval, status and cancellation endpoints. API access requires the firm's eligible Advanced or Custom plan; see [provider plan access](https://help.metricool.com/plans-add-ons-and-api-access-explained-xux1u). Public documentation was read without signing in, changing settings or buying a plan. Endpoint documentation does not establish that a client's account is connected or that any live publishing test passed.

## Remaining implementation

Complete the authorized provider connection route and verified firm-brand mapping, local editable drafts/media previews, delegated brand/channel permissions, Admin approvals, calendar and scheduled jobs. Before any provider write, recheck the current firm, actor, brand, media and exact approved revision. Persist claim/result states so an ambiguous provider create cannot be blindly retried. Keep scheduled-post removal distinct from deleting an already-published social post.

Default Agents to their own drafts and Admin review; preserve existing hierarchy and explicit delegation. Provider secrets stay server-side, and property previews must use current permitted sharing data. The existing Meta autopost, photo branding, Campaigns, Inventory links and Co-broking flows are regression targets. Render actual Web/native screens and actions, inspect responsive layouts, then request the user's UI approval for this module.
