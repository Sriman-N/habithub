# HabitKit — Android app

A habit tracker with a contribution-grid heatmap, three view modes, add/edit habits,
color + icon picking, and streaks. Data is stored on the device with `localStorage`, so
it persists between launches and works fully offline.

## Features

- **Mark today done** — completion is a deliberate check, one per day. The heatmap is a
  read-only history; you can't mark arbitrary past days by tapping squares.
- **Weekly goals** — set a target like 3×/week per habit and track progress.
- **Categories / labels**, **streaks & statistics** (chart icon, top right).
- **Configurable compact list** — 5 / 7 / 14 / 30 days, toggle habit names.
- **Reminders** — up to 3 daily times per habit (see note below).
- **Archive & restore**, **export / import** (JSON backup), **dashboard toggles** (gear icon).

**Reminders note:** reminders use Android local notifications, so they only fire in the
installed APK, not the browser preview. The first time, Android asks permission to send
notifications — allow it. **Home-screen widgets are not included** — those need native
Android code, separate from this web app.

This folder is a complete **Capacitor + React** project. The web app is already built and
embedded in the native project. You just need to compile it into an APK. Pick whichever
path fits what you have installed.

---

## Option A — Build in the cloud (no Android Studio needed) ✅ easiest

1. Create a new **GitHub** repository and push this whole folder to it.
2. GitHub automatically runs the included workflow (`.github/workflows/build-apk.yml`).
   - If it doesn't start, open the **Actions** tab → **Build APK** → **Run workflow**.
3. When it finishes (a few minutes), open the run and download the
   **HabitKit-debug-apk** artifact. Inside is `app-debug.apk`.
4. Copy the APK to your phone and install it (you'll need to allow
   "Install unknown apps" for your file manager or browser).

Nothing to install locally — GitHub's build machines have the Android SDK preinstalled.

---

## Option B — Build locally with Android Studio

Requirements: **Node.js 18+** and **Android Studio** (which bundles the Android SDK).

```bash
npm install          # restores dependencies (including Capacitor's Android library)
npm run build        # builds the web app into dist/
npx cap sync android # copies the web app into the native project
```

Then either:

- **GUI:** open the `android/` folder in Android Studio, wait for Gradle to sync, and choose
  **Build ▸ Build Bundle(s) / APK(s) ▸ Build APK(s)**. Click "locate" in the popup to find it.

- **Command line:**
  ```bash
  cd android
  ./gradlew assembleDebug        # on Windows: gradlew.bat assembleDebug
  ```

The APK lands at:
```
android/app/build/outputs/apk/debug/app-debug.apk
```

---

## Installing the APK on your phone

This is a **debug** build, which is perfect for installing on your own device:

1. Transfer `app-debug.apk` to the phone (USB, email, cloud drive, etc.).
2. Tap it. Android will ask permission to install from this source — allow it.
3. Open **HabitKit** from your app drawer.

> A debug APK is fine for personal use. To publish on the Google Play Store you'd need a
> **signed release** build (`./gradlew assembleRelease` with a signing key) — say the word
> and I can walk you through that.

---

## Editing the app later

The whole UI lives in `src/App.jsx`. After changing it, re-run:

```bash
npm run build && npx cap sync android
```

then rebuild the APK.

## Changing the app name or icon

- **Name:** `android/app/src/main/res/values/strings.xml` (the `app_name` value).
- **App ID:** currently `com.habitkit.tracker` (in `capacitor.config.json` and
  `android/app/build.gradle`). Change before publishing.
- **Icon:** replace the `ic_launcher` images under `android/app/src/main/res/mipmap-*`,
  or use Android Studio's **Image Asset** tool.
