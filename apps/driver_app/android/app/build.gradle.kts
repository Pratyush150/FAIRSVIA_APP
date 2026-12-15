import java.util.Base64
import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Play upload key, read from android/key.properties (gitignored, never
// committed). Holds storeFile, storePassword, keyAlias, keyPassword.
val releaseKeyFile = rootProject.file("key.properties")
val releaseKey = Properties().apply {
    if (releaseKeyFile.exists()) releaseKeyFile.inputStream().use { load(it) }
}

// android:usesCleartextTraffic. Off in a release build unless that build's own
// API_BASE_URL is http:// (a LAN test build); a store build pointed at https://
// can never fall back to plaintext. Debug/profile builds keep it on for
// localhost and LAN servers. Flutter hands dart-defines to Gradle as base64.
val releaseApiBaseUrl: String = ((project.findProperty("dart-defines") as String?)
    ?.split(",")
    ?.filter { it.isNotBlank() }
    ?.map { d: String -> String(Base64.getDecoder().decode(d), Charsets.UTF_8) }
    ?: emptyList())
    .firstOrNull { it.startsWith("API_BASE_URL=") }
    ?.removePrefix("API_BASE_URL=")
    ?: ""
val releaseAllowsCleartext: Boolean = releaseApiBaseUrl.startsWith("http://")

// Google Maps SDK key, read from android/secrets.properties (gitignored) and
// injected as the ${MAPS_API_KEY} manifest placeholder. Empty when absent so the
// build never fails on a missing key (the map just won't render).
val mapsSecretsFile = rootProject.file("secrets.properties")
val mapsApiKey: String = Properties().apply {
    if (mapsSecretsFile.exists()) mapsSecretsFile.inputStream().use { load(it) }
}.getProperty("MAPS_API_KEY") ?: ""

android {
    namespace = "in.novarobotics.fairsvia.driver"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "in.novarobotics.fairsvia.driver"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = maxOf(flutter.minSdkVersion, 21)
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
        manifestPlaceholders["MAPS_API_KEY"] = mapsApiKey
        manifestPlaceholders["usesCleartextTraffic"] = "true"
    }

    signingConfigs {
        create("release") {
            if (releaseKeyFile.exists()) {
                keyAlias = releaseKey.getProperty("keyAlias")
                keyPassword = releaseKey.getProperty("keyPassword")
                storeFile = file(releaseKey.getProperty("storeFile"))
                storePassword = releaseKey.getProperty("storePassword")
            }
        }
    }

    buildTypes {
        release {
            // The Play upload key when android/key.properties exists (gitignored;
            // see docs/play-store-release.md). Without it, release builds are
            // debug-signed so `flutter run --release` still works locally, but
            // Play rejects them: tools/release/build-android.sh refuses to
            // build a store bundle without the key.
            signingConfig = if (releaseKeyFile.exists())
                signingConfigs.getByName("release") else signingConfigs.getByName("debug")
            manifestPlaceholders["usesCleartextTraffic"] = releaseAllowsCleartext.toString()
        }
    }

    // The flutter_stripe plugin's release lint (:stripe_android:lintVitalAnalyzeRelease)
    // pulls a lint-only classpath needing com.google.android.gms:play-services-tapandpay,
    // which isn't always resolvable here — and lint is static analysis of the plugin, not
    // required for a working APK. Skip release lint so a green build doesn't hinge on
    // fetching that artifact.
    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
