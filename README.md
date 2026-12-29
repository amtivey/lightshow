# Luma

> **Photosensitivity warning:** Luma shows flashing lights and patterns that may trigger seizures in people with photosensitive epilepsy. If you feel unwell, stop and seek medical advice.

Created by Mat Tivey. Select the LUMA logo or press **I** to open About. Each video credit shows its own dance loop on the shared music clock, even when the main dancer effect is off.

A real-time music visualizer for WebGPU and Windows. Sixteen scenes include fractals, plasma tunnels and spiral galaxies. Scenes, colours and mirrors shuffle on the beat. Big changes in the sound can trigger a faster switch.

Luma measures energy before automatic gain so quieter passages soften the glow and slow the motion. When the bass comes back much stronger than recent kicks, a ripple and radial burst sweep across the scene.

## Run in a browser

With Node.js installed, run `node web.mjs` and open [localhost](http://127.0.0.1:4620/). No packages are required. Try the demo and listen for the bass returning at eight seconds.

Choose **Connect audio** to open a local track or share playback. For shared audio, choose a tab or screen and enable audio in the browser prompt. Available sources depend on the browser and operating system. The app stops the video track and analyses the sound locally. A Canvas 2D renderer handles browsers without WebGPU.

Both versions default to **Follow music**. They estimate mood from sustained energy, bass balance, treble and beat activity. Quiet passages settle into Midnight, bright passages turn icy blue and bass drops bring in Ember. Open the colour menu to pin a palette or shuffle colours with scene changes.

Press **S** for settings, **F** for fullscreen and **A** to toggle automatic scene changes. Run `node web.mjs --pack` to generate a standalone `Luma.html`.

In the web app, press **T** or choose **Adjustments → Shuffle and Auto picks** to switch off scenes, dance modes and mirrors that you don’t want Luma to pick by itself. Everything is on at first, and you can still choose anything by hand. What is on screen stays until the next change.

- **One on:** Luma goes to that scene or mirror and stays there. Dancers appear only in that mode.
- **None on:** the current scene stays, and Auto shows no dancers or no mirrors.

The web app remembers your adjustments, scene, palette, shuffle choices and these switches in this browser. **Adjustments → Reset** clears them and restores the defaults. Sound sources and playback are never saved. If the browser blocks storage, the app starts with the defaults every time.

About shows the version and build of the web app, or **Development build** for an unstamped copy. When another build is published, an open page offers a refresh. It checks at the start, when you return to the tab and every 15 minutes, and never reloads by itself. **Later** hides the offer for that build until you close the tab. About keeps it.

Luma starts in **Auto** with **Dancers** at 50%. Press **V** or use **Adjustments → Dance mode** to cycle through Solo (bright wash and echo), Mirrors, Pop (palette tiles), Trio (backlight), Haze (fog), Off and Auto. Clicking the mode name turns the dancers off.

Solo, Trio and Haze fade between colours in the active palette on audible beats. Solo’s echo follows the wash. In silence the fade finishes and the colour holds.

**Dancers** controls screen time during rhythmic sections. At 0% you see patterns only. The default 50% gives roughly eight beats of dancers and eight of patterns. At 100% the dancers stay on while the beat holds. Moving the slider to a positive value from Off enables Auto. Bass drops can start a fresh phrase.

Auto and hand-picked modes both wait for eight clearly audible hits on a steady 84–159 BPM beat. Fast hits can count at half speed (174 BPM becomes 87), but slow beats aren’t doubled. If the music stays quiet for 0.8 seconds, goes 2½ beats without a hit or loses its rhythm, the dancers fade back to patterns over 0.6 seconds. Switching audio sources also starts a fade. Your mode stays selected, ready for eight fresh hits. The About portraits hold their poses during these breaks.

Solo, Haze and Pop shuffle through all three dancers on entry and morph between outlines every 16 detected beats. In Trio, the first big bass drop and every other one after it start an eight-beat group part. Rings contract while each dancer keeps her own moves in her own lane. On the eighth beat, the rings burst outward in a flare, and all three switch to new lanes in one step, without crossing. These changes also apply in Auto.

Pop alternates mixed and single-dancer grids. Each phrase shuffles between four diagonal sweeps, rings radiating from the centre and rings contracting inward. A 2×2 grid uses a diagonal until it subdivides because all four tiles are equally far from the centre. A big bass drop snaps every tile onto the same beat for two beats, then restores the ripple over one beat. Each tile keeps its own dancer and her moves. Auto keeps an active Pop grid on screen for the handoff.

Once every three 16-beat Pop phrases, the grid doubles on beats three, four and five, then steps back down. A 2×2 grid reaches 16×16 and a 3×2 grid reaches 24×16. Auto carries the pattern across separate Pop appearances.

Psychedelia scales dancer blur, trails and the contraction pulse. Set it to zero to disable those effects, stutters, reversals and solo morphs. Trio still changes lanes at the end of its group part. Glow controls trail and echo brightness. Sensitivity scales the response to sound. Motion changes playback speed. The duration of the group formation follows the song tempo.

Bass drops repeat a quarter-beat slice. Strong beats can briefly reverse playback or repeat the slice, with a cooldown between edits. The dancers resume together on the next beat. Kicks leave fading trails, and treble and bass bursts soften the edges.

## Dance footage

Trio runs three different performances on the same 16-beat clock. The left dancer comes from [RDNE Stock project’s window performance](https://www.pexels.com/video/silhouette-of-a-woman-dancing-8111663/). The centre dancer uses [Andres Daza’s red studio performance](https://www.pexels.com/video/a-woman-in-red-standing-in-front-of-a-red-light-19192489/). The right dancer and Mirrors use [Katrin Bolovtsova’s pink studio performance](https://www.pexels.com/video/a-woman-dancing-in-pink-background-7669041/). All three clips are from [Pexels](https://www.pexels.com/license/). The app includes vector contours and movement offsets. MediaPipe tracks joints offline. Luma varies the weight shift, shoulder rotation and elbow flexion with the beat and intensity. When a wrist is hidden or tracking confidence falls, the arm follows the recorded contour more closely.

To regenerate the contours, install Python with `mediapipe opencv-contrib-python` and `numpy`, then run `python tools/trace.py build/7669041.mp4 build/19192489.mp4 build/pose.task` using the portrait clips at 30 and 23.98 fps respectively. Run `python tools/window_dance.py build/8111663.mp4 build/pose.task` for the 30 fps window clip. Save the [MediaPipe Pose Landmarker Full model](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task) as `build/pose.task` first. The tracer uses optical flow for intermediate poses and loop transitions. It extends cropped wrists in the pink clip along the direction of the forearm.

## Run on Windows

Install Visual Studio with the Desktop development with C++ workload and Windows SDK. Run `build.cmd`, then launch `Luma.exe`. The native version uses Direct3D 11 and WASAPI loopback to follow playback on the selected output devices.

Press **T** or choose **Adjustments → Shuffle and Auto picks** to switch off scenes, dance modes and mirrors that you don’t want Luma to pick by itself. Everything is on at first, and you can still choose anything by hand. With one scene or mirror on, Luma goes to it and stays there. With one dance mode on, dancers appear only in that mode. With none on, the current scene stays, and Auto shows no dancers or no mirrors. Luma saves these switches for your Windows account and restores them on the next start. **Adjustments → Reset** switches everything on again.

## Publishing

Send all work PRs to `dev`, the default branch, for human testing. `main` is live at [virtualarenas.com/lightshow](https://virtualarenas.com/lightshow/). Only Mat decides on a release: `node scripts/release.mjs` raises the version, adds the changes to [`CHANGELOG.md`](CHANGELOG.md), merges `dev` into `main` with a merge commit and publishes a GitHub release. He runs it himself, or Hermes runs it after he asks for that release in a chat and agrees to the plan. Kanban workers and scheduled jobs never release. See [release](docs/hosting.md#release), and [hosting](docs/hosting.md) for setup and rollback.

`node web.mjs --pack` writes the two files to publish: `Luma.html`, as the site’s `index.html`, and then `version.json` next to it. Always publish both from the same build.

- **Version:** the release script raises it, in `app-version` in `web/index.html`, in `src/luma.rc` and in `CHANGELOG.md`.
- **Build:** `--pack` puts the short commit in both files. It is `dev` with uncommitted changes in `web/` or `web.mjs`, in a copy without Git, and on the local server (`node web.mjs`).
- **Cache headers:** the web server should send `Cache-Control: no-cache` with the page and `no-store` with `version.json`, as the local server does. Scripts and styles are inside the page, so they can’t be out of date by themselves. See [the nginx rules](docs/hosting.md#cache-headers).

## Check a change

- `node --test tests/sequence.test.mjs` checks the web timing, dynamics, shuffle logic, saved settings and the refresh offer.
- `node --test tests/version.test.mjs` checks the version and build in the page and `version.json`.
- `node --test tests/release.test.mjs` checks the release script with local Git repos and a stand-in for `gh`.
- `bash tests/dev-page.sh` checks the job that puts `dev` online for testing. See [hosting](docs/hosting.md).
- `build.cmd test` checks native audio analysis and sequencing.
- `build.cmd render` renders test frames offscreen.
- `build.cmd preview` uses FFmpeg to generate a 16-second video in `build/Preview.mp4` and checks the response to the synthesized score.

## Licence

Luma is released under the [MIT License](LICENSE), © 2026 Mat Tivey. This includes the demo track, `web/demo.mp3`, which is the score synthesized by `tests/preview.cpp`.

The MIT licence does **not** cover the dancer outlines and movement data traced from the three Pexels clips credited under [Dance footage](#dance-footage). They stay under the [Pexels licence](https://www.pexels.com/license/). These are the files:

- `web/pose.js`
- `web/window.js`

`Luma.html` and `Luma.exe` contain copies of this data, which stay under the Pexels licence too.
