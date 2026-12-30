fn main() {
    println!("cargo:rerun-if-changed=src/playback_macos.m");
    println!("cargo:rerun-if-changed=src/lyric_shape.m");
    println!("cargo:rerun-if-changed=src/system_macos.m");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        cc::Build::new()
            .file("src/playback_macos.m")
            .file("src/lyric_shape.m")
            .file("src/system_macos.m")
            .flag("-fobjc-arc")
            .flag("-fblocks")
            .compile("noxus_playback");
        for name in [
            "AppKit",
            "CoreWLAN",
            "AVFoundation",
            "CoreImage",
            "CoreGraphics",
            "CoreText",
            "CoreVideo",
            "QuartzCore",
        ] {
            println!("cargo:rustc-link-lib=framework={name}");
        }
    }
}
