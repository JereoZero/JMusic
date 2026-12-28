# 音频测试夹具清单（Pro 新格式支持 · 第 1 步 1D；含第 4 步 4A MKA 有损补充）

- 生成/校验时间：2026-12-28T13:44:56+08:00（UTC+8）；4A 补充：2026-12-28（见第 8 节）
- 环境：Windows / JERRYZERO-TS（PowerShell 7.6.4）；1D 原始记录仓库路径为 `E:\AI-dev-app\JLocal\jlocal-build\7-format-base`（`feat/format-base`，基于 `main@ea11e6b` / v1.13.2），现开发树为 `E:\AI-dev-app\JLocal\jlocal-build\7-format-mka`（基于 `main@8ed949e` / v1.14.0）。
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

### 4.5 截断负样本（4 个，非正常播放夹具）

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

