# KU Mafia – Classroom Multiplayer MVP

A browser-based Mafia game for a classroom Smart TV and 35–50 student phones. The Smart TV uses the host dashboard; the host also joins from a separate phone as a normal player.

## Requirements
- Node.js 20 or newer
- npm
- All devices connected to the same Wi-Fi for a local classroom test, or deploy the app to a public HTTPS host for internet play.

## Run locally

```bash
npm install
npm start
```

Open `http://localhost:3000` on the host computer. For phones on the same Wi-Fi, open `http://YOUR-COMPUTER-LAN-IP:3000`. Allow the Node process through the computer firewall if prompted.

## How to test
1. Open the site on the Smart TV (or a laptop connected to the TV) and create a room.
2. Join from the host's phone using the displayed room code and a separate player name.
3. Join from at least four other phones/browsers.
4. Set the Mafia count and timers, then start the game.
5. Use the TV host controls to start night, day/discussion and voting.

## MVP behavior
- Six-character room codes; up to 60 players per room.
- Unique display names per room.
- One Doctor; configurable Mafia count; remaining players are Villagers.
- Mafia chat is private to living Mafia and available during the night only.
- Mafia target requires a strict majority of living Mafia votes. If no strict majority or a tie occurs when the night resolves, nobody is eliminated.
- Doctor may protect any living player, including themselves. Protection is resolved against the Mafia target.
- Day voting eliminates the unique highest-voted player. A tie means nobody is eliminated.
- Roles are revealed for eliminated players. The final results reveal all roles.
- Host can manually end the game.

## Important limitations before real classroom use
- Rooms and game state are currently stored in server memory. Restarting the server loses active rooms. Use persistent storage before treating this as production-ready.
- Session tokens are stored in browser localStorage. This is suitable for an MVP demo, not a hardened production identity system.
- The host dashboard and player phone are separate sessions. Do not open the host dashboard and player session in the same browser profile if you expect separate identities.
- Host actions are manual in this MVP. Night, discussion and voting timers advance automatically, but host can also control phase transitions.
- For public deployment, configure HTTPS, restrict CORS, add rate limits, validate deployment secrets, persist state, and test reconnect behavior thoroughly.
- Do not use a public room code as a security boundary by itself. Host and player session tokens are also required.

## Deployment architecture
Deploy this Node/Socket.IO app to a host that supports long-lived WebSocket connections (for example, a Node service on Render or Railway). Serve the website and Socket.IO from the same origin. Use HTTPS/WSS. A static-only host is not sufficient for this server.
