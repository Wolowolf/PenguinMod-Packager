PenguinMod Desktop (section 355): tools for "Compress large images for the graphics card".
Only the packager window loads these; only basis_transcoder.* goes into games that use the option.

basis_encoder.js/.wasm, basis_encoder_threads.js/.wasm (section 358: used when the page is cross-origin isolated), basis_transcoder.js/.wasm
  Basis Universal v2.50 (tag v2_50), webgl/encoder/build and webgl/transcoder/build, unchanged.
  https://github.com/BinomialLLC/basis_universal - Apache License 2.0, Copyright Binomial LLC.
visdif.js/.wasm
  Butteraugli from libjxl as built by Squoosh (npm @squoosh-kit/visdif 0.2.10, dist/wasm/visdif).
  Apache License 2.0 (libjxl, Squoosh). visdif.js changed to run as a plain script in a page:
  ENVIRONMENT_IS_NODE=false, ENVIRONMENT_IS_WEB=true, import.meta.url -> "" (and new URL(..., location.href)), no "export default".
ssimulacra2.wasm
  SSIMULACRA 2 (Rust crate ssimulacra2 0.5.1, rust-av) from npm bytecut-ssimulacra2 0.1.0, unchanged.
  BSD-2-Clause, Copyright (c) 2022 the rav1e contributors; metric by Jon Sneyers / Cloudinary.
