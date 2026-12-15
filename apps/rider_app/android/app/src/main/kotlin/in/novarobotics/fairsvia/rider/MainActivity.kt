package `in`.novarobotics.fairsvia.rider

import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build
import android.os.Bundle
import io.flutter.embedding.android.FlutterFragmentActivity

// flutter_stripe requires FlutterFragmentActivity (not FlutterActivity) so the
// Stripe PaymentSheet can attach its own fragments.
class MainActivity : FlutterFragmentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        createPushChannel()
    }

    // The channel FCM posts background pushes to (manifest
    // default_notification_channel_id; backend ANDROID_CHANNEL_ID). Without
    // it, Android 8+ files them under a low-priority "Miscellaneous" channel.
    // Creating an existing channel again is a no-op.
    private fun createPushChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val channel = NotificationChannel(
            "fairsvia_default",
            "Ride updates",
            NotificationManager.IMPORTANCE_HIGH,
        ).apply { description = "Driver arrival, trip status and payment updates" }
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }
}
