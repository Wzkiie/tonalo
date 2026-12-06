# Tonalo for Stream Deck

A plugin for Elgato's Stream Deck (also Stream Deck+) that controls Tonalo on Windows and Mac.

Actions: Now playing / Play-Pause (shows the cover), Favorite (heart fills when the song is a favorite),
DJ, Random mix, Your radio, Shuffle / Smart Shuffle, Next, Previous, and a Volume dial for the Stream Deck+.

## Install

1. Tonalo needs no switch: its side is always ready (on this computer only, with a key). If the Stream Deck software is installed, Tonalo asks once whether to copy the plugin there; say yes, restart the Stream Deck software once, and skip to step 3. (The same offer is a button under Settings → Stream Deck whenever the plugin is missing or older than the one in the app.)
2. Or do it by hand: copy the folder `com.tonalo.sdPlugin` into the Stream Deck plugin folder, then restart the Stream Deck app:
   - Windows: `%APPDATA%\Elgato\StreamDeck\Plugins\`
   - Mac: `~/Library/Application Support/com.elgato.StreamDeck/Plugins/`
3. Drag the Tonalo actions onto your keys.

Keys stay grey until Tonalo is running.

## How it works

The plugin runs on Node (started by the Stream Deck app) and talks to Tonalo over a local HTTP channel on
`127.0.0.1`. Port and key are read from `streamdeck.json` in Tonalo's data folder. The app side is `desktop/streamdeck.js`;
see the Security section of the main README for what it accepts.

`vendor/ws` is the [ws](https://github.com/websockets/ws) WebSocket library (MIT, version 8), used to talk to the Stream Deck app. Only its `lib/` and `index.js` are included; the e-mail address of an author was dropped from the license file (name and text are unchanged).
