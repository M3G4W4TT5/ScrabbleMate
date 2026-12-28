# <img src="src/logo.svg" width="46" height="41" align="top" alt=""> ScrabbleMate

ScrabbleMate keeps time and scores for two to four people playing Scrabble on a physical board. Choose Danish, English (UK) or English (US) at setup. The language controls the interface, tile set and dictionary links.

## Play

Open [index.html](index.html) in a browser. The page contains the application, fonts and camera reader. Manual scoring works offline. For camera play on a phone or desktop, open the page on an HTTPS site and allow camera access.

- **Timer** — On a phone, tap the timer card to start, pause or resume. On desktop, use the clock control. In camera mode, hover over the timer or focus it with the keyboard.
- **Manual entry** — Select a square and type on desktop. On a phone, end the turn to open the board, then tap or drag letters from the tile keyboard.
- **Camera entry** — End the turn to scan the board. On desktop the reader tracks the grid, checks for movement inside it and compares complete moves across successive camera frames. It finds the grid again automatically if the board moves. On a phone, align the board with the guide and take a photo. Review the proposed tiles, correct any mistakes and confirm to score.
- **Challenges** — Select the challenger, check the words using the linked dictionaries and enter the ruling. Those links require internet access and may include the word being checked.
- **Finish or restart** — The flag opens final score adjustments. The plus sign starts new game setup. Confirming setup replaces the previous game.

Images are processed in the browser. Games and settings are stored in the current browser when local storage is available. There is no account or cross-device sync.

## Make changes

Edit the files under `src/` and run the following command at the repository root with Python 3.8 or newer. The build uses only the Python standard library.

```sh
python3 build.py
```

This regenerates `index.html`. Keep that file in the repository alongside the sources. The page can be served on its own at the root of a website or in a subfolder. It uses inline JavaScript and CSS, embedded fonts and a local Web Worker created from a blob. Camera access needs a secure context and permission.

After building, run `node --test tests/camera.cjs` with Node.js 20 or newer to test the embedded camera reader. The tests generate their own inputs and need no webcam or external packages.

The reader locates glyphs with templates and uses a small convolutional network for ambiguous letters. Both run in the local worker. The model weights in `assets/tile-cnn.bin` are already included in the build.

The grid gives the board coordinates. A second pass starts at H8 on the opening move or next to confirmed tiles on later turns. It checks displaced and tilted faces individually and accepts additional letters only when the templates and classifier agree and the result fits a single straight play of at most seven new tiles. Confirmed tile letters and scores come from the game history.

The desktop camera captures up to three frames per burst. It reads the two newest steady frames independently using the same board geometry and checks a third steady frame if needed. Two frames must agree on every new square, letter and blank value for the reader to propose a complete move. A split triggers an automatic retry within the three-attempt capture limit. A persistent disagreement leaves the score unchanged. Single photos continue to use the full still-image reader.

In Danish, a clearly recognised letter isolated by one overexposed tile can also lead to a blank suggestion. The missing square needs visual support, a remaining blank and a unique letter that fits both crossing words in the offline dictionary. The suggestion appears as an editable zero-point tile in the normal review. Dictionary lookups never rewrite printed letters. English games keep the visual and placement checks without the Danish lookup.

To retrain the model, use `python3 scripts/train_letters.py` with NumPy and CPU PyTorch, then rebuild and test. Training uses the bundled DM Sans masks, synthetic lighting, blur, noise, and examples of non-letter patterns. It reads no camera photos. See the script for the reference library versions.

| Path | Contents |
| --- | --- |
| `src/template.html` | Page structure, base styles, game state and scoring |
| `src/logo.svg` | Shared wordmark icon and browser tab icon |
| `src/*.js` and `src/*.css` | Language, timer, turns, camera controls and phone interface |
| `src/camera/` | Local board and tile recognition worker |
| `assets/` | Fonts, glyph masks, Danish lookup data and attribution |

Keep the [DM Sans font licence](assets/OFL.txt) and [Danish data notices](assets/DANISH_WORDS.md) with the sources. The build also includes these notices in the generated page.
