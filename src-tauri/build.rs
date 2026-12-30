use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::Command;

struct SwiftDylibSpec {
    module: &'static str,
    source: &'static str,
    artifact: &'static str,
    label: &'static str,
}

const SWIFT_DYLIBS: [SwiftDylibSpec; 2] = [
    SwiftDylibSpec {
        module: "JlocalNativeMini",
        source: "JlocalNativeMini.swift",
        artifact: "libjlocal_native_mini.dylib",
        label: "macOS 原生 Mini",
    },
    SwiftDylibSpec {
        module: "JlocalNativeGlass",
        source: "JlocalNativeGlass.swift",
        artifact: "libjlocal_native_glass.dylib",
        label: "macOS 原生按钮玻璃覆盖层",
    },
];

fn main() {
    emit_build_channel();
    emit_aura_dev_version();
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        // Aura 使用 React Mini，不加载原生 Mini 与按钮玻璃覆盖层；对应 Rust 模块与命令已按
        // feature 门控，这里也不再编译 Swift dylib，避免 Aura 构建产生无用编译产物与包体占用。
        // tauri.aura.macos.conf.json 同步清空 bundle.resources，避免打包引用未生成的 dylib。
        if env::var("CARGO_FEATURE_AURA_BETA").is_err() {
            for spec in &SWIFT_DYLIBS {
                build_swift_dylib(spec);
            }
        }
    }
    tauri_build::build();
}

/// 把构建通道写入编译期环境变量，供启动隔离（Windows 开发/测试构建）判断。
///
/// `scripts/windows-fast-build.ps1 -TestBuild N` 会设置 `VITE_TEST_BUILD_NUMBER`；
/// 未设置该变量且不是 debug 构建时视为正式版。`JLOCAL_BUILD_CHANNEL` 可显式覆盖。
fn emit_build_channel() {
    println!("cargo:rerun-if-env-changed=VITE_TEST_BUILD_NUMBER");
    println!("cargo:rerun-if-env-changed=JLOCAL_BUILD_CHANNEL");

    let explicit = env::var("JLOCAL_BUILD_CHANNEL")
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    let channel = match explicit.as_str() {
        "official" | "dev" | "test" => explicit,
        _ => {
            let has_test_build_number = env::var("VITE_TEST_BUILD_NUMBER")
                .map(|value| !value.trim().is_empty())
                .unwrap_or(false);
            if has_test_build_number {
                "test".to_string()
            } else {
                "official".to_string()
            }
        }
    };
    println!("cargo:rustc-env=JLOCAL_BUILD_CHANNEL={channel}");
}

/// 读取仓库根 `.env.aura` 的 `VITE_AURA_DEV_VERSION`，注入 Rust 侧编译期常量；
/// 与前端共用同一项，仅作为 Aura (Beta) 内部开发号，不影响包版本号与 Git tag。
fn emit_aura_dev_version() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let env_path = manifest_dir.join("../.env.aura");
    println!("cargo:rerun-if-changed={}", env_path.display());
    let raw = fs::read_to_string(&env_path).unwrap_or_default();
    let dev_version = raw
        .lines()
        .filter_map(|line| line.trim().strip_prefix("VITE_AURA_DEV_VERSION="))
        .map(str::trim)
        .find(|value| !value.is_empty())
        .unwrap_or("Dev");
    println!("cargo:rustc-env=JLOCAL_AURA_DEV_VERSION={dev_version}");
}

/// 用系统 Command Line Tools 的 swiftc 把 macOS 原生 SwiftUI 模块编译为 dylib。
///
/// 不依赖 Xcode / SwiftPM：SwiftUI 框架与 swiftc 在 CLT 下即可编译。若目标机器没有
/// swiftc 或显式设置 `JLOCAL_SKIP_NATIVE_MINI_BUILD=1`（沿用既有开关，覆盖所有
/// macOS 原生 Swift dylib），跳过编译并让 Rust 侧自动回退 CSS / React 实现，不阻塞构建。
fn build_swift_dylib(spec: &SwiftDylibSpec) {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let swift_source = manifest_dir.join("native/macos").join(spec.source);
    let artifact_dir = manifest_dir.join("native/macos");
    let artifact_path = artifact_dir.join(spec.artifact);

    println!("cargo:rerun-if-changed={}", swift_source.display());
    println!("cargo:rerun-if-env-changed=JLOCAL_SKIP_NATIVE_MINI_BUILD");

    if env::var("JLOCAL_SKIP_NATIVE_MINI_BUILD").as_deref() == Ok("1") {
        println!(
            "cargo:warning=JLOCAL_SKIP_NATIVE_MINI_BUILD=1，跳过{}编译",
            spec.label
        );
        return;
    }

    if !swift_source.exists() {
        println!(
            "cargo:warning=未找到{} Swift 源码 {}，将回退默认实现",
            spec.label,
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
    let staged_path = out_dir.join(spec.artifact);

    let output = Command::new("swiftc")
        .arg("-emit-library")
        .arg("-O")
        .arg("-module-name")
        .arg(spec.module)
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
                "cargo:warning=未找到 swiftc（需安装 Xcode Command Line Tools），跳过{}编译：{err}",
                spec.label
            );
            return;
        }
        Err(err) => panic!("调用 swiftc 编译{}失败: {err}", spec.label),
    };

    if !output.status.success() {
        panic!(
            "{} Swift 编译失败（status={}）:\nstdout:\n{}\nstderr:\n{}",
            spec.label,
            output.status,
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
    }

    if let Err(err) = fs::copy(&staged_path, &artifact_path) {
        panic!(
            "复制{} dylib 到 {} 失败: {err}",
            spec.label,
            artifact_path.display()
        );
    }

    // dev / `cargo run` 时 Rust 可执行文件位于 target/<profile>/，把 dylib 放到它旁边，
    // 运行时按可执行文件目录即可直接 dlopen（release 打包则从 .app/Contents/Resources 读取）。
    if let Some(profile_dir) = out_dir.ancestors().nth(3) {
        let _ = fs::copy(&staged_path, profile_dir.join(spec.artifact));
        let deps_dir = profile_dir.join("deps");
        if deps_dir.is_dir() {
            let _ = fs::copy(&staged_path, deps_dir.join(spec.artifact));
        }
    }

    // 本地 ad-hoc 签名，避免加载未签名 dylib 时被系统拦截；正式签名在打包阶段统一处理。
    let _ = Command::new("codesign")
        .args(["--force", "--sign", "-"])
        .arg(&artifact_path)
        .status();

    println!(
        "cargo:warning=已编译{}: {} ({arch})",
        spec.label,
        artifact_path.display()
    );
}
