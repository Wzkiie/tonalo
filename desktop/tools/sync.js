// Holt die App aus tv/ (dieselbe Oberfläche wie am TV) und den Dienst fürs iPhone.
// Läuft vor "npm start" und "npm run dist" – die Kopien in web/, service/ und build/ gehören nicht ins Repo.
const fs = require('fs'), path = require('path');
const DESK = path.join(__dirname, '..'), TV = path.join(DESK, '..', 'tv');

function copy(from, to) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true });
}
copy(path.join(TV, 'app'), path.join(DESK, 'web'));

// Am PC strenger als am TV: Skripte nur aus der App selbst. Selbst ein eingeschleuster Text könnte so nichts ausführen.
// Bilder, Musik und Server-Anfragen gehen weiter an jeden Navidrome-Server und jeden Radiosender.
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src * data: blob:; media-src * blob:; " +
  "connect-src *; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'";
const indexFile = path.join(DESK, 'web', 'index.html');
const index = fs.readFileSync(indexFile, 'utf8');
if (!index.includes('<meta charset="utf-8">')) throw new Error('index.html: <meta charset> nicht gefunden');
fs.writeFileSync(indexFile, index.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="' + CSP + '">'));
fs.mkdirSync(path.join(DESK, 'service'), { recursive: true });
for (const f of ['service.js', 'package.json']) fs.copyFileSync(path.join(TV, 'service', f), path.join(DESK, 'service', f));
fs.mkdirSync(path.join(DESK, 'build'), { recursive: true });
fs.copyFileSync(path.join(DESK, '..', 'assets', 'icon-512.png'), path.join(DESK, 'build', 'icon.png'));
// Das Stream-Deck-Plugin kommt mit in den Installer; die App kopiert es auf Wunsch in den Ordner des Stream Deck
copy(path.join(DESK, '..', 'streamdeck', 'com.tonalo.sdPlugin'), path.join(DESK, 'build', 'streamdeck-plugin'));

// The computers have their own version (package.json), because a fix can be for them alone. The copied app shows it instead of the TV's
const version = JSON.parse(fs.readFileSync(path.join(DESK, 'package.json'), 'utf8')).version;
for (const [file, pattern] of [['js/util.js', /(APP_VERSION = ')[^']+/], ['appinfo.json', /("version":\s*")[^"]+/]]) {
  const f = path.join(DESK, 'web', file), text = fs.readFileSync(f, 'utf8');
  if (!pattern.test(text)) throw new Error(file + ': version not found');
  fs.writeFileSync(f, text.replace(pattern, (all, start) => start + version));
}
