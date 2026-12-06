import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose.compiler)
    alias(libs.plugins.kotlin.ksp)
    alias(libs.plugins.kotlin.parcelize)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ktlint.gradle)
}

project.extra.set(
    "commitCount",
    providers
        .exec {
            commandLine("git", "rev-list", "--count", "HEAD")
        }.standardOutput.asText
        .get()
        .trim()
        .toInt(),
)

// Fork versions (Settings > Version): the India date of the master commit an APK is built from,
// yy.mm.dd, with .2, .3… for later merges the same day. The same first-parent history becomes the
// release notes (Settings > What's new), so every APK carries its own notes.
data class ForkRelease(
    val sha: String,
    val time: Long,
    val version: String,
    val title: String,
)

// A merge commit ("Merge pull request #205 from …") names its PR in the body, so use that
fun releaseTitle(
    subject: String,
    body: String,
): String {
    val pr = Regex("""^Merge pull request #(\d+)""").find(subject) ?: return subject
    val title = body.lineSequence().map { it.trim() }.firstOrNull { it.isNotEmpty() } ?: return subject
    return "$title (#${pr.groupValues[1]})"
}

fun forkReleases(log: String): List<ForkRelease> {
    val zone = ZoneId.of("Asia/Kolkata")
    val fmt = DateTimeFormatter.ofPattern("yy.MM.dd")
    val commits =
        log
            .split('\u001e')
            .mapNotNull { record ->
                val parts = record.trim().split('\u001f')
                if (parts.size < 3) return@mapNotNull null
                val time = parts[1].toLongOrNull() ?: return@mapNotNull null
                Triple(parts[0], time, releaseTitle(parts[2], parts.getOrNull(3).orEmpty()))
            }.reversed() // oldest first, to count each day's merges
    val perDay = mutableMapOf<String, Int>()
    return commits
        .map { (sha, time, title) ->
            val day =
                Instant
                    .ofEpochSecond(time)
                    .atZone(zone)
                    .format(fmt)
            val n = (perDay[day] ?: 0) + 1
            perDay[day] = n
            ForkRelease(sha, time, if (n == 1) day else "$day.$n", title)
        }.reversed()
}

val forkHistory: List<ForkRelease> =
    forkReleases(
        providers
            .exec {
                commandLine("git", "log", "--first-parent", "-n", "400", "--format=%H%x1f%ct%x1f%s%x1f%b%x1e")
                isIgnoreExitValue = true
            }.standardOutput.asText
            .get(),
    )
val forkHead: ForkRelease = forkHistory.firstOrNull() ?: ForkRelease("unknown", 0L, "0.0.0", "")

fun jsonString(s: String): String =
    buildString {
        append('"')
        for (c in s) {
            when {
                c == '"' -> append("\\\"")
                c == '\\' -> append("\\\\")
                c < ' ' -> append(String.format("\\u%04x", c.code))
                else -> append(c)
            }
        }
        append('"')
    }

// Newest first; the app groups them by version day
val forkReleaseNotesJson: String =
    forkHistory.take(200).joinToString(",\n", "[\n", "\n]\n") {
        """{"sha":${jsonString(it.sha)},"time":${it.time},"version":${jsonString(it.version)},"title":${jsonString(it.title)}}"""
    }

abstract class ForkReleaseNotesTask : DefaultTask() {
    @get:Input
    abstract val json: Property<String>

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    @TaskAction
    fun write() {
        outputDir
            .get()
            .file("release_notes.json")
            .asFile
            .writeText(json.get())
    }
}

val forkReleaseNotes =
    tasks.register<ForkReleaseNotesTask>("forkReleaseNotes") {
        json.set(forkReleaseNotesJson)
    }

// scripts/give-me-apk.sh names its GitHub release after this
tasks.register("printForkVersion") {
    val version = forkHead.version
    doLast { println(version) }
}

val kotlinToolchainVersion =
    JavaVersion
        .current()
        .majorVersion
        .toIntOrNull()
        ?.takeIf { JavaVersion.current().isCompatibleWith(JavaVersion.VERSION_17) }
        ?.coerceAtLeast(17)
        ?: 17

android {
    namespace = "com.nononsenseapps.feeder"
    compileSdk =
        libs.versions.compileSdk
            .get()
            .toInt()

    defaultConfig {
        applicationId = "com.nononsenseapps.feeder"
        // The version fields are set with actual values to support F-Droid
        // In Play variant, they are overridden and taken from git to support alpha/beta testing.
        // For actual releases they match.
        versionCode = 4191
        // Fork: date version (see forkReleases above); upstream's base stays in UPSTREAM_VERSION
        versionName = forkHead.version
        buildConfigField("String", "UPSTREAM_VERSION", "\"2.25.0\"")
        buildConfigField("String", "GIT_SHA", "\"${forkHead.sha}\"")
        buildConfigField("long", "GIT_TIME", "${forkHead.time}L")
        // TLS1.3 is enabled in Android 10 (29) and above
        minSdk = 29
        targetSdk =
            libs.versions.compileSdk
                .get()
                .toInt()

        vectorDrawables.useSupportLibrary = true

        androidResources.localeFilters.addAll(getListOfSupportedLocales())

        // For espresso tests
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        externalNativeBuild {
            cmake {
                // whisper.cpp for podcast transcripts: phones and the emulator only (other ABIs
                // build slowly and the feature says it is unavailable there)
                abiFilters.addAll(
                    (project.findProperty("ABI_FILTERS") as String?)?.split(",")?.map(String::trim)
                        ?: listOf("arm64-v8a", "x86_64"),
                )
                arguments += listOf("-DCMAKE_BUILD_TYPE=Release", "-DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON")
            }
        }
    }

    externalNativeBuild {
        cmake {
            path = file("src/main/cpp/CMakeLists.txt")
            version = "3.22.1"
        }
    }
    ndkVersion = "26.1.10909125"

    dependenciesInfo {
        // Disables dependency metadata when building APKs (not wanted for reproducible builds)
        includeInApk = false
        // Disables dependency metadata when building Android App Bundles
        includeInBundle = false
    }

    ksp {
        arg(RoomSchemaArgProvider(File(projectDir, "schemas")))
    }

    sourceSets {
        // To test Room we need to include the schema dir in resources
        named("androidTest") {
            assets.directories.add("$projectDir/schemas")
        }
    }

    signingConfigs {
        create("shareddebug") {
            storeFile = rootProject.file("shareddebug.keystore")
            storePassword = "android"
            keyAlias = "AndroidDebugKey"
            keyPassword = "android"
        }
        if (project.hasProperty("STORE_FILE")) {
            create("release") {
                storeFile = file(project.property("STORE_FILE") as String)
                storePassword = project.findProperty("STORE_PASSWORD") as String?
                keyAlias = project.findProperty("KEY_ALIAS") as String?
                keyPassword = project.findProperty("KEY_PASSWORD") as String?
            }
        }
    }

    buildTypes {
        val debug =
            getByName("debug") {
                isMinifyEnabled = false
                isShrinkResources = false
                applicationIdSuffix = ".debug"
                isPseudoLocalesEnabled = true
                proguardFiles(
                    getDefaultProguardFile("proguard-android-optimize.txt"),
                    "proguard-rules.pro",
                )
                signingConfig = signingConfigs.getByName("shareddebug")
            }
        val release =
            getByName("release") {
                isMinifyEnabled = true
                isShrinkResources = true
                proguardFiles(
                    getDefaultProguardFile("proguard-android-optimize.txt"),
                    "proguard-rules.pro",
                )
                if (project.hasProperty("STORE_FILE")) {
                    signingConfig = signingConfigs.getByName("release")
                }
                // Lets CI builds install alongside (or over) other variants of the app
                (project.findProperty("APP_ID_SUFFIX") as String?)?.let {
                    applicationIdSuffix = it
                }
                // Fork CI: keep R8 shrinking (unshrunk APK is ~100 MB) but skip its
                // slow optimization passes
                if (project.findProperty("FAST_R8") == "true") {
                    proguardFile("proguard-ci-fast.pro")
                }
                // Fork CI: only package native libraries for these ABIs (e.g. "arm64-v8a")
                (project.findProperty("ABI_FILTERS") as String?)?.let {
                    ndk.abiFilters.addAll(it.split(",").map(String::trim))
                }
            }
        // See androidComponents below for related configurations
        flavorDimensions += "store"
        productFlavors {
            create("fdroid") {
                dimension = "store"
                // Keeping default version values for F-Droid
            }
            create("play") {
                dimension = "store"
                versionName = "2.25.0"
                versionCode = project.extra["commitCount"] as Int?
                applicationIdSuffix = ".play"
            }
        }
    }
    testOptions {
        unitTests {
            isReturnDefaultValues = true
        }
        managedDevices {
            allDevices {
                maybeCreate<com.android.build.api.dsl.ManagedVirtualDevice>("pixel2api30").apply {
                    // Use device profiles you typically see in Android Studio.
                    device = "Pixel 2"
                    // Use only API levels 27 and higher.
                    apiLevel = 30
                    // To include Google services, use "google".
                    systemImageSource = "aosp-atd"
                    testedAbi = "x86"
                }
            }
        }
    }

    compileOptions {
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }

    buildFeatures {
        compose = true
        buildConfig = true
        aidl = false
        resValues = false
        shaders = false
    }

    packaging {
        resources {
            excludes.addAll(
                listOf(
                    "META-INF/DEPENDENCIES",
                    "META-INF/LICENSE",
                    "META-INF/LICENSE.md",
                    "META-INF/LICENSE.txt",
                    "META-INF/license.txt",
                    "META-INF/LICENSE-notice.md",
                    "META-INF/NOTICE",
                    "META-INF/NOTICE.txt",
                    "META-INF/notice.txt",
                    "META-INF/ASL2.0",
                    "META-INF/AL2.0",
                    "META-INF/LGPL2.1",
                ),
            )
        }

        jniLibs {
            // libkiwix: the ZIM tab only needs libzim (the Kiwix server and library parts are 28 MB
            // per ABI), and only on the ABIs whisper.cpp is built for
            excludes.addAll(
                listOf(
                    "**/libkiwix.so",
                    "**/libkiwix_wrapper.so",
                    "lib/armeabi-v7a/libzim.so",
                    "lib/armeabi-v7a/libzim_wrapper.so",
                    "lib/x86/libzim.so",
                    "lib/x86/libzim_wrapper.so",
                ),
            )
            // youtubedl-android runs its bundled Python as a program, which needs the native
            // libraries extracted to disk
            useLegacyPackaging = true
            // Attempting any kind of stripping can introduce randomness and make the build non-reproducible
            // Debug symbols should have been stripped already anywah
            keepDebugSymbols.add("**/*.so")
        }
    }

    lint {
        abortOnError = true
        disable.addAll(listOf("MissingTranslation", "AppCompatCustomView", "InvalidPackage"))
        error.addAll(listOf("InlinedApi", "StringEscaping"))
        explainIssues = true
        ignoreWarnings = true
        textOutput = file("stdout")
        textReport = true
    }
}

androidComponents {
    onVariants { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(forkReleaseNotes, ForkReleaseNotesTask::outputDir)
    }
    beforeVariants { variantBuilder ->
        if (variantBuilder.buildType == "debug") {
            // Only allow debug build of fdroid flavor
            variantBuilder.enable = variantBuilder.productFlavors.containsAll(listOf("store" to "fdroid"))
        }
    }
}

composeCompiler {
    includeSourceInformation = true
    // reportsDestination = layout.buildDirectory.dir("compose_metrics")
}

kotlin {
    jvmToolchain(kotlinToolchainVersion)
    compilerOptions {
        allWarningsAsErrors = false
        jvmTarget = JvmTarget.JVM_11
    }
}

configurations.all {
    resolutionStrategy {
//    failOnVersionConflict()
    }
}

// gradle ktlint are not updating ktlint as they should
// so need to specify to make it compatible with compose rules
ktlint {
    version.set("1.5.0")
}

dependencies {
    implementation(libs.media3.exoplayer)
    implementation(libs.kiwix.libkiwix)
    // On-device summaries with Gemini Nano (fork only: proprietary Google library)
    implementation(libs.mlkit.genai.prompt)
    implementation(libs.mlkit.genai.summarization)
    // Join sync by scanning the add-device QR code (fork only: Play services, no camera permission)
    implementation(libs.gms.code.scanner)
    implementation(libs.media3.session)
    // Offline reading: playing saved YouTube videos, and saving them with yt-dlp on the phone (fork only)
    implementation(libs.media3.ui)
    implementation(libs.youtubedl.android)
    ktlintRuleset(libs.ktlint.compose)
    ksp(libs.room)
    // For java time
    coreLibraryDesugaring(libs.desugar)

    // BOMS
    implementation(platform(libs.okhttp.bom))
    implementation(platform(libs.compose.bom))
    implementation(platform(libs.openai.client.bom))
    implementation(platform(libs.retrofit.bom))

    // Dependencies
    implementation(libs.bundles.android)
    implementation(libs.bundles.compose)
    implementation(libs.bundles.jvm)
    implementation(libs.bundles.okhttp.android)
    implementation(libs.bundles.kotlin)
    implementation(libs.openai.client)
    implementation(libs.ktor.client.okhttp)

    implementation(libs.glance.appwidget)
    implementation(libs.glance.material3)
    implementation(libs.glance.preview)
    implementation(libs.glance.appwidget.preview)

    // Markdown
    implementation(libs.jetbrains.markdown)

    // Tests
    testImplementation(libs.bundles.kotlin)
    testImplementation(libs.bundles.test)

    androidTestImplementation(platform(libs.compose.bom))
    androidTestImplementation(libs.bundles.kotlin)
    androidTestImplementation(libs.bundles.android.test)

    debugImplementation(libs.compose.ui.test.manifest)
}

fun getListOfSupportedLocales(): List<String> {
    val resFolder = file(projectDir.resolve("src/main/res"))

    return resFolder
        .list { _, s ->
            s.startsWith("values")
        }?.filter { folder ->
            val stringsSize = resFolder.resolve("$folder/strings.xml").length()
            // values/strings.xml is over 13k in size so this filters out too partial translations
            stringsSize > 10_000L
        }?.map { folder ->
            if (folder == "values") {
                "en"
            } else {
                folder.substringAfter("values-")
            }
        }?.sorted()
        ?: listOf("en")
}

tasks {
    register("generateLocalesConfig") {
        val resFolder = file(projectDir.resolve("src/main/res"))
        inputs.files(
            resFolder
                .listFiles { file ->
                    file.name.startsWith("values")
                }?.map { file ->
                    file.resolve("strings.xml")
                } ?: error("Could not resolve values folders!"),
        )

        val localesConfigFile = file(projectDir.resolve("src/main/res/xml/locales_config.xml"))
        outputs.file(projectDir.resolve("src/main/res/xml/locales_config.xml"))

        doLast {
            val langs = getListOfSupportedLocales()
            val localesConfig =
                """
                <?xml version="1.0" encoding="utf-8"?>
                <locale-config xmlns:android="http://schemas.android.com/apk/res/android">
                ${langs.joinToString(" ") { "<locale android:name=\"$it\"/>" }}
                </locale-config>
                """.trimIndent()

            localesConfigFile.bufferedWriter().use { writer ->
                writer.write(localesConfig)
            }
        }
    }
}

class RoomSchemaArgProvider(
    @get:InputDirectory
    @get:PathSensitive(PathSensitivity.RELATIVE)
    val schemaDir: File,
) : CommandLineArgumentProvider {
    override fun asArguments(): Iterable<String> {
        // Note: If you're using KSP, change the line below to return
        return listOf("room.schemaLocation=${schemaDir.path}")
    }
}
