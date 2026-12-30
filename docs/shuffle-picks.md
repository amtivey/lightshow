# Shuffle and Auto picks

The spec for the panel in [issue 10](https://github.com/amtivey/lightshow/issues/10). It lets the viewer choose which scenes, dance modes and mirrors Luma may pick by itself. Everything here applies to the web and Windows versions unless it names one.

## What gets a switch

There are 28 switches, the same in both versions. The name is both the label and the saved ID. If a label changes later, its ID stays as it is here.

| Group | Names, in panel order |
| --- | --- |
| Scenes (16) | `Silk`, `Halo`, `Rush`, `Terrain`, `Julia`, `Plasma`, `Galaxy`, `Crystal`, `Aurora`, `Orbit`, `Hive`, `Ripple`, `Nebula`, `Laser`, `Coral`, `Torus` |
| Dance (5) | `Solo`, `Mirrors`, `Pop`, `Trio`, `Haze` |
| Mirrors (7) | `Left / right`, `Four-way`, `Triad`, `Lotus`, `Sixfold`, `Octagon`, `Tiles` |

**Off** and **Auto** get no switch, because Auto never picks them today. Colours aren't part of this panel.

Build the lists from the existing ones, so that a new item gets a switch by itself: `scenes`, `danceNames` and `Mirrors.names` in the web app, `scenes` and `mirrors` in `src/show.h`. The Windows dance names are now inside `Controls::settings`. Move them to `src/show.h`.

## The panel

```
Shuffle and Auto picks

Scenes · 15 of 16                     All on   All off
Silk        (on)   Halo        (on)   Rush        (on)
Terrain     (on)   Julia      (off)   Plasma      (on)
…
Dance · Only Pop                      All on   All off
Solo       (off)   Mirrors    (off)   Pop         (on)
Trio       (off)   Haze       (off)
Mirrors · No mirrors                  All on   All off
Left / right (off) Four-way   (off)   Triad      (off)
…
```

- **Look:** the same surface, colours and switch as **Shuffle scenes** in Adjustments. The whole cell is the switch, not only the knob.
- **Effect:** each change applies and is saved without a confirm button. The panel stays open.
- **All on, All off:** these change their own group only. Both always stay clickable.
- **Group heading:** shows how many are on, except in these cases:

| Group | One on | None on |
| --- | --- | --- |
| Scenes | Stays on *name* | Keeps the current scene |
| Dance | Only *name* | No dancers |
| Mirrors | Stays on *name* | No mirrors |

### Open and close

- **Open:** press **T**, or use the new last row in Adjustments, below the beats buttons. The row says **Shuffle and Auto picks**, with a › at the end. The panel replaces Adjustments.
- **Close:** press **T** or **Escape**, click or tap outside, or open another panel. Escape closes it completely and doesn't go back to Adjustments.
- While it is open, the controls stay visible, as with every other panel. Sound and visuals keep running.

### Keyboard

- When the panel opens, nothing in it is highlighted. The first **Tab** goes to the first control.
- **Tab** and **Shift+Tab** move row by row: a group's All on, All off, then its switches.
- **Space** flips the highlighted switch or presses the highlighted button. **Enter** presses buttons only. With nothing highlighted, Space pauses as usual.
- The arrow keys never change the scene while this panel is open. All other shortcuts work as before.

### Web

- `#picks` is a `.panel` in the dock, centred like `#scenes`, `min(466px,94vw)` wide. It opens through `openMenu('picks')`.
- Three columns, or two at 570 px and narrower. If it is too tall, it scrolls inside, as other panels do.
- Cells are 34 px high, and 44 px with `@media(pointer:coarse)`. A tap flips a switch, and a drag scrolls without flipping.
- Each switch is a `<label>` with `<input type="checkbox" role="switch">`. Each group has `role="group"` and its name. The buttons have names such as "All scenes on".
- On opening, move focus to the panel itself (`tabindex="-1"`, no outline).
- The panel is the same with WebGPU and Canvas.

### Windows

- Draw it in `Controls`, 466 wide and 486 high, straight above the toolbar and aligned with it. Three columns, always. Cells are 30 high. Heights: title 42, three headings of 34, eleven rows of 30, 12 at the bottom.
- The extra row makes Adjustments 490 high. In `App::frame`, change `r.bottom/574.f` to `r.bottom/616.f` so that both panels fit in the smallest window. Below 616 the controls get up to 7% smaller.
- The app has no keyboard focus yet. Add a highlight for this panel only: a 2 px outline in `0xbdaafa`. A mouse click or closing the panel clears it. Holding Tab repeats, so let repeated `WM_KEYDOWN` through for Tab.
- `activate` closes the menu by default. The switches and group buttons must keep it open, as `dancers` and `mirror` do.

## What the switches do

**By hand, everything still works.** The Scene panel, the arrow keys, **1** to **4**, **V** and the mirror and dance buttons still reach every item, and look the same as now. **M** and choosing Auto are automatic picks, so they follow the switches.

**Switching something off never cuts it off.** It stays until Luma would have changed it anyway, and isn't picked again. Switching something on doesn't jump to it. Neither changes a running fade, the beat count or a timer.

**When it matters:** the scene switches count while **Shuffle scenes** is on, the others while Dance mode or Mirrors is on Auto. They can be changed at any time.

### Scenes

These cover both the 8, 16 or 32 beat change and the faster change at a new section.

1. Pick only from scenes that are on. Any change to the scene switches starts a new shuffle round, as choosing a scene by hand does.
2. A section change prefers another family. If no scene that is on has one, take any other scene that is on.
3. **One on:** go to it at the next change, then stay.
4. **None on:** keep the current scene, also one chosen by hand.
5. When the scene stays, start no scene fade. Shuffled colours and the mirror change at a section still happen at the same moments.
6. **At the start:** if Shuffle is on and the first scene is off, start on a random scene that is on, without a fade. Don't save that scene as the viewer's choice. If none are on or Shuffle is off, keep the first scene.

### Dance

Auto keeps its three lists for drops, calm and lively music, and its timing.

1. Take the next mode in the list that is on and isn't the last one picked.
2. If the list has none, take the next mode that is on after the last one picked, in panel order, and start again from Solo at the end. With no last pick, start at Solo.
3. **One on:** that mode comes back every time. This is the only case where a mode repeats.
4. **None on:** the current dancers finish their appearance. When the next pick is due, they fade out as they do at the end of an appearance. After that Auto shows patterns only, also on a bass drop. If a mode is switched on, Auto can use it right away.
5. A bass drop keeps Pop on screen only while Pop is on. If it was just switched off, the drop picks another mode.

At 100% **Dancers**, an appearance never ends by itself, so the change comes with the next pick, at most 16 beats later.

### Mirrors

1. Pick at random from mirrors that are on, but not the current one.
2. At a section change, first try the ones Luma picks from now: Left / right or Four-way after Triad, Lotus, Sixfold or Octagon, and one of those four after anything else. If none of them are on, use rule 1.
3. **One on:** go to it at the next change, then stay, without a new fade.
4. **None on:** fade to no mirror (ID 9) at the next change, and stay there. The setting still says Auto.
5. **At the start:** Auto starts on Sixfold. If that is off, start on a random mirror that is on, or on no mirror if none are, without a fade.

## Saving

Save what is **off**, by ID, one list per group. That way anything new is on.

| | Web | Windows |
| --- | --- | --- |
| Where | `luma.settings`, through `Settings` | `HKCU\Software\Luma`, next to `WarningAccepted` |
| Names | `scenesOff`, `danceOff`, `mirrorsOff` | `ScenesOff`, `DanceOff`, `MirrorsOff` |
| Type | Array of strings, `[]` by default | `REG_MULTI_SZ`, no value when all are on |
| When | With the other settings, after 300 ms or when the page is hidden | At each change |

- **First start:** everything is on.
- **Unknown IDs,** such as `Stage`, are ignored and left out of the next save.
- **Damaged data:** a list that is missing or has the wrong type means that everything in that group is on. The other groups and settings still load. In a web list, skip entries that aren't known strings.
- **No storage:** the switches work until the app closes.
- **Reset** in Adjustments switches everything on, in all three groups, and clears the saved lists. On Windows, keep `WarningAccepted`.
- The web settings stay at version 1, so that viewers keep what they saved before.

## Differences between the versions

| | Web | Windows |
| --- | --- | --- |
| First scene | The saved one | Always Silk |
| Other settings after a restart | Saved | Not saved, as now. Only the switches are |
| Touch | Two columns and larger cells on small screens | As a mouse click |
| Tab after the last control | Leaves the panel | Goes back to the first |
| Space after a mouse click on a switch, **All on** or **All off** | Flips or presses it again, as **Shuffle scenes** does | Pauses and closes the panel |
| Space with nothing highlighted, **F** or **A** | The panel stays open | Closes the panel, as with every other Windows panel |
| The window loses focus | The panel stays open | Closes the panel, as with every other Windows panel |
| Reset | Closes Adjustments, as now | Keeps it open, as now |

## Where the code can go wrong

- **Endless loops:** the `do … while` in `Mirrors.select` and in the dance pick never ends with one item on.
- **Empty bag:** `Shuffle.pick` leaves out the current scene in its first round. With only that scene on, the web version returns `undefined` and the C++ version reads an empty vector. With no other family on, C++ also uses `rend()`.
- **Lost switches:** `DanceDirector` and `Mirrors` are made anew on Reset, on a new sound source and on choosing Auto. Keep the switches in `Sequence` and `Show`, and pass them in.
- **Linking:** the Windows tests don't link `advapi32.lib` or `main.cpp`. Keep the registry code in `main.cpp`, next to the warning, and the picking in `show.h`.

## Tests

Both versions, in `tests/sequence.test.mjs` and `tests/audio_tests.cpp`:

- With some items off, long runs never pick them: scenes on the beat count and at sections, dance in calm, lively and drop-heavy music, mirrors on the timer and at sections.
- One on and none on, in each group, as above. Include Pop switched off just before a drop.
- An item switched off while playing stays until the next pick. Everything can still be chosen by hand.
- With everything on, picks follow the same rules as before. The existing tests pass unchanged, except the web test that lists every saved setting.
- At the start, a first scene or Sixfold that is off is replaced.

Web only: the switches survive a reload and `visibilitychange`, damaged and unknown data are handled as above, and Reset switches everything on. On Windows, check a restart by hand, and the panel in a 510×400 window and in full screen.

`README.md` should name the panel, the **T** key, what one or none on does, and that the choices are saved.
