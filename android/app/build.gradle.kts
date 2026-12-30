import java.util.Properties

plugins {
    id("com.android.application")
}

// The Windows app, in ../windows.
val upstream = rootProject.file("../windows")
val shellDir = upstream.resolve("shell").also {
    if (!it.resolve("webui/index.html").exists()) throw GradleException("Web UI not built yet: run windows/shell/scripts/build-webui.ps1 first.")
}
val assetsOut = file("src/main/assets/upstream")
// The TV interface is the one of MyStremio for webOS (written for a remote control); its folder is only read.
val webos = listOfNotNull(System.getenv("MYSTREMIO_WEBOS")?.let(::file), rootProject.file("../webos"))
    .firstOrNull { it.resolve("src/index.html").exists() }
    ?: throw GradleException("webOS app not found in ../webos. Set MYSTREMIO_WEBOS to use another folder.")
val jniLibsOut = file("src/main/jniLibs")

fun props(name: String): Properties? =
    rootProject.file(name).takeIf { it.exists() }?.let { f -> Properties().apply { f.inputStream().use(::load) } }

// Android's own version (mystremioVersion in gradle.properties); released under the tag android-v<version>.
val appVersion = property("mystremioVersion") as String

// APK file names like the Windows installer's: MyStremio-v<version>-arm64-v8a-release.apk
// Updater.kt finds the release asset by the "-<abi>.apk" ending: keep it when renaming.
base { archivesName = "MyStremio-v$appVersion" }

android {
    namespace = "com.xalphiijr.mystremio"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.xalphiijr.mystremio"
        minSdk = 26
        // Not 37 yet: there Android 17 blocks the home network (addons, media servers, a PC as streaming server)
        // until the app asks for ACCESS_LOCAL_NETWORK; below 37 the access comes with INTERNET.
        targetSdk = 36
        // Must grow with every release or Android refuses the update: 1.3.2 -> 110302, 1.4.0 -> 110400.
        // The 100000 keeps it above the codes of the APKs built from the Windows version (3.0.0 -> 30000).
        versionCode = appVersion.substringBefore('-').split('.').map(String::toInt)
            .let { (major, minor, patch) -> 100000 + major * 10000 + minor * 100 + patch }
        versionName = appVersion
    }

    // libmpv and the Rust core are native code, one copy per processor type, and make up most of the APK.
    // So there is one APK per type (phones and newer TVs: arm64-v8a, older TV boxes: armeabi-v7a,
    // emulators: x86_64) and a "universal" one for anyone who does not want to choose. build-apk.bat builds
    // the released one with -PwithoutX86, because no phone or TV needs x86_64 and it adds 50 MB.
    val withoutX86 = hasProperty("withoutX86")
    packaging {
        jniLibs {
            excludes += "lib/x86/**" // comes with libmpv; our Rust core is not built for it
            if (withoutX86) excludes += "lib/x86_64/**"
        }
    }
    splits {
        abi {
            isEnable = true
            reset()
            include("arm64-v8a", "armeabi-v7a")
            if (!withoutX86) include("x86_64")
            isUniversalApk = true
        }
    }

    val keystore = props("keystore.properties")
    signingConfigs {
        if (keystore != null) create("release") {
            storeFile = rootProject.file(keystore.getProperty("storeFile"))
            storePassword = keystore.getProperty("storePassword")
            keyAlias = keystore.getProperty("keyAlias")
            keyPassword = keystore.getProperty("keyPassword")
        }
    }

    buildTypes {
        release {
            // R8 removes library code the app never calls. What is called by name from outside Kotlin
            // (web page, C, Rust) is listed in proguard-rules.pro.
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            // No keystore.properties: release APK stays unsigned instead of silently using the debug key.
            signingConfig = signingConfigs.findByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("dev.jdtech.mpv:libmpv:1.0.0")
    // Torrents (Torrents.kt): libtorrent, one library per processor type like libmpv.
    for (part in listOf("", "-android-arm64", "-android-arm", "-android-x86_64")) implementation("org.libtorrent4j:libtorrent4j$part:2.1.0-39")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.webkit:webkit:1.12.1")
    testImplementation("junit:junit:4.13.2")
}

// Android-only changes to upstream files are made on build copies; the Windows files themselves are never edited.
fun patch(file: File, vararg edits: Pair<String, String>) {
    var text = file.readText().replace("\r\n", "\n")
    for ((old, new) in edits) {
        if (old !in text) throw GradleException("${file.name}: Android patch no longer applies, update app/build.gradle.kts: ${old.take(70)}")
        text = text.replace(old, new)
    }
    file.writeText(text)
}

// Windows plugins that make no sense on a touch screen or a remote. They are left out of the APK, and
// Core.kt deletes the copies an earlier version installed (it reads retired-plugins.txt).
val retiredPlugins = mapOf(
    "player/seek-buttons" to "player/double-tap-seek", // buttons replaced by the double-tap gesture
    "interface/SlashToSearch" to "",
    "interface/screensaver" to "", // a phone turns its own screen off long before a slideshow would start
)

// Web UI, shell scripts, plugins, themes and shaders come straight from the Windows repo.
val syncUpstream by tasks.registering(Sync::class) {
    into(assetsOut)
    from(shellDir.resolve("webui")) {
        into("webui")
        exclude("**/*.map", "images/splash/**", "screenshots/**", "images/default_avatar.png", "images/anonymous.png")
    }
    // The two avatars above at 512 px instead of up to 1398 (2.9 MB less). They are WebP under the old names the
    // web UI asks for; the WebView goes by the content.
    from(file("src/main/webui-images")) { into("webui/images") }
    from(shellDir.resolve("assets")) { into("shell") }
    from(upstream.resolve("assets-bundle/plugins")) {
        into("bundled/plugins")
        exclude(retiredPlugins.keys.map { "$it.plugin*" })
    }
    // Android-only plugins live in this repo.
    from(file("src/main/plugins")) { into("bundled/plugins") }
    inputs.property("retiredPlugins", retiredPlugins)
    inputs.property("appVersion", appVersion) // written into tv/core.js
    from(upstream.resolve("assets-bundle/themes")) { into("bundled/themes") }
    from(shellDir.resolve("shaders")) { into("bundled/shaders") }
    from(listOf("LICENSE", "LICENSE-GPL-3.0", "THIRD_PARTY_NOTICES.md").map { rootDir.resolve("../$it") }) { into("licenses") }

    // TV interface: the webOS app's pages, with its player handed to mpv (see tv-shell.js).
    from(webos.resolve("src")) { into("tv") }
    from(webos.resolve("vendor/stremio-video.js")) { into("tv") }
    from(shellDir.resolve("webui/fonts/PlusJakartaSans.ttf")) { into("tv") }
    from(shellDir.resolve("webui/images/stremio_symbol.png")) { into("tv") }

    val webviewRs = shellDir.resolve("src/stremio_app/stremio_wevbiew/wevbiew.rs")
    val shellOut = assetsOut.resolve("shell")
    inputs.file(webviewRs)
    doLast {
        // stremio-core for the TV as one script like in the webOS build (its build.js), but without the wasm inside:
        // here the worker can fetch the file the phone interface uses.
        val tv = assetsOut.resolve("tv")
        val webui = shellDir.resolve("webui")
        val hash = Regex("""href="([0-9a-f]{40})/styles/main\.css"""").find(webui.resolve("index.html").readText())?.groupValues?.get(1)
            ?: throw GradleException("webpack hash folder not found in the Windows web UI")
        val worker = groovy.json.JsonOutput.toJson(webui.resolve("$hash/scripts/worker.js").readText())
        tv.resolve("core.js").writeText("""window.__mystremioCore={version:"$appVersion",wasm:"",worker:$worker};""")
        patch(
            tv.resolve("index.html"),
            // 1920 px wide like on a TV panel; not scalable, or Android zooms in on a focused text field for good.
            "<meta charset=\"utf-8\">" to "<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=1920, user-scalable=no\">",
            // The Android side loads first.
            "<script src=\"core.js\"></script>" to "<script src=\"/__mystremio/android/tv-shell.js\"></script>\n<script src=\"core.js\"></script>",
        )
        patch(
            tv.resolve("transport.js"),
            "if (!/stremio_core_web_bg\\.wasm/.test(url)) return nativeFetch.apply(scope, arguments);" to
                "return nativeFetch.apply(scope, /stremio_core_web_bg\\.wasm/.test(url) ? [new URL('/__mystremio/upstream/webui/$hash/binaries/stremio_core_web_bg.wasm', pageUrl).href] : arguments);",
        )
        // stremio-video's subtitle renderer for the browser's own player (8 MB). Everything plays through mpv here.
        assetsOut.resolve("webui/$hash/scripts").listFiles().orEmpty()
            .filter { it.name.matches(Regex("""\d+\.js""")) && it.length() > 1_000_000 && "workerSource:" in it.readText() }
            .forEach { it.delete() }
        // With a shell transport stremio-video plays through mpv instead of the TV browser's own player.
        patch(
            tv.resolve("player.js"),
            "{ containerElement: \$('pvideo') }" to "{ containerElement: \$('pvideo'), shellTransport: window.__mystremioShell }",
            // Through a shell, stremio-video refuses every stream, plain links too, unless it is given a streaming
            // server address. This one is only there while a torrent plays (Torrents.kt); Player.unproxy knows it too.
            "streamingServerURL: serverUrl," to "streamingServerURL: serverUrl || 'http://127.0.0.1:11470/',",
        )
        // Settings > Help names the platform it runs on.
        patch(
            tv.resolve("app.js"),
            "msT('MyStremio for webOS {version}'" to "msT('MyStremio for Android TV {version}'",
            "info('webOS SDK'," to "info(msT('System'),",
            // This notice is about webOS releases; Android TV has its own (tv-shell.js).
            "Update.check(C.version, function (v) { update = v; offerUpdate(); });" to "",
        )

        // Script order and the IPC bridge are read from the Windows shell so both stay in step.
        val src = webviewRs.readText()
        fun fail(): Nothing = throw GradleException("wevbiew.rs layout changed, update syncUpstream in app/build.gradle.kts")
        val loopStart = src.indexOf("for script in [").takeIf { it >= 0 } ?: fail()
        val loop = src.substring(loopStart, src.indexOf("]", loopStart))
        val modules = Regex("""assets/(custom_\w+\.js)""").findAll(loop).map { it.groupValues[1] }.toList()
        val bridge = Regex("""wv\.execute_script\(r##"(.*?)"##""", RegexOption.DOT_MATCHES_ALL).find(src)?.groupValues?.get(1) ?: fail()
        val post = Regex("""execute_script\(\s*r#"(.*?)"#""", RegexOption.DOT_MATCHES_ALL).find(src, loopStart)?.groupValues?.get(1) ?: fail()
        if (modules.isEmpty()) fail()
        shellOut.resolve("modules.txt").writeText(modules.joinToString("\n"))
        shellOut.resolve("bridge.js").writeText(bridge)
        shellOut.resolve("post-inject.js").writeText(post)
        // "old stem=new stem" per line; an empty new stem means the plugin is gone without a successor.
        assetsOut.resolve("retired-plugins.txt").writeText(retiredPlugins.entries.joinToString("\n") { "${it.key}=${it.value}" })

        val player = assetsOut.resolve("bundled/plugins/player")
        patch(
            player.resolve("cast-overlay.plugin.js"),
            "  async function fetchCastFromTmdb(imdbId, apiKey) {" to
                "  async function fetchCastFromTmdb(imdbId, apiKey) {\n    window.__mystremioCastTmdbStatus = 0;",
            // "TMDB credits request failed" does not say why. The overlay and the log now name the HTTP status
            // (401 = TMDB rejected the API key).
            "    if (!response.ok) return null;" to
                """    if (!response.ok) {
      window.__mystremioCastTmdbStatus = response.status;
      console.warn('[CastOverlay] TMDB answered HTTP ' + response.status);
      return null;
    }""",
            "error.message ? msT(error.message) : msT('Failed to load cast.')" to
                "(error.message ? msT(error.message) : msT('Failed to load cast.')) + (window.__mystremioCastTmdbStatus === 401 ? ' ' + msT('TMDB rejected the API key (HTTP 401): check it in Settings → MyStremio → Plugins.') : window.__mystremioCastTmdbStatus ? ' (HTTP ' + window.__mystremioCastTmdbStatus + ')' : '')",
            // The first TMDB call (IMDb id -> TMDB id) failed without saying why either.
            "if (!findResponse.ok) throw new Error('TMDB find request failed');" to
                """if (!findResponse.ok) {
      window.__mystremioCastTmdbStatus = findResponse.status;
      throw new Error('TMDB find request failed');
    }""",
            "    } catch (error) {\n      if (generation !== fetchGeneration || !overlayOpen) return;" to
                "    } catch (error) {\n      console.warn('[CastOverlay] ' + imdbId + ': ' + (error && error.message) + ' (HTTP ' + window.__mystremioCastTmdbStatus + ')');\n      if (generation !== fetchGeneration || !overlayOpen) return;",
        )
        val metadata = assetsOut.resolve("bundled/plugins/metadata")
        // The tagline comes from TMDB; when TMDB refuses, the plugin shows nothing and says nothing.
        patch(
            metadata.resolve("detail-slogan.plugin.js"),
            "const findResponse = await fetch(findUrl);\n      if (!findResponse.ok) {" to
                "const findResponse = await fetch(findUrl);\n      if (!findResponse.ok) {\n        console.warn('[DetailSlogan] ' + imdbId + ': TMDB answered HTTP ' + findResponse.status);",
        )
        // The addon page re-reads the addon list every 2 s and each time downloaded the manifest of every
        // addon without its own metadata (all stream-only addons). Once per addon and app start is enough;
        // ensureRemoteManifest is upstream's own cache for exactly that download.
        patch(
            shellOut.resolve("custom_addon_manager.js"),
            "fetchAddonManifest(addon).then((manifest) => {" to "ensureRemoteManifest(addon).then((manifest) => {",
        )
        // Anime4K: the desktop default (L) is too heavy for phone and TV GPUs; M is the usual mobile choice.
        patch(
            player.resolve("anime4k.plugin.js"),
            "const DEFAULT_QUALITY = 'L';" to "const DEFAULT_QUALITY = 'M';",
            "{ value: 'M', label: 'M' }," to "{ value: 'M', label: 'M (default)' },",
            "{ value: 'L', label: 'L (default)' }," to "{ value: 'L', label: 'L' },",
        )
        patch(
            player.resolve("anime4k.plugin.schema.json"),
            "\"defaultValue\": \"L\"" to "\"defaultValue\": \"M\"",
            "{ \"value\": \"M\", \"label\": \"M\" }" to "{ \"value\": \"M\", \"label\": \"M (default)\" }",
            "{ \"value\": \"L\", \"label\": \"L (default)\" }" to "{ \"value\": \"L\", \"label\": \"L\" }",
        )
        // Sleep timer: a phone cannot be put to sleep or shut down by an app. Same values, Android meanings
        // (MainActivity.powerAction): sleep = screen off, shutdown = Do not disturb. Both may run together here.
        patch(
            player.resolve("sleep-timer.plugin.js"),
            "label: 'Sleep + Close' }," to "label: 'Screen off + Close' },",
            "{ value: 'shutdown,close', label: 'Shutdown + Close' }," to
                "{ value: 'shutdown,close', label: 'Do not disturb + Close' },\n" +
                "        { value: 'sleep,shutdown', label: 'Screen off + Do not disturb' },\n" +
                "        { value: 'sleep,shutdown,close', label: 'Screen off + Do not disturb + Close' },",
            "label: 'Sleep' }" to "label: 'Screen off' }",
            "label: 'Shutdown' }" to "label: 'Do not disturb' }",
            "'Close can run together with Sleep or Shutdown. Sleep and Shutdown cannot run together.'" to
                "'Screen off pauses and lets the screen turn off. Do not disturb silences notifications. Close leaves the app.'",
            "if (sleep && shutdown) shutdown = false;" to "",
            "if (value === 'sleep') on.delete('shutdown');" to "",
            "if (value === 'shutdown') on.delete('sleep');" to "",
        )
        // The same option list again, for the plugin's page in Settings.
        patch(
            player.resolve("sleep-timer.plugin.schema.json"),
            "\"label\": \"Sleep + Close\" }," to "\"label\": \"Screen off + Close\" },",
            "{ \"value\": \"shutdown,close\", \"label\": \"Shutdown + Close\" }" to
                "{ \"value\": \"shutdown,close\", \"label\": \"Do not disturb + Close\" },\n" +
                "      { \"value\": \"sleep,shutdown\", \"label\": \"Screen off + Do not disturb\" },\n" +
                "      { \"value\": \"sleep,shutdown,close\", \"label\": \"Screen off + Do not disturb + Close\" }",
            "\"Close can run together with Sleep or Shutdown. Sleep and Shutdown cannot run together.\"" to
                "\"Screen off pauses and lets the screen turn off. Do not disturb silences notifications. Close leaves the app.\"",
            "\"label\": \"Sleep\" }" to "\"label\": \"Screen off\" }",
            "\"label\": \"Shutdown\" }" to "\"label\": \"Do not disturb\" }",
        )
    }
}

// Rust custom API (ratings, intro skip, plugins, settings) via cargo-ndk, compiled straight from upstream/.
val cargoBuild by tasks.registering(Exec::class) {
    workingDir = rootProject.file("core")
    (props("local.properties")?.getProperty("sdk.dir") ?: System.getenv("ANDROID_HOME"))
        ?.let { environment("ANDROID_HOME", it) }
    // Rust writes source paths into the library; keep the user name out of them.
    environment("CARGO_ENCODED_RUSTFLAGS", "--remap-path-prefix=${System.getProperty("user.home")}=~")
    commandLine(
        "cargo", "ndk", "-t", "arm64-v8a", "-t", "armeabi-v7a", "-t", "x86_64", "-P", "26",
        "-o", jniLibsOut.absolutePath, "build", "--release",
    )
}

tasks.named("preBuild") { dependsOn(syncUpstream, cargoBuild) }
