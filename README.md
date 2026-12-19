# Wizardly Flight Deck

Live Star Citizen ship status on a Stream Dock (VSD Craft): boost, shields, hull, fuel, quantum travel, warning lights, master mode, and ship switches that show their real state and flip it when you press them.

**This project is unofficial and independent. It is neither endorsed nor supported by Roberts Space Industries or Cloud Imperium Games.**

![Page 1: flight](docs/m18-page1-flight.png)

It reads the game's own Telemetry API (added in Star Citizen Alpha 5.0), so the keys show what the game reports, about 20 times a second. Nothing is guessed from keybinds.

## What you need

- A Stream Dock from Mirabox or VSDinside (made for the M18, works on any model with LCD keys) and **VSD Craft 3.10.188.226 or newer** on Windows 10 or 11.
- Star Citizen **Alpha 5.0 or newer** with Game Telemetry turned on (steps below).

## Install

1. Download `WizardlyFlightDeck-<version>.zip` from the [Releases page](https://github.com/tarsmahan26/wizardly-flight-deck/releases).
2. Open VSD Craft's plugins folder: press `Win + R`, type `%APPDATA%\HotSpot\StreamDock\plugins` and press Enter. (In VSD Craft, **Settings**, **General**, **Open the application folder** gets you to the folder that holds `plugins` too.)
3. Quit VSD Craft: right-click its icon in the system tray, by the clock, then choose Exit.
4. Double-click the downloaded zip to open it. Inside is a folder named `com.wizardlygaming.streamdock.flightdeck.sdPlugin`. Drag that folder into the plugins folder. Don't use **Extract All**, as it wraps everything in one more folder.
5. Check: open the folder you just copied. `manifest.json` should be right inside it.
6. Start VSD Craft again. **Wizardly Flight Deck** now shows in the action list on the right.

The release also has a single-file package, `com.wizardlygaming.streamdock.flightdeck.sdPlugin`, the packed form Stream Dock plugins are shared in. You don't need it: the steps above are the sure way to install.

To update, quit VSD Craft, delete the old plugin folder, and repeat the steps. To uninstall, quit VSD Craft and delete the folder.

## Turn on telemetry in the game

1. In Star Citizen, open **Options**, then **Comms, FOIP, VR & Head Tracking**.
2. Set **Game Telemetry** to **Yes**.
3. For keys that press things in the game, also set **Game Telemetry Actions** to **Yes**.
4. Optional: set **Game Telemetry Debug Info** to **Yes** for the FPS, ping, server FPS and shard readouts.

The game makes a passphrase when telemetry turns on and saves it in your game profile. The plugin finds it there by itself. Put a **Game Link** key on your Stream Dock first: it says LINKED when everything works, and tells you what's wrong when it doesn't. Press it to retry.

## Check it works

1. Start the game. The Game Link key reads **LINKING** and **GAME STARTING** while the game loads, then **LINKED** once you are in.
2. Sit in your ship's pilot seat. The Game Link key shows your ship's name.
3. Flip G-Safe in the game (or any switch on a Ship Switch key). The key follows within a moment.
4. Press the Ship Switch key. The switch flips in the game, and the key's border glows amber until the game confirms.
5. Fly a little. The Speed readout matches the speed on your HUD (in km/h).

## The keys

| Key | Shows | Pressing it |
|---|---|---|
| **Game Link** | LINKED and your ship, or why it isn't linked (game off, telemetry off, passphrase not found or wrong, another app using the game's port) | Retries right away |
| **Boost** | Boost reserve: READY, SPOOL, BOOSTING, LOW, RECHARGE | Nothing. The game doesn't let apps boost |
| **Ship Status** | Shields (with each shield face), hull, hydrogen fuel or quantum fuel, amber when low and red when critical | Nothing |
| **Ship Switch** | The real state of gear, VTOL, lights, doors, door locks, power (all, engines, shields, weapons), decoupled, ESP, G-Safe, cruise, speed limiter, proximity assist, gravity and wind compensation, stability, control surfaces, IFCS core, night vision, gimbals, staggered fire, precision lines | Flips it. The border glows amber until the game confirms |
| **Quantum Drive** | STANDBY outside NAV mode. In NAV mode: SPOOLING, CALIBRATING once you pick a destination, then READY. ALIGNING, the countdown and distance while travelling, then COOLDOWN. A thin bar shows quantum fuel | Engages the quantum drive, or switches to Quantum Travel mode, or nothing |
| **Master Mode** | NAV, SCM or SMP, amber while spooling | Switches mode, or sets NAV or SCM, or nothing |
| **Warning Lights** | The ship's ten warning lamps on one key, or one lamp large | Nothing |
| **Readout** | One value: speed (km/h like the HUD, or m/s), altitude (SPACE away from planets), radar altitude, vertical speed, heading, G-force, aUEC, CrimeStat, health, oxygen, temperatures, location, jurisdiction, armistice zone, tracked mission progress and time left, flares, chaff, weapon group, FPS, ping, shard and more | Nothing |
| **Game Action** | Its label | Sends one game action, such as Flight Ready, ATC, docking, ping or starmap. Self destruct, eject, exit seat and jettison need a 1.5 second hold |

The Game Action list comes from the game itself, so it always matches what your game version allows.

### Suggested M18 layout

| Page 1: Flight | Page 2: Systems | Page 3: Pilot and stream |
|---|---|---|
| ![](docs/m18-page1-flight.png) | ![](docs/m18-page2-systems.png) | ![](docs/m18-page3-pilot-and-stream.png) |

See [docs/LAYOUT.md](docs/LAYOUT.md) for every key and its setting. The M18's keys are 64 x 64 pixels, so the big numbers and words are what you read at a glance; the small second lines (ship name, units, mission title) are best read up close. The `docs/*-real-pixels.png` pictures show the pages at the M18's real pixels.

## Limitations

- The game only lets apps press actions from its own list. Boost, firing and other combat actions are not on it, so no plugin can press them.
- Presses only work with **Game Telemetry Actions** set to **Yes** in the game. With it off, the keys still show data and the Game Link key says ACTIONS OFF.
- Push to talk and other held actions are held for a set time (chosen in the key settings), not for as long as you hold the key. That's how the game's API works.
- The game decides what it sends. Some ships don't report every value (no VTOL, no quantum drive), and keys say so.
- Windows only, as Star Citizen is.
- The telemetry format can change with each game patch. An update to this plugin may be needed after a big patch.

## Privacy and data use

- The plugin talks only to VSD Craft and to the game, both on your own PC (the game at `127.0.0.1`, port 2942 unless you change it). It sends nothing over the internet and has no analytics or usage tracking.
- It reads your telemetry passphrase from your Star Citizen profile file (`attributes.xml`) so you don't have to copy it. If you type a passphrase in the settings instead, VSD Craft stores it with its other plugin settings on your PC.
- To know whether the game is running, and which copy (LIVE or PTU) so it reads the right profile, it looks for `StarCitizen.exe` in the Windows process list (with `tasklist` and PowerShell's `Get-Process`). It reads nothing else about your PC.
- It writes a small log to the plugin's `plugin\log` folder for troubleshooting (at most about 2 MB, older lines are dropped). The log never contains the passphrase. With **Write a detailed log** on, it also keeps one whole telemetry frame every 10 seconds (with your player name left out), so a bug report shows what the game sent. Deleting the plugin folder deletes it.
- It sends a game action only when you press a key. A key never triggers anything on its own.

## Support and privacy questions

Open an issue on this project's [GitHub Issues page](https://github.com/tarsmahan26/wizardly-flight-deck/issues). Please attach `plugin\log\flightdeck.log` for bug reports, with **Write a detailed log** turned on in the key settings.

## Building from source

Needs Node.js 20 or newer.

```
npm install
npm run build      # writes build/<plugin folder> and dist/ installers
npm test           # unit tests (key faces, field readers, passphrase finder, settings panel)
npm run e2e        # the built plugin against a fake VSD Craft and a fake game
npm run fuzz       # random and hostile game frames, app messages and settings
npm run soak       # 20 minutes with 15 keys, the game dropping every minute (Linux)
npm run leak       # memory over 2 hours of game frames and 1,000 reconnects (about 5 minutes)
```

`src/` is the plugin, `src/pi/` the settings panel, `scripts/build.mjs` the build, and `test/lib/` the fake game (a gRPC server speaking the real telemetry schema) and fake VSD Craft.

## Licences

- This project's code, artwork and docs: MIT, see [LICENSE](LICENSE).
- `proto/` and the descriptor built from it come from Cloud Imperium's [Star Citizen SDK](https://github.com/cig-oss/starcitizen-sdk) and are used under the Star Citizen Developer Terms and Licence, see [LICENSES](LICENSES/) and [NOTICE](NOTICE). Under those terms this tool is free and non-commercial, works only with Star Citizen, and uses no Cloud Imperium art, icons or fonts.
- Bundled open source packages keep their own licences, listed in `THIRD-PARTY-NOTICES.txt` in the built plugin.

Star Citizen, Roberts Space Industries and Cloud Imperium are trademarks of Cloud Imperium Games. They are used here only to say which game this tool works with.
