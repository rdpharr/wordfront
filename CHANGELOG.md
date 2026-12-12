# Changelog

All notable changes to Wordfront. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.2.1] - 2026-12-12

### Changed

- Waves where you call an airstrike no longer add words to your practice list: those
  misses are about being overrun, not about the words.
- The practice list keeps your 40 most recent trouble words instead of 150, so each one
  comes back every few runs. When it's full, the words you haven't seen longest go first;
  words you're getting better at stay until you've mastered them.
- Practice slots favour your own missed words over new words built on your tricky
  letter pairs (three quarters instead of three fifths).
- Typing a word slowly no longer adds it to the list by itself; slow letter pairs
  still count toward your tricky pairs.

### Fixed

- A practice word you typed cleanly but slowly could never move up from the bottom level.
## [1.2.0] - 2026-12-09

### Added

- Wordfront learns which letter pairs and words trip you up: the pairs you slip on or type
  slowly, and the words you miss, nearly let through, switch away from or get overrun by.
  It mixes them into the early waves, while there's still time to practise them, and
  drops a word once you've typed it cleanly a few times.
- The further you usually get, the more early waves get practice words, and the more of
  each wave they make up.
- The game-over screen lists your tricky letter pairs and how many practice words came up.
- If you usually get far, the early waves start with harder words: a player who usually
  reaches wave 15 starts on wave 6's words. Enemy numbers and speeds don't change.

### Changed

- Resetting run history also erases what the game has learned about your typing.

## [1.1.2] - 2026-12-04

### Changed

- How to play is down to three lines: type a word to shoot it, Backspace to switch words,
  and Enter for an airstrike.

## [1.1.1] - 2026-11-29

### Added

- The web version tells search engines and link previews what it is: a page title and
  description, a preview image and card for links shared on chat and social sites, a
  canonical address, structured data marking it as a free game, and a sitemap.
- A web app manifest, so browsers can install the web version like an app.
- GitHub Discussions are open for questions, ideas and sharing scores.

## [1.1.0] - 2026-11-28

### Changed

- Later waves get harder through harder words, not just more enemies. Every word has a
  typing-difficulty score (slow letters, same-finger pairs, row jumps, likely slips and
  rare words), and each enemy type draws from a slice of the list that moves toward the
  hardest words as the waves go on; Destroyers and Oppressors reach the hardest by wave 12.
  A fifth of the words stay easy so waves keep a rhythm.
- The word list has grown from 4,810 to 7,262 words, adding less common (but still
  familiar) words so the hard end has range.
- Enemies are spaced by how long their words take to type, not just their length.
- From wave 10, a Mine is added every other wave instead of every wave. Enemies speed up by
  3% a wave instead of 5%, and the rate new enemies are sent in grows 3% a wave instead of 5%.
- Harder-than-average words score bonus points when finished, so scores run a little higher
  than in 1.0.

### Added

- `npm run playtest`: the dev server with saves and run logs kept in `playtest-data/`,
  apart from the real game's.
- `tools/analyze.py` reports word difficulty by wave, time and misses by difficulty tier,
  the letter pairs missed most, and transpositions ("teh" for "the").

## [1.0.0] - 2026-11-27

### Fixed

- The Linux AppImage has sound: it now includes the GStreamer audio plugins the game
  needs. The `.deb` and `.rpm` already used the system's copy.

## [0.9.1] - 2026-11-27

### Fixed

- The "Wave cleared" banner no longer shows through the pause menu.
- A test that could time out on slow build machines no longer holds up a release.

## [0.9.0] - 2026-11-27

The first public release.

### The game

- Enemies march down a bridge toward your squad; type the word on one to shoot it.
- Lock on with the first letter, Backspace to switch words, and a short rifle jam for a
  wrong letter.
- Streak multipliers, waves, and airstrikes you earn back by finishing words.
- Three enemy types: Mines, Destroyers with homing missiles, and Oppressors with fans of
  bullets, whose missiles and bullets carry words too.
- Run history with charts of score, accuracy, speed and streak, and new-record callouts.
- How to play, from the title, pause and game-over screens.
- Options: music and sound volume, larger word labels, high-contrast colours, reduced
  motion, screen shake, gameplay logs, update check, and resetting run history.

### Where it runs

- A web version on GitHub Pages: nothing to install.
- An offline version for Windows, macOS (Apple Silicon and Intel) and Linux (AppImage,
  `.deb`, `.rpm`), which remembers its window size and can go fullscreen with F11.
- The offline version tells you when a new version is out and installs it for you.

### Licences

- Code under MIT; art and music CC0; the word list CC BY-SA 4.0.

[Unreleased]: https://github.com/rdpharr/wordfront/compare/v1.2.1...HEAD
[1.2.1]: https://github.com/rdpharr/wordfront/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/rdpharr/wordfront/compare/v1.1.2...v1.2.0
[1.1.2]: https://github.com/rdpharr/wordfront/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/rdpharr/wordfront/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/rdpharr/wordfront/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/rdpharr/wordfront/compare/v0.9.1...v1.0.0
[0.9.1]: https://github.com/rdpharr/wordfront/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/rdpharr/wordfront/releases/tag/v0.9.0
