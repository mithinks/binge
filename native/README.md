# iPhone app (Capacitor)

This folder wraps the web app (the folder above) into a native iPhone app for the App Store,
using [Capacitor](https://capacitorjs.com). The app runs the same code as the website and talks to the same
Supabase database. Inside the app it also uses the native share sheet and haptics (see `../native.js`).

The web files are bundled inside the app, so it opens instantly and works offline. **When you change the web
app, run `npm run sync` and upload a new build**; the App Store version doesn't update by itself.

## What you need

- A Mac with **Xcode** (free, from the Mac App Store) and **Node.js 24+** (nodejs.org)
- An **Apple Developer Program** membership ($99/year): developer.apple.com/programs
- An iPhone for testing (optional but recommended)

## One-time setup

1. **Pick your bundle ID and name.** In `capacitor.config.json`, change:
   - `appId`: a unique reverse-domain ID you'll register with Apple, e.g. `com.yourname.showdown`
   - `appName`: the name under the icon (e.g. `Showdown`)
2. **Set your website address.** In `../config.js`, set `PUBLIC_URL` to your live site
   (e.g. `https://your-app.vercel.app`) so shared links from the app open your website.
   Also set `SUPPORT_EMAIL`.
3. Install and build:
   ```bash
   cd native
   npm install
   npm run sync
   npm run open
   ```
   `npm run open` opens the project in Xcode.
4. In Xcode, select the **App** target → **Signing & Capabilities**:
   - Team: your Apple Developer team
   - Bundle Identifier: the same `appId` as step 1
   - Also update **Display Name** under the **General** tab if you changed the name.

## Test on your iPhone

Plug in your iPhone (or pick a simulator) at the top of Xcode and press **▶ Run**.

## Upload to the App Store

1. In App Store Connect (appstoreconnect.apple.com) → **Apps → +**, create the app with the same bundle ID.
2. In Xcode: choose **Any iOS Device** as the destination, then **Product → Archive**.
3. In the Organizer window that opens: **Distribute App → App Store Connect → Upload**.
4. The build appears in App Store Connect (TestFlight tab) after ~15 minutes of processing.
   Add yourself and friends as testers, then submit for review from the app's page.

Each new upload needs a higher build number: Xcode → App target → General → **Build** (1, 2, 3…).
Change **Version** (1.0 → 1.1) for releases people will see.

## Changing the icon or launch screen

Replace `resources/icon.png` (1024×1024, no transparency) and `resources/splash.png` (2732×2732), then:

```bash
npm run assets
```

## Already set up for you

- iPhone only, portrait, dark appearance, light status bar
- `ITSAppUsesNonExemptEncryption = false` (answers Apple's export-compliance question automatically)
- Native share sheet and haptic taps (ratings, face-offs, saving)
- In-app account deletion, report and block, privacy policy and support pages (App Store requirements)

## Not yet done

- **Push notifications** (e.g. "Alex recommended a show"). These need your Apple Developer account
  (an APNs key) and a small server-side sender. Recommended before submitting: Apple reviews
  web-wrapper apps for "enough native functionality", and notifications help a lot.
- App Store listing: screenshots, description, keywords, privacy questionnaire, age rating.
