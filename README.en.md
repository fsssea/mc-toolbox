> **语言 / Languages** — this document is also available in [简体中文](README.md). The app and the official site ship **33 locales**; see [LANGUAGES.md](LANGUAGES.md) for every dictionary file, key count and RTL flag.
>
> [简体中文](https://mctoolbox.pages.dev/?lang=zh_CN) · [繁體中文](https://mctoolbox.pages.dev/?lang=zh_TW) · [English](https://mctoolbox.pages.dev/?lang=en_US) · [English (UK)](https://mctoolbox.pages.dev/?lang=en_GB) · [日本語](https://mctoolbox.pages.dev/?lang=ja_JP) · [한국어](https://mctoolbox.pages.dev/?lang=ko_KR) · [Français](https://mctoolbox.pages.dev/?lang=fr_FR) · [Deutsch](https://mctoolbox.pages.dev/?lang=de_DE) · [Español](https://mctoolbox.pages.dev/?lang=es_ES) · [Español (Latinoamérica)](https://mctoolbox.pages.dev/?lang=es_MX) · [Português (Brasil)](https://mctoolbox.pages.dev/?lang=pt_BR) · [Português (Portugal)](https://mctoolbox.pages.dev/?lang=pt_PT) · [Русский](https://mctoolbox.pages.dev/?lang=ru_RU) · [Italiano](https://mctoolbox.pages.dev/?lang=it_IT) · [Polski](https://mctoolbox.pages.dev/?lang=pl_PL) · [Türkçe](https://mctoolbox.pages.dev/?lang=tr_TR) · [Nederlands](https://mctoolbox.pages.dev/?lang=nl_NL) · [Svenska](https://mctoolbox.pages.dev/?lang=sv_SE) · [Dansk](https://mctoolbox.pages.dev/?lang=da_DK) · [Norsk bokmål](https://mctoolbox.pages.dev/?lang=nb_NO) · [Suomi](https://mctoolbox.pages.dev/?lang=fi_FI) · [Čeština](https://mctoolbox.pages.dev/?lang=cs_CZ) · [Magyar](https://mctoolbox.pages.dev/?lang=hu_HU) · [Română](https://mctoolbox.pages.dev/?lang=ro_RO) · [Български](https://mctoolbox.pages.dev/?lang=bg_BG) · [Ελληνικά](https://mctoolbox.pages.dev/?lang=el_GR) · [Українська](https://mctoolbox.pages.dev/?lang=uk_UA) · [Bahasa Indonesia](https://mctoolbox.pages.dev/?lang=id_ID) · [Tiếng Việt](https://mctoolbox.pages.dev/?lang=vi_VN) · [ไทย](https://mctoolbox.pages.dev/?lang=th_TH) · [العربية](https://mctoolbox.pages.dev/?lang=ar_SA) · [עברית](https://mctoolbox.pages.dev/?lang=he_IL) · [हिन्दी](https://mctoolbox.pages.dev/?lang=hi_IN)
>
> Full list: [LANGUAGES.md](LANGUAGES.md)

![Verify](https://github.com/fsssea/mc-toolbox/actions/workflows/verify.yml/badge.svg)

# MC Toolbox 1.2.9.7 (stable · BUILD 158)

## Classic edition × five targets (1.2.9.7 / BUILD 158 / Android versionCode 159)

| Edition | Android | Windows | Linux | Web |
| --- | --- | --- | --- | --- |
| Classic · `com.doubao.mctoolbox` | [APK](https://mctoolbox.pages.dev/dl/#android) | [ZIP](https://mctoolbox.pages.dev/dl/#windows) | [TAR.GZ](https://mctoolbox.pages.dev/dl/#linux) · [DEB](https://mctoolbox.pages.dev/dl/#deb) | [PWA](https://mctoolbox.pages.dev/app/) |

1.2.9.7 is the **stable** release: the work of 45 beta builds (beta3 … beta47) is merged into one version and the `-beta` suffix is gone. Packages are rebuilt on every run, so always check the checksums on the download page.
The single APK is 99.2 MB, above the GitHub 100 MiB limit; the repository and the mirror therefore ship split volumes, and the Windows ZIP and TAR.GZ are split the same way.

The JAVA rewrite (`com.mctoolbox.java`) and the C++ rewrite (`com.mctoolbox.cpp`) are still internal and
**not published yet**, so they are absent from the download table. The three `applicationId`s differ, so all of them can coexist on one device later.

A fully offline Minecraft toolbox: Android APK (WebView + Java bridge), Windows / Linux Electron desktop builds and a web PWA, all sharing one front end.

## Features

- Browse and edit add-ons, worlds, skins, capes, structures and saves
- Bedrock save conversion, Java NBT / region read-write, add-on ⇄ mod conversion
- Add-on localisation (bundled `tianji-turn-addon`: `.lang`, JSON UI, script strings, runtime translation and world saves, fully offline)
- `@minecraft/server` and `@minecraft/server-ui` script simulator
- Offline Script API docs and a script linter
- English code view: `level.dat` NBT flattened to `type path = value` text, encoded back to binary on save
- `.mcstructure` four views: slice visualisation, raw binary bits, decimal bytes, hex bytes and plain-English code; byte views paginate at 4 KB, writes touch only the current page, and you can save back into the package or export
- Long-field wrapping: very long world names and byte arrays wrap to the window width, so no horizontal dragging on phones
- File-level db editing: non-NBT files listed as English strings at 0x offsets, decimal byte editing in place, 4 KB paging
- Code editor: line numbers, current line, cursor position, syntax highlight, wrap toggle (display only)
- 33 UI languages; extensions can ship their own language packs, and names / descriptions / tool titles follow the system language
- **Changelog narration**: speech is synthesised on the device (glottal pulse source plus a four-stage formant cascade); all 33 languages can be read, with no network, no system TTS and no uploaded text
- **Dialect narration**: Cantonese, Sichuanese, Henanese, Northeastern and Shaanxi, off by default, selectable only in the Chinese UI
- Official translations of 1907 vanilla item / block / entity IDs across 33 languages; block names are shown right inside the save view
- Chunk view: top-down surface, per-Y slicing, per-cell block replacement, saving always writes a new file
- Theme and language follow the system; full-screen casting; keyboard and mouse shortcuts; button sounds
- Android app directory `/storage/emulated/0/Android/data/com.doubao.mctoolbox/`
- The web build installs to the desktop and caches offline (HTTPS or localhost)

## Changelog

See [CHANGELOG.md](CHANGELOG.md). The latest entry is 1.2.9.7: a new vanilla knowledge area (commands, 44 foods, 49 weapons and armour pieces, icons pulled at runtime from the official open-source texture repo), a chunk editor that really writes saves (Bedrock LevelDB and Java region), 3D seed lookup with inside / outside structure views, and 45 changelog entries × 33 languages.
Before that: 1.2.9.3.3 dropped the splash animation and shows the current log directly; 1.2.9.3 merged the chunk view into the text index; 1.2.9.2 was withdrawn over package problems; 1.2.9 added the text index; 1.2.5 replaced the splash animation with an mp4.

## Layout

```
index.html / style.css / assets_app.js   main UI (packed into assets/ when built)
assets/                                  web front end, offline deps, language packs and changelog
assets/js/tts/                           speech engine: formant synthesis, 33-language phoneme tables, Cantonese and Mandarin rules
assets/lang/                             33 UI language packs + vanilla/ official names
assets/update_log/                       changelog text per build (33 languages)
assets/tools/                            text index / chunk editor sub-apps
src/                                     front-end module sources for 1.2.4 and older (after that, assets/ is authoritative, see src/README.md)
android/                                 manifest, Java bridge, resources (classic edition)
kernel/cpp/                              C++ kernel (own inflate/deflate, zip, brarchive, converter, CLI, GTK UI)
kernel/java/mct/                         Java kernel (Brarchive / Converter / Tool / Gui)
kernel/android/                          JAVA and C++ Android projects + build-android.sh
build.sh                                 Android build
windows/                                 Electron main process and packaging scripts
linux/                                   Linux Electron packaging scripts
```

## Building Android

```bash
export JAVA_HOME=/path/to/jdk-17
export ANDROID_SDK=/path/to/android-sdk
export MCBE_KEYSTORE=/path/to/your.keystore   # optional; a temporary debug key is generated otherwise
bash build.sh
```

Requires build-tools 34.0.0 and platforms/android-35. The output is `MCBE工具箱.apk`.

## Building Linux

```bash
cd linux
npm install
npm start     # dev run
npm run dist  # writes the Linux packages into dist/
```

## Building Windows

```bash
cd windows
npm install
npm start     # dev run
npm run dist  # writes the Windows packages into dist/
```

`npm run sync` copies the root `assets/` into `windows/assets/` or `linux/assets/`.

## Web / PWA

Deploy `assets/` as a static site root; `assets/sw.js` is the generated offline cache manifest. PWA install and service workers need HTTPS or localhost.

## How add-on localisation works

Add-on localisation comes from the upstream project **tianji-turn-addon**. This repository only embeds it and adapts it for offline use, and does not claim it as its own work:

- Upstream: https://github.com/zanesu154-rgb/tianji-turn-addon
- Author: 天际译栈_栈主 on Bilibili (GitHub `zanesu154-rgb`)
- Pinned version: `f2c3165` (2026-11-21, page version `v2026.11.21-90`)
- Licence: MIT, full text in `assets/i18n/LICENSE`

Where the code lives:

1. `assets/i18n/` is a complete copy of the upstream project, keeping its `README.md`, `CHANGELOG.md`, `LICENSE` and source layout.
2. The "add-on localisation" button is handled by `assets/js/addon-i18n.js`, which opens `assets/i18n/index.html` in a full-screen iframe.
3. Upstream capabilities are kept as-is: `.lang` extraction and completion, JSON UI, script strings, runtime translation, world saves via NBT / LevelDB, the manual translation editor and more.

Adaptations made here (none of them change the localisation logic):

- JSON5 moved from a CDN to the local `vendor/json5.min.js`; visit counters and sponsor images that hit the network were removed so it works offline;
- added `loader.js`: fetches the upstream scripts concurrently in order with retries (to survive GitHub Pages 503s), plus Android `AndroidBridge.saveBinary`, iframe parent forwarding and browser `<a download>` fallbacks;
- added `override.css`: hides promo and counter elements and fits both the iframe and narrow phone screens;
- `app.js`'s `downloadBlob` gained a `window.__mctSave` branch wired to the download adapters above.

When upstream updates, overwrite `assets/i18n/` with it and re-apply these four adaptations. Never present upstream code as this project's own.

## Regression tests

```bash
cd tests
npm install
npx playwright install chromium
npm test
```

Covers 12 viewports, repeated opening and rotation, dialog bounds and the static viewport / WebView rules. Every layout bug that gets fixed should gain a case; see `tests/README.md`.

## Licence

MIT, see `LICENSE`. Third-party components and attribution are listed in `THIRD_PARTY_NOTICES.md`.

Note: the repository does not contain release signing keys. Sign your builds with your own keystore and keep it safe.
