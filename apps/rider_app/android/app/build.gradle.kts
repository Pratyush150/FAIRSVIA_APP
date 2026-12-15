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

// Visual Direction v2 variant builds (--dart-define=THEME=midnight|daylight|
// daynight) install as separate apps with their own name, so the three looks
// can sit side by side on one phone. Flutter hands dart-defines to Gradle as
// base64 in the "dart-defines" property. The default/turquoise/mono builds
// keep the normal ID, so they update the installed app as before.
val themeVariant: String = (project.findProperty("dart-defines") as String?)
    ?.split(",")
    ?.map { d: String -> String(Base64.getDecoder().decode(d), Charsets.UTF_8) }
    ?.firstOrNull { d: String -> d.startsWith("THEME=") }
    ?.removePrefix("THEME=")
    ?: ""
val variantLabel: String? = mapOf(
    "midnight" to "FAIRSVIA A · Midnight",
    "daylight" to "FAIRSVIA B · Daylight",
    "daynight" to "FAIRSVIA C · Day&Night",
    "local" to "FAIRSVIA D · Local",
    "ink" to "FAIRSVIA E · Ink",
    "glass" to "FAIRSVIA F · Glass",
    "clay3d" to "FAIRSVIA G · 3D",
    "indigo" to "FAIRSVIA · Indigo",
    "lapis" to "FAIRSVIA · Lapis",
    "marigold" to "FAIRSVIA · Marigold",
    "copper" to "FAIRSVIA · Copper",
    "garnet" to "FAIRSVIA · Garnet",
)[themeVariant]

android {
    namespace = "in.novarobotics.fairsvia.rider"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "in.novarobotics.fairsvia.rider"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = maxOf(flutter.minSdkVersion, 21)
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
        manifestPlaceholders["MAPS_API_KEY"] = mapsApiKey
        manifestPlaceholders["usesCleartextTraffic"] = "true"
        manifestPlaceholders["appLabel"] = variantLabel ?: "FAIRSVIA Rider"
        if (variantLabel != null) applicationIdSuffix = ".$themeVariant"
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
