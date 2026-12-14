## What's new in 1.0, for anyone who knew the earlier versions

**Two ways to install, one version number.** The card on its own works exactly as before. The new **integration** grew out of the optional "backend" and includes the card, adding:

- a **ZHA Bindings** sidebar page (admins only), with no dashboard YAML;
- **shared storage**, so scans, floor plan and settings are the same on every device;
- a **notification when you remove a device that others are bound to**;
- **updates that just load**: the integration serves the card itself, so no more stale browser caches. One tester's production system kept running an older card than his test system, which is what prompted this.

If you end up with both installed, the integration raises a Repairs notice telling you which to remove. **Load the card on every page** is off by default: you only need it to put the card on your own dashboards, and it would otherwise load a 380 KB card on every page, including on family phones.

**Cleaning up bindings to devices that are gone.** This turned out to be two separate problems:

- *Bindings **from** a removed device.* The card never forgot devices you had removed from ZHA, so their old bindings sat in the table permanently, with an Unbind button that couldn't work. A full scan now clears them, and until then each row has a **Forget** button.
- *Bindings **to** a removed device.* Remove a bulb, and the switch bound to it still holds that binding. It uses one of the switch's few binding-table slots (often only 8 to 16) and keeps sending commands to nothing. A banner above the Bindings table counts these, and **Unbind all** removes them, then rescans to confirm.

Nothing is unbound automatically: a device you remove only to pair it again keeps its address, and its bindings simply work again.

**Smaller things**

- The Bindings tab shows **both directions**. Click any device to see what it controls *and* what controls it. Target names are clickable too.
- **Search works on the Devices tab**, and the search box is hidden where it does nothing.
- **Open in Home Assistant** from the exploded device view.
- The **version is shown in the toolbar**.
- The **Capability Explorer** leads each device with a plain-English overview (what it can be told to do, what it reports, whether it can control another device directly), plus Input/Output badges, product photos and Blakadder/manufacturer links.

Big thanks to MattWestb on GitHub, whose testing and feedback drove a good part of this release.
