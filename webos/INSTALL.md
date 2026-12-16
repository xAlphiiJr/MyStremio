# Install MyStremio on an LG webOS TV

This guide walks you through installing MyStremio on an LG TV with webOS, using the free LG **Developer Mode**. Work through it top to bottom; every command is ready to copy. Replace the placeholders in `<ANGLE_BRACKETS>` with your own values.

> **Takes about 20 minutes** the first time. Updates take one command.

---

## Contents

1. [What you need](#1-what-you-need)
2. [Prepare the TV (Developer Mode)](#2-prepare-the-tv-developer-mode)
3. [Prepare the PC (webOS CLI)](#3-prepare-the-pc-webos-cli)
4. [Connect the PC to the TV](#4-connect-the-pc-to-the-tv)
5. [Install and launch MyStremio](#5-install-and-launch-mystremio)
6. [Optional: install and update from the TV (Homebrew Channel)](#6-optional-install-and-update-from-the-tv-homebrew-channel)
7. [The TV's IP address changed](#7-the-tvs-ip-address-changed)
8. [Keep Developer Mode alive (1000 hour timer)](#8-keep-developer-mode-alive-1000-hour-timer)
9. [Update MyStremio](#9-update-mystremio)
10. [Uninstall](#10-uninstall)
11. [Troubleshooting](#11-troubleshooting)
12. [Command cheat sheet](#12-command-cheat-sheet)

---

## 1. What you need

| | What | Notes |
|---|---|---|
| 📺 | LG TV with webOS | TV and PC must be on the **same network** |
| 👤 | LG developer account | Free, created at [webostv.developer.lge.com](https://webostv.developer.lge.com) in step 2.1 |
| 📲 | **Developer Mode** app on the TV | Free, from the LG Content Store (step 2.2) |
| 💻 | PC (Windows, macOS or Linux) | |
| 🟩 | [Node.js](https://nodejs.org) (LTS version) | Needed for the webOS CLI |
| 🛠️ | `@webos-tools/cli` | LG's command line tools, installed in step 3 |
| 📦 | MyStremio `.ipk` file | From [Releases](https://github.com/xAlphiiJr/MyStremio/releases), pick the newest `webos-v…` release and download `MyStremio-webOS-vX.Y.Z.ipk` |

Values used in this guide:

| Placeholder | Meaning | Example |
|---|---|---|
| `<TV_IP>` | IP address of the TV | `192.168.1.50` |
| `<VERSION>` | MyStremio version you downloaded | `1.1.9` |
| `tv` | Name we give the TV in the CLI | keep it as `tv` |

The app ID of MyStremio is **`com.xalphiijr.mystremio`**.

---

## 2. Prepare the TV (Developer Mode)

Developer Mode is LG's free, official way to install apps that are not in the LG Content Store. You need an account on LG's developer site and the **Developer Mode** app on the TV. No PC is needed for this part.

### 2.1 Create an LG developer account (on your phone or PC)

1. Open [webostv.developer.lge.com](https://webostv.developer.lge.com).
2. Click **SIGN IN** at the top right, then choose to create an account. If you already have an LG account, you can try signing in with it first.
3. Fill in the form with your email address and a password, accept the terms, and confirm the email LG sends you if asked.
4. Sign in once on the website to make sure the account works.

You will type this **email address and password** into the TV in step 2.3. The account is free and does not need any payment details.

> ⚠️ One developer account can keep Developer Mode on **one TV at a time**. Signing in on a second TV turns Developer Mode off on the first one (and removes its sideloaded apps).

### 2.2 Install the Developer Mode app on the TV

1. Make sure the TV is connected to the internet.
2. Open the **LG Content Store** (called **Apps** on newer TVs).
3. Search for **Developer Mode** and install the app made by LG.

### 2.3 Turn Developer Mode on

1. Open the **Developer Mode** app from the TV's app list.
2. Sign in with the **email address and password** of your LG developer account (2.1).
3. Turn **Dev Mode Status** to **ON**. The TV restarts.
4. After the restart, open the **Developer Mode** app again and check that **Dev Mode Status** is **ON**. The app now also shows **Remain Session**, the time left before Developer Mode switches off (see section 8).

### 2.4 Turn the Key Server on and note the TV's details

1. In the **Developer Mode** app, turn **Key Server** to **ON**. The PC needs it to fetch the TV's key in section 4.
2. Note down the **IP address** shown in the app. This is your `<TV_IP>`.
3. The **passphrase** (6 characters, bottom left of the app screen, upper and lower case matter) is needed in section 4.

Keep the app open for the next steps.

> ℹ️ **Key Server** turns itself off every time the TV restarts. Turn it on again whenever you connect the PC or webOS Dev Manager to the TV for the first time.

> 💡 **Tip:** Give the TV a fixed IP in your router (often called "DHCP reservation" or "static lease"). Then section 7 never happens.

> ⚠️ Developer Mode also switches off if the TV restarts **ten times without a network connection**. Keep the TV online.

---

## 3. Prepare the PC (webOS CLI)

1. Install **Node.js LTS** from [nodejs.org](https://nodejs.org).
2. Open a terminal (Windows: **PowerShell**) and install the webOS CLI:

```bash
npm install -g @webos-tools/cli
```

3. Check that it works:

```bash
ares --version
```

> **Windows:** if PowerShell says *"running scripts is disabled on this system"*, run this once and try again:
> ```powershell
> Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
> ```

---

## 4. Connect the PC to the TV

### 4.1 Register the TV

```bash
ares-setup-device --add tv --info "host=<TV_IP>" --info "port=9922" --info "username=prisoner"
```

Check that it is listed:

```bash
ares-setup-device --list
```

### 4.2 Get the SSH key from the TV

Make sure **Key Server is ON** in the Developer Mode app, then run:

```bash
ares-novacom --device tv --getkey
```

When asked for a **passphrase**, type the 6 characters shown in the Developer Mode app on the TV (case sensitive).

### 4.3 Test the connection

```bash
ares-device --device tv --system-info
```

If this prints TV details (model, webOS version, …), you are connected. You can now turn **Key Server OFF** again if you like.

---

## 5. Install and launch MyStremio

In the terminal, go to the folder with the downloaded `.ipk` (for example your Downloads folder):

```bash
cd ~/Downloads
```

Install:

```bash
ares-install --device tv MyStremio-webOS-v<VERSION>.ipk
```

Launch:

```bash
ares-launch --device tv com.xalphiijr.mystremio
```

Done 🎉. MyStremio now also appears in the TV's app list, so you can start it with the remote from now on.

---

## 6. Optional: install and update from the TV (Homebrew Channel)

The [Homebrew Channel](https://github.com/webosbrew/webos-homebrew-channel) is a free, open source app store for webOS by the webosbrew community. Once it is on the TV and MyStremio's repository is added, you install and update MyStremio with the remote, without a PC. It works on a normal Developer Mode TV; **no root needed**.

> ⚠️ The Homebrew Channel is installed through Developer Mode too, so the 1000 hour timer in section 8 still applies. If Developer Mode runs out, the Homebrew Channel and MyStremio are both removed.

### 6.1 Download the Homebrew Channel `.ipk`

Get it only from the official webosbrew release page:

1. Open [github.com/webosbrew/webos-homebrew-channel/releases/latest](https://github.com/webosbrew/webos-homebrew-channel/releases/latest).
2. Under **Assets**, download `org.webosbrew.hbchannel_<HBC_VERSION>_all.ipk` (for example `org.webosbrew.hbchannel_0.8.0_all.ipk`). You do not need the `.manifest.json` file.

### 6.2 Install it on the TV

Developer Mode must be on (section 2). Pick **one** of these ways:

**A. With the webOS CLI** (if you did sections 3 and 4): in a terminal, go to the folder with the downloaded file and run

```bash
ares-install --device tv org.webosbrew.hbchannel_<HBC_VERSION>_all.ipk
```

**B. With webOS Dev Manager** (a desktop app with buttons, no command line):

1. Download webOS Dev Manager from [github.com/webosbrew/dev-manager-desktop/releases/latest](https://github.com/webosbrew/dev-manager-desktop/releases/latest): Windows `…_x64_en-US.msi`, macOS `…_universal.dmg`, Linux `.AppImage` or `.deb`.
2. Install and open it, then add your TV: enter the TV's IP address and the **passphrase** from the Developer Mode app. **Key Server** must be **ON** while you add it (section 2.4).
3. Open the app list of your TV in Dev Manager and install the downloaded `org.webosbrew.hbchannel_…_all.ipk` with its install button.

The **Homebrew Channel** now appears in the TV's app list.

### 6.3 Add the MyStremio repository

1. On the TV, open **Homebrew Channel** and go to **Settings**.
2. Choose **Add repository** and enter this address exactly:

```
https://raw.githubusercontent.com/xAlphiiJr/MyStremio/main/webos/homebrew/apps.json
```

3. Go back to the app list, open **MyStremio** and press **Install**.

From now on, open **MyStremio** in the Homebrew Channel and press **Update** when a new version is out.

---

## 7. The TV's IP address changed

Symptoms: commands hang, time out, or fail with `ECONNREFUSED` / `EHOSTUNREACH`.

1. Open the **Developer Mode** app on the TV and read the new IP.
2. Update the saved device:

```bash
ares-setup-device --modify tv --info "host=<NEW_TV_IP>"
```

3. Test:

```bash
ares-device --device tv --system-info
```

If you still get an authentication error, fetch the key again (**Key Server ON** first):

```bash
ares-novacom --device tv --getkey
```

**Still not working? Start fresh:**

```bash
ares-setup-device --remove tv
ares-setup-device --add tv --info "host=<NEW_TV_IP>" --info "port=9922" --info "username=prisoner"
ares-novacom --device tv --getkey
```

---

## 8. Keep Developer Mode alive (1000 hour timer)

A Developer Mode session lasts **1000 hours** (about 41 days). The remaining time is shown as **Remain Session** in the Developer Mode app.

- **To extend:** with the TV online, open the **Developer Mode** app and press **Extend**. This resets the timer to 1000 hours. Doing it once every few weeks is enough.
- **If it runs out:** it can no longer be extended. Developer Mode turns off and sideloaded apps like MyStremio (and the Homebrew Channel) are removed. Sign in to the Developer Mode app again, turn Dev Mode on (section 2) and reinstall (section 5 or 6). If the TV's IP changed in the meantime, see section 7 first.

> 💡 Set yourself a monthly reminder to press **Extend**.

**Extend automatically (Windows):** [`tools/extend-devmode.ps1`](tools/extend-devmode.ps1) presses Extend for you. It reads the TV's session token with the webOS CLI and keeps it only on your PC (`%LOCALAPPDATA%\MyStremio`), so it also works while the TV is off. Install it once as a daily task:

```powershell
powershell -ExecutionPolicy Bypass -File tools\extend-devmode.ps1 -Install
```

It needs the TV set up as `tv` (section 4) and switched on the first time. The last result is in `%LOCALAPPDATA%\MyStremio\extend-devmode.log`.

**Alternative without a PC:** the Homebrew Channel app **Auto Dev Token Refresh** by [LucifersCircle](https://github.com/LucifersCircle) ([source](https://github.com/LucifersCircle/WebOS-Token-Refresh-App), [Homebrew page](https://repo.webosbrew.org/apps/com.pirate.refresh/)) extends the session from the TV itself, no root needed. It hands the token to its author's refresh service ([lg.pirate.vodka](https://github.com/LucifersCircle/webOS-Token-Refresh)), while the script above keeps it on your PC. Credit and thanks to LucifersCircle.

---

## 9. Update MyStremio

1. Download the new `MyStremio-webOS-v<VERSION>.ipk` from [Releases](https://github.com/xAlphiiJr/MyStremio/releases).
2. Install it over the old one (your settings stay):

```bash
ares-install --device tv MyStremio-webOS-v<VERSION>.ipk
ares-launch --device tv com.xalphiijr.mystremio
```

Check which version is installed:

```bash
ares-install --device tv --list
```

**Or with the Homebrew Channel** (section 6): open **MyStremio** in the Homebrew Channel and press **Update**.

---

## 10. Uninstall

```bash
ares-install --device tv --remove com.xalphiijr.mystremio
```

You can also remove it from the TV's app list like any other app. To remove the TV from the CLI as well:

```bash
ares-setup-device --remove tv
```

---

## 11. Troubleshooting

| Problem | Fix |
|---|---|
| `ares` is not recognized / command not found | Node.js or the CLI is missing: redo section 3, then open a **new** terminal. |
| PowerShell: *running scripts is disabled* | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| Timeout, `ECONNREFUSED`, `EHOSTUNREACH` | Wrong IP or TV off: see section 7. TV and PC must be on the same network (no guest Wi-Fi, no VPN on the PC). |
| `--getkey` fails or hangs | **Key Server** must be **ON** in the Developer Mode app. Check the IP. |
| Wrong passphrase | Type it exactly as shown on the TV (upper and lower case matter). It can change after a restart. |
| Authentication failed / permission denied | Run `ares-novacom --device tv --getkey` again (Key Server ON). |
| MyStremio disappeared from the TV | The Dev Mode timer ran out: see section 8. Signing in to the Developer Mode app on another TV with the same account does the same. |
| Homebrew Channel: MyStremio is missing from the list | Check the repository address in **Settings** (section 6.3) and that the TV is online. |
| Homebrew Channel: checksum or download error | A new release was just published; wait a few minutes and try again. |
| `ares-install` fails with `FAILED_IPKG_INSTALL` or similar | Re-download the `.ipk` (file may be incomplete), check the file name, and make sure there is free storage on the TV. |
| App starts with a black screen | Close it, run `ares-launch --device tv com.xalphiijr.mystremio` again. If it persists, reinstall the latest release. |
| Need more details for a bug report | Run the failing command again with `-v` (verbose) and include the output. |

---

## 12. Command cheat sheet

```bash
# One-time setup
npm install -g @webos-tools/cli
ares-setup-device --add tv --info "host=<TV_IP>" --info "port=9922" --info "username=prisoner"
ares-novacom --device tv --getkey

# Check connection
ares-device --device tv --system-info

# Install / update and launch
ares-install --device tv MyStremio-webOS-v<VERSION>.ipk
ares-launch --device tv com.xalphiijr.mystremio

# Installed apps
ares-install --device tv --list

# TV got a new IP
ares-setup-device --modify tv --info "host=<NEW_TV_IP>"
ares-novacom --device tv --getkey

# Uninstall
ares-install --device tv --remove com.xalphiijr.mystremio
```
