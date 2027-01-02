import java.net.URI
plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }
val site = (findProperty("site") as String?) ?: "https://hearth.bhuyainria.workers.dev"
android {
    namespace = "family.hearth.app"
    compileSdk = 36
    defaultConfig {
        applicationId = "family.hearth.app"; minSdk = 26; targetSdk = 36; versionCode = 1; versionName = "1.0"
        buildConfigField("String", "SITE", "\"$site\""); manifestPlaceholders["host"] = URI(site).host; manifestPlaceholders["clear"] = site.startsWith("http:").toString() // only for tests on the same computer
    }
    // The key never goes into the repository. Without it an unsigned build is made.
    val store = System.getenv("HEARTH_KEYSTORE")
    if (store != null) signingConfigs.create("own") { storeFile = file(store); storePassword = System.getenv("HEARTH_KEYPASS"); keyAlias = "hearth"; keyPassword = System.getenv("HEARTH_KEYPASS") }
    buildTypes { release { isMinifyEnabled = true; isShrinkResources = true; proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro"); if (store != null) signingConfig = signingConfigs.getByName("own") } }
    buildFeatures { buildConfig = true }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    dependenciesInfo { includeInApk = false }
}
kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }
dependencies {
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.activity:activity-ktx:1.11.0")
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("org.unifiedpush.android:connector:3.0.10")
    implementation("org.unifiedpush.android:embedded-fcm-distributor:3.1.0")
}
