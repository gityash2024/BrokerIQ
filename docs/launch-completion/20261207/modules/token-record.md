# Token Record

Token Record follows the combined release process in [the remaining master-plan scope](../MASTER-PLAN-FINAL-REVIEW.md). The current live feature remains governed by its existing settings.

A customer records a token paid outside BrokerIQ using the existing listing action. The record remains pending until the firm verifies receipt. The customer can attach a JPG, PNG, WebP or PDF to their pending record from Visits & tokens. Proof is immutable once attached, stored encrypted, served through authenticated routes, and kept out of public media URLs. Earlier records retain their original fields and status.

The user confirmed Broker Admin and explicitly authorized Sub-Broker Admin or Agent can verify receipt or record a refund. A grant requires Token Record view and Verify token payments. Agents do not receive verification by default. Other firms cannot see the record or open evidence.

Listing holds and token transitions update together. Concurrent confirmations preserve one verification timestamp and event. Cancelling a pending claim or refunding one of multiple received claims preserves the valid hold. Closing the last received claim releases it. Uploading proof alone does not verify payment or change the listing or lead.

The isolated PostgreSQL Growth acceptance suite passed 35 tests, including pending proof, private access and exact bytes, broker verification, explicit delegated and Agent permissions, denied ungranted access, concurrency, refund and listing-hold behavior. Workspace typechecks and the workflow ownership check passed. Capture actual Web and Android renders and verify the feature in the combined candidate before release review.
