# Release builds only (R8). Everything here is reached by name from outside Kotlin, which R8 cannot see.

# The web page calls these through MyStremioNative.
-keepclassmembers class * { @android.webkit.JavascriptInterface <methods>; }
# libmpv's C code calls back into its Kotlin class.
-keep class dev.jdtech.mpv.** { *; }
# So does libtorrent.
-keep class org.libtorrent4j.swig.** { *; }
# The Rust core is bound to these methods by their names (JNI).
-keep class com.xalphiijr.mystremio.Core { *; }
