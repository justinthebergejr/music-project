# Third-party notices

## ytmapi-rs

The Music browse adapter uses `ytmapi-rs` version 0.3.4 (MIT), by nick42d.
Source: <https://github.com/nick42d/youtui>

The exact dependency graph is recorded in `src-tauri/Cargo.lock`. This notice covers
the newly selected Music library; it is not a complete license inventory for the app.

From the upstream license:

MIT License

Copyright (c) 2020 sigma67
Copyright (c) 2023 nick42d

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Fast stream resolver: youtubei.js and bgutils-js

The isolated fast-path resolver (`src/resolver/resolver.ts`, embedded in the app as
`dist-resolver/resolver.js`) bundles these MIT-licensed libraries:

- `youtubei.js` 18.3.0, Copyright (c) 2021 LuanRT. <https://github.com/LuanRT/YouTube.js>
- `bgutils-js` 4.0.3, Copyright (c) 2024 LuanRT. <https://github.com/LuanRT/BgUtils>

Both are used under the MIT license text reproduced above for ytmapi-rs (with their own
copyright lines). Their transitive dependencies are recorded in `package-lock.json`.

## Session storage and request signing (Rust)

- `keyring` 3.6.3 (MIT OR Apache-2.0), Copyright (c) 2016 keyring Developers.
- `aes-gcm` 0.10.3 (Apache-2.0 OR MIT), Copyright (c) 2019 The RustCrypto Project Developers.
- `sha1_smol` 1.0.1 (BSD-3-Clause), Copyright (c) 2018, the respective contributors.

The full dependency graph is in `src-tauri/Cargo.lock`.

## App mark: Space Grotesk

The lowercase "m" in the app icon (`src-tauri/icons`) and the sidebar "malice"
wordmark (`LogoWordmark` in `src/views/Icon.tsx`) are Bold glyph outlines from Space Grotesk,
Copyright 2020 The Space Grotesk Project Authors, licensed under the SIL Open Font
License 1.1. <https://github.com/floriankarsten/space-grotesk>
