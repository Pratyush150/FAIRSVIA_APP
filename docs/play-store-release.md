# Play Store release (Android)

What is ready, how to build, and what only the owner can do. Written
2026-12-09.

## The upload key

- One upload key signs all three apps:
  `/home/nova-robotics/pratyush/fairsvia-release-keys/` (outside the repo,
  mode 700). It holds `fairsvia-upload.jks` and `key.properties` with its
  password.
- Each app's `android/key.properties` is a symlink to that file. They are
  gitignored, never commit them.
- Fingerprints (Play Console asks for these when you register the upload key,
  and Firebase / Google Maps key restrictions want the SHA-1):
  - SHA-1 `50:59:2F:2C:4B:E7:07:BC:A5:17:FB:39:7A:2B:E9:14:13:5C:05:67`
  - SHA-256 `2C:8F:F6:FD:5C:AD:2E:AC:76:13:F8:09:E8:CC:BA:FD:8C:6A:B6:23:94:05:6E:95:94:69:F0:25:98:CB:03:C3`
- **Back the folder up now**, off this machine (password manager or an
  encrypted drive). With Play App Signing, Google holds the real app-signing
  key, so a lost upload key can be reset through Play support, but that takes
  days and blocks every update meanwhile.
- In Play Console, choose **Play App Signing** (the default) when creating each
  app. Play re-signs with its own key: for Maps and Firebase restrictions add
  **both** this upload key's SHA-1 and the app-signing key's SHA-1 that Play
  Console shows under Setup → App signing.

Without `key.properties` a release build is debug-signed (so
`flutter run --release` still works on any machine), and the build script
below refuses to make a store build.

## Building

    API_BASE_URL=https://api.<domain>/api/v1 \
    PRIVACY_URL=https://<domain>/privacy TERMS_URL=https://<domain>/terms \
    FIREBASE_PROJECT_ID=... FIREBASE_SENDER_ID=... FIREBASE_API_KEY=... \
    FIREBASE_APP_ID_RIDER=... FIREBASE_APP_ID_DRIVER=... \
    tools/release/build-android.sh

- Output in `dist/android/`: `fairsvia-rider-release.aab`,
  `fairsvia-driver-release.aab` (upload these), `fairsvia-admin-release.apk`
  (install directly; the admin app is not for the store).
- It refuses to build unless every required setting is present: an `https`
  server, the privacy and terms URLs, the upload key, a Maps key in each app's
  `android/secrets.properties`, and the Firebase settings (or `ALLOW_NO_PUSH=1`).
- `MARKET` defaults to `us` (first launch is the US: $, +1, miles). Pass
  `MARKET=in` for an India build.
- Each file's signature is checked against the upload key after the build.
- `BUILD_NUMBER=<n>` sets the Play `versionCode`. Every upload needs a higher
  one than the last; the pubspec starts at `1.0.0+1`.

## Owner: Play Console checklist

- [ ] Developer account. **If it is a personal account** (not an
      organisation), Google requires a closed test with at least 12 testers
      for 14 days before the app can be published to everyone.
- [ ] Create the apps: `in.novarobotics.fairsvia.rider`,
      `in.novarobotics.fairsvia.driver`. The package name can never be
      changed after the first upload.
- [ ] Store listing: name, short and full description, icon (512 px), feature
      graphic (1024×500), phone screenshots.
- [ ] Privacy policy URL: `https://api.fairsvia.com/api/v1/public/privacy`
      (terms: `.../public/terms`), served from docs/legal/*.md (commit 0bf3298
      and later). The text still needs counsel review: the owner's call before
      submitting for production review.
- [ ] Data safety form: email, phone, name, precise location (driver: also
      while the app is in the background, through a foreground service; the
      app does not hold the background-location permission), payment info
      (handled by Stripe), photos (driver documents), crash data (if Sentry
      is on).
- [ ] Account deletion URL (Data safety, and "Delete account" in App
      content): `https://<public API host>/api/v1/public/delete-account`
      (e.g. `https://api.fairsvia.com/api/v1/public/delete-account`). No
      login; the person confirms with a code sent to their email, then the
      account is deleted exactly as in the app.
- [ ] Content rating questionnaire; target audience (18+).
- [ ] App access: reviewers sign in with a fixed code (store-review login).
      **Set on production 2026-12-24:** `REVIEW_LOGIN_EMAILS=play-review@fairsvia.com`
      plus `REVIEW_LOGIN_CODE` in the VM's `backend/.env.prod` (never in git;
      the code is in the owner's private reviewer-logins file). For that
      address no email is sent and the code is accepted; still rate- and
      attempt-limited, never for an admin.
      In Play Console -> App content -> App access choose "All or some
      functionality is restricted", add one set of instructions per app:
      - Name: `Reviewer sign-in`. Username: `play-review@fairsvia.com`.
        Password: the 6-digit code.
      - Instructions (rider): "Open the app, enter the email address above,
        tap Continue, then enter the 6-digit code. No email is sent to this
        address; the code is fixed for review. Location: allow while using the
        app. Booking a ride works; whether a driver accepts depends on
        drivers being online in Miami, FL."
      - Instructions (driver): "Open the app, enter the email address above,
        tap Continue, then enter the 6-digit code. The account is already
        approved with a vehicle; tap Go online. Location: allow while using
        the app; the driver app shows an ongoing notification while online."
      One address serves both apps: signing in to the driver app and
      completing onboarding makes the account a driver, and it can still use
      the rider app. Cleaner: add a second address (e.g.
      `play-review-driver@fairsvia.com`) to `REVIEW_LOGIN_EMAILS` for the
      driver app.
      **Before submitting:** sign in once in the driver app as the reviewer,
      set up the vehicle, and approve the driver in the admin console
      (production has `DRIVER_AUTO_VERIFY` off). Otherwise the reviewer sees
      "Documents are not verified yet" and can't go online (seen on
      production 2026-12-24 with a new account).
- [ ] Driver app: **no background-location declaration is needed**. The app
      does not request `ACCESS_BACKGROUND_LOCATION` (removed from the manifest
      on 2026-12-15); location while backgrounded runs on the "while using"
      grant through the location foreground service, verified on the
      emulator. If Play still asks, answer that the permission isn't used.
- [ ] Foreground service declaration (driver app, `location` type): short
      video of going online, sending the app to the background, and the
      ongoing notification staying while the rider's map keeps updating.
- [ ] User-generated content (rider-driver trip chat): Play requires a way to
      report and to block. Both apps have them in the chat's ⋮ menu: "Report
      chat" files a `safety` support ticket with the trip's messages (review
      these in the admin console), and "Block" stops the two being matched
      again and removes a favourite. Account -> Blocked people lists and
      unblocks. Someone has to read those tickets: that is the moderation
      Play expects.
- [x] Release AABs built 2026-12-24 from 0bf3298 with
      `tools/release/build-android.sh rider driver` (MARKET=us,
      API https://api.fairsvia.com/api/v1, PRIVACY_URL/TERMS_URL above, real
      Firebase config): `dist/android/fairsvia-{rider,driver}-release.aab`,
      versionName 1.0.0, versionCode 1. Checked: signed with the upload key
      (SHA-1 `50:59:2F:2C:4B:E7:07:BC:A5:17:FB:39:7A:2B:E9:14:13:5C:05:67`);
      targetSdk 36; no `AD_ID`, `READ_CONTACTS` or
      `ACCESS_BACKGROUND_LOCATION`; `usesCleartextTraffic=false`; every 64-bit
      `.so` has 16 KB ELF LOAD alignment and the bundletool universal APK
      passes `zipalign -c -P 16`. The universal APK ran on the Android 15
      emulator against production (email sign-up, map, search, quote).
      Maps app-key restriction: Play re-signs with its own app-signing key,
      so add **both** SHA-1s: the upload key above and Play Console ->
      Setup -> App signing -> "App signing key certificate" after the first
      upload. Bump `version:` in each pubspec (or `BUILD_NUMBER`) for every
      later upload.
- [ ] Upload the `.aab` files to **Internal testing** first, install from Play,
      check, then promote.

## Not done here

- iOS / App Store: needs a Mac (CLAUDE.md rule 2).
