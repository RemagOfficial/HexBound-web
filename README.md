# [HexBound - Hex-Grid Strategy Simulation](https://remagofficial.github.io/HexBound-web/)

Hexbound is a browser-based, high-performance strategy game and simulation engine inspired by classic hex-grid board games. Built using vanilla JavaScript and HTML5 Canvas, it features a robust AI system, dynamic board generation, and a fully automated "Only Bots" mode for theoretical game analysis. All game results are permanently archived in your browser's **Vault of Records**.

## 🚀 Quick Start

1.  Open [index.html](index.html) in any modern web browser.
2.  Choose your game mode from the **Main Menu**:
    *   **Standard**: Classic hex-grid setup with a fixed board size.
    *   **Battle Royale**: A high-stakes survival mode where the board shrinks toward the center until only a final "safe zone" remains.
    *   **Expanding Board (Experimental)**: A survival-mode where the map grows radially over time until it reaches a massive scale, followed by environmental decay.
    *   **5D Multiverse**: A temporal strategy mode where 7-rolls can branch the timeline into parallel boards. Win by holding a majority of the timelines across the multiverse.
    *   **Combo** *(solo only)*: Fuse several modes into one run — e.g. **5D + Battle Royale** or **5D + Expanding Board**. (Battle Royale and Expanding cannot be combined.)
3.  Configure your session in the **Setup Menu**:
    *   **AI Opponents**: Play with up to 37 AI players (38 players total).
    *   **Board Size**: Small (7 hexes), Standard (19 hexes), Large (37 hexes), Extra Large (61 hexes), Colossal (91 hexes), or **Hell (1141 hexes)**.
    *   **Mode-Specific Settings**: Different game modes (Battle Royale, Expanding Board) have additional sub-settings like shrink/expansion rates and hazard chances (see detailed sections below).
    *   **AI Difficulty**: Choose from **Beginner** (Slow/Random), **Skilled** (Balanced), or **Master** (Aggressive/Strategic).
    *   **Win Points**: Set target scores from **3 to 25** (Standard) or **14 to 30** (Expanding Board) to suit your desired playtime.
    *   **Multi-Robber Mode**: Enable this to start every desert with a robber. Requires a two-phase selection (Pick Robber -> Pick Destination).
    *   **Private Match**: (Multiplayer) Hide your match from the public game browser.
    *   **Only Bots Mode (Auto-Battle)**: Toggle this to watch a fully automated simulation.
    *   **Friendly Robber (Safe at 2 pts)**: Protect new players from being robbed early.
4.  Click **Start Game** to begin the match.

## 🎮 Controls

*   **🖱️ Pan**: Click and drag (Desktop) or **One-Finger Drag** (Mobile) to move the board.
*   **🔍 Zoom**: Use the **Mouse Wheel** (Desktop) or **Pinch-to-Zoom** (Mobile) to scale the board. Supports extreme wide-angle viewing (**0.05x**) for massive maps.
*   **🛠️ Build**: Click **Vertices** to build Settlements/Cities and **Edges** to build Roads. Valid locations pulse with cyan/gold highlights after your roll.
*   **🎲 Actions**: Use the control bar to **Roll Dice**, **End Turn**, or perform **Trades**. Note: If you have "Free Roads" pending from a Development Card, you must use them all before ending your turn.
*   **✨ UI Feedback**: A pulsing **"YOUR TURN"** indicator appears when you are active. Be warned: refreshing or leaving mid-game counts as a loss and will be recorded in your statistics.

## 🔥 Battle Royale Mode

In this mode, the board is your greatest enemy. Players must race toward the center while the outer rings are systematically destroyed.

### 1. The Shrink
After a short grace period, the board's radius decreases every few rotations. Any hex outside the new radius is permanently removed along with all structures built upon it.

### 2. Survival Rules
*   **Safe Zone**: The board stops shrinking at a radius of **2** (the center 19 hexes). This perimeter is clearly marked by a gold dashed boundary.
*   **Initial Placement**: Players are forced to start in the **outer 4 rings**, making the migration toward the center a core part of the strategy.
*   **Higher Stakes Discarding**: To accommodate longer travel times, the discard limit is raised (default **16 cards**) instead of the standard 7.
*   **Elimination**: If a player loses all their structures to the encroaching void, they are immediately eliminated from the game.
*   **Bot Strategy**: AI opponents in this mode will "sprint" toward the safe zone and enter a holding pattern once secure, saving resources to rebuild if they are forced back to the edge.

### 3. Setup & Settings
*   **Shrink Frequency**: Control how often the board's radius decreases (typically 3 rotations).
*   **Grace Period**: Set initial turns where the board remains stable before shrinking begins.
*   **Discard Limit**: The default discard limit is raised (default **16 cards**) to help players hoard resources while migrating.

## 🏝 Expanding Board (Experimental Mode)

This mode transforms the game into a survival-horror strategy where the very ground beneath your feet can perish.

### 1. Radial Growth
The board begins at a tiny radius of **2** and expands outward every few rotations. The new hexes are generated with weighted resource distributions and randomized number tokens based on their distance from the center.

### 2. World Death & Desertification
*   **Expansion Cap**: Growth stops permanently at **Radius 25**.
*   **Clumped Hazards**: New hexes have a chance to be **Deserts** from the start, controlled by user sliders.
*   **The Wither**: Existing tiles have a chance to "wither" into Deserts, especially once the board stops growing. The rate of decay accelerates over time, increasing its probability and frequency.
*   **Live Analytics**: The UI displays real-time **Radius** and **Desert Percentage** metrics.

### 3. Player Elimination
*   **Soft-Lock Detection**: Players are automatically eliminated if they lose all viable resource sources (bordered by deserts), have no building materials, and no way to trade for help.
*   **Total Defeat**: If the environment wins (everyone is eliminated before reaching the VP goal), the game concludes with a special **"THE DESERT WINS!"** victory screen in a sandy orange theme.
*   **The Survival Challenge**: If you are the last player remaining, you must still reach the target score to win. If the desert consumes your last resources before you hit the limit, you will also be eliminated, resulting in a **Total Defeat**.

### 4. End-Game Visualization
For both singleplayer and multiplayer matches, a **Desertification Trend Graph** is displayed on the victory screen, tracking the world's decline from the first rotation to the final turn. Guests in synchronized matches will see the same trend data as the host.

### 5. Setup & Settings
*   **Expansion Frequency**: How often the board grows radially (default 2 rotations).
*   **Hazard Sliders**: Customize the **New Hex Desert Chance** (probability a new hex is a desert) and **Tile Decay (Wither) Chance** (probability an existing hex turns into a desert).

## 🌌 5D Multiverse (Temporal Strategy)

The most advanced mode in HexBound, where time itself is part of the board. Every 7-roll risks fracturing reality into parallel timelines you must play and conquer at once.

### 1. Branching Timelines
When a **7** is rolled, the robber still moves and steals as normal, but instead of forcing hand discards the timeline may **fracture**: a perfect clone of the current board branches off and runs in parallel. Whether it splits is governed by the configurable **Fracture Chance** slider (20–100%), so a 7 can either echo harmlessly or spawn a whole new board. Both timelines then continue side by side and every player acts on each.

### 2. Per-Board Dice
Each timeline rolls **its own dice** independently during your sub-turn on that board — the *turn* is global (every player acts on every live board in lockstep before the clock advances), but the numbers are not. So on the same turn one board may roll an 8 and pay out resources while a parallel board rolls a 4, making each timeline diverge with its own luck and economy.

### 3. Development Cards Are Offline
The 5D meta layer overrides the base game: **development cards are disabled** and a 7 never triggers hand discards. Survival is about board control across the multiverse, not card luck.

### 4. Victory Condition (Greater Majority)
Victory points are tracked per board. Whenever a player reaches the target score on a board, that timeline **crystallizes (freezes)** in their name. The Multiverse is conquered by the first player to hold a **strict majority of all timelines** (`floor(N/2)+1`). Because it counts against the total number of timelines, every fracture you let happen raises the bar — you must control the board count, not just win a few races.

### 5. Unified Multiverse View
5D uses a single **timeline-tree view** rather than a separate per-board screen. Every past turn is a node on its branch (a full board preview once you zoom in), live boards are ringed so the active ones stay findable at any zoom, and **curved connectors** show exactly where reality forked. Click a node to focus and take control of that board.
*   **Temporal Portals / Cross-Dimension Strikes**: When moving a robber you can send it through a portal into another active board — and at higher AI difficulty, bots launch **cross-dimension strikes** that fracture a rival timeline outright.

### 6. Setup & Constraints
*   **Scale**: 5D honours the **Board Size** selector (any radius) and the full player-count range; larger boards simply branch into more (bigger) clones.
*   **Timeline Count**: Effectively uncapped — the tree grows as far as your fracture rolls take it, with the oldest turns collapsed into compact summary badges to protect memory.

## 🔀 Combo Modes (5D + Battle Royale / Expanding) [NEW]

Select **Combo** in the solo game-mode menu, then tick any mix of **5D Multiverse**, **Battle Royale** and **Expanding Board** to fuse their rules into a single run (solo only).

*   **5D + Battle Royale**: Every timeline shrinks toward the centre on the BR schedule. A board crystallizes when a survivor seizes the shrunken core (or is the last one standing), and that frozen timeline then counts toward the multiverse majority.
*   **5D + Expanding Board**: Each timeline grows radially on its own schedule while the tree fractures. Past boards are drawn at their true, smaller historical size — only the live board has grown.
*   **5D owns the rulebook**: Wherever the modes disagree, the 5D meta layer wins — no forced 7 discards and development cards stay disabled — while the wrapped mode's board lifecycle (shrink/grow) still runs on every timeline.
*   **Battle Royale ⚔ Expanding are mutually exclusive**: Shrinking and growing are opposite forces that would cancel each other out, so the menu refuses to let you tick both at once.


## 📊 Vault of Records (Stats Tracking)

HexBound features a comprehensive, persistent career tracking system stored locally in your browser. Access it via the **Game Stats** button on the main menu.

### 1. Unified Career Tracking
The **Vault of Records** automatically captures data from every completed game, including:
*   **Performance Metrics**: Total Games, Wins, Losses, and Win Rate.
*   **Infrastructure Stats**: Total number of **Settlements**, **Cities**, and **Roads** built.
*   **Strategic Stats**: Number of **Development Cards** used across your career.
*   **Efficiency**: Average **Turns per Game** and **Average Victory Points** achieved.

### 2. Breakdown Sections
The dashboard is split into 5 categories to help you analyze your playstyle:
*   **All Modes**: Your total career lifetime stats.
*   **Singleplayer vs Multiplayer**: Compare your dominance against AI bots vs real human opponents.
*   **Standard vs Expanding Board**: Track separate records for classic games and Expanding Board survival matches.

## 🌐 Multiplayer (Online Sync)

HexBound supports **Real-Time Multiplayer** across different browsers using Google Firebase. 

### 1. Connecting
*   **Host a Match**: Select **Multiplayer** -> **Host Game**. Enter your character name, a unique **Match ID** (e.g., `cool-room-123`), and configure the board settings. Once in the **Lobby**, wait for players to join and then click **Start Game**.
*   **Join a Match**: Select **Multiplayer** -> **Join Game**. Enter your character name and the exact match code from the host. You'll be connected to the lobby instantly.
*   **Game Browser**: Instead of typing a code, you can use the **Refresh List** button in the Join menu. This displays a list of active public matches, including the **Host's Name**, the **Game Mode**, and the current **Player Count**. To keep the experience efficient, the list only updates when manually refreshed.
*   **Multiplayer Expansion**: In **Expanding Board** mode, the board grows and rotations are tracked globally. Even if the first player (Host) is eliminated, the board will continue to grow correctly as the turn cycle wraps around.
*   **Persistent Names**: Your preferred username is saved and synchronized across all menus automatically.
*   **Abandon Game**: If the Host abandons, the match is deleted from the server and all guests are returned to the menu. 

### 2. Synchronization Architecture
*   **Efficiency**: The engine uses a **1.5s Debounce** for non-critical writes (like building roads). This groups multiple moves into a single database write to stay within Firestore free-tier limits.
*   **Immediate Sync**: Critical actions like **Roll Dice** and **End Turn** are pushed instantly to ensure a smooth turn-based transition.

### 3. Local Setup (CORS Bypass)
*   To support the `file://` protocol without CORS errors, the game uses `firebase-config.js`. 
*   Simply update the global `window.hexboundFirebaseConfig` object in that file with your own Firebase project credentials to enable multiplayer on your local machine.

## 🏆 Game Mechanics

### 1. Building & Scoring
*   **Turn Tracking**: Every game features a **"Turns"** counter in the top-right HUD. A turn represents one full **Rotation** through all active players.
*   **Settlement (1 VP)**: Costs 1 Wood, 1 Brick, 1 Sheep, 1 Wheat.
*   **City (2 VP)**: Costs 3 Ore, 2 Wheat (Upgrades an existing Settlement).
*   **Roads**: Costs 1 Wood, 1 Brick. Used to expand your reach.
*   **Development Cards**: Costs 1 Ore, 1 Sheep, 1 Wheat. Bought at random.
*   **Longest Road (+2 VP)**: Awarded to the player with the longest continuous path (min 5).
*   **Largest Army (+2 VP)**: Awarded to the player who has played the most Knight cards (min 3).

### 2. Trading & Ports
*   **Bank Trade**: Trade resources at the bank (default 4:1). Rate improves to 3:1 (Generic Port) or 2:1 (Specialized Port).
*   **Bank Scarcity**: The bank has a limited supply (19-24 per resource). If a resource is depleted, rolls will not distribute it until cards are returned!
*   **Player Trade**: Propose custom trades to AI or Human opponents. 
*   **Multiplayer Trading**: Proposing a trade to a human player in a synced match triggers a real-time modal on their screen with a countdown timer.

### 3. Expansion Mechanics (5-38 Players)
*   **Dynamic Scaling**: The deck size and bank resources automatically scale to support up to 38 players.
    *   **Bank Resources**: Up to 200 per type for "Hell" games.
    *   **Dev Deck**: Up to 100+ Knight cards to manage dozens of active robbers.
*   **Hell Mode (Radius 19)**: A massive 1,141-hex battlefield designed for target scores up to 100 VP. Includes ultra-wide camera support (**0.05x zoom**) to maintain perspective. *Note: Playing with the full 38 players is a chaotic endurance test and may take several real-world days to conclude.*
*   **Multi-Robbers**: Every desert starts with a robber. Players must first select which robber to move, then choose its destination.
*   **Development Cards**: 
    *   **Knight**: Move one of the many Robbers and steal from an adjacent player.
    *   **Progress Cards**: Road Building (2 free roads), Year of Plenty/Invention (2 resources), and Monopoly (Take all resources of one type from others).
    *   **Victory Points**: Hidden +1 VP cards. Increase to 20+ cards on giant maps.

### 4. The Robber & Manual Discarding
*   **Rolling a 7**: Pauses the game for a special phase:
    *   **Manual Discard**: Any player (human or AI) with more than 7 cards (or 16 in Battle Royale) must select exactly half of their hand to lose.
    *   **Move Robber**: The current player moves the grey Robber to block a hex from producing resources.
    *   **Steal**: The current player chooses an opponent on that hex to steal 1 random resource from.
*   **Friendly Robber**: When enabled, the Robber cannot target players with 2 VP or fewer.

### 5. AI Strategy Tiers
*   **Beginner**: Slow, random, and might "forget" to build roads.
*   **Skilled**: Managed expansion and sensible trading.
*   **Master**: Aggressive expansion, strategic card hoarding, and ruthless road-blocking.

## ✨ Advanced Features

*   **Integrated Logo Branding**: The main menu and in-game HUD now feature official branding from the `assets/` folder.
*   **Toast Notification System**: Replaced intrusive alerts and technical console errors with a clean, animated toast notification system for game status and error reporting.
*   **Fixed Resource Ordering**: Resources in the Action Panel and Bank Stock are always sorted by type (Wood, Brick, Sheep, Wheat, Ore) for better muscle memory.
*   **Mobile-First Safe Area Support**: Added `env(safe-area-inset-bottom)` support to ensure UI controls never collide with Android navigation buttons or iOS home bars.
*   **Sync-Ready Usernames**: Names typed in any menu field are automatically saved to `localStorage` and synced across all setup screens.
*   **Fixed Centered Modals**: A reconstructed UI ensures all trade, discard, and robber menus are centered and accessible on any device.
*   **Victory Screen**: Once a player reaches the target score, a dedicated victory panel appears with options to **Replay** (same settings) or start a **New Game**.

## 🛠 Technical Overview

*   **Classic-Script Engine (no bundler)**: The core game logic and canvas rendering live in a single high-performance `main.js`, loaded as a plain `<script>` (no ES modules) so the game runs straight from `file://` and static hosting without a build step. The 5D Multiverse engine is a sibling classic script, `logic/fifthDimension.js`, that shares global scope with `main.js`.
*   **Core Backend**: Firebase Firestore for real-time state synchronization.
*   **Language**: Vanilla JavaScript (ES6+), HTML5 Canvas, CSS Flexbox/Grid.
*   **Coordinates**: Axial $(q, r)$ math for grid operations.
*   **Rendering**: Camera system supporting infinite panning and 0.3x to 3.0x zoom; the 5D unified view renders every timeline board through the same shared renderer at a per-node scale.
*   **Scaling**: Responsive scaling logic that adjusts the HUD and interaction thresholds for mobile vs. desktop viewports.

## 🚀 Hosting & Local Development

*   **GitHub Pages (how the game is served)**: The repo is hosted directly from the repository root, so **only the files the page loads are committed** — `index.html`, `main.js`, `firebase-config.js`, `logic/`, `assets/` and `README.md`. Everything else (dependencies, the test harness, dev tooling) is listed in `.gitignore` and stays out of the published site.
*   **Required runtime files**: `index.html` loads `firebase-config.js`, `logic/fifthDimension.js` and `main.js` in that order — do not move or gitignore any of them or the game will 404 on load.
*   **Run locally**: `npm install` then `npm start` serves the game at `http://localhost:8080` (via `http-server`), or simply open `index.html` directly.
*   **Headless test gate**: `npm run test:5d` (or `node tests/sim5d.js`) runs the deterministic 5D/combo simulation suite. The `tests/` folder is dev-only and intentionally not published.

---
*Created with focus on clean logic and modular design.*
