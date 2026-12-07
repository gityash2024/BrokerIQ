# Sharing deadline and compatibility acceptance

Local isolated QA only. All property/agent data and images in these captures are test fixtures, never staging/production records. These checks do not constitute signed-APK, physical-device or deployment acceptance.

- **Web390×844, old-server capability:** selected Half/Agent/review, then controlled capability404 before confirmation. No grant POST occurred. Fresh404 UI disabled Half while leaving existing Full sharing available. Captures `sharing-old-server-blocked-390.png`, `sharing-old-server-full-390.png`.
- **Web390×844, detail deadline:** actual timed Full record loaded, subsequent detail requests controlled503. After expiry, house/unit/owner phone disappeared; settled UI shows generic property heading plus Service Unavailable/Retry. Captures `sharing-timed-full-before-expiry-390.png`, `sharing-timed-full-expired-unavailable-390.png`.
- **Web390×844, Pending Survey folder:** actual timed Full row loaded in Sector46; list refreshes controlled503. Expired row/private facts disappeared from the actual folder DOM. Captures `sharing-folder-full-before-expiry-390.png`, `sharing-folder-expired-unavailable-390.png`.
- **Native360dp Android emulator:** signed132 QA debug shell loaded current Metro source and authenticated through the isolated real password-login route. Full property/editor showed house/owner phone, then device forwarding to the API was removed. After expiry the editor displayed only Refresh, with no house/owner form. Captures `sharing-native-editor-before-expiry.png`, `sharing-native-editor-expired-offline.png`. This is current-source native render evidence, not Build133 artifact/device acceptance.

Independent review found and fixed: Full restored drafts not adopting the fresh grant deadline; deadline crossing between render and effect setup; Survey/Available folder caches retaining expired rows and private action snapshots. Regression tests cover the actual native editor and folder render, failed refresh retaining query data, selection/action removal without revival after extension, and the render/effect timer edge.

Latest native run:52 suites,287 tests pass. Focused editor/clock run:10 tests pass. Latest Web production build and both client typechecks pass. API/shared code is unchanged by these final client fixes; the ongoing100-session/two-hour API soak remains separately tracked.

The c10b1d5 Android attempt was safely cancelled, ephemeral signing removed and warm dependency caches retained. No obsolete artifact was accepted or advertised.
