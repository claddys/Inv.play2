# Skybreaker in Unity

The browser game is being rebuilt here. This is the first playable part. The browser version in the rest of the repository is unchanged.

## Open it

1. Install **Unity Hub** from unity.com and sign in (the free Personal licence is fine).
2. In the Hub: *Installs > Install Editor* and pick the newest **Unity 6** version marked LTS.
3. Get this repository with **GitHub Desktop** and choose the branch `claude/practical-tesla-fdy6hz`.
4. In the Hub: *Projects > Add > Add project from disk* and pick the folder `unity/Skybreaker` (not the repository folder itself). If the Hub says the project was made with a slightly different version, choose the one you installed.
5. The first opening takes a few minutes. The project then sets itself up and opens the scene `Main`. When the Console says "Skybreaker is ready", press **Play** and click into the game view.

If the setup did not run, use the menu *Skybreaker > Set up project*. If red messages appear in the Console, copy the first one: it is usually the only one that matters.

## Controls

| Key | Action |
|---|---|
| W A S D, mouse | move, look |
| Shift | boost in the air, sprint on the ground |
| Space / C | up / down (Battle Beast: hold Space to charge a leap) |
| Left mouse | punch combo |
| Right mouse or Q | smash dash (Battle Beast: pounce) |
| F or Z | ground slam |
| E | grab and throw: cars, pieces of buildings, pieces of the ground |
| A A / D D | dodge |
| X | walk |
| 1 to 6 | Invincible, Omni-Man, Atom Eve, Allen the Alien, Conquest, Battle Beast |
| R / H / Esc | rebuild the city / hide the help / pause |

## What is in, what is not

In: the whole current city with its 1,503 destructible buildings, collapse and toppling, cars, trees and street furniture, all six heroes with their animations and capes, flight, running, leaping, combat moves, grabbing and throwing, first sound effects.

Not yet: Atom Eve's and Battle Beast's special powers, people and moving traffic, the ten times larger city with regions, space, music, vibration, the invasion and race modes, phone controls, health and enemies.

## For developers

- `Skybreaker/Assets/Skybreaker/Core`: data files and city rules, no Unity code. `Game`: everything else. `Editor`: project setup and texture import settings.
- `tools/export.js` reads models, textures, animations and the city out of the browser game: `THREE_JS=path/to/three.min.js node unity/tools/export.js [world|0,1|2,3|4,5]`.
- `dotnet run --project unity/tests` checks the data and the city rules.
- `dotnet run -c Release --project unity/tests/play` plays the real game code against a small stand-in for Unity and checks movement, destruction and throwing. Give it a folder to also dump views, which `tools/view.js` turns into pictures. It cannot check Unity's own rendering or the shaders.
