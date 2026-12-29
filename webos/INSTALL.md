# Install MyStremio on an LG TV

[Overview](README.md) · [Changelog](CHANGELOG.md)

You need an LG TV with webOS 6 (2021) or newer, a PC in the same network and about 20 minutes. Apps from outside LG's store need LG's free **Developer Mode**. No root needed.

Replace `<TV_IP>` with your TV's IP address and `<VERSION>` with the version you downloaded.

## Install

### 1. Turn on Developer Mode on the TV

1. Create a free account on [webostv.developer.lge.com](https://webostv.developer.lge.com).
2. On the TV, install the app **Developer Mode** from the LG Content Store (**Apps** on newer TVs) and log in with that account.
3. Turn **Dev Mode Status** on. The TV restarts.
4. Open the app again and turn **Key Server** on. Note the **IP address** and the 6-character **passphrase**.

One account keeps Developer Mode on for one TV at a time.

### 2. Connect the PC

Install [Node.js](https://nodejs.org) (LTS), open a terminal (on Windows: PowerShell) and run:

```bash
npm install -g @webos-tools/cli
ares-setup-device --add tv --info "host=<TV_IP>" --info "port=9922" --info "username=prisoner"
ares-novacom --device tv --getkey
```

Type the passphrase from the TV when asked. Upper and lower case matter. To test the connection:

```bash
ares-device --device tv --system-info
```

### 3. Install the app

Download `MyStremio-webOS-v<VERSION>.ipk` from the newest [`webos-v…` release](https://github.com/xAlphiiJr/MyStremio/releases?q=webos-v&expanded=true), open a terminal in that folder and run:

```bash
ares-install --device tv MyStremio-webOS-v<VERSION>.ipk
```

MyStremio is now in the TV's app list. Start it and log in with your Stremio account, easiest with your phone.

For ratings, cast photos and submitting skip times, add your free API keys under **Settings → MyStremio → Plugins**.

## Keep Developer Mode on

Developer Mode ends after **1000 hours** (about 41 days). The TV then removes MyStremio. Extend it before that:

- **By hand:** open the **Developer Mode** app on the TV and press **Extend** every few weeks.
- **Automatically with a Windows PC:** [`tools/extend-devmode.ps1`](tools/extend-devmode.ps1) presses Extend once a day. It needs the connection from step 2, and the TV on the first time. Your TV's token stays on your PC.

  ```powershell
  powershell -ExecutionPolicy Bypass -File extend-devmode.ps1 -Install
  ```

- **Automatically on the TV:** the Homebrew app [Auto Dev Token Refresh](https://repo.webosbrew.org/apps/com.pirate.refresh/) by [LucifersCircle](https://github.com/LucifersCircle/WebOS-Token-Refresh-App). It sends the token to its author's server.

Developer Mode also ends if the TV restarts ten times without internet.

## Homebrew Channel (optional)

With the [Homebrew Channel](https://github.com/webosbrew/webos-homebrew-channel) you install and update MyStremio with the remote. It needs Developer Mode too.

1. Download `org.webosbrew.hbchannel_<VERSION>_all.ipk` from its [latest release](https://github.com/webosbrew/webos-homebrew-channel/releases/latest) and install it with `ares-install --device tv <file>`. If you prefer an app with buttons, use [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop/releases/latest).
2. On the TV, open **Homebrew Channel → Settings → Add repository** and enter:

   ```
   https://raw.githubusercontent.com/xAlphiiJr/MyStremio/main/webos/homebrew/apps.json
   ```

3. Open **MyStremio** in the list and press **Install**.

## Update

MyStremio tells you once when a new version is out. Your settings stay.

- **Homebrew Channel:** open **MyStremio** there and press **Update**.
- **PC:** download the new `.ipk` and run the `ares-install` command from step 3 again.

## Uninstall

Remove it from the TV's app list, or run:

```bash
ares-install --device tv --remove com.xalphiijr.mystremio
```

## Problems

| Problem | Fix |
|---|---|
| `ares-…` is not recognized | Install Node.js and the CLI (step 2), then open a new terminal. |
| PowerShell: *running scripts is disabled* | Run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once. |
| Commands hang, `ECONNREFUSED`, `EHOSTUNREACH` | Is the TV on and in the same network, without VPN? If its IP address changed: `ares-setup-device --modify tv --info "host=<TV_IP>"`. A fixed IP in your router prevents this. |
| `--getkey` or the login fails | Turn **Key Server** on (it turns off with every restart) and run `--getkey` again. The passphrase can change after a restart. |
| MyStremio is gone | Developer Mode ran out, or you used the account on another TV. Turn it on again and reinstall. |
| Homebrew Channel: checksum or download error | A new version is just being published. Try again in a few minutes. |
| `ares-install` fails | Download the `.ipk` again and check the free storage on the TV. |
| Black screen after the start | Close and reopen the app. If that does not help, reinstall it. |
