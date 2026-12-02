import java.net.URI

plugins { id("com.android.application"); id("org.jetbrains.kotlin.android"); id("org.jetbrains.kotlin.plugin.compose") }

val updateManifestUrl = providers.gradleProperty("inkchatUpdateManifestUrl").orElse("").get()
if (updateManifestUrl.isNotEmpty()) {
    val source = URI(updateManifestUrl)
    require(source.scheme == "https" && source.host != null && source.userInfo == null &&
        source.fragment == null && source.port in listOf(-1, 443)) {
        "inkchatUpdateManifestUrl must be a public HTTPS manifest address."
    }
}

android {
    namespace = "app.inkchat.android"
    compileSdk = 35
    defaultConfig {
        applicationId = "app.inkchat.android"
        minSdk = 26
        targetSdk = 35
        versionCode = 15
        versionName = "0.5.9"
        buildConfigField("String", "UPDATE_MANIFEST_URL", "\"$updateManifestUrl\"")
    }
    buildFeatures { compose = true; buildConfig = true }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}
dependencies {
    implementation(platform("androidx.compose:compose-bom:2024.09.03"))
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.webkit:webkit:1.12.1")
}
