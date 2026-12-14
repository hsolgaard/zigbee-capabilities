## ZHA Bindings Manager integration 1.0.0

ZHA Bindings Manager Backend is now the **ZHA Bindings Manager integration**. It includes the ZHA Bindings Manager card (1.0.0), and from now on both share one version number.

### New

- **ZHA Bindings sidebar page** (admins only), running the card full-page. No dashboard YAML needed.
- **The card is served by the integration**, so every update loads fresh. No more stale browser caches.
- **Configure** (Settings → Devices & services → ZHA Bindings Manager) has four switches:
  - **Sidebar page** (on)
  - **Load the card on every page** (off). Only needed to put the card on your own dashboards; it adds about 380 KB to every page load.
  - **Shared storage** (on)
  - **Removed-device notices** (on)
- **Repairs notice** if the card is also installed separately from HACS.

### Upgrading from ZHA Bindings Manager Backend

1. Update in HACS and **restart Home Assistant**. Your saved data stays where it is, and the entry is renamed automatically.
2. **ZHA Bindings** appears in the sidebar.
3. If you also have the card from HACS, you'll see a Repairs notice. If you use the card on your own dashboards, turn on **Load the card on every page** first. Then remove the card from HACS → Frontend and restart.
4. If you set up the old YAML sidebar dashboard, you can remove it from `configuration.yaml`. The new page replaces it.

Requires Home Assistant 2024.7 or newer.
