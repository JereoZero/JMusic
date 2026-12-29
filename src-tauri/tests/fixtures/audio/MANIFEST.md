# 音频测试夹具清单（Pro 新格式支持 · 第 1 步 1D；含第 4 步 4A MKA 与第 5 步裸流补充）

- 生成/校验时间：2026-12-28T13:44:56+08:00（UTC+8）；4A 补充：2026-12-28；第 5 步裸流补充：2026-12-29（见第 9 节）
- 环境：Windows / JERRYZERO-TS（PowerShell 7.6.4）；1D 原始记录仓库路径为 `E:\AI-dev-app\JLocal\jlocal-build\7-format-base`（`feat/format-base`，基于 `main@ea11e6b` / v1.13.2），第 4 步开发树为 `7-format-mka`，第 5 步开发树为 `E:\AI-dev-app\JLocal\jlocal-build\7-format-raw`（合并 `main@4ccd00e` / v1.14.3 后继续）。
- 范围：夹具与本清单；标准版行为不变。全部夹具为自行合成的 1 秒正弦波/确定性 PNG，无第三方版权素材。
- 生成与校验脚本（1D 阶段 `work-1d/validate_fixtures.py`、`work-1d/make_cover.py`、`work-1d/generate_tak_frida.py` 及 `work-audit/`）已在 4A 清理，历史路径不再可用；仓库外保留 `E:\AI-dev-app\JLocal\tools\audio-fixtures\` 下的 `downloads/`、工具链、`manifest.json` 与 FFmpeg 等，工具二进制不进入 Git。

## 1. 锁定工具链与版本

| 工具 | 版本 | 来源（1C 已校验） | 用途 |
|---|---|---|---|
| FFmpeg / FFprobe | 9.1-essentials（gyan.dev，`Lavf63.16.100` / `Lavc63.24.100`） | https://www.gyan.dev/ffmpeg/builds/ ；压缩包 SHA-256 与官方 `.sha256` 一致 | 参考 WAV、MKA 制作；FFprobe 结构校验；FFmpeg 解码校验/封面提取 |
| Monkey's Audio (`MAC.exe`) | 13.73 x64 | https://monkeysaudio.com/files/MAC_1373_x64.exe ；Authenticode 有效 | APE 编码（`-c1000`…`-c5000`） |
| TAK (`Takc.exe`) | 2.3.3 | http://www.thbeck.de/Download/TAK_2.3.3.zip（官方站点，无公开校验值；MD5 见 `tools/audio-fixtures/manifest.json`） | TAK 编码（`-e -p2`） |
| Musepack SV8 (`mpcenc.exe`) | 1.30.0（2009-04-02 官方包） | https://files.musepack.net/windows/musepack_windows_2009-04-02.zip ；MD5 与 musepack.net 官方页面一致 | MPC SV8 编码（`--standard`） |
| Musepack SV7 (`mppenc.exe`) | 1.16（官方 SV7 包） | https://files.musepack.net/windows/musepack_windows_sv7.zip ；MD5 与官方页面一致 | MPC SV7 编码（`--standard`） |
| Mutagen（Python） | 1.48.1 | PyPI（`python -m pip install mutagen`） | 给 APE/TAK/MPC 写入 APEv2 标签与 `Cover Art (Front)` 封面 |
| Frida（Python） | 17.32.3 | PyPI | 以 spawn+resume 方式启动 `Takc.exe`（见第 3.2 节） |

工具二进制 SHA-256、下载包校验值与 1C 冒烟结果记录在仓库外 `E:\AI-dev-app\JLocal\tools\audio-fixtures\manifest.json`。

## 2. 参考源（`ref_*.wav` / `cover_32.png`）

统一参考信号为 44.1 kHz、1.000 s：左声道 0.5×sin(2π·440·t)，右声道 0.25×sin(2π·660·t)。命令模式如下（FFmpeg 9.1）：

```powershell
# 24-bit 立体声参考
ffmpeg -y -f lavfi -i "aevalsrc=0.5*sin(2*PI*440*t)|0.25*sin(2*PI*660*t):s=44100:d=1:c=stereo" -c:a pcm_s24le ref_1s_stereo_24.wav
# 16-bit 立体声 / 16-bit 单声道 / 24-bit 单声道
ffmpeg -y -i ref_1s_stereo_24.wav -c:a pcm_s16le ref_1s_stereo_16.wav
ffmpeg -y -i ref_1s_stereo_16.wav -ac 1 -c:a pcm_s16le ref_1s_mono_16.wav
ffmpeg -y -i ref_1s_stereo_24.wav -ac 1 -c:a pcm_s24le ref_1s_mono_24.wav
# 备用立体声（MKA 第二轨：0.4×sin(2π·880·t) | 0.3×sin(2π·1320·t)）
ffmpeg -y -f lavfi -i "aevalsrc=0.4*sin(2*PI*880*t)|0.3*sin(2*PI*1320*t):s=44100:d=1:c=stereo" -c:a pcm_s16le ref_1s_stereo_alt_16.wav
```

`cover_32.png` 为确定性 32×32 RGB PNG（原脚本 `work-1d/make_cover.py`，zlib level 9，无时间戳块；该脚本已随 `work-1d` 清理，历史路径不可用），用作全部封面附件/嵌入封面的统一比对源。

| 文件 | 字节数 | 说明 | SHA-256 |
|---|---:|---|---|
| `ref_1s_stereo_16.wav` | 176444 | 16-bit/44.1kHz/2ch PCM，440Hz+660Hz，1.000s | `7afb9288166e4e694a8352c9cdc87e29f1cbceb25bf8c245fe6e978b9ccb0b43` |
| `ref_1s_stereo_24.wav` | 264668 | 24-bit/44.1kHz/2ch PCM，440Hz+660Hz，1.000s | `31a14abea22e43605fc07117c40c48f5e1fce5d1ad913b28e4fd155370420575` |
| `ref_1s_mono_16.wav` | 88244 | 16-bit/44.1kHz/1ch PCM（由立体声下混），1.000s | `0d0c7582dae48ab3155c50c8a911baedf023fbd4d4e8492cc693d28f1756cbef` |
| `ref_1s_mono_24.wav` | 132368 | 24-bit/44.1kHz/1ch PCM（由立体声下混），1.000s | `b6bbe9b76fb6972478101c7244c4818d7a3550cf283dccd039bc4ffa4c5b6fa6` |
| `ref_1s_stereo_alt_16.wav` | 176444 | 16-bit/44.1kHz/2ch PCM，880Hz+1320Hz，1.000s（仅 MKA 多轨用） | `b6219aead4fe1bc5ca813b70afb2bf103f3cbb867eab2cfc47199bad91f2468e` |
| `cover_32.png` | 2087 | 32×32 RGB PNG，确定性生成 | `9394c497a8db1aef2a95372d16834dc4e30152b470ac52e2aa43ba12cf54d92c` |

## 3. 夹具生成命令与可复现性

### 3.1 APE（9 个）

- 基础文件使用 `MAC.exe <ref.wav> <out.ape> -c<level>`，输入/输出映射：
  - `ape_16_stereo_c1000.ape` … `ape_16_stereo_c5000.ape`：`ref_1s_stereo_16.wav`，`-c1000` / `-c2000` / `-c3000` / `-c4000` / `-c5000`（同输入重复编码逐字节一致，已实测 `c2000` 与提交文件 SHA-256 相同）。
  - `ape_16_mono_c2000.ape`：`ref_1s_mono_16.wav`，`-c2000`；`ape_24_stereo_c2000.ape`：`ref_1s_stereo_24.wav`，`-c2000`；`ape_24_mono_c2000.ape`：`ref_1s_mono_24.wav`，`-c2000`。
- `ape_16_stereo_tagged.ape`：复制 `ape_16_stereo_c2000.ape`，用 Mutagen `MonkeysAudio(...).add_tags()` 添加 APEv2 文本与封面键；标签值见第 5 节。封面键为 `Cover Art (Front)`，二进制值为 `b"cover.png\x00" + cover_32.png`。

### 3.2 TAK（5 个）

- 基础文件目标命令：`Takc.exe -e -p2 <ref.wav> <out.tak>`（`-p2` 为默认压缩档位），映射：`tak_16_stereo_p2.tak` ← `ref_1s_stereo_16.wav`，`tak_16_mono_p2.tak` ← `ref_1s_mono_16.wav`，`tak_24_stereo_p2.tak` ← `ref_1s_stereo_24.wav`，`tak_24_mono_p2.tak` ← `ref_1s_mono_24.wav`。
- **实测限制与生成方式**：在当前 Windows 非交互/隐藏 shell 中直接调用 `Takc.exe` 会稳定报 `EOSError ... Systemfehler. Code: 6`（`ERROR_INVALID_HANDLE`）；PowerShell `&`、`Start-Process`、Python `subprocess`（含多种 stdio/进程组标志）、`cmd` 重定向、`CreateProcessW` 均复现。最终用 Frida 17.32.3 的 `dev.spawn([Takc.exe, "-e", "-p2", src, dst], cwd=...)` 创建进程，attach 一个空脚本并 `resume` 后稳定成功（即使脚本无 hook）；原脚本为 `work-1d/generate_tak_frida.py`（已随 `work-1d` 清理，历史路径不可用）。根因尚未完全定论（反汇编显示 `0xA0A5` 位于 `@RaiseLastOSError` 内，构造 `GetLastError=6` 的异常；非明确失败 API 调用点）。
- `tak_16_stereo_tagged.tak`：复制 `tak_16_stereo_p2.tak`，用 Mutagen `TAK(...).add_tags()` 写入 APEv2 标签与封面（无 `Comment` 键）。

### 3.3 MPC（4 个）

- SV8：`mpcenc.exe --standard <ref_1s_stereo_16.wav> <out.mpc>` → `mpc_sv8_stereo.mpc`；SV7：`mppenc.exe --standard <ref_1s_stereo_16.wav> <out.mpc>` → `mpc_sv7_stereo.mpc`。二者重复编码与提交文件逐字节一致（已实测）。
- `mpc_sv8_tagged.mpc` / `mpc_sv7_tagged.mpc`：分别复制未加标签的对应文件，用 Mutagen `Musepack(...).add_tags()` 写入 APEv2 标签与封面（无 `Comment` 键）。

### 3.4 MKA（4 个）

```powershell
# mka_stereo_flac.mka
ffmpeg -y -i ref_1s_stereo_16.wav -map 0:a:0 -c:a flac -metadata title="MKA Stereo Fixture" -metadata artist="JlocalMusic Test" mka_stereo_flac.mka
# mka_cover.mka（附件封面，非视频轨）
ffmpeg -y -i ref_1s_stereo_16.wav -map 0:a:0 -c:a flac -attach cover_32.png -metadata:s:t mimetype=image/png -metadata:s:t filename=cover.png -metadata title="MKA Cover Fixture" -metadata artist="JlocalMusic Test" -metadata album="Format Base 1D" -metadata track="5/12" mka_cover.mka
# mka_multitrack_default.mka（两轨音频：track0 非默认、track1 默认）
ffmpeg -y -i ref_1s_stereo_16.wav -i ref_1s_stereo_alt_16.wav -map 0:a:0 -map 1:a:0 -c:a flac -disposition:a:0 0 -disposition:a:1 default -metadata title="MKA Multitrack Default Fixture" -metadata:s:a:0 title="Track A (non-default, 440/660Hz)" -metadata:s:a:1 title="Track B (default, 880/1320Hz)" mka_multitrack_default.mka
# mka_stereo_aac.mka（4A 新增：有损 AAC-LC，容器声明约 1.023s，实际解码 44100 帧）
ffmpeg -y -i ref_1s_stereo_16.wav -map 0:a:0 -c:a aac -b:a 128k -metadata title="MKA Lossy Fixture" -metadata artist="JlocalMusic Test" -metadata album="Format Base 1D" -metadata track="9/12" mka_stereo_aac.mka
```

说明：Matroska 容器含随机 UID 字段，重复生成时标签、轨道、大小与解码内容一致但不保证逐字节同哈希；本清单第 4 节记录提交文件的 SHA-256。

### 3.5 截断负样本（4 个）

- `negative_truncated.ape`：取 `ape_16_stereo_c2000.ape` 前 4096 字节。
- `negative_truncated.tak`：取 `tak_16_stereo_p2.tak` 前 4096 字节。
- `negative_truncated.mpc`：取 `mpc_sv8_stereo.mpc` 前 2048 字节。
- `negative_truncated.mka`：取 `mka_cover.mka` 前 2048 字节。

## 4. 校验方法、全量结果与文件清单

- **FFprobe 校验**：`ffprobe -v error -show_entries format=format_name,duration:format_tags:stream=index,codec_type,codec_name,sample_rate,channels,bits_per_raw_sample,duration:stream_disposition=default,attached_pic:stream_tags -of json <file>`。正样本要求：容器/编码名、采样率 44100、声道数、位深（有值者）、时长（除 SV8/特殊件见第 5 节）、标签键值与 `attached_pic` PNG 封面均匹配预设。
- **FFmpeg 解码校验**：无损夹具解码为与参考同位深的 `pcm_s16le`/`pcm_s24le` 原始字节后与参考 WAV 解码原始 PCM **逐字节比较（`exact=true`）**；MPC 有损夹具解码为 `pcm_f32le` 后，跳过 481 帧解码延迟，再对 44100 帧参考做 SNR/相关性/最大误差校验。封面用 `ffmpeg -map 0:v:0 -c copy -f data pipe:1` 提取后与 `cover_32.png` 的 SHA-256 比较。
- **总体结果**：1D 时 21 个正样本全部通过；4A 新增 `mka_stereo_aac.mka` 后共 22 个正样本（AAC 单独按有损样本校验）；4 个负样本按预期可复现损坏行为（见 5.4，校验脚本已对其断言，任一不符即非零退出）；未列入清单文件为 0。1D 原始报告 `tools/audio-fixtures/work-1d/validation_report.json`、`work-1d/validation_report_repo.json` 与审计报告 `work-audit/validation_report_audit.json` 已随目录清理，原路径不可用；当前校验以仓库 Rust 自测为准。

### 4.1 APE（9 个）

| 文件 | 字节 | FFprobe 关键结果 | 解码/附加校验 | SHA-256 |
|---|---:|---|---|---|
| `ape_16_mono_c2000.ape` | 15420 | `ape`，ape 44100Hz，1ch，16-bit，format duration=1.000000 | 逐字节一致 | `ffb17622b5edfbdb2ecda38a0e0ee4163b4d810bddda780aa64e8b72ed98d268` |
| `ape_16_stereo_c1000.ape` | 33836 | `ape`，ape 44100Hz，2ch，16-bit，format duration=1.000000 | 逐字节一致 | `ac23a0db0b0d616b42ce80a879790bcfd55113e0561b6d4875619c2cf05dc7ef` |
| `ape_16_stereo_c2000.ape` | 32428 | `ape`，ape 44100Hz，2ch，16-bit，format duration=1.000000 | 逐字节一致 | `2e3857b15baeb622ce61d6edf1de33e22400c050bd86b21d385e25b944cdab70` |
| `ape_16_stereo_c3000.ape` | 32632 | `ape`，ape 44100Hz，2ch，16-bit，format duration=1.000000 | 逐字节一致 | `c068c2b76681db6dbfa2b243dc310b03fb202b7723f32d3328155e65efd1f1f0` |
| `ape_16_stereo_c4000.ape` | 29604 | `ape`，ape 44100Hz，2ch，16-bit，format duration=1.000000 | 逐字节一致 | `1670f6b139d7152f4a1a5eadfc5269e55d3d3365ce36bcc7dd62e9fc65403dfd` |
| `ape_16_stereo_c5000.ape` | 28540 | `ape`，ape 44100Hz，2ch，16-bit，format duration=1.000000 | 逐字节一致 | `2f0dc93cd2ae44cf46df78ba177aad3f1247c564e0693522e35a08c725a457cf` |
| `ape_16_stereo_tagged.ape` | 34822 | `ape`，ape 44100Hz，2ch，16-bit，format duration=1.000000 | 逐字节一致；封面提取匹配=True | `4dec3ff0b7249e7fe9325b1b006213d1e94a1664f4c07820541c3cab5219c6a5` |
| `ape_24_mono_c2000.ape` | 51308 | `ape`，ape 44100Hz，1ch，24-bit，format duration=1.000000 | 逐字节一致 | `a074e1d7e4aed5e566fc55f1113508d755b57a9856781a0e174adef6875d8dae` |
| `ape_24_stereo_c2000.ape` | 103144 | `ape`，ape 44100Hz，2ch，24-bit，format duration=1.000000 | 逐字节一致 | `10e28cab09e2178f89dbfbe88a1699a32a3e687758ff4e35819d0cb4e1bc77dc` |

### 4.2 TAK（5 个）

| 文件 | 字节 | FFprobe 关键结果 | 解码/附加校验 | SHA-256 |
|---|---:|---|---|---|
| `tak_16_mono_p2.tak` | 14044 | `tak`，tak 44100Hz，1ch，16-bit，format duration=1.000000 | 逐字节一致 | `7ba98462bcc301c68e57c6552c74002c5130b25d9b49d1a182c0f2294fe1214f` |
| `tak_16_stereo_p2.tak` | 29458 | `tak`，tak 44100Hz，2ch，16-bit，format duration=1.000000 | 逐字节一致 | `625f85294149f733c833e8eb3c2bb74b2a5b7ca957bf00597ea2efaa9e5e3c9c` |
| `tak_16_stereo_tagged.tak` | 31821 | `tak`，tak 44100Hz，2ch，16-bit，format duration=1.000000 | 逐字节一致；封面提取匹配=True | `30d99dda8d929892ce3039509a828f8858ab81f27dde6ad953cab5775e0a343f` |
| `tak_24_mono_p2.tak` | 50292 | `tak`，tak 44100Hz，1ch，24-bit，format duration=1.000000 | 逐字节一致 | `b9e9906a4a3a5f8d5053585239f449b651a1f9377f0064f6b388031b51def94d` |
| `tak_24_stereo_p2.tak` | 107658 | `tak`，tak 44100Hz，2ch，24-bit，format duration=1.000000 | 逐字节一致 | `ea9fea6a118247a92c899b2da8ab8295aebeee188182685d00d382eeb04ae4ae` |

### 4.3 MPC（4 个）

| 文件 | 字节 | FFprobe 关键结果 | 解码对齐校验（481 帧延迟） | SHA-256 |
|---|---:|---|---|---|
| `mpc_sv7_stereo.mpc` | 13080 | `mpc`，musepack7 44100Hz，2ch，format duration=1.018776，stream duration=1.018776 | 解码 44928 帧（参考 44100）；延迟 481，比较 44100 帧；SNR=70.13 dB，corr=1.0，max_abs_diff=0.002899，尾部余帧=347 | `f91bfe5a1418723c58974d903ec2b649ac6327c58aea9a45d0ae40a764cf20b0` |
| `mpc_sv7_tagged.mpc` | 15443 | `mpc`，musepack7 44100Hz，2ch，format duration=1.018776，stream duration=1.018776 | 解码 44928 帧（参考 44100）；延迟 481，比较 44100 帧；SNR=70.13 dB，corr=1.0，max_abs_diff=0.002899，尾部余帧=347；封面提取匹配=True | `39fa5a0840c5d9e24f09910c1d25fe638fa84ca70983333dbcbc00bf631b43ad` |
| `mpc_sv8_stereo.mpc` | 12132 | `mpc8`，musepack8 44100Hz，2ch，format duration=None，stream duration=0.000000 | 解码 44928 帧（参考 44100）；延迟 481，比较 44100 帧；SNR=70.11 dB，corr=1.0，max_abs_diff=0.003052，尾部余帧=347 | `ef76065edc331fe01ee6befeb1546012d464a8218e1dca8204e1d32bec8eec61` |
| `mpc_sv8_tagged.mpc` | 14495 | `mpc8`，musepack8 44100Hz，2ch，format duration=None，stream duration=0.000000 | 解码 44928 帧（参考 44100）；延迟 481，比较 44100 帧；SNR=70.11 dB，corr=1.0，max_abs_diff=0.003052，尾部余帧=347；封面提取匹配=True | `de8093ee5fe977bf5f28cad7261d36e00f5945b902d5c0a72ac95d1eb61a5f58` |

### 4.4 MKA（4 个）

| 文件 | 字节 | FFprobe 关键结果 | 解码/附加校验 | SHA-256 |
|---|---:|---|---|---|
| `mka_cover.mka` | 33726 | `matroska,webm`，flac 44100Hz，16-bit，format duration=1.000000；音轨数=1 | 逐字节一致；封面提取匹配=True | `6603cc1bc1e87cbf108f765e9669cee64ff18191507ff8d4ca36138ccd26f2b9` |
| `mka_multitrack_default.mka` | 61598 | `matroska,webm`，flac 44100Hz，16-bit，format duration=1.000000；音轨数=2 | track0 default=0 → 逐字节一致(ref_1s_stereo_16.wav)；track1 default=1 → 逐字节一致(ref_1s_stereo_alt_16.wav) | `ba58d0aacf783dc6ceacd5f047f95e5e95a8ae21aea1f2a13a3dace25268840a` |
| `mka_stereo_aac.mka` | 18007 | `matroska,webm`，aac 44100Hz，2ch，format duration=1.023000；音轨数=1，default=0 | FFmpeg 完整解码 44100 帧（1.000s）；容器声明约 45114 帧，产品解码器尾部静音补齐；有损样本不做逐字节对照 | `0d80836f54a1f6872b86c528b61d2ca4a75b4e7a6fcd181074816a107fc55b4d` |
| `mka_stereo_flac.mka` | 31533 | `matroska,webm`，flac 44100Hz，16-bit，format duration=1.000000；音轨数=1 | 逐字节一致 | `b392ed591e3efa41b6a57273ec8d3ed6c7f10510003b7f76156983bd82e4a835` |

### 4.5 裸流（4 个，第 5 步新增）

| 文件 | 字节 | FFprobe 关键结果 | 解码/对齐校验 | SHA-256 |
|---|---:|---|---|---|
| `ac3_stereo_192k.ac3` | 24240 | `ac3`，codec=ac3 44100Hz/2ch，stream/format duration=1.010000 | FFmpeg 完整解码 44544 帧（29×1536 样点）；产品按估算时长对齐 44541 帧 | `6a8192ebc03b1ef132a0373a76c07534c28aa1857db6fe2eaf4c0325a12cb185` |
| `eac3_stereo_192k.eac3` | 24240 | `eac3`，codec=eac3 44100Hz/2ch，duration=1.012322（191559 bps） | FFmpeg 完整解码 44544 帧；产品对齐 44643 帧，声明尾部 99 帧静音补齐 | `24536b994c909892188d24652bb491f7107986c4f2961c28c244fd9c725ddd3b` |
| `dts_stereo_768k.dts` | 97092 | `dts`，codec=dts 44100Hz/2ch，duration=1.011378（768 kbps） | FFmpeg 完整解码 44544 帧；产品对齐 44602 帧，声明尾部 58 帧静音补齐 | `9d0fbb6c9cc624c61e86a8d85a01e4ff451b1254d13309bd700d86e63aac5d4b` |
| `dtshd_wrapped_stereo.dtshd` | 97169 | `dtshd`，codec=dts 44100Hz/2ch，format/stream duration=1.021678（AUPR-HDR 声明 44×1024=45056 帧） | DTSHDHDR 封装（AUPR-HDR `orig_nb_samples=44100` + STRMDATA 装载 `dts_stereo_768k.dts` 原始字节）；FFmpeg 解码按 orig_nb_samples 裁到 44100 帧；产品按头部原始样本数对齐 44100 帧 | `1432077072b885e30fe9b9588abaeba906073f9e1c47af58f5540edc78d813fe` |

生成命令（FFmpeg 9.1，输入统一为 `ref_1s_stereo_16.wav`）：

```powershell
ffmpeg -y -i ref_1s_stereo_16.wav -map 0:a:0 -c:a ac3 -b:a 192k ac3_stereo_192k.ac3
ffmpeg -y -i ref_1s_stereo_16.wav -map 0:a:0 -c:a eac3 -b:a 192k eac3_stereo_192k.eac3
ffmpeg -y -i ref_1s_stereo_16.wav -map 0:a:0 -c:a dca -strict -2 -b:a 768k dts_stereo_768k.dts
# dtshd_wrapped_stereo.dtshd：Python 按 libavformat/dtshddec.c 的 chunk 布局拼装
# DTSHDHDR(dummy 8B) + AUPR-HDR(21B: sr=44100, num_frames=44, spf=1024, orig=44100, mask=0x0003, padding=0)
# + STRMDATA(dts_stereo_768k.dts 原始字节)；非真实多声道 DTS-HD 扩展流，仅用于验证 DTSHDHDR 头部解析与解码管道。
```

### 4.6 截断负样本（4 个，非正常播放夹具）

| 文件 | 字节 | 来源/截断至 | FFprobe 行为 | FFmpeg `-map 0:a:0` 解码行为 | SHA-256 |
|---|---:|---|---|---|---|
| `negative_truncated.ape` | 4096 | `ape_16_stereo_c2000.ape` 前 4096 字节 | exit=0，format=ape，duration=1.000000 | exit=0，输出帧数=4608 | `654f39ee4a2bb28c555f7ad27990ac77ab64a56ee6085016e635e7b627ac5fca` |
| `negative_truncated.tak` | 4096 | `tak_16_stereo_p2.tak` 前 4096 字节 | exit=0，format=tak，duration=1.000000 | exit=0，输出帧数=11024 | `80e20fb5d45ff13348044a682b34e553fcd850eaaf8c8e1a6e9a60dcd9734f9f` |
| `negative_truncated.mpc` | 2048 | `mpc_sv8_stereo.mpc` 前 2048 字节 | exit=0，format=mpc8，duration=None | exit=0，输出帧数=0 | `11e59f9796ec5522e646e851f1f694d700c1ba11ba11ad68f55b030dd8b3dc9c` |
| `negative_truncated.mka` | 2048 | `mka_cover.mka` 前 2048 字节 | exit=1，format=None，duration=None | exit=4294967291，输出帧数=0 | `31cf32a9b4e52492f10d04f4127a0f4e68e394154e542e689479425a707b3cf0` |

## 5. 已确认的格式/工具行为与后续步骤注意点

### 5.1 MPC 解码延迟与时长（高置信度，FFmpeg 9.1 + 官方 mpcdec 双实测）
- FFmpeg 9.1 解码四个 MPC 夹具均输出 **44928 帧**（39×1152）：= 44100 参考帧 + **481 帧前导合成延迟** + **347 帧尾部余帧**。未对齐直接比较前 44100 帧得到 SNR −1.41 dB、correlation 0.3044（这是未扣除编解码延迟的假失配，不是夹具错误）。
- 跳过前 481 帧后：SV8 SNR **70.11 dB** / correlation ≈0.99999995 / max_abs_diff 0.003052；SV7 SNR **70.13 dB** / correlation ≈0.99999995 / max_abs_diff 0.002899（阈值：SNR≥60 dB 且 correlation≥0.999）。
- 官方 `mpcdec.exe` 对 SV8 夹具输出 **44100 帧/1.000000 s WAV**，与参考在 lag=0 直接对齐后 SNR **70.12 dB**、correlation ≈0.99999995、max_abs_diff 0.003052；证明 481 帧为 FFmpeg 解码器未裁剪的前导延迟，官方解码器已裁剪。
- 因此验证脚本对 MPC 使用 `delay_frames=481` 对齐后比较，并同时保留未对齐指标于报告中。后续播放/时长/seek 设计不得把 481/347 帧当成真实音频时长或当作损坏。

### 5.2 MPC SV7/SV8 容器时长字段不可靠（高置信度，FFprobe 9.1 实测）
- SV8：FFprobe 不输出 format duration（JSON 无该键；显式请求 stream duration 时为 `0.000000`）；需以解码帧数/官方头信息为准。
- SV7：FFprobe format duration 报 **1.018776 s**，恰等于 FFmpeg 解码输出 44928 帧 ÷ 44100（1.018776 s），即把 481 帧前导延迟 + 347 帧尾部余帧计入；实际内容为 44100 帧 / 1.000 s。第 3 步实现 MPC 支持时需设计时长/进度条/切歌结束判定策略。

### 5.3 MKA 多音轨默认轨（高置信度，FFprobe disposition + 解码实测）
- `mka_multitrack_default.mka` 两条 FLAC 音轨：track0 `default=0`（内容为 `ref_1s_stereo_16.wav`，440/660Hz），track1 `default=1`（内容为 `ref_1s_stereo_alt_16.wav`，880/1320Hz）。
- 当前应用播放管道固定 `-map 0:a:0`，会选中 track0（**非默认轨**）而不是 track1（默认轨）。这是第 4 步 MKA 支持要处理的真实行为差异；本清单不修改播放逻辑。

### 5.4 截断负样本行为（实测，供第 2–3 步失败处理设计）
- `negative_truncated.ape`：FFprobe exit 0 仍报 `ape` duration=1.0；FFmpeg 解码 exit 0 但只输出 4608 帧并打印 `Error decoding frame`/`Invalid data found`。
- `negative_truncated.tak`：FFprobe exit 0 仍报 `tak` duration=1.0；FFmpeg exit 0 输出 11024 帧且 stderr 为空（截断未被报错，需以输出帧数/时长是否达到预期判定）。
- `negative_truncated.mpc`：FFprobe exit 0 报 `mpc8` 无 duration；FFmpeg exit 0 输出 0 帧。
- `negative_truncated.mka`：FFprobe exit 1（`File ended prematurely`/`Duplicate element`/I/O error）；FFmpeg exit −5（4294967291）输出 0 帧。
- 结论：**不能仅凭 FFprobe/FFmpeg 进程 exit code 判定损坏**；后续格式实现需结合解码帧数、stderr 与期望时长判定并给出用户可理解的「格式不支持/文件损坏」回退。

### 5.5 TAK 工具限制（高置信度实测）
- `Takc.exe` 在本机隐藏非交互 shell 直接调用报 `EOSError Code 6`，本清单用 Frida spawn 生成；该限制属于测试工具链环境问题，不影响 TAK 夹具本身的格式正确性（FFprobe/FFmpeg 双校验通过）。1C 中「Windows Terminal 真实控制台会话可成功」的方式在当前会话中无法稳定复现，故以 Frida 脚本作为可复现生成路径；仓库外 `manifest.json` 的 1C `smokeResults` 保留当时交互控制台成功记录并已补注 1D 复测结论。

### 5.6 封面/标签验证结果
- 文本标签：APE（`ape_16_stereo_tagged.ape`）含 `title=APE Tagged Fixture`、`track=7/12`、`comment=APE tag fixture`、`artist=JlocalMusic Test`、`album artist=JlocalMusic`、`album=Format Base 1D`、`year=2026`、`genre=Test`；TAK（`tak_16_stereo_tagged.tak`）含 `title=TAK Tagged Fixture`、`track=8/12` 等；MPC（SV7/SV8 tagged）含 `title=MPC Tagged Fixture`、`track=6/12` 等；MKA（`mka_cover.mka`）含 `title=MKA Cover Fixture`、`artist=JlocalMusic Test`、`album=Format Base 1D`、`track=5/12`（另有容器自带 `ENCODER=Lavf63.16.100`）。
- 封面：APE/TAK/MPC 的 `Cover Art (Front)` 与 MKA 的附件 `cover.png`（`attached_pic=1`，`image/png`）用 FFmpeg 提取后 SHA-256 均等于 `cover_32.png`。

## 6. 复现校验（历史记录）

原 1D 生成/校验脚本目录 `E:\AI-dev-app\JLocal\tools\audio-fixtures\work-1d` 已在 4A 清理，历史命令如下（脚本与路径均已不可用，仅作历史记录）：

```powershell
python validate_fixtures.py --final "E:\AI-dev-app\JLocal\jlocal-build\7-format-base\src-tauri\tests\fixtures\audio" --report validation_report_repo.json
```

1D 时脚本对指定目录内 31 个新格式夹具（不含本清单）逐一执行 FFprobe/FFmpeg 校验并打印每个正/负样本结果；任一正样本或负样本断言有错误即非零退出。4A 新增 `mka_stereo_aac.mka` 后本清单所列新格式夹具共 32 个（正样本 22 + 负样本 4；目录内其他标准版既有夹具不计入本清单）；当前回归校验由 `cargo test` 中的 `ffmpeg_decoder` / `metadata` / `audio_decoder` / `scanner::folder` 自测承担。

## 7. 第 1 步复核补充（2026-12-28，历史记录）

- 外部 `validate_fixtures.py` 增加负样本断言（APE/TAK 截断仍 exit 0 但仅部分解码、MPC 截断 0 帧、MKA 截断 FFprobe/FFmpeg 均非零且 0 帧）与 SV8 `duration` 可选但不得非零的断言；已对 `work-1d/final` 与仓库夹具重跑通过，审计副本报告：`tools/audio-fixtures/work-audit/validation_report_audit.json`（`work-1d`/`work-audit` 已清理，路径不可用）。
- 仓库 Rust 自测（`ffmpeg_decoder.rs`）补强：`new_format_fixture_files_are_present` 覆盖当时 31 个夹具 + 6 个参考/封面文件 + 本清单的存在性与文档尺寸；`new_format_lossless_fixtures_match_reference_pcm_bit_exact` 对 17 个无损夹具（含 MKA 第二轨）与参考 WAV 做逐字节 PCM 对照；`new_format_mpc_fixtures_decode_close_to_reference` 对 4 个 MPC 做 481 帧对齐后 SNR≥60 dB / correlation≥0.999 断言；`new_format_tagged_fixtures_expose_expected_tags_and_cover` 核验 5 个带标签夹具的标题/歌手/专辑/专辑歌手/轨号与 32×32 PNG 封面提取；`new_format_mka_multitrack_fixture_marks_second_track_default` 锁定 MKA 双轨夹具 track1 `default=1`；`decoder_handles_new_lossless_fixtures` 覆盖产品 `FfmpegDecoder` 全量解码 44100 帧与 `seek(22050)` 后继续解码。

## 8. 第 4 步 4A 补充（2026-12-28）

- 新增 `mka_stereo_aac.mka`（1 秒 AAC-LC 有损 MKA，FFmpeg 9.1 生成，18007 字节，SHA-256 见第 4.4 节），用于验证有损 MKA 容器声明尾部大于实际解码帧数时的静音补齐，以及从头解码 seek 行为。
- 实测（FFprobe/FFmpeg 9.1）：`format=matroska,webm`，`codec_name=aac`，44100Hz/2ch，`format.duration=1.023000`，`disposition.default=0`；FFmpeg 完整解码输出 44100 帧（1.000s），容器声明约 45114 帧（差值约 1014 帧）。
- 已同步 `ffmpeg_decoder.rs` 夹具存在性/大小断言、产品解码器测试（全量+seek 像素对齐、尾部静音、多轨默认轨解码对照、截断失败）与 `metadata.rs`/`scanner::folder.rs`/`audio_decoder.rs` 的运行时开关门控测试。
- 本文件第 2、3、4 节保留 1D 原始记录，仅补充新夹具与失效脚本路径说明；`work-1d`、`work-audit` 已清理，不再可访问。夹具总数由 31 增至 32（正样本 21→22，负样本 4）。

## 9. 第 5 步裸流实测与补充（2026-12-29）

- 新增 `ac3_stereo_192k.ac3`、`eac3_stereo_192k.eac3`、`dts_stereo_768k.dts`、`dtshd_wrapped_stereo.dtshd` 共 4 个正样本（命令、大小与 SHA-256 见 4.5）；夹具总数由 32 增至 36（正样本 22→26，负样本 4 不变）。
- **FFprobe 时长与静态字段（高置信度，FFprobe 9.1 实测）**：AC-3 1.010000s（stream/format 一致，duration_ts=90900/90000）；E-AC-3 1.012322s（≈191559 bps）；DTS 1.011378s（duration_ts=91024/90000）；DTSHDHDR 封装 1.021678s（45056/44100，来自 AUPR-HDR `num_frames*samples_per_frame`，大于 `orig_nb_samples=44100` 的实际输出）。
- **输入 `-ss` 在裸流上不可靠（高置信度，FFmpeg 9.1 实测）**：用 10 秒 44.1kHz/2ch 样本比较 `-ss` 后输出帧数与期望 `full_frames - round(ss*44100)`，AC-3/E-AC-3 在 0.5s 偏差 -5 帧、2.345s -22 帧、5.0s -49 帧、9.9s -97 帧；DTS 对应 -19/-88/-190/-375 帧。根因是裸流解复用器以 1/90000 时间戳逐帧取整、误差随目标位置累积；输入侧与输出侧 `-ss` 均复现。因此裸流与 MKA 一样使用 `seek_from_start` 从头解码并丢弃目标帧，保证样本级对齐（长文件 seek 较慢，已在开关描述标注）。
- **实际解码帧数（高置信度，FFmpeg 9.1 实测）**：AC-3/E-AC-3/DTS 完整解码均为 44544 帧（1.010068s，输入 1s 经编码 padding 后）；DTSHDHDR 封装解码 44100 帧（解复用器按 `orig_nb_samples` 裁剪）。产品对齐策略：AC-3 44541 帧（估算时长略小于解码帧，截断到声明）；E-AC-3 44643 帧、DTS 44602 帧（声明尾部补静音）；DTS-HD 按 `orig_nb_samples` 44100 帧（不补 FFmpeg 声明的 956 帧编码 padding 静音）。
- **有损对齐与编码器延迟（高置信度，FFmpeg 9.1 + 参考波形互相关实测）**：裸流没有容器 gapless 元数据，FFmpeg 解码输出保留编码器前导延迟：AC-3/E-AC-3 为 256 帧（5.8ms），DTS（含 DTSHDHDR 封装）为 512 帧（11.6ms）；按各自延迟对齐后 4 个夹具与 `ref_1s_stereo_16.wav` 的 SNR 约 79–81 dB、correlation=1.0（测试阈值 SNR ≥ 20 dB、correlation ≥ 0.98）。产品不裁剪该裸流前导延迟（与容器无此信息、仅毫秒级偏移一致的既有有损格式策略），`seek(22050)` 后输出与完整解码从同一位置起的后半段逐样本一致（容差 1e-5），且 E-AC-3/DTS 在声明尾部内 seek 返回全零静音。
- **DTS-HD 样本说明**：`dtshd_wrapped_stereo.dtshd` 是按 FFmpeg `libavformat/dtshddec.c`（master 分支源码核对）构造的 `DTSHDHDR + AUPR-HDR + STRMDATA` 封装，载荷为上述 DTS Core 裸流；用于验证 DTSHDHDR 头部识别、AUPR-HDR 原始样本数解析与解码，不是真实多声道 DTS-HD 扩展流。纯 DTS Core 文件改 `.dtshd` 扩展名时 FFProbe 仍识别为 `dts` 格式，走通用时长估算路径。
- **`.thd` 暂缓（高置信度，FFmpeg 9.1 实测）**：`-c:a truehd` 生成的样本 `ffprobe` 为 `format_name=truehd`、codec=truehd，但 stream/format 均无 duration/duration_ts，当前 `probe_file` 会返回 `InvalidMediaInfo`，按原规划不加入白名单与开关，也不纳入扫描占位（`.thd` 文件静默忽略）。
- **截断裸流限制（实测推断，中置信度）**：裸流没有权威总长度字段，截断文件会被 FFprobe 按现有字节估算更短时长并正常播放剩余部分（不会报错）；DTSHDHDR 封装若截断 STRMDATA，头部仍声明原始样本数，剩余尾部由产品静音补齐。因此本步不新增截断负样本断言。


## 10. 基础格式 P0 高采样率 M4A 回归夹具（2026-12-29）

- 用途：回归「MP4/M4A `stsd` 16.16 采样率字段对 >65535 Hz 写入降倍值，Symphonia 只取该字段导致 88.2/96/176.4/192k AAC/ALAC 播放变慢」问题；夹具由 FFmpeg/FFprobe 9.1 生成并校验，均为 0.25s 合成正弦（左 440Hz 0.5 幅度 / 右 660Hz 0.25 幅度），无第三方素材。
- 生成命令（PowerShell，FFmpeg 9.1）：
  - `ffmpeg -y -f lavfi -i "aevalsrc=0.5*sin(2*PI*440*t)|0.25*sin(2*PI*660*t):s=96000:d=0.25:c=stereo" -c:a aac -b:a 128k -map_metadata -1 hi_rate_aac_96.m4a`
  - 同上输入 `-c:a alac -sample_fmt s32p -map_metadata -1 hi_rate_alac_96.m4a`
  - `s=176400` 输入 `-c:a alac -sample_fmt s32p -map_metadata -1 hi_rate_alac_176.m4a`
- 夹具清单（FFprobe 9.1 均确认 `sample_rate`/`duration`；`bits_per_raw_sample` 仅 ALAC 为 24）：

| 文件 | 字节 | FFprobe 关键结果 | SHA-256 |
|---|---:|---|---|
| `hi_rate_aac_96.m4a` | 5540 | aac，96000Hz，2ch，0.250000s（AAC 有编码 priming，解码帧数含填充） | `26e7e0fec2420c80e64cdad7103b92d486b84d8be8737302ebae7034b23ca5ee` |
| `hi_rate_alac_96.m4a` | 71761 | alac，96000Hz，2ch，24-bit，0.250000s，24000 帧 | `8e60d5cdd0f7bd24e2219d29cec18d5cafa05fdfe783441aba3744887ef61c44` |
| `hi_rate_alac_176.m4a` | 125708 | alac，176400Hz，2ch，24-bit，0.250000s，44100 帧 | `058f4d0c3a3e8330dc94c5368bcfdc1786a4bc77c8a26b2ca59a145f771f3278` |

- 回归断言：`dsd_decoder::tests::symphonia_decodes_high_rate_m4a_fixtures` 校验三个夹具的 `sample_rate`、时长/ALAC 精确帧数、全量解码峰值与中点 seek；`audio_decoder::tests::high_rate_m4a_reports_actual_sample_rate_through_audio_decoder` 校验统一播放入口在标准版/Pro 均返回真实采样率；`dsd_decoder::tests::resolves_high_sample_rate_from_codec_config` 覆盖 AAC-LC 88.2/96k、HE-AAC 核心率/扩展率保护与 ALAC 176.4/192k 的解析/向上修正逻辑。


## 11. 基础格式 P1 MP3 时长与 gapless 回归夹具（2026-12-29）

- 用途：回归「无 Xing/Info/VBRI 的 VBR MP3 被 Symphonia/lofty 估算成过短时长」与「带 LAME 标签的 MP3 未扣除编码延迟/尾部填充」；均由 FFmpeg 9.1 生成的 2 秒合成音（左 440Hz 0.5 幅度 / 右 660Hz 0.25 幅度）。
- 来源：直接复制基础格式审计阶段由 FFmpeg 9.1 生成的临时夹具（`variants/mp3_vbr_noxing.mp3` 与 `audio/base_mp3_vbr.mp3`）；审计阶段未保留可逐字节复现的完整生成命令，故此处不虚构命令，SHA-256 以入库文件为准。
- 夹具清单（FFprobe 9.1 与项目 `mp3_scan` 实测）：

| 文件 | 字节 | 帧数/采样数 | FFprobe 时长 | 项目扫描时长 | SHA-256 |
|---|---:|---|---:|---:|---|
| `mp3_vbr_noxing.mp3` | 12738 | 78 帧 × 1152 = 89856 | 2.031733s | 2.037551s（未扣 gapless） | `f4ca84463cbf2332588037444874b2b30f58cfe6d622006669b4ca4c3812cfab` |
| `mp3_gapless_vbr.mp3` | 12946 | LAME delay=1105 / padding=551 → 88200 | 2.000000s | 2.000000s | `a70de1524bdf3d64b86c26f55ccfd13c6353797f8d92e599c9d337c586016e1d` |

- 回归断言：`mp3_scan::tests::scans_mp3_fixtures_without_xing_and_with_lame_gapless`、`dsd_decoder::tests::mp3_without_xing_uses_exact_frame_count`、`metadata::tests::mp3_metadata_uses_real_frames_and_gapless_lame`。

## 12. 基础格式 P1 MP3/AAC gapless 回归夹具（2026-12-29）

- 用途：回归「MP3 LAME 编码延迟/尾部填充」与「AAC M4A edit list priming/尾部填充」在解码器与元数据层的裁剪。
- 来源：`m4a_aac_gapless.m4a` 复制自基础格式审计阶段 FFmpeg 9.1 生成的临时夹具 `C:\Users\Jerry Zero\AppData\Local\Temp\jlocal-base-audit\audio\base_aac.m4a`（2 秒 AAC-LC 左 440Hz 0.5 幅度 / 右 660Hz 0.25 幅度合成音）；审计阶段未保留可逐字节复现的完整命令，SHA-256 以入库文件为准。`mp3_gapless_vbr.mp3` 见第 11 节。
- 夹具清单（FFprobe 9.1 与项目 `mp4_edit` 实测）：

| 文件 | 字节 | 容器/裁剪信息 | 项目解码输出 | SHA-256 |
|---|---:|---|---|---|
| `m4a_aac_gapless.m4a` | 34216 | AAC-LC 44100Hz 2ch；mvhd ts 44100 dur 88200；mdhd ts 44100 dur 90112；stts 88×1024=90112；elst seg_dur 88200 / media_time 1024 | trim raw 1024..89224 → 88200 帧（2.000s） | `1bd3d1caffca421826ff17d102d3652b1b9aecdd6a3aba1b544ea887c1ade400` |

- 回归断言：`mp4_edit::tests::parses_gapless_aac_fixture_edit_list`、`dsd_decoder::tests::m4a_aac_edit_list_trims_priming_and_tail_padding`、`dsd_decoder::tests::mp3_lame_gapless_trims_to_exact_playable_frames`、`metadata::tests::m4a_metadata_uses_edit_list_playable_duration`。

## 13. 基础格式 P1 seek 对齐回归夹具（2026-12-29）

- 用途：回归 MP3 位池（bit reservoir）、Vorbis lapping、AAC MDCT 重叠、Opus pre-roll 的 seek 对齐——seek 返回的起始帧与完整解码同一帧开始的波形一致。
- 新增夹具 `vorbis_2s.ogg`：由 FFmpeg 9.1-essentials 的 libvorbis 按下列命令生成（输出路径替换为本夹具路径；编码器会写入自身版本字符串，SHA-256 以入库文件为准）：

```powershell
ffmpeg -hide_banner -loglevel error `
  -f lavfi -i "sine=frequency=440:sample_rate=44100:duration=2" `
  -f lavfi -i "sine=frequency=660:sample_rate=44100:duration=2" `
  -filter_complex "[0:a]volume=0.5[l];[1:a]volume=0.25[r];[l][r]amerge=inputs=2[a]" `
  -map "[a]" -c:a libvorbis -q:a 5 -y vorbis_2s.ogg
```

| 文件 | 字节 | 属性（FFprobe 9.1 实测） | 项目解码输出 | SHA-256 |
|---|---:|---|---|---|
| `vorbis_2s.ogg` | 13468 | Vorbis 44100Hz 2ch，ffprobe 2.000s | 声明/完整解码 88200 帧（2.000s；第 15 节已按末页 granule 裁剪编码器尾部 440 帧 padding） | `1f637b70d27ad120ddb6a3bcfc128e43784a018ad4024358a12cb41fe013b9b2` |

- 其余 seek 回归沿用现有夹具：`mp3_gapless_vbr.mp3`、`mp3_vbr_noxing.mp3`、`m4a_aac_gapless.m4a`、`hi_rate_aac_96.m4a`、`aac.m4a`、`vorbis.oga`、`tone1_5.opus`、`stereo.opus`、`multi_channel_51.opus`。
- 回归断言：`dsd_decoder::tests::{mp3,vorbis,aac,opus}_seek_matches_full_decode_after_*_preroll`，在 0%、12.5%、50%、95%、末帧位置 seek 后，与完整解码同位置输出比较前 4096 帧 RMS（MP3/Vorbis/AAC 阈值 1e-4，Opus 阈值 2e-3）。

## 14. 基础格式 P1 元数据探测与标签来源回归夹具（2026-12-29）

- 用途：回归 `.oga`/`.alac`/`.ogg` 内 Opus/`.dsd` 等非标准或错配扩展名按文件头内容探测；WAV 的 `LIST/INFO` 与 `id3 ` ID3v2.4 块、AIFF 文本块（NAME/AUTH）不再因 `primary_tag()` 固定只找 ID3v2 而被漏读；CAF 由共享纯 Rust 解析器读取 `desc`/`info`/`data` 与时长。
- 来源：由 FFmpeg 9.1-essentials 生成 0.2 秒 440Hz 合成音并写入中文测试标签（`title=测试标题`、`artist=测试歌手`、`album=测试专辑`、`album_artist=测试专辑歌手`、`track=3`）；`tag_wav_id3.wav` 追加 `id3 ` 块（ID3v2.4 文本帧 + `cover_32.png` APIC 封面），`tag_aiff_text.aiff` 追加 `AUTH` 文本块；SHA-256 以入库文件为准。
- 夹具清单（FFprobe 9.1 与项目元数据入口实测）：

| 文件 | 字节 | 容器/扩展名 | 标签/关键点 | SHA-256 |
|---|---:|---|---|---|
| `tag_wav_info.wav` | 8974 | WAV PCM16 22050Hz mono 0.2s | 仅 `LIST/INFO`（无 ID3）：标题/歌手/专辑/轨号 3 | `5a5d8c8bb96970a54c550bf01f6317d18f7c01181dc4fd8d1ff41b0cfc474c2f` |
| `tag_wav_id3.wav` | 11144 | WAV PCM16 22050Hz mono 0.2s | 仅 `id3 ` 块：标题/歌手/专辑/专辑歌手/轨号 7（TRCK=7/12）+ 32×32 APIC 封面 | `5ac979957292b5add92dd6456fa27999e6b3a0d4d7f377ec9b53fd173eaff498` |
| `tag_aiff_text.aiff` | 8914 | AIFF PCM16 22050Hz mono 0.2s | 仅文本块（无 ID3）：NAME=测试标题、AUTH=测试歌手 | `6048a7cb9dbe3d1f4c0f1e318d74905355d4cccb1be4ea864853d088c94ee4cd` |
| `tag_caf.caf` | 9048 | CAF PCM16 22050Hz mono 0.2s | `desc` lpcm + `info` 中文标题/歌手/专辑/专辑歌手/轨号 3；时长由 `data` 计算 0.2s | `a396fd0656c9ea666922073a56c95cbdfb393640ec62863f5f2d5a6b046a5e19` |
| `tag_vorbis.oga` | 3866 | Ogg Vorbis 22050Hz mono 0.2s | 非标扩展名 `.oga`；Vorbis comment 中文标签含 ALBUMARTIST | `06458f38f39576a8099038b80a3eaff191a93ec3a65f6d8158c95ef3a4fe9b7b` |
| `tag_opus_ogg.ogg` | 2117 | Ogg Opus 48000Hz mono 0.2s（ffprobe 0.2065s） | `.ogg` 扩展名内为 `OpusHead`；Opus comment 中文标签含 ALBUMARTIST | `db996d9d6855287d654aef469d367bb8cdb2768e5997ca67e9f74eca4c6e6be5` |
| `tag_alac.alac` | 4474 | MP4 ALAC 44100Hz 2ch 0.2s | 非标扩展名 `.alac`；iTunes 中文标签含 album_artist/轨号 3 | `4311aaec388718b48398225d7bafa6b9774c4e46b2fea5efd2aedd59bbbdcc29` |

- CAF 无标签时长回归沿用现有 `pcm.caf`（4540 字节，22050Hz mono s16，0.1s）。
- 回归断言：`metadata::tests::base_format_metadata_probes_content_and_reads_all_tag_sources` 与 `metadata::tests::base_format_metadata_probes_dsd_container_content`（临时构造 DSF/DFF 内容并使用 `.dsd` 扩展名，验证内容探测）；标准版与 Pro 共用同一元数据入口，两者测试均覆盖。


## 15. 基础格式 P2 Vorbis 末页时长回归（2026-12-29）

- 用途：回归 Ogg Vorbis 把编码器尾部 padding 计入播放长度的问题：`vorbis_2s.ogg` 普通探测声明 88640 帧（2.00998s）、比 ffprobe 多 440 帧；`vorbis.oga` 声明 5120 帧、多 704 帧。
- 根因（高置信度，Symphonia fork `symphonia-format-ogg/src/logical.rs` 源码 + Ogg 页面 granulepos 实测）：普通探测的 `inspect_end_page` 会把末页 `end_delay`（编码器尾部 padding）加回 `n_frames`；而 Ogg 末页 granulepos 才是精确可听帧数。另外当整首歌只有一个音频页（`vorbis.oga`）时，末页在探测结束前就被读入缓冲，gapless 模式下最后一包也没有写入 `trim_end`。
- 修复：对 Vorbis 轨道用只读 gapless 模式重探取末页 granule 对应的精确 `n_frames`（`probe_gapless_n_frames`，同时供 Opus 使用）；解码仍用默认格式读取器保持既有 seek 行为，`DsdDecoder` 按已输出帧数线性截断到 `num_frames` 并在到达上限后直接返回空块，不再读取末页之后触发 EOF 报错。
- 夹具清单（FFprobe 9.1 实测）：

| 文件 | 字节 | 属性（FFprobe 9.1 实测） | 修复后项目输出 | SHA-256 |
|---|---:|---|---|---|
| `vorbis_2s.ogg` | 13468 | Vorbis 44100Hz 2ch，duration_ts=88200，2.000000s | 声明/完整解码 88200 帧（2.000s） | `1f637b70d27ad120ddb6a3bcfc128e43784a018ad4024358a12cb41fe013b9b2` |
| `vorbis.oga` | 3957 | Vorbis 22050Hz 2ch，duration_ts=4416，0.200272s | 声明/完整解码 4416 帧（0.200272s） | `47e81088abda3fad4cd61210df1ca83c8673bb1014ae8bc610fca67a75eae0b3` |

- 回归断言：`dsd_decoder::tests::vorbis_duration_matches_last_page_granule_and_ends_cleanly`、`dsd_decoder::tests::vorbis_seek_matches_full_decode_after_lapping_preroll`，以及既有 `dsd_decoder::tests::symphonia_decodes_oga_vorbis_fixture`。


## 16. 基础格式 P2 AIFF 帧数与尾部 EOF 回归（2026-12-29）

- 用途：回归 Symphonia AIFF 读取器把 `SSND` 块长度直接当音频长度导致的帧数偏大与尾部 EOF 报错。审计夹具 `base_aiff.aiff`（44100Hz 2ch 24-bit 2.0s，未入库）旧行为：`n_frames=88201`、解码 88200 帧后报 `Symphonia(IoError(UnexpectedEof, "end of stream"))`；入库夹具 `pcm.aiff` 旧行为 `n_frames=2209`（多 4 帧）、解码 2205 帧后同样 EOF 报错。
- 根因（高置信度，Symphonia fork `symphonia-format-riff/src/aiff/chunks.rs` `SoundChunk::parse` 与 `common.rs::append_data_params` 源码 + 夹具字节解析）：`SoundChunk::parse` 把 `len` 设为 `SSND` 块完整长度（包含开头 8 字节 `offset`/`blockSize`），`AIFFReader::try_new` 又用该长度作为 `data_end_pos` 与 `n_frames` 计算依据；COMM 块的 `numSampleFrames` 被忽略。于是 n_frames 多出 `8 ÷ 每帧字节数` 的帧，解码器在真实音频末尾后仍认为剩余数据可读并触发 EOF。
- 修复：新增共享纯 Rust `aiff_scan` 模块（`scan_aiff_sample_frames`）顺序扫描 FORM/AIFF/AIFC 子块，只从 `COMM` 块读取权威 `numSampleFrames`（不读整首音频，只做头部读取与 seek）；`DsdDecoder` 对 AIFF/AIFC 用该值覆盖 `n_frames`，并复用 `symphonia_end_cap` 按已输出帧数截断、到达上限后直接返回空块，不再读取真实末尾之后触发 EOF；seek 后按 Symphonia 返回的 packet 边界帧号同步 `symphonia_output_pos`，保证 seek 到尾部也能干净收尾。标准版与 Pro 共用该解码器与扫描器。
- 夹具清单（FFprobe 9.1 实测）：

| 文件 | 字节 | 属性（FFprobe 9.1 实测） | COMM 帧数 / 修复后项目输出 | SHA-256 |
|---|---:|---|---|---|
| `pcm.aiff` | 4464 | AIFF PCM s16be 22050Hz mono 0.100000s | 2205 / 2205 帧，完整解码后空块无报错 | `bd7735e4e56608a4c463eeadd952b2533aa43dca63b5b3b15894736eb99221fc` |
| `tag_aiff_text.aiff` | 8914 | AIFF PCM s16be 22050Hz mono 0.200000s（含 NAME/AUTH 文本块） | 4410 / 4410 帧，完整解码后空块无报错 | `6048a7cb9dbe3d1f4c0f1e318d74905355d4cccb1be4ea864853d088c94ee4cd` |

- 回归断言：`aiff_scan::tests::reads_comm_sample_frames_from_aiff_fixtures`、`aiff_scan::tests::rejects_non_aiff_and_truncated_headers`、`dsd_decoder::tests::aiff_duration_matches_comm_chunk_and_ends_cleanly`（完整解码 + 到 EOF 无报错 + seek 到末尾的累计帧数等于 COMM 帧数），以及既有 `dsd_decoder::tests::symphonia_decodes_aiff_fixture`。

## 17. 基础格式 P2 ADTS AAC 时长口径回归（2026-12-29）

- 用途：回归裸 ADTS AAC（`.aac`）元数据时长与解码器输出帧数不一致的问题。审计中 2s 的 `base_aac.aac` 旧行为：lofty 元数据时长 2.105s，实际 88 个 ADTS 帧 × 1024 = 90112 帧、44100Hz 解码 2.043356s；截断的 `trunc_aac.aac` 旧行为：lofty 元数据 0.096s，实际只解码 3 个完整帧 = 3072 帧 = 0.069660s。
- 根因（高置信度，FFprobe/FFmpeg 9.1 实测 + 夹具字节扫描 + Symphonia `symphonia-codec-aac/src/adts.rs` 源码）：裸 ADTS 流没有容器级的 priming/padding 元数据（M4A 的 gapless 由 MP4 edit list 给出，不能套用到裸流）；lofty 的 AAC 属性按时长/码率估算，Symphonia `AdtsReader::approximate_frame_count` 对可 seek 文件只采样 4 个位置的平均帧长来估算 `n_frames`，并在读到末尾后抛 EOF。FFprobe 对 raw ADTS 的 format duration 同样按码率估算（2.086458s），不是帧级精确值；按 ADTS 包计数为 88 包，每包 1024/44100s，末包时间戳 2.020136s 加一帧为 2.043356s。
- 口径决策：裸 ADTS AAC 以「完整 ADTS 帧数 × 每帧 1024 × (raw_data_block 数) / ADTS 头部采样率」为唯一时长口径，与 Symphonia/FFmpeg 对裸 ADTS 的实际解码输出帧数一致；不做固定 1024 帧 priming 裁剪（裸流没有权威的编码延迟字段，FFmpeg 对同一裸流也输出 88×1024 帧；M4A 才按 edit list 裁剪）。截断的末尾帧不计入，已解析的完整帧仍然有效。
- 实现：新增共享纯 Rust `src-tauri/src/adts_scan.rs`（`scan_adts_path`、`adts_duration_seconds`）：校验 ADTS syncword/layer/sample rate index、CRC 存在时 7/9 字节头部长度、帧长、raw_data_block 数；跳过开头 ID3v2，按帧长顺序跳过载荷只读头部（不读整首音频），末尾不完整帧/非 ADTS 尾部标签/中途采样率变化处停止；`metadata.rs` 对 `.aac` 扩展名用扫描结果覆盖 lofty 时长；`DsdDecoder` 对 AAC 轨道且扫描结果为 `Some`（M4A 魔数不是 ADTS，返回 `None`）时用 `total_samples` 覆盖 Symphonia 估算 `n_frames`，并启用 `symphonia_end_cap` 在完整帧输出后返回空块，避免尾部 EOF 报错。标准版与 Pro 共用该扫描器、元数据入口和解码器。
- 夹具清单（FFmpeg 9.1-essentials 生成）：
  - `adts_2s.aac` 生成命令（输出路径替换为入库夹具路径；编码器会写自身版本字符串，SHA-256 以入库文件为准）：

```powershell
ffmpeg -hide_banner -loglevel error -y `
  -f lavfi -i "aevalsrc=0.5*sin(2*PI*440*t)|0.25*sin(2*PI*660*t):s=44100:d=2:c=stereo" `
  -c:a aac -b:a 160k -map_metadata -1 -fflags +bitexact -flags:a +bitexact adts_2s.aac
```

  - `trunc_adts.aac` 为 `adts_2s.aac` 的前 1500 字节（3 个完整帧后第 4 帧截断，等价复现 `trunc_aac.aac` 审计行为）。

| 文件 | 字节 | 属性（FFprobe 9.1 / ADTS 帧扫描实测） | 修复后项目输出 | SHA-256 |
|---|---:|---|---|---|
| `adts_2s.aac` | 41321 | AAC-LC 44100Hz 2ch；FFprobe 88 包、format duration 2.086458s（码率估算）；ADTS 扫描 88 完整帧、无 CRC、每帧 1024 采样 | 声明/完整解码 90112 帧 = 2.043356s；完整解码后空块无报错 | `0e0ff2d38146f0fa7e2f68c60561c98be4e18fccb2aa36cbc985c90f9828ce52` |
| `trunc_adts.aac` | 1500 | 前 3 个完整帧 + 第 4 帧头部残缺；扫描 3 完整帧 = 3072 采样 | 声明/完整解码 3072 帧 = 0.069660s；完整解码后空块无报错；元数据 0.069660s | `d59ba331c786b67a717bbed91b959cf47eccc08a3fff3ff8d9ec5c5395331f52` |

- 回归断言：`adts_scan::tests::parses_adts_headers_with_and_without_crc`、`adts_scan::tests::skips_incomplete_trailing_frame_and_leading_id3v2`、`adts_scan::tests::scans_adts_fixture_with_exact_frame_count`、`metadata::tests::adts_aac_metadata_duration_matches_complete_frames`、`dsd_decoder::tests::adts_duration_matches_complete_frames_and_ends_cleanly`，以及 `dsd_decoder::tests::aac_seek_matches_full_decode_after_mdct_preroll`（已加入 `adts_2s.aac`）。

## 18. 基础格式 P2 RF64/BW64 WAV 元数据与标准版解码回归（2026-12-29）

- 用途：回归 RF64/BW64 WAV（大于 4GB 或需要 64 位长度字段的 RIFF 变体）在标准版无法打开、双版元数据均失败的问题。审计夹具 `base_wav_rf64.wav`（44100Hz 2ch 24-bit 2.0s，未入库，529338B，`RF64` + `ds64` + `fmt ` 40B WAVE_FORMAT_EXTENSIBLE + `LIST/INFO` + `data`）旧行为：标准版 `Symphonia(IoError(UnexpectedEof, "end of stream"))`，Pro 通过 FFmpeg 兜底可播放 2.0s，双版元数据均报 `no format could be determined`。
- 根因（高置信度，Symphonia fork `symphonia-format-riff/src/wave/mod.rs`、`chunks.rs`、`common.rs` 源码 + 夹具字节解析）：`WavReader::try_new` 只接受 `RIFF` marker，`riff_len` 与各 chunk 长度按 u32 解释，不解析 `ds64`；RF64 中 `data` 声明的长度是 `FFFFFFFF`，会被当成 4GB。lofty 0.26 也没有 RF64/BW64 的 WAV 读取入口。
- 实现（标准版与 Pro 共用）：新增纯 Rust `src-tauri/src/wav_rf64.rs`。`inspect_rf64` 解析 `RF64`/`BW64`+`WAVE` 头、必须位于 offset 12 的 `ds64`（64 位 riffSize/dataSize/sampleCount 与 table）、`fmt ` 的 sampleRate/blockAlign、`LIST/INFO` 标签（INAM/IART/IPRD/ITRK/IPRT）以及 `data` 有效载荷范围，只读头部与必要 INFO 载荷，不读音频。`Rf64PatchedSource` 是虚拟只读 `MediaSource`：对 riff 长度和 data 长度均可放进 u32 的 RF64/BW64，在读取时把 `RF64` 替换为 `RIFF`、把 riff 与 data 的长度字段替换为 ds64 中的 u32 值，其余字节直接读原文件，从而复用 Symphonia 的 WAV 解码器；超过 u32 范围时返回 `None`，不伪装解码（此时 Pro 仍走既有 FFmpeg 兜底，标准版暂不承诺 >4GiB 单文件）。`metadata.rs` 在 lofty 之前调用 `inspect_rf64`，从 ds64 的 sampleCount（缺失时用 data_size/block_align/sample_rate）计算时长并读取 INFO 标签；`DsdDecoder::open_probe` 优先用 `open_rf64_source` 包装输入源，普通 WAV 与其它格式不变。
- 夹具（由 `tag_wav_info.wav` 转换，保留原 LIST/INFO 标签与 PCM 数据，新增 RF64 头与 ds64，`data` 长度字段置 `FFFFFFFF`）：

| 文件 | 字节 | 属性（字节解析 / FFprobe 9.1 实测） | 修复后项目输出 | SHA-256 |
|---|---:|---|---|---|
| `tag_rf64_info.wav` | 9010 | RF64 22050Hz mono s16 PCM 0.200000s；ds64 riffSize 9002 / dataSize 8820 / sampleCount 4410；LIST/INFO INAM=测试标题、IART=测试歌手、IPRD=测试专辑、IPRT=3；data 头 offset 182、size 字段 offset 186、payload offset 190 | 元数据 0.2s 与四个中文标签；解码 4410 帧且与同源 RIFF `tag_wav_info.wav` 逐样本一致，seek 后与完整解码一致 | `8c19b6e1d4da06fa878c6aebb4d58ff4f68c035de1eadd17fe53d410387b19ee` |

- 当前边界：RF64 中的 `id3 ` 标签块/内嵌封面尚未解析；单文件数据长度超过 u32 的 RF64/BW64 在标准版不承诺打开（虚拟源明确返回 `None`，避免静默截断），Pro 继续使用 FFmpeg 兜底。
- 回归断言：`wav_rf64::tests::inspects_tagged_rf64_fixture`、`wav_rf64::tests::rejects_non_rf64_and_missing_ds64`、`metadata::tests::rf64_wav_metadata_reads_ds64_duration_and_info_tags`、`dsd_decoder::tests::rf64_wav_decodes_identically_to_riff_fixture`；既有 WAV 元数据/解码/seek 测试保持通过。

## 19. 基础格式 P1 封面/标签回归夹具：Vorbis / Opus / DSF / DFF（2026-12-29）

- 用途：锁定共享元数据入口对 Ogg Vorbis / Ogg Opus 的 `METADATA_BLOCK_PICTURE` 封面，以及 DSF / DFF 的 ID3v2 文本标签与 APIC 封面的读取。此前仓库夹具只有 Vorbis/Opus 文本标签和临时 `.dsd` 内容探测，没有真实封面与 DSF/DFF 标签样本。本批只新增夹具与回归测试，未改生产代码。
- 生成/来源：
  - `tag_vorbis_cover.oga`：由 `tag_vorbis.oga` 复制，用 mutagen 1.48.1 写入 `METADATA_BLOCK_PICTURE`（FLAC picture block：type=3 Cover (front)、mime=`image/png`、32×32、`cover_32.png` 图片字节，base64 后作为 Vorbis comment 字段）。
  - `tag_opus_cover.ogg`：由 `tag_opus_ogg.ogg` 复制，同样方式写入 `METADATA_BLOCK_PICTURE`。
  - `tag_dsf_id3.dsf` / `tag_dff_id3.dff`：沿用 `metadata.rs` 现有最小 DSF/DFF 字节结构生成最小容器，再用 mutagen 1.48.1 写入 ID3v2（TIT2=测试标题、TPE1=测试歌手、TALB=测试专辑、TPE2=测试专辑歌手、TRCK=9/12 或 10/12）与 APIC（`image/png` 32×32、type=3、desc=Cov、`cover_32.png` 图片字节）。
  - 全部为合成最小样本/合成音，无第三方素材；DSF/DFF 仅用于元数据回归，不用于解码时长校验。
- 夹具清单（项目元数据入口与 FFprobe 9.1 实测）：

| 文件 | 字节 | 容器/扩展名 | 标签/封面 | SHA-256 |
|---|---:|---|---|---|
| `tag_vorbis_cover.oga` | 7807 | Ogg Vorbis 22050Hz mono 0.2s | 原有中文标签 + `METADATA_BLOCK_PICTURE` 32×32 PNG 封面 | `698b08bbd24d63f93611489ca0a59a9ea3f85cfd32cedebe928449df62198628` |
| `tag_opus_cover.ogg` | 6028 | Ogg Opus 48000Hz mono 0.2s（`.ogg` 扩展名） | 原有中文标签 + `METADATA_BLOCK_PICTURE` 32×32 PNG 封面 | `853efea7d14afa580e2aff15a116e7e1228c7d28a625ab037b5d1df5ba110cc8` |
| `tag_dsf_id3.dsf` | 11549 | DSF DSD64 2ch（1 block） | ID3v2 中文标题/歌手/专辑/专辑歌手/轨号 9 + APIC 32×32 PNG 封面 | `d0ef89e58eb0096d2bf761e899a1c01a0741774356ff67215ee9ad61542a8a2d` |
| `tag_dff_id3.dff` | 3904 | DSDIFF DSD64 2ch（每声道 256B） | ID3v2 中文标题/歌手/专辑/专辑歌手/轨号 10 + APIC 32×32 PNG 封面 | `5789138462a9527e5155b52b7c88e2381dd05f98641a5f68feb14c685b33f112` |

- 回归断言：`metadata::tests::base_format_embedded_cover_reads_vorbis_opus_dsf_dff`（四个夹具均断言标题/歌手/专辑/专辑歌手/轨号、时长 > 0、封面可解码为 32×32）。标准版与 Pro 共用同一元数据入口，双版全量测试均覆盖。
- 实测结果：Vorbis/Opus 沿用原 Ogg 文本标签并读出 32×32 PNG 封面；DSF/DFF 读出 ID3v2 文本标签与 APIC 封面。FFprobe 9.1 可显示 Vorbis/Opus/DSF 的 PNG 封面流；FFprobe 9.1 对 DFF 不显示标签/封面流，但 mutagen 1.48.1 与项目 lofty 入口均确认 ID3v2 与 APIC 存在。说明：本次仅验证元数据读取，不包含封面写回/修复功能（修复写回归 JfixMusic），也不覆盖 `COVERART` 旧字段。

## 20. 基础格式 P3 RF64 ID3 标签与封面回归夹具（2026-12-29）

- 用途：回归 RF64/BW64 WAV 在 data 之后携带 ID3 块（ID3v2）时，元数据入口能读取 ID3v2 文本标签与 APIC 封面，且标准版/Pro 解码仍与同源 RIFF WAV 逐样本一致。此前 inspect_rf64 在遇到 data 即停止扫描，且 extract_rf64 只读 LIST/INFO。
- 来源：由 tag_wav_id3.wav 转换（保留 fmt/LIST/data/id3 块与 PCM 数据）：文件头改为 RF64+ds64（28 字节：riffSize=11172、dataSize=8820、sampleCount=4410、tableLength=0），data 长度字段置 FFFFFFFF；ID3 块位于 data 之后，载荷 2238 字节，offset 8942。
- 夹具清单（FFprobe 9.1 实测 format duration=0.200000s，标签 title=测试标题 / artist=测试歌手 / album=测试专辑 / album_artist=测试专辑歌手 / track=7/12）：

| 文件 | 字节 | 属性 | SHA-256 |
|---|---:|---|---|
| tag_rf64_id3.wav | 11180 | RF64 PCM16 22050Hz mono 0.2s；ds64 + LIST/INFO + data + id3 （ID3v2.4 TIT2/TPE1/TALB/TPE2/TRCK 7/12 + 32×32 APIC） | 541722be3c13f48dc623f5b821e8df68aec4b9c4787e6f54344e8647110f101b |

- 边界：ID3 块上限 32 MiB（超过则忽略）；RF64 的 id3  与 LIST/INFO 同时存在时 ID3v2 优先、缺失字段由 INFO 补齐；解码打开路径只记录偏移不读取标签载荷。
- 回归断言：wav_rf64::tests::inspects_tagged_rf64_fixture（id3 块偏移/长度/读取）、metadata::tests::rf64_wav_metadata_reads_id3_tags_and_cover、dsd_decoder::tests::rf64_wav_with_id3_after_data_decodes_identically_to_riff。

## 21. Apple CoreAudio AAC gapless 样本（2026-12-29）

- 用途：回归 Apple `afconvert` 生成的 AAC M4A 不带 `edts/elst`、而以 `udta/meta/ilst` 的 `iTunSMPB` 标签（priming=2112、padding=192、原始长度=96000）声明 gapless 的情况；此前只解析 `elst`，导致时长 2.048s（98304 帧）且首包输出静音。
- 来源：macOS 上用 `/usr/bin/afconvert -f m4af -d aac -b 256000 src_24_96000.wav -o aac_apple_96000.m4a` 编码 2 秒 440Hz 合成正弦（24-bit/96kHz stereo WAV）；Apple CoreAudio 自动下采样为 48000Hz AAC-LC。`afinfo` 显示 2ch 48000Hz、estimated duration 2.000000s；FFprobe 9.1 显示 start_time=0.044s（2112/48000）、format duration=2.048000s。仅本夹具入库（20695B），24/192 ALAC 等大样本未入库。
- 夹具清单：

| 文件 | 字节 | 属性 | SHA-256 |
|---|---:|---|---|
| `aac_apple_gapless_48.m4a` | 20695 | Apple CoreAudio AAC-LC 2ch 48000Hz，`iTunSMPB` priming=2112 / padding=192 / length=96000，无 `edts/elst` | `04f96e83ae25c91f99461ae5c05eb30be3d9c8f1533cce9850c20ded1a15778e` |

- 回归断言：`mp4_edit::tests::parses_apple_itunes_gapless_aac_fixture`（media_start=2112、playable_duration=96000、media_duration=98304、timescale=48000）、`metadata::tests::m4a_metadata_uses_edit_list_playable_duration`（新增 Apple 样本 2.0s 断言）、`dsd_decoder::tests::apple_itunes_gapless_aac_trims_priming_and_tail_padding`（96000 帧、首包非静音、EOF 后为空）。
