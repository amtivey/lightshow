# Luma

A real-time music visualizer for WebGPU and Windows. Sixteen scenes include fractals, plasma tunnels and spiral galaxies. Scenes, colours and mirrors shuffle on the beat. Big changes in the sound can trigger a faster switch.

Luma measures energy before automatic gain so quieter passages soften the glow and slow the motion. When the bass comes back much stronger than recent kicks, a ripple and radial burst sweep across the scene.

## Run in a browser

With Node.js installed, run `node web.mjs` and open [localhost](http://127.0.0.1:4620/). No packages are required. Try the demo and listen for the bass returning at eight seconds.

Choose **Connect audio** to open a local track or share playback. For shared audio, choose a tab or screen and enable audio in the browser prompt. Available sources depend on the browser and operating system. The app stops the video track and analyses the sound locally. A Canvas 2D renderer handles browsers without WebGPU.

The web version defaults to **Follow music**. It estimates mood from sustained energy, bass balance, treble and beat activity. Quiet passages settle into Midnight, bright passages turn icy blue and bass drops bring in Ember. Open the colour menu to pin a palette or shuffle colours with scene changes.

Press **S** for settings, **F** for fullscreen and **A** to toggle automatic scene changes. Run `node web.mjs --pack` to generate a standalone `Luma.html`.

## Run on Windows

Install Visual Studio with the Desktop development with C++ workload and Windows SDK. Run `build.cmd`, then launch `Luma.exe`. The native version uses Direct3D 11 and WASAPI loopback to follow playback on the selected output devices.

## Check a change

- `node --test tests/sequence.test.mjs` checks the web timing, dynamics and shuffle logic.
- `build.cmd test` checks native audio analysis and sequencing.
- `build.cmd render` renders test frames offscreen.
- `build.cmd preview` uses FFmpeg to generate a 16-second video in `build/Preview.mp4` and checks the response to the synthesized score.
