# Push notifications

Status (2026-12-09): **code complete on both sides, not yet live.** Going
live needs a Firebase project, which only the owner can create (steps below).
Until then every build runs without push and nothing else changes: the apps
still get everything live over the socket while they are open, and the in-app
inbox still fills.

## How it works

| Side | What | Where |
| --- | --- | --- |
| Backend | Pushes to the **rider**: no drivers found, driver accepted, driver arrived, trip started, start code locked, trip completed, trip cancelled, payment failed, scheduled ride started. Pushes to the driver: trip completed / cancelled by the rider. Each also lands in the in-app inbox. Sends go through a BullMQ queue with retries; a token FCM reports as dead is deleted. | `backend/src/notifications/` |
| Backend | Sends with FCM **HTTP v1** using a service account (the old server-key API was shut down in 2024). | `fcm-push.provider.ts`, env `FCM_SERVICE_ACCOUNT_JSON` |
| Apps | On sign-in the phone asks for notification permission (Android 13+ shows the system prompt), gets its FCM token and registers it (`POST /notifications/devices`); a rotated token replaces the old one. | `packages/core/lib/src/push/push_registrar.dart` |
| Apps | On sign-out the token is unregistered *before* the session is revoked, then deleted on the phone. On an expired session (no API access any more) the token is only deleted on the phone; FCM then rejects it and the backend prunes it. | same, via `AuthRepository.addSignOutHook` |
| Apps | If the token is still registered to another account (409, e.g. a shared phone whose last user's sign-out never reached the server), the app takes a fresh token and registers that. | same |
| Apps | Firebase itself lives in `packages/push_notifications` (rider + driver only), so `core`, the admin app, web builds and tests never load it. | `packages/push_notifications/` |

Push is never allowed to break anything: every step is best effort, and a
failure is logged and skipped.

## Going live (owner)

1. **Create a Firebase project** at console.firebase.google.com. It is a Google
   Cloud project, so it is blocked too while Google has the Maps project
   disabled if you reuse that one; a fresh project avoids that.
2. **Add two Android apps** to it: `in.novarobotics.fairsvia.rider` and
   `in.novarobotics.fairsvia.driver`. No need to download
   `google-services.json`: the build takes the same values as settings.
3. From Project settings, note: **Project ID**, **Project number** (= sender
   ID), **Web API key**, and each app's **App ID** (`1:…:android:…`). These
   identify the app, they are not secrets.
4. **Service account for the server:** Project settings → Service accounts →
   Generate new private key. This JSON *is* a secret: it goes only into
   `backend/.env.prod` as `FCM_SERVICE_ACCOUNT_JSON` (one line), never into git
   or a chat.
5. Build the apps with the values from step 3 (`tools/release/build-android.sh`
   reads `FIREBASE_PROJECT_ID`, `FIREBASE_SENDER_ID`, `FIREBASE_API_KEY`,
   `FIREBASE_APP_ID_RIDER`, `FIREBASE_APP_ID_DRIVER`).
6. Restart the backend; the log should say
   `Using FCM HTTP v1 push provider (project …)`.

Then test on a real phone: sign in, allow notifications, put the app in the
background, book a ride and have a driver accept it: the rider phone should
get the "driver accepted" notification.

## Not done / known limits

- **Ride offers to drivers are not pushed.** They go only over the live
  socket, so a driver must have the app open (or its foreground location
  service running) to get offers. A data push for `ride_offer` would wake a
  closed app; it needs a high-importance channel and testing on real phones.

- **Never tested against real Firebase.** No Firebase project exists yet, so
  delivery to a phone is unverified. Unit tests cover the registration logic;
  the trial release build starts Firebase with dummy settings.
- **While the app is open** a push is not shown as a system notification
  (Android's default for FCM); the open app already shows the event live.
- **Tapping a notification** opens the app at its normal start screen, not at
  the ride.
- **Notification channel:** Android files them under FCM's default channel.
- **iOS:** needs an APNs key uploaded to Firebase, the `aps-environment`
  entitlement and the iOS App ID; that needs a Mac (CLAUDE.md rule 2).
- `firebase_messaging` 17 deprecates `getToken()` in favour of a newer
  installation-ID API. The backend sends to registration tokens, so the app
  keeps `getToken()` on purpose; switching means changing both sides and
  testing on a real project.
