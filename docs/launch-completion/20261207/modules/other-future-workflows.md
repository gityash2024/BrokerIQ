# Other Future Workflows / Legacy

The baseline is the deployed Social Publishing Build 146. This module inventories supported routes, jobs and actions that rely on the shared Legacy policy and assigns ownership without changing access.

## First pass

The first pass inspected 768 literal NestJS HTTP route declarations in tracked `*.controller.ts` files and resolved them with the current shared module matcher. Twenty-four declarations resolve to the `legacy` fallback before guard exceptions are considered.

| Area | Declarations | Ownership to check |
| --- | ---: | --- |
| Owner properties | 5 | Owners & Leases, including owner-facing property access |
| Account profile, privacy and preferences | 8 | Tenant profile, work email, contacts, data export, location and tokens |
| Reviews, inventory and sharing | 5 | Broker reviews, inventory overview, listing action and share kit |
| Calling and Exotel callbacks | 3 | Lead calling and provider callback lifecycle |
| Previous social posts and callback | 2 | Existing social delivery and history |
| Notification images | 1 | Private notification media delivery |

The Web feedback widget and the lead click-to-call and call-history controls explicitly read the Legacy policy. Feedback routes themselves are exempt from the shared path policy and have separate controls. The module guard also has route-specific exemptions for inventory sector aggregates and private notification images. A static fallback match does not establish effective access or prove that an endpoint is unused.

Before moving ownership, inspect registered routes, method-specific and public guards, firm and role grants, worker dispatch and current Web/Android callers. Verify equivalent access and stable links for each moved action. The audit leaves the current policy and application behavior in place.
