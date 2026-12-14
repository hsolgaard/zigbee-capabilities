Hi Matt, a bigger update this time, and I'd really value you testing it on both your systems.

**1.0.0 is out, and the backend has grown into a full integration.** It's now called the **ZHA Bindings Manager integration** and lives in a renamed repo:

👉 **https://github.com/hsolgaard/zha-bindings-manager-integration**

(The old `zha-bindings-manager-backend` address redirects there.)

It includes the card itself, so there's one thing to install. It adds:

- a **ZHA Bindings** page in the sidebar, with no dashboard YAML needed
- shared storage, as before
- a notification when you remove a device that other devices are still bound to
- updates that always load fresh, because the integration serves the card itself. This should end the "production loads the old version" problem you saw.

**Upgrading from what you have now (card from HACS plus backend 0.2.0):**

1. In HACS, update **ZHA Bindings Manager Backend** (it now shows as ZHA Bindings Manager) to 1.0.0, then restart Home Assistant.
2. **ZHA Bindings** appears in the sidebar. You'll also get a notice under **Settings → Repairs** saying the card is installed twice. That's expected.
3. If you use the card on any of your own dashboards, go to **Settings → Devices & services → ZHA Bindings Manager → Configure** and turn on **Load the card on every page**.
4. Remove the **ZHA Bindings Manager** card from **HACS → Frontend**, restart, and hard-refresh your browser (Ctrl/Cmd+Shift+R).
5. The toolbar should now say **v1.0.0**, ⚙ → About should say the integration is installed, and the Repairs notice should be gone.

Your saved data stays where it is.

**What I'd love to hear back:**

- Did the upgrade go smoothly on both test and production?
- Is everything you had saved still there (scans, floor plan, settings)?
- Did your leftover rows from removed devices clear after a full **Scan bindings**? Or, before that, does the **Forget** button work on them?
- Does the search box on the Devices tab work for your larger network?
- Anything confusing in the README or the Repairs message?

Thanks again for all the testing and suggestions. Several things in this release came straight from you.
