# How Wizardly Flight Deck is tested

Everything here runs against stand-ins: a fake VSD Craft, a fake game and the mock game server from CIG's Star Citizen SDK. As of v0.1.2 the plugin has **not yet been run on a real Stream Dock, in the real VSD Craft or against the real game**. Reports from real setups are welcome on GitHub Issues.

## Tests in this repository

Run `npm install` and `npm run build` first.

| Command | What it checks |
|---|---|
| `npm test` | 51 unit tests: every key face, the field readers, the passphrase finder (including profiles saved as UTF-16), the settings panel, and the Windows-only code with Windows paths, PowerShell and `tasklist` answers simulated (English, German and French Windows). |
| `npm run e2e` | The built plugin on Node 20.8.1 (VSD Craft's built-in version) against a fake VSD Craft and a fake game that speaks the real telemetry schema: game off, telemetry off, finding the passphrase, live values, presses and holds, the settings panel, a wrong or regenerated passphrase, death, actions off, a frozen game (STALE), a still main menu, reconnect pacing, the game exiting, another app on the port (PORT IN USE), a log without the passphrase, and exiting with VSD Craft. Set `FLIGHTDECK_NODE` to a Node 20.8.1 binary to use that version. |
| `npm run fuzz` | Random and hostile game frames, broken VSD Craft messages and odd settings-panel messages. Every key picture must be valid SVG, fit its key and never show words like `undefined` or `NaN`; the plugin must never crash, keep pressing in step with the game and keep the passphrase out of the log. |
| `npm run soak` | 20 minutes with 15 keys (a full M18 page), the game's values always changing, presses every 30 s and the game dropping every minute. Samples memory, open handles, CPU, redraws and how fast a change in the game reaches a key. Linux only. |
| `npm run leak` | Memory after a full clean-up, across 2 hours of 20 Hz game frames drawn on a full M18 page, then 1,000 reconnects to the fake game. Runs with Node's optimizing compiler off so its own machine code doesn't blur the numbers. |
| `node scripts/preview-real-size.mjs <fonts> docs` | Draws the suggested pages at the M18's real 64 x 64 pixels per key. |

## Also run for v0.1.2 (Dec 19, 2026)

- CIG's demo timeline through the mock game server from CIG's SDK: every key followed the timeline, presses arrived as the right game actions, and a regenerated passphrase was picked up.
- 28 failure cases against that server: corrupt data, dropped and hung connections, a refused passphrase, actions off, filtered actions, and a web server or a port that hangs up where the game should be.
- 4,000 unique key pictures from the fuzzer through a strict XML parser and Qt's SVG renderer.
- `npm run soak` on Node 20.8.1: 2.4% of one CPU core on average, about 28 key pictures a second for 15 keys, a change in the game on its key in 75 ms (median), open handles between 27 and 35, no errors. Again for 8 minutes with the detailed log on: one frame kept every 10 s, no passphrase or player name in the log.
- `npm run leak`: the plugin's memory stayed flat over 2 hours of frames (+0.01 MB) and 1,000 reconnects (+0.00 MB). With the optimizing compiler on, the only growth is Node's own compiled code, under 1 KB a reconnect, which heap snapshots confirm holds no plugin data.
- The settings panel in Chrome 158 for all 9 key types and 12 link states: what it shows, what it saves (including while VSD Craft sends settings mid-edit), the port box, Show/Hide and Retry link. No script errors.

## Not covered yet

- A real Stream Dock M18 on Windows with VSD Craft. Wine would not start in the test machine, so the Windows-only code was tested with Windows behaviour simulated.
- The real game: whether the speed matches the HUD, whether Ship Switch keys follow the game, and how the game reports a switch the pilot can't use.
- How VSD Craft and the M18 keep up with a page of live keys. The plugin sends a key at most 10 pictures a second, about 28 a second for a busy page.
