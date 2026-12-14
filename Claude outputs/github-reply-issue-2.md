Thanks for the screenshot, that helps a lot.

**0 devices read, 7 did not respond** means *every* device failed, including the mains-powered plugs and the coordinator itself. Plugs and the coordinator never sleep, so this isn't the usual "battery devices were asleep" situation. When every device fails, the cause is almost always **zha-toolkit**, which ZHA Bindings Manager uses to read binding tables, rather than your devices.

Could you check these for me?

1. **Is ZHA Toolkit installed and loaded?** Look under **Settings → Devices & services**. It must be the HACS integration [`zha-toolkit`](https://github.com/mdeweerd/zha-toolkit), set up and not showing an error. Which version is it?
2. **Does zha-toolkit work on its own?** Go to **Developer tools → Actions**, switch to **YAML mode**, paste the following, replace the address with one of your plugs' IEEE (shown on its ZHA device page), and click **Perform action**:

   ```yaml
   action: zha_toolkit.binds_get
   data:
     ieee: "00:11:22:33:44:55:66:77"
   ```

   Please paste the response you get back, or the error.
3. **Any errors in the log?** Go to **Settings → System → Logs** and search for `zha_toolkit`. Please paste anything you find there.
4. **Browser console:** open the card, press F12 (or use a desktop browser), and run **Scan bindings** again. Then copy any lines starting with `[ZHA Bindings Manager]` or `ZHA Binding Map: could not read bindings`. They include the exact error for each device.

With that I should be able to see what's going wrong.

You also found a real problem with the message itself: it shouldn't have suggested sleepy devices when your plugs and coordinator failed too. **1.0.3** fixes that. When nothing responds, the card now says zha-toolkit is the likely cause and shows the actual error, and if zha-toolkit isn't installed at all it says so before scanning. If you update to 1.0.3 and scan again, the message should already tell us what's wrong. Please paste it here.
