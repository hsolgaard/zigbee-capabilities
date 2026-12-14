## ZHA Bindings Manager integration 1.0.2

### Fixed

- **No more deprecation warning in the Home Assistant log.** On recent Home Assistant versions, starting the integration logged:

  > Detected that custom integration 'zha_bindings_manager' uses `device_registry.devices` as a mapping … This will stop working in Home Assistant 2027.9.0

  The integration now uses the supported way to look up existing ZHA devices. Everything keeps working as before; this just removes the warning and makes sure it carries on working after 2027.9.

Includes card [1.0.2](https://github.com/hsolgaard/zha-bindings-manager/releases/tag/v1.0.2), which has no changes.

Thanks to MattWestb for the report.

### Upgrading

Update in HACS (or replace the `custom_components/zha_bindings_manager/` folder) and restart Home Assistant.
