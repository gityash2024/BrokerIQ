# Inbox interaction and layout correction

The reported full-width list and squeezed conversation are replaced with explicit 340px/380px list columns and a flexible message pane. Phone layout retains list → conversation → Back. Each message pane owns its scrolling; selecting chats no longer calls scrollIntoView on the surrounding page. Reading older history is respected. Conversation rows support Enter/Space. The same Assistant uses the app-bar slot on Inbox to keep Send unobstructed. Narrow panes preserve the contact name and place the existing Lead link on a secondary row.

Local acceptance uses restored, existing records only. Chrome at six viewport/height combinations plus Firefox/WebKit at phone and desktop covered all four channels: 40 channel cases and 10 keyboard/Assistant open-close cases. After the narrow-header correction, another 28 channel cases and seven keyboard/Assistant cases checked names, bounded panes, composer visibility and page position. No JavaScript errors or blocked writes were reported. Native recorder cleanup, compact forms and native Assistant acceptance are tracked separately.

This is source/local evidence, not a claim of live activation, physical-device acceptance or provider delivery.
