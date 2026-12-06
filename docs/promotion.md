# Getting Wordfront in front of players

Where to list the game, and what to paste. Everything here is free. Each one needs you to
sign in and submit it yourself.

## Copy to paste

- **Name:** Wordfront
- **Play:** https://rdpharr.github.io/wordfront/
- **Source and downloads:** https://github.com/rdpharr/wordfront
- **One line:** An arcade typing shooter: type the words on the enemies to shoot them
  before they reach the barricade.
- **Short description:** Wordfront is a free, open-source typing game. Enemies march down
  the road toward your squad carrying words; type a word to lock on and shoot. Accuracy
  beats speed: a wrong letter jams your rifles and resets your streak. Later waves bring
  harder words, homing missiles and bullet fans. It runs in any browser, with an offline
  version for Windows, macOS and Linux. No ads, accounts or tracking.
- **Tags:** typing, typing-game, arcade, shooter, educational, keyboard, open-source,
  browser, html5, free
- **Images:** `docs/images/social-preview.png` (1280×640 banner),
  `docs/images/gameplay.webp` (animated gameplay), `src-tauri/icons/icon.png` (512×512 icon)
- **Licence:** MIT code; CC0 art and music; CC BY-SA 4.0 word list

## Search engines (do these first)

| Where | Link | What to do |
| --- | --- | --- |
| Google Search Console (done) | https://search.google.com/search-console | Add a **URL prefix** property `https://rdpharr.github.io/wordfront/`, verify with the HTML tag method: put the tag in `index.html`, commit it, then run the **Web version** workflow by hand (Actions → Web version → Run workflow), since Pages only redeploys on a release. Then submit the sitemap `sitemap.xml` |
| Bing Webmaster Tools (done) | https://www.bing.com/webmasters | Import from Search Console once it's verified (it also feeds DuckDuckGo and Yahoo) |

## Game sites

| Where | Link | Notes |
| --- | --- | --- |
| itch.io | https://rdpharr.itch.io/wordfront (done) | Kind: HTML, no payments, 450×800 embed with the fullscreen button, AI disclosure for graphics, sounds and code. To update it, build with relative paths (PowerShell: `$env:WF_BASE='./'; npx vite build --outDir itch/web`), zip the *contents* of `itch/web` so `index.html` is at the top, and upload it on the Edit game page with "This file will be played in the browser" ticked. Its Cloudflare check loops in embedded browsers; use a normal browser |
| Game Jolt | https://gamejolt.com/dashboard/games/add | Similar to itch.io, with a web build upload |
| Newgrounds | https://www.newgrounds.com/projects/games | HTML5 upload, has a big browser-game audience |
| CrazyGames | https://developer.crazygames.com/ | Portal: they review it and may ask for their SDK |
| Poki | https://developers.poki.com/ | Portal: selective, they reach out if it fits |

## Communities

| Where | Link | Notes |
| --- | --- | --- |
| r/WebGames | https://www.reddit.com/r/WebGames/submit | Link straight to the game, title like "Wordfront: type the words to shoot the enemies" |
| r/typing | https://www.reddit.com/r/typing/submit | Lead with accuracy and harder words, not the shooter part |
| r/playmygame | https://www.reddit.com/r/playmygame/submit | Ask for feedback; read the rules for the flair |
| r/IndieGaming | https://www.reddit.com/r/IndieGaming/submit | Post the gameplay clip as a video or GIF |
| r/opensourcegames | https://www.reddit.com/r/opensourcegames/submit | Mention the MIT/CC0 licences |
| Hacker News (Show HN) | https://news.ycombinator.com/submit | Title "Show HN: Wordfront – an open-source typing shooter in the browser", URL the game; add a comment on how it's built (Tauri, word difficulty model) |
| Lobsters | https://lobste.rs/ | Needs an invite; skip if you don't have one |

## Directories and lists

| Where | Link | Notes |
| --- | --- | --- |
| AlternativeTo | https://alternativeto.net/software/new/ | List it, then mark it as an alternative to ZType, TypeRacer and Monkeytype |
| Product Hunt | https://www.producthunt.com/posts/new | Launch on a weekday morning, Pacific time |
| awesome-open-source-games | https://github.com/michelpereira/awesome-open-source-games | Needs 40 stars and a repo over 30 days old. Then a pull request adding a line at the bottom of Browser-Based → Arcade |
| Open Source Game List (OSGL) | https://github.com/Trilarion/opensourcegames | Pull request Trilarion/opensourcegames#521 open with `entries/wordfront.md` |
| LibreGameWiki | https://libregamewiki.org/ | Free account, add an article |
| Flathub | https://docs.flathub.org/docs/for-app-authors/submission | Linux store; needs a Flatpak manifest (more work, later) |
