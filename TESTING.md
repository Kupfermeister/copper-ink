# Manual test checklist

Run on iPad (Obsidian, Apple Pencil) with Copper Ink and Pencil Notes v0.6.0 side by side, using copies of the same vault.
Every check must match the original exactly: same look, same timing, same messages, same file bytes after save.
Use the debug panel's Self-test first: every line should read "SELF-TEST PASS".

Build under test: TealMango20 (0.6.0)

## Modes
- [ ] Open a note and zoom out below about 35% of fit width -> page mode starts, with the hint "Tap a page to select it, double tap to open it..."
- [ ] Pinch back in past the threshold (x1.12) -> writing mode comes back, and the toolbar pill morphs back
- [ ] In page mode, tap a page -> "Page N selected. Drag it to move it."; tap a second page -> "N pages selected"
- [ ] Double tap a page -> animated zoom to fit width, with the page top 72 px below the top
- [ ] Tap "+" below a page, then tap it again -> "New page" sheet with Blank/Lined/Grid/Dots and Images/PDFs, Camera, Clipboard
- [ ] Tap the gap between two pages -> "+" marker and an "Add a page here" sheet
- [ ] Drag a page more than 6 px -> thumbnail and drop target appear; drop -> one undo step "Move page"
- [ ] Copy then Paste -> toast "Page copied"; pasted page lands in the last selected column
- [ ] Delete -> button reads "Tap again"; resets after 3 s; disabled when nothing or every page is selected
- [ ] Paper button -> Dark mode toggle and More panel (page color, lines/dots, default ink, overlay type); applies as one undo step "Paper"
- [ ] Canvas note -> one endless page, no page mode
- [ ] Options > Pages: Wide -> view turns 90 degrees left, the selection clears, and the view fits width

## Tools
- [ ] Ballpoint: draws #111111 size 2 round; line glides into the stored curve over about 200 ms at pen-up
- [ ] Feather: chisel nib 145 degrees; the stroke is thin/thick by direction
- [ ] Highlighter: yellow overlay at size 18; crossing strokes darken, not cover; on a dark page it lightens
- [ ] Fill pen: shows an outline while drawing; fill fades in at pen-up
- [ ] Eraser (Whole strokes): touching a stroke removes the whole stroke; a grey circle cursor shows the size
- [ ] Eraser (Precisely): cuts strokes at the eraser edge; the pieces stay as separate strokes
- [ ] Lasso: loop around strokes -> halo, dashed bounds, and a Delete bar above the selection; drag inside moves them
- [ ] Lasso modes Touching / Partly / Inside; tap active Partly -> slider 5-95%, default 50%
- [ ] Lasso selection + tap a color -> the selection is recolored ("Recolor")
- [ ] Text: tap the page -> text box; Enter = new line; tap outside commits; leaving the box empty removes it
- [ ] Text options: Font cycles Helvetica/Times/Courier, size -/+ (min 6), B/I/U, Snap to lines, Delete
- [ ] Text "[[Note|alias]]" shows blue and underlined; tapping it opens the note
- [ ] Image: Add image -> crop wizard (corners, Rotate 90°, Level, Whole image) -> place step -> image on page; "Crop again" re-crops
- [ ] Drag the corner handle of an object -> resizes it (images keep their aspect); drag the body more than 4 px -> moves it
- [ ] Screenshot: drag a rectangle -> notice "Screenshot on the next page" or "...on a new page below"; one undo step
- [ ] Swatches: tap active -> color popover (SV square, hue, hex, Solid/Overlay, Delete color); the first #111111 is "Default ink" and cannot be edited
- [ ] Long-press a swatch (350 ms) and drag -> it reorders (not the first)
- [ ] Tip popover: Ball/Chisel, Size/Thin/Angle sliders; Add tip duplicates; "Delete tip" asks twice

## Undo/redo
- [ ] Undo/Redo buttons reverse ink, erase, move, recolor, page add/delete/paper, text and image edits
- [ ] Badge shows "Undo"/"Redo", or "Nothing to undo" dimmed when the history is empty
- [ ] A new action after an undo clears redo; history keeps 200 steps

## Gestures & input
- [ ] Two-finger tap -> undo; three-finger tap -> redo; the view does not jump
- [ ] Double tap with a finger -> eraser for one stroke ("Eraser, 1 stroke"), then the previous tool returns
- [ ] Pencil barrel/eraser button held -> erases while held
- [ ] One finger pans with inertia; past the edge it rubber-bands and glides back
- [ ] Two-finger pinch zooms and pans together (pages 3%-1200%, canvas 5%-1600%)
- [ ] Resting a palm while writing -> no marks and no pan; the pen lands and cancels any accidental pan or pinch
- [ ] Draw with finger: auto (only on phones) / on / off; "One finger erases" makes a finger erase when it doesn't draw
- [ ] Swipe up from the home bar -> no ink and no pan
- [ ] Keyboard: Cmd+Z, Cmd+Shift+Z / Cmd+Y, P/H/E/L, Delete removes the lasso selection, Esc closes menu -> sheet -> note
- [ ] Paste an image (Cmd+V) -> it goes on the current page

## Files & storage
- [ ] Create a note, write, close, reopen -> identical ink; the .ink file is JSON with pencilNotes 2
- [ ] Open a v0.5 (format 1) note -> loads; it is saved as format 2 on the next edit
- [ ] Open an empty .ink file -> a new doc with the default layout and paper, saved
- [ ] Open corrupt JSON -> "Couldn't read this handwritten note (bad-json). The file was left untouched."
- [ ] Note from a newer version -> "Written by a newer Pencil Notes ... Update the plugin."
- [ ] Unknown JSON keys survive a save; the same doc saved by both plugins gives the same bytes
- [ ] Autosave about 1.2 s after writing stops; also on app background and on Back
- [ ] Reopen a note -> same scroll, zoom and page as before
- [ ] Edit the file from another device while it is open and unedited -> it reloads
- [ ] Export: PDF / PNG / New ink note to This vault, Clipboard or Share; a name that exists gets " 2"
- [ ] Import a PDF with several pages -> progress bar with Stop; pages are inserted below with a background

## Settings
- [ ] Defaults: layout Pages, paper Blank, folder empty, Open in writing mode Always
- [ ] Defaults: draw with finger Auto, palm time 400 ms, palm size 0 (auto 64 px)
- [ ] Change the default paper -> a new note uses it; set a folder -> new notes go there (it is created)
- [ ] Open in writing mode Never -> preview with an "Edit" button and the page count
- [ ] Settings from a v0.5 data.json migrate (pageModeAt 0.55 -> 0.35, orientation right -> left)

## Commands
- [ ] "New handwritten note" (ribbon pencil / command / folder menu) -> Name modal; illegal characters become "-"; duplicates warn
- [ ] "New handwritten canvas" -> a canvas layout note
- [ ] "Toggle debug mode" -> notice "Copper Ink debug mode on"; an open note shows / hides the debug panel at once

## Other UI
- [ ] Options is one big centered sheet (two columns on iPad); its Debug panel switch, the settings tab switch and the panel × always agree
- [ ] Debug Copy report / Save report -> "Pencil Notes debug report.md" at the vault root
- [ ] Reset toolbar -> tool presets return to their defaults
- [ ] Dark page: dark paper, white default ink, swatch "Default ink" shows white
- [ ] Lined paper 7 mm, grid and dots 5 mm; the pattern hides when zoomed far out

## Rendering, taps, palm (v17)
- [ ] Pan and fling through a long note: nothing on screen blanks out and comes back; the next and previous page are already drawn when they scroll in (scans included)
- [ ] Pinch zoom in and out: the old picture stays (scaled) until the sharp one replaces it
- [ ] One tap action (Options > Taps > One tap): fires at once when Double tap is Nothing, else after ~250 ms
- [ ] Double / two-finger taps right after writing still work
- [ ] Resting a palm, then writing: the page does not stay moved (Undo palm drags); "Scroll with two fingers only" stops one-finger scrolling after the Pencil is used
- [ ] Notes tree (top right button): folders with .ink notes, current note highlighted, tap switches, + opens a new tab

## v21 batch
- [ ] Scroll / pinch: no white pages (every page has a blurry backup), sharp tiles fade in over ~1 s, gestures stay smooth
- [ ] Highlighters: 60% layer; overlay on dark pages adds (black invisible), on light pages multiplies (white invisible)
- [ ] Lasso: finger draws loops with the Lasso tool; Options > One finger selects works with any tool; finger drags a selection; tap beside it lets go; selection survives page mode
- [ ] Selection bar: Duplicate, Delete markers (only when markers are selected); dragging a selection onto another page drops it there
- [ ] Glow pen (2nd tool): purple glow, magenta core; Core chip changes the core; strokes undo as one
- [ ] No Feather tool; its chisel is a Ballpoint tip; tip buttons show their size and spread from smallest to largest
- [ ] Eraser tip: Markers only; precise erasing a Fill pen shape leaves a round notch with an outline
- [ ] Camera scan: sharper, white paper, dark ink
- [ ] Page mode > new page > Clipboard: image or PDF copied (or link copied) in Safari imports
- [ ] Paper sheet previews follow the page color and line color; dark pages never flash white

## v22 batch
- [ ] No Glow pen tool; the Ballpoint has glow colors (swatch = center color with the ring round it); old glow pen colors are there as glow colors
- [ ] Glow stroke: center on top of all ink, ring (2×) under all normal ink (crossing glow strokes merge their rings), haze (3×) below: lighter on white paper, darker on dark paper, see-through
- [ ] Color editor of a ballpoint color: type Glow, Center / Ring switch picks what the picker edits
- [ ] Moving between a light and a dark page: the first ballpoint color fades black <-> white
- [ ] Lasso shows the ballpoint's colors; recoloring leaves markers alone; a glow color recolors a glow stroke's center, ring and haze
- [ ] Precise eraser over a Fill shape, scribbling a lot and cutting it through: no crash, it falls apart into separate fills
- [ ] Two-finger pan, quick and short: the page does not jump back (also with Undo palm drags off); a two-finger tap still undoes
- [ ] Dragging a big picture is smooth
- [ ] Version only in the Options menu (no label in the toolbar); the tip size number stays straight on the selected tip

## v23 batch
- [ ] Palette colors are short (#rgb): the picker snaps to them; old colors are gone, defaults back (#000 follows the page)
- [ ] Tip menu: Ink = Solid / Overlay (/ Glow on the ballpoint). Tip buttons: solid = color with a black edge, overlay = see-through, glow = glowing dot
- [ ] Glow tip: ONE stroke (one undo, one lasso item) drawn as center + ring 4× + haze 8×; the haze is the ring color itself (no lightening/darkening); center color in the tip menu
- [ ] Object eraser: erased strokes vanish at once (no animation)
- [ ] Eraser tips for markers only look like a yellow marker; precise tip: "Take leftovers up to" and "Fill edge precision" sliders work
- [ ] Media tool (one button): cursor / +text / +image / +screenshot; tap media with the cursor to select, again to edit; selected = editor bar (Done, font list, size, B/I/U, center, magnet, delete)
- [ ] Text: several fonts, B/I/U on a selection while typing, centered lines (also in PDF export)
- [ ] Pan / pinch: the view slides slightly after the fingers (smooth, no jitter), flings bounce softly at the edges; no snap to another place on release
- [ ] Zooming far out of a freshly opened long note: no stutter; pages blurry at first, sharp after a moment; memory (debug panel tileMB) drops when far out
- [ ] Page view: actions are icons; Paste is only in the + (new page) sheet; Paper sheet: profiles (Light, Dark, +), Apply for existing pages
- [ ] Photographed pages: the contrast button runs as taken → black & white → negative (page turns dark profile); PDF export shows the filter
- [ ] Editor always inside the Obsidian tab: no back button, no Notes and tabs sheet, no "Write inside the tab" switch

## v24 batch
- [ ] Toolbar centered, no notes tree / browser; full screen button next to Options (and back into the tab)
- [ ] Swiping on sliders, the color picker or the page never slides Obsidian's sidebar in; tip sliders react and step 0.1 / 0.25 / 0.5 / 1 / 2 / 5 (no 18.1)
- [ ] Glow tip: no Ball/Chisel choice; ring 3×, haze fades out to its edge
- [ ] Ballpoint colors: #000 (follows the page), #50d #d40 #eb0 #4b0 #3ab #bdc
- [ ] Media: icon = picture with T; brushes close together; fonts in a dropdown; toolbar stays above the text box; first text color follows the page
- [ ] Bold/italic in a text: letters stay where they were typed after leaving the text
- [ ] Double tap (and 2/3-finger taps) work while the lasso or media tool is active
- [ ] Screenshot: sharp, lands where it was taken, selected to drag away
- [ ] Quick pinch out: no jump back, no undo; panning and zooming glide smoothly
- [ ] Paper sheet: Multiply profile; profile editor = three round color fields with the pen color picker
- [ ] Photo button: no filter → gray → gray negative; the photo is not brightened, the page look stays
- [ ] Erasing over pictures and texts, and panning over them, stays smooth (sprites)

## v25 batch
- [ ] Pinch, lift one finger, keep panning, lift: the view never jumps or zooms on its own
- [ ] Zooming a big note in and out: no stutter; sharp tiles come back a moment after the fingers stop
- [ ] Glow: haze is one soft gradient; a lasso selection shows a glow stroke as selected; no glow chisel tip left
- [ ] Media button = screenshot symbol; icon buttons sit close together and square
- [ ] Paper sheet stays on screen; the color picker opens only for the tapped field
- [ ] Full screen: bottom corners rounded
