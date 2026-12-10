# Build the Teza8 APK on Windows (beginner guide)

You will build the Android app **in the cloud for free** with Expo (EAS Build). Your PC only sends the code. Do **one step at a time**. Type each command exactly, press **Enter**, and wait until it finishes before the next one.

> We use `npm.cmd` and `npx.cmd` (not `npm` / `npx`) because Windows PowerShell blocks the plain versions.

---

## Step 1. Install Node.js (one time)

1. Open **https://nodejs.org** and download the **LTS** version for Windows.
2. Run the file and click **Next** until it finishes.

## Step 2. Open PowerShell

Press the **Windows key**, type `PowerShell`, press **Enter**.

## Step 3. Check Node works

```powershell
node -v
```

You should see something like `v22.x.x`. If you see an error, restart the PC and try again.

## Step 4. Go to the Teza8 folder

Unzip `orbit.zip` into your **Documents** folder, so you have `Documents\orbit`. Then:

```powershell
cd $HOME\Documents\orbit
```

## Step 5. Install the app's parts (takes a few minutes)

```powershell
npm.cmd install
```

Warnings in yellow are normal. Wait until you get the prompt back.

## Step 6. Make a free Expo account

Open **https://expo.dev/signup** in your browser and sign up (free). Remember your username and password.

## Step 7. Log in to Expo from PowerShell

```powershell
npx.cmd eas-cli login
```

If it asks to install `eas-cli`, type `y` and press **Enter**. Then type your Expo username/email and password.

## Step 8. Start the build

```powershell
npx.cmd eas-cli build -p android --profile preview
```

It will ask a few questions. Answer like this:

| Question                                                              | Type |
| --------------------------------------------------------------------- | ---- |
| Would you like to automatically create an EAS project for @you/teza8? | `y`  |
| Generate a new Android Keystore?                                      | `y`  |

Then it uploads the code and builds. This takes about **10–20 minutes** (free builds can wait in a queue). You can close PowerShell; the build keeps going online.

## Step 9. Download the APK

When it finishes, PowerShell shows a link like `https://expo.dev/accounts/you/projects/teza8/builds/...`.
Open it and press **Download**. You get a file ending in `.apk`.

You can also open **https://expo.dev** → your project → **Builds** at any time.

## Step 10. Install on your phone

1. Copy the `.apk` to your phone (or open the build link on the phone).
2. Tap it. If Android asks, allow **Install unknown apps** for your browser or Files app.
3. Open **Teza8**.

---

## Optional: use your own price proxy

Prices come from a small proxy server (it keeps the CoinGecko key secret). If you deployed your own (see README → _Run the proxy_), either:

- type its address in the app: **Settings → Price proxy → Save**, or
- before Step 8, open `eas.json` in Notepad and change `EXPO_PUBLIC_ORBIT_PROXY_URL` to your address.

## If something goes wrong

| Problem                                 | Fix                                                                                                         |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `npm.ps1 cannot be loaded`              | You typed `npm`. Use `npm.cmd`.                                                                             |
| `node is not recognized`                | Install Node (Step 1), then close and reopen PowerShell.                                                    |
| `eas: command not found`                | Use `npx.cmd eas-cli ...` exactly as written.                                                               |
| Build failed                            | Open the build link, scroll to the red error, and send it to whoever is helping you. Then run Step 8 again. |
| "You have reached the free build limit" | Wait until next month, or ask a teammate to build with their free account.                                  |

---

## Moving from Orbit to Teza8 (one time)

The app was renamed Teza8 with a new Android package (`com.dayowin.teza8`), so it installs **next to** the old Orbit app instead of updating it.

1. In the repo folder, link the new name to a fresh Expo project (answer the prompts to create `@bromo981/teza8`):

   ```powershell
   npx.cmd eas-cli init
   ```

2. Build as usual (Step 8). EAS asks to generate a new Android Keystore for the new package: answer `y`.
3. Install the new APK, open Teza8 and connect your wallet again (Phantom treats it as a new app).
4. Uninstall the old Orbit app when you are happy with Teza8. Circles, rounds and invites keep working: they live on chain and in the Circle hub, and Teza8 still opens old `orbit://` invite links.
