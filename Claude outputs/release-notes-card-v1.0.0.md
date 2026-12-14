## ZHA Bindings Manager 1.0.0

1.0.0 marks the card as stable. It also introduces a second way to install it.

### Two ways to install, one version number

ZHA Bindings Manager now comes in two forms that run the same card and always share the same version number:

- **The card on its own** (this repository): installs from HACS with no restart, and keeps its data in each browser. Nothing changes for existing users.
- **The [ZHA Bindings Manager integration](https://github.com/hsolgaard/zha-bindings-manager-integration)**: includes this card and adds a **ZHA Bindings** sidebar page, shared storage across browsers, notices when you remove a device that others are bound to, and updates that always load fresh. It replaces ZHA Bindings Manager Backend.

Install one or the other, not both. See **Two ways to install** in the README.

### What's new in the card

- **Sidebar page support.** The integration's sidebar page runs this card full-page, using the same saved data as a dashboard card.
- **⚙ → About** shows whether you're on a card-only install or the integration (with its version). It also warns if the page is running a different copy of the card from the one the integration includes.
- **Installing the card twice no longer breaks the page.** If a second copy loads, it steps aside and logs which version is running.
- **Shared storage follows the integration's setting.** If it's switched off there, the card uses this browser's storage.

### Upgrading

Update through HACS, then hard-refresh your browser (Ctrl/Cmd+Shift+R). The toolbar should show **v1.0.0**.

If you use the backend: update it to the integration's 1.0.0 as well (same repository, now renamed). It includes this card, so you can then remove the separate card from HACS. The integration's README explains how.
