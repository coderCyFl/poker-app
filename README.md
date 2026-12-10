# Poker App

Internal poker web app for Cyrus.

- 2-7 NL Single Draw, play chips only, no real money.
- Portrait table UI based on play.phenompoker.com, deep teal theme.
- React / Next.js static export, deployed by GitHub Actions to GitHub Pages.
- Friends join the same table through Firebase Realtime Database project `codercyfl-poker-7984c`. Create room and Join room read and write one room at `/rooms/{code}`. Listing all rooms stays denied. Do not commit Firebase API keys.

## Scripts

- `npm run dev`
- `npm run build`
- `npm test`
