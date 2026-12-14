## ZHA Bindings Manager integration 1.0.3

Includes card [1.0.3](https://github.com/hsolgaard/zha-bindings-manager/releases/tag/v1.0.3):

- **A scan where nothing responds now points to the likely cause.** If every device fails, including mains-powered devices and the coordinator, the card says zha-toolkit probably isn't working and shows the actual error, instead of blaming sleepy devices ([#2](https://github.com/hsolgaard/zha-bindings-manager-integration/issues/2)).
- **Scanning without zha-toolkit** stops with a clear message.
- **The scan summary separates battery devices** (missing a scan is normal) **from mains-powered ones** (named, worth checking).

No integration changes. Update in HACS (or replace the `custom_components/zha_bindings_manager/` folder) and restart Home Assistant.
