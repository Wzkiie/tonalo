# Privacy Policy

*Last updated: December 2, 2026*

This policy covers the Tonalo apps for LG webOS TVs, Windows, Mac, iPhone and Apple Watch.

## The short version

Tonalo doesn't collect anything. There are no accounts with us, no analytics, no ads, no tracking and no third-party SDKs. The apps talk to the music server **you** enter – and, when you play a radio station, to that station – and everything else stays on your device. The one optional exception is the DJ: if you set it up, song information goes to the AI provider you chose, see below.

## What is stored on your device

- **Login details:** the server address (and, if you add one, a second address for your home network), your user name, the authentication token and salt derived from your password, and any custom HTTP headers you add (for example a Cloudflare Access service token). On iPhone these are stored in the iOS Keychain; on Windows and Mac, custom headers are stored encrypted with the system's data protection (Windows data protection, macOS Keychain). Your password itself is never stored.
- **App data:** settings, the appearance you chose, your play queue and recent search. On iPhone this lives in the app's own storage; on the TV in the app's local storage.
- **Downloads (iPhone):** songs you download for offline listening, with their cover art and lyrics, are stored in the app's own storage.
- **Library cache (iPhone):** what you've browsed (or, if you start a library sync, your whole library) – album, artist and playlist lists, your favorites and cover art – is kept in the app's storage, so pages open at once and still show without a connection. It contains no login details and is removed together with the account.
- **Listening history (iPhone):** each song you hear on the iPhone (half of it, or four minutes) is noted with the time, for "Recently played" and the year in review. It covers this year and last year, is left out of backups, is never sent anywhere and can be cleared on the "Recently played" page. It is removed together with the account.
- **Songs loaded ahead (iPhone):** the next few songs of your queue are loaded into a temporary folder so playback doesn't stop on a weak connection. Only those songs are kept; the folder holds audio only and is replaced as you listen.
- **Apple Watch:** the watch app gets what it shows – the song that's playing, its cover and your playlists – from your iPhone over Apple's watch connection. It never talks to the server itself and stores no login details.

- **DJ (optional):** the provider and model you chose and your key for it. On the iPhone the key is in the iOS Keychain. If you share the DJ with your paired devices, they store the same setup: Windows and Mac encrypted with the system's data protection, the TV in the app's storage (webOS has no secure storage). On Windows and Mac you can also enter provider, model and key directly in Settings, without an iPhone; the key then goes straight to the background service, which stores it encrypted, and the window never reads it back.

None of this is sent to us – we have no server that could receive it.

## What is sent, and where

Tonalo connects to the Subsonic-compatible server you configure (for example your own Navidrome) – the only exception are radio stations, see below. Requests to that server include your user name, the authentication token and your custom headers, and they're used to browse your library, stream music, load cover art and lyrics, and – if scrobbling is turned on – report which songs you played. What your server does with that data is up to whoever runs it.

To let you continue on another device, the apps save your play queue and the position in the current song on that same server (the Subsonic "play queue" feature) and read it back when you open them.

If you set an address for your home network, the iPhone app uses it on Wi-Fi when it answers. The Windows and Mac apps do the same with a second address. Your custom headers are not sent to that address.

**Audiobookshelf (optional):** if you connect an Audiobookshelf server, the app sends it your login once to get a token, then asks it for your books and podcasts and reports your listening position and time, so you can continue on other devices. It also sends the client name and a random device ID, not your device model. On the iPhone the token stays in the Keychain, in the TV, Windows and Mac apps in their own storage; your password isn't stored anywhere. On the TV, PC and Mac the app's background service sends these requests (the server doesn't accept them straight from a web page); it goes to the address you entered and nowhere else. Hearts you give books and authors, and books you download, stay on the iPhone; removing the connection deletes them.

**DJ (optional, off until you set it up):** the DJ lets an AI pick songs from your library. You choose the provider – Anthropic, Google, Ollama's cloud or your own Ollama server – and bring your own key; there is no Tonalo server or Tonalo key in between. For each set the app sends that provider a numbered list of up to 150 songs from your library (title, artist, album, genre, year and whether it's a favorite), the songs that played last, and your wish if you typed one. It never sends your server address, your login, cover art or anything about audiobooks. Your key only goes to that provider's fixed address. What the provider does with the data is governed by its own terms; with your own Ollama server nothing leaves your network. The DJ is limited to 20 requests an hour.

If you turn on *Use on paired devices*, the iPhone hands provider, model and key to the TVs and computers you paired with the same account, encrypted with the pairing key, inside your home network. Jukebox guests and other people's phones never get it. Those devices then send the same kind of request to the provider themselves. Turning the switch off, deleting the key or removing the pairing deletes the setup from the device.

**Radio stations:** the stations come from your server's list (Navidrome: Radio), but the audio comes straight from each station's own server, like in any web radio player. When you play a station, the app connects to the address set up for it, so that station's operator sees your IP address and can tell which station is playing, as with any stream. No login details, tokens or custom headers are sent there. Nothing is contacted until you start a station.

**Your devices nearby (TV and Jukebox):** if you pair the iPhone with your TV, or host or join a Jukebox, the devices talk to each other directly in your home network or, between two iPhones, directly phone to phone. Nothing goes through the internet. To be found, a TV or a hosting iPhone announces itself in the local network under a generic name. Pairing needs a six-digit code shown on the other screen; the devices then agree on a key that is never sent over the network, and every request is signed with it. What is shared: what's playing and the queue (song titles, artists, albums, cover IDs) or the audiobook that plays (title, author, position), and to your own TV also your user name and server address and, if you use Audiobookshelf, its address and the ids of its libraries (so the phone can tell it's the same server). Jukebox guests see the server address and the names of the other guests, not your user name. No server login details or tokens are ever shared; the only secret that can be passed on is the DJ key, to your own devices and only if you turn that on (see above). Pairings are kept in the iOS Keychain or the TV app's storage and can be removed at any time in the settings.

**Your year in music (Windows and Mac):** the app keeps a listening log on this computer, per account: title, artist, album, genre, year, length and the song's ID on your server, plus the time, for the current and the last year. A song counts once it has played for half its length or four minutes. The log never leaves the computer and is not synced; it is deleted when you remove the account, and older entries are dropped at the start of a new year. It only feeds the Your year in music story and the playlist you can create from it (which goes to your own server like any playlist).

**Stream Deck (Windows and Mac):** the Tonalo plugin for Elgato's Stream Deck talks to the app on the same computer. The app always listens on the computer's own loopback address only (127.0.0.1, never the network) and answers just the plugin, which proves itself with a random key stored in the app's data folder. The plugin sees what is playing (title, artist, cover) and can press play/pause, next, favorite, shuffle, DJ, mix, radio and volume. Without the plugin installed nothing connects. The app can copy the plugin into the Stream Deck software's plugin folder on this computer, but only after you say yes (it asks once when it finds the Stream Deck). Nothing leaves the computer.

The iPhone app only opens other websites when you tap a link yourself, such as the GitHub link in Settings.

## Beta versions through TestFlight

If you install the iPhone beta through Apple's TestFlight, Apple's TestFlight passes crash reports, basic usage data such as installs and sessions, and any feedback you choose to send (with your device model and iOS version) on to the developer. That part is run by Apple under its TestFlight privacy terms, not by the app – the app itself still collects nothing.

## Deleting your data

Removing an account in the app deletes its login details, play queue and downloads from the device. The play queue saved on your server stays there until it's replaced or removed on the server. Uninstalling the app removes everything else.

## Children

Tonalo isn't aimed at children and doesn't knowingly collect any data from anyone.

## Changes and contact

If this policy changes, the new version will be published here with a new date. Questions can be asked through the project's [GitHub issues](https://github.com/Wzkiie/tonalo/issues).

---

## Datenschutz (Kurzfassung auf Deutsch)

Tonalo erhebt keine Daten: keine Konten bei uns, keine Analyse, keine Werbung, kein Tracking, keine Fremd-SDKs. Die Apps verbinden sich nur mit dem Musikserver, den du selbst einträgst – und beim Abspielen eines Radiosenders mit diesem Sender, der dabei wie bei jedem Webradio deine IP-Adresse sieht (ohne Zugangsdaten). Zugangsdaten (Serveradresse, Benutzername, aus dem Passwort berechneter Token und eigene Header) bleiben auf deinem Gerät – auf dem iPhone im Schlüsselbund; das Passwort selbst wird nie gespeichert. Damit du auf einem anderen Gerät weiterhören kannst, legen die Apps die Warteschlange auf deinem eigenen Server ab. Koppelst du das iPhone mit dem TV oder nutzt die Jukebox, sprechen die Geräte direkt im Heimnetz bzw. von Handy zu Handy miteinander, nicht über das Internet; geteilt wird nur, was läuft, nie Zugangsdaten zum Server. Der DJ ist freiwillig und aus, bis du ihn einrichtest: dann gehen pro Set bis zu 150 Songs aus deiner Bibliothek (Titel, Interpret, Album, Genre, Jahr, Favorit), die zuletzt gespielten Songs und dein Wunsch an den KI-Anbieter, den du gewählt hast, mit deinem eigenen Schlüssel – nie Serveradresse, Anmeldung, Cover oder Hörbücher. Nur wenn du es einschaltest, übergibt das iPhone den DJ-Schlüssel verschlüsselt an deine eigenen gekoppelten Geräte. Auf dem iPhone merkt sich die App, welche Songs du gehört hast (für „Zuletzt gespielt“ und den Jahresrückblick); das bleibt auf dem Gerät und lässt sich dort löschen. Konto in der App entfernen oder App löschen entfernt die Daten vom Gerät. Bei der Beta über TestFlight gibt Apple Absturzberichte, einfache Nutzungsdaten und Feedback an den Entwickler weiter; die App selbst erhebt weiterhin nichts. Fragen über die [GitHub-Issues](https://github.com/Wzkiie/tonalo/issues).
