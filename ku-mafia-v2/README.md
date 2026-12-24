# KU Mafia V2 — The Village After Dark

A browser-based, real-time Mafia game for a classroom of 5–60 players. Use a Smart TV or laptop for the host dashboard and classmates' phones as player devices. No app installation is needed.

## V2 features

- QR-code room joining and a copyable invite link
- Player profile cards with initials, online status, alive status, and basic lifetime statistics
- Animated private role assignment
- Live player roster and connection status
- Completed-game history and player statistics
- Per-device sound, ambient audio, and animation preferences
- Full-screen Smart TV display
- Eliminated players remain in spectator mode
- Host-configurable night, discussion, voting, and result-reveal timers
- Host announcements broadcast to the room
- Private Mafia chat and majority target voting
- Doctor can protect any living player, including themselves
- Every living player can vote during the day; ties eliminate nobody
- Role reveal on elimination and complete role reveal at game end
- Village wins when all Mafia are eliminated; Mafia wins at parity
- Separate TV host session and ordinary player session on a phone

## Run locally (Windows, macOS, Linux)

1. Install Node.js 20 or newer.
2. Extract this folder.
3. Open a terminal in this folder.
4. Run:

   ```bash
   npm install
   npm start
   ```

5. Open `http://localhost:3000` on the host computer.
6. For phones on the same Wi-Fi, open `http://YOUR-COMPUTER-LAN-IP:3000` or scan the room QR code once the host creates a room. Allow Node.js through the computer firewall on a trusted private network.

For development, use `npm run dev`.

## How to host a class game

1. Open KU Mafia V2 on the classroom Smart TV/laptop and choose **Create room**.
2. The screen displays a six-character code and QR code.
3. Each player scans the QR code or enters the code and their display name.
4. Set the number of Mafia and the phase timers. At least five players are required.
5. Start the game. Each phone receives its own secret role card.
6. Use the host controls on the TV to start night, discussion, and voting, or let the phase timers progress automatically.
7. If the host wants to play, join the room separately from a phone using a different player name.

## Roles and rules

- **Mafia:** privately chat at night and vote for a target. A strict majority of living Mafia votes is required for a target; if no majority is reached before the timer ends, nobody is eliminated that night.
- **Doctor:** protects one living player each night and may protect themselves.
- **Villager:** has no night action and helps identify Mafia during discussion and daytime voting.
- **Day voting:** all living players, including Mafia and Doctor, may cast one vote. A tie means no elimination. Players cannot vote for themselves.
- Eliminated players become spectators and cannot vote or use night actions.

## History and data

Completed-game records and aggregate name-based player statistics are written to `data/history.json`. Back up this file if you want to preserve the local history. The room/game state itself is held in server memory; a server restart ends active rooms. For a public or production deployment, add a managed database and secure HTTPS hosting before using it for important events. A host that uses an ephemeral filesystem may lose `data/history.json` after redeploy/restart; use a persistent disk or database.

## Deployment notes

Deploy the Node.js app as one service that supports long-lived WebSocket connections. Set the start command to `npm start` and use the platform-provided `PORT`. The QR code uses the current site origin, so deploy behind HTTPS and test joining from real iOS/Android devices. Avoid putting real sensitive information in player names or announcements.

## Project structure

```text
ku-mafia-v2/
├── data/
│   └── history.json       # created/updated after completed games
├── public/
│   ├── index.html         # screens and dialogs
│   ├── client.js          # browser UI and Socket.IO client
│   └── style.css          # medieval village theme and responsive layout
├── package.json
├── server.js              # authoritative game rules and real-time server
└── README.md
```

## Important implementation notes

- Game rules are validated on the server; clients cannot assign their own roles or submit actions for another player.
- Session tokens are stored in browser local storage in this starter version. Use trusted devices and HTTPS; a hardened public release should move to secure, HttpOnly session cookies, add rate limiting, and use a persistent database.
- QR generation is loaded from a public QRCode.js CDN. If the classroom network blocks that CDN, players can still join by entering the room code.
- Browser audio is subject to autoplay restrictions. Players may need to tap the page before audio can play.
