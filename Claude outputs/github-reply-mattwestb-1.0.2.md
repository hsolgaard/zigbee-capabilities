Thanks Matt, that's great to hear, and thanks for testing the manual install route too. Your steps (replace the `custom_components` folder, delete the old card from `www`, restart) are exactly right.

Good catch on the log message. Home Assistant recently deprecated the way the integration looked up existing ZHA devices at startup. It does no harm today, but it would have stopped working in 2027.9. It's fixed in **1.0.2**, out now: https://github.com/hsolgaard/zha-bindings-manager-integration/releases/tag/v1.0.2

After updating, that warning should be gone from the log.

Good luck with 2026.11 and the coordinator in light groups. Let me know how the bindings look after that update. It would be interesting to see what changes on the Map.
