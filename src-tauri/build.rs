use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::Command;

fn main() {
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        build_native_mini();
    }
    tauri_build::build();
}

/// 用系统 Command Line Tools 的 swiftc 把 macOS 原生 Mini（SwiftUI）编译为 dylib。
///
/// 不依赖 Xcode / SwiftPM：SwiftUI 框架与 swiftc 在 CLT 下即可编译。若目标机器没有
/// swiftc 或显式设置 `JLOCAL_SKIP_NATIVE_MINI_BUILD=1`，跳过编译并让 Rust 侧自动回退
/// React Mini，不阻塞其他平台的构建。
fn build_native_mini() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let swift_source = manifest_dir.join("native/macos/JlocalNativeMini.swift");
    let artifact_dir = manifest_dir.join("native/macos");
    let artifact_path = artifact_dir.join("libjlocal_native_mini.dylib");

    println!("cargo:rerun-if-changed={}", swift_source.display());
    println!("cargo:rerun-if-env-changed=JLOCAL_SKIP_NATIVE_MINI_BUILD");

    if env::var("JLOCAL_SKIP_NATIVE_MINI_BUILD").as_deref() == Ok("1") {
        println!("cargo:warning=JLOCAL_SKIP_NATIVE_MINI_BUILD=1，跳过 macOS 原生 Mini 编译");
        return;
    }

    if !swift_source.exists() {
        println!(
            "cargo:warning=未找到 macOS 原生 Mini Swift 源码 {}，将回退 React Mini",
            swift_source.display()
        );
        return;
    }

    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR"));
    let module_cache = out_dir.join("swift-module-cache");
    let _ = fs::create_dir_all(&module_cache);
    let _ = fs::create_dir_all(&artifact_dir);

    let arch = match env::var("CARGO_CFG_TARGET_ARCH").as_deref() {
        Ok("x86_64") => "x86_64",
        _ => "arm64",
    };
    let target = format!("{arch}-apple-macos13.0");
    let staged_path = out_dir.join("libjlocal_native_mini.dylib");

    let output = Command::new("swiftc")
        .arg("-emit-library")
        .arg("-O")
        .arg("-module-name")
        .arg("JlocalNativeMini")
        .arg("-swift-version")
        .arg("5")
        .arg("-target")
        .arg(&target)
        .arg("-module-cache-path")
        .arg(&module_cache)
        .arg("-framework")
        .arg("SwiftUI")
        .arg("-framework")
        .arg("AppKit")
        .arg("-o")
        .arg(&staged_path)
        .arg(&swift_source)
        .output();

    let output = match output {
        Ok(output) => output,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            println!(
                "cargo:warning=未找到 swiftc（需安装 Xcode Command Line Tools），跳过 macOS 原生 Mini 编译：{err}"
            );
            return;
        }
        Err(err) => panic!("调用 swiftc 编译 macOS 原生 Mini 失败: {err}"),
    };

    if !output.status.success() {
        panic!(
            "macOS 原生 Mini Swift 编译失败（status={}）:\nstdout:\n{}\nstderr:\n{}",
            output.status,
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
    }

    if let Err(err) = fs::copy(&staged_path, &artifact_path) {
        panic!(
            "复制 macOS 原生 Mini dylib 到 {} 失败: {err}",
            artifact_path.display()
        );
    }

    // dev / `cargo run` 时 Rust 可执行文件位于 target/<profile>/，把 dylib 放到它旁边，
    // 运行时按可执行文件目录即可直接 dlopen（release 打包则从 .app/Contents/Resources 读取）。
    if let Some(profile_dir) = out_dir.ancestors().nth(3) {
        let _ = fs::copy(
            &staged_path,
            profile_dir.join("libjlocal_native_mini.dylib"),
        );
        let deps_dir = profile_dir.join("deps");
        if deps_dir.is_dir() {
            let _ = fs::copy(&staged_path, deps_dir.join("libjlocal_native_mini.dylib"));
        }
    }

    // 本地 ad-hoc 签名，避免加载未签名 dylib 时被系统拦截；正式签名在打包阶段统一处理。
    let _ = Command::new("codesign")
        .args(["--force", "--sign", "-"])
        .arg(&artifact_path)
        .status();

    println!(
        "cargo:warning=已编译 macOS 原生 Mini: {} ({arch})",
        artifact_path.display()
    );
}
