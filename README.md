# Larproom

Film simulation for RAW photos, built on [M-Film](https://github.com/HNGSeries/mfilm-canon-film-simulation)'s 68 film stocks.

- **Edit with film**: bring in a roll, try films on it, set exposure, push/pull and halation, then develop the roll.
- **Shoot blind**: load a film, import without looking, and see the roll only once it's developed, on film strips and contact sheets.

Works with a controller (Steam Deck), touch, or keyboard and mouse.

## Getting the Mac app

1. Open the latest [release](https://github.com/utvugrusty/larproom/releases) (or the latest run under **Actions**) and download `Larproom-…-mac.zip`.
2. Unzip it and put **Larproom.app** where you want it to live: a folder on your Mac, or a flash drive.
   The app keeps its `Rolls` and `data` folders right next to itself.
3. The first time, **right-click the app → Open → Open**. The app isn't signed with an Apple
   developer account, so macOS asks once.

## Updates

Home → **Updates** finds the newest release, downloads it, and swaps it in when the app restarts.
Your `Rolls` and `data` folders aren't touched. The app also looks once a day when it opens.

To publish a release: raise `version` in `package.json` and push a commit with `[release]` in its
message. The build puts the app on a GitHub Release named after that version.

## Controls

| | Controller | Keyboard |
|---|---|---|
| Choose / back | A / B | Enter / Esc |
| Frame | D-pad ← → | ← → |
| Setting | D-pad ↑ ↓ | ↑ ↓ |
| Adjust | LT / RT (press harder to go faster) | Z / C |
| Film stock | LB / RB | Q / E |
| Context wheel | Hold Y, aim, let go | Tab |
| See the original | Hold X | Hold Space |
| Zoom | R3 | F |
| Roll / menu | View / ☰ | G / M |

## Building the stocks

`app/films` is made from an M-Film checkout with `scripts/export_stocks.py` (see the script's notes).

## Licence

GPL-2.0. See [CREDITS.md](CREDITS.md) for everything this is built on.
