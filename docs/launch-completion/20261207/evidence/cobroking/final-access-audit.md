# Final access audit — 14 December 2026

The approved Web/Android UI remains unchanged. Release candidate09dec8f was built and passed CI49249798952, but is superseded for activation by the access fixes below. Its signed artifact and previous upgrade evidence do not validate a later source pin.

Two isolated real-Postgres regression cases failed before the fix and passed after it:

- An accepted third-firm full Broker Admin could read another participating firm's private document by its ID. Document listing, ledger, disputes and resolutions already had participating-firm checks. Direct downloads now require a participating firm's full Admin, except an accepted executor reading their own upload.
- An accepted Agent moved to a different firm retained private contact/proof access through user identity alone. Accepted scope and completion actions now bind both user and firm. Listing queries use the same binding.

Workflow regression:16 passed. Before/after logs are retained privately in output/cobroking-release/third-firm-boundary-{before,after}.log. These tests use isolated fixtures and intercepted providers; no production documents, clients or messages were accessed.

Activation also explicitly requires Co-broking approval and the accepted-firm/private-document boundary regression, in addition to existing Campaign and prior-flow checks.

The user confirmed offers only to the client/property firms, with payout between those firms. New offer selection and stale acceptance enforce that scope. Deployment is pending fresh exact-source CI, signed release and server regression evidence for this final policy. No Co-broking production migration or activation has been performed at this checkpoint.
