# Tidebound

Tidebound is an original, browser-based island strategy game for up to four
players. Play with friends or fill empty seats with server-controlled bots.
Players gather supplies from numbered islands, chart connected sea routes,
found outposts, upgrade them into cities, and trade with the harbor or one
another across an expanded 37-island map. Its rules follow the classic
base-game structure, adapted to Tidebound's larger board.
The five resources are Wood, Brick, Sheep, Grain, and Stone.

## Run locally

Requires Node.js 20 or newer.

```sh
npm install
npm run dev
```

Open the Vite URL shown in the terminal. The development command starts both
the Vite app and the WebSocket game server for local testing.

## Build and run

```sh
npm run build
npm start
```

The Node server serves the built app and WebSocket endpoint on port `3001` by
default. Set `PORT` to change it. For friends outside your local network,
deploy the built app and Node server to a host that supports WebSocket
connections, then share the public URL and crew code. For a local-network
game, use the machine's LAN address and allow the server port through its
firewall.

## Deploy on Render

The included `render.yaml` configures a Render web service that builds and
serves both the browser app and its WebSocket game server.

1. Push this project to a GitHub repository.
2. In Render, create a Blueprint and connect that repository.
3. Confirm the `tidebound` service settings from `render.yaml` and deploy.
4. Open the public HTTPS URL Render provides, create a crew, and share the URL
   and six-character crew code with friends.

Rooms live in server memory and disappear when the server restarts. This
prototype does not yet include accounts or persistent games.

## Game loop

- The crew captain starts once at least two players have joined and can add
  bots to fill open seats. Each player begins with two spaced outposts, two
  connected free routes, and supplies touching their second starting site.
- On your turn, roll two dice. Matching numbered islands produce supplies for
  adjacent outposts; cities produce two. A resource is not produced if the bank
  cannot supply every player owed that resource.
- A seven makes each player holding more than seven supplies discard half,
  rounded down. Then move the storm, which blocks production and may steal a
  random supply from a rival with a nearby outpost.
- Build a route for 1 Wood and 1 Brick; a connected, spaced outpost for
  1 Wood, 1 Brick, 1 Sheep, and 1 Grain; or upgrade an outpost to a city for
  2 Grain and 3 Stone.
- Buy development cards for 1 Sheep, 1 Grain, and 1 Stone. Knight, Road
  Building, Year of Plenty, and Monopoly cards have their classic effects;
  Victory Point cards remain hidden until they decide the game. Only one
  development card can be played each turn, and a card cannot be played on the
  turn it was bought.
- Bank trading is 4:1 by default, 3:1 at a general harbor, or 2:1 at a matching
  resource harbor. Players can also negotiate direct trades.
- The longest connected route of at least five and the largest army of at
  least three Knights each earn two points. Outposts are worth one point,
  cities two; the first player to ten points wins.

Run the game-server checks with `npm run test:server`.
