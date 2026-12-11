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
6. [The TV's IP address changed](#6-the-tvs-ip-address-changed)
7. [Keep Developer Mode alive (1000 hour timer)](#7-keep-developer-mode-alive-1000-hour-timer)
8. [Update MyStremio](#8-update-mystremio)
9. [Uninstall](#9-uninstall)
10. [Troubleshooting](#10-troubleshooting)
11. [Command cheat sheet](#11-command-cheat-sheet)

---

## 1. What you need

| | What | Notes |
|---|---|---|
| 📺 | LG TV with webOS | TV and PC must be on the **same network** |
| 👤 | LG account | Free, create one at [webostv.developer.lge.com](https://webostv.developer.lge.com) |
| 📲 | **Developer Mode** app on the TV | Free, from the LG Content Store |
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

1. On the TV, open the **LG Content Store** (Apps), search for **Developer Mode** and install it.
2. Open the **Developer Mode** app and sign in with your LG account.
3. Turn **Dev Mode Status** to **ON**. The TV restarts.
4. Open the **Developer Mode** app again and turn **Key Server** to **ON**.
5. Note down the **IP address** shown in the app. This is your `<TV_IP>`.

Keep the app open for the next steps; you will need the passphrase it shows in step 4.

> 💡 **Tip:** Give the TV a fixed IP in your router (often called "DHCP reservation" or "static lease"). Then section 6 never happens.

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

## 6. The TV's IP address changed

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

## 7. Keep Developer Mode alive (1000 hour timer)

A Developer Mode session lasts **1000 hours** (about 41 days). The remaining time is shown in the Developer Mode app.

- **To extend:** open the **Developer Mode** app and press **Extend**. This resets the timer to 1000 hours. Doing it once every few weeks is enough.
- **If it runs out:** Developer Mode turns off and sideloaded apps like MyStremio are removed. Turn Dev Mode on again (section 2) and reinstall (section 5). If the TV's IP changed in the meantime, see section 6 first.

> 💡 Set yourself a monthly reminder to press **Extend**.

**Extend automatically (Windows):** [`tools/extend-devmode.ps1`](tools/extend-devmode.ps1) presses Extend for you. It reads the TV's session token with the webOS CLI and keeps it only on your PC (`%LOCALAPPDATA%\MyStremio`), so it also works while the TV is off. Install it once as a daily task:

```powershell
powershell -ExecutionPolicy Bypass -File tools\extend-devmode.ps1 -Install
```

It needs the TV set up as `tv` (section 4) and switched on the first time. The last result is in `%LOCALAPPDATA%\MyStremio\extend-devmode.log`.

**Alternative without a PC:** the Homebrew Channel app **Auto Dev Token Refresh** by [LucifersCircle](https://github.com/LucifersCircle) ([source](https://github.com/LucifersCircle/WebOS-Token-Refresh-App), [Homebrew page](https://repo.webosbrew.org/apps/com.pirate.refresh/)) extends the session from the TV itself, no root needed. It hands the token to its author's refresh service ([lg.pirate.vodka](https://github.com/LucifersCircle/webOS-Token-Refresh)), while the script above keeps it on your PC. Credit and thanks to LucifersCircle.

---

## 8. Update MyStremio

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

**Or with the Homebrew Channel:** if the [Homebrew Channel](https://github.com/webosbrew/webos-homebrew-channel) is installed on the TV, add MyStremio's repository once and install and update from the TV itself:

1. Open **Homebrew Channel** > **Settings** (gear icon) > **Add repository**.
2. Enter `https://raw.githubusercontent.com/xAlphiiJr/MyStremio/main/webos/homebrew/apps.json`.
3. Go back to the app list, open **MyStremio** and press **Install** (or **Update**).

---

## 9. Uninstall

```bash
ares-install --device tv --remove com.xalphiijr.mystremio
```

You can also remove it from the TV's app list like any other app. To remove the TV from the CLI as well:

```bash
ares-setup-device --remove tv
```

---

## 10. Troubleshooting

| Problem | Fix |
|---|---|
| `ares` is not recognized / command not found | Node.js or the CLI is missing: redo section 3, then open a **new** terminal. |
| PowerShell: *running scripts is disabled* | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| Timeout, `ECONNREFUSED`, `EHOSTUNREACH` | Wrong IP or TV off: see section 6. TV and PC must be on the same network (no guest Wi-Fi, no VPN on the PC). |
| `--getkey` fails or hangs | **Key Server** must be **ON** in the Developer Mode app. Check the IP. |
| Wrong passphrase | Type it exactly as shown on the TV (upper and lower case matter). It can change after a restart. |
| Authentication failed / permission denied | Run `ares-novacom --device tv --getkey` again (Key Server ON). |
| MyStremio disappeared from the TV | The Dev Mode timer ran out: see section 7. |
| `ares-install` fails with `FAILED_IPKG_INSTALL` or similar | Re-download the `.ipk` (file may be incomplete), check the file name, and make sure there is free storage on the TV. |
| App starts with a black screen | Close it, run `ares-launch --device tv com.xalphiijr.mystremio` again. If it persists, reinstall the latest release. |
| Need more details for a bug report | Run the failing command again with `-v` (verbose) and include the output. |

---

## 11. Command cheat sheet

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
