import { randomUUID } from 'node:crypto';

export const RESOURCE_TYPES = ['Wood', 'Brick', 'Sheep', 'Grain', 'Stone'];
export const BUILD_COSTS = {
  route: { Wood: 1, Brick: 1 },
  settlement: { Wood: 1, Brick: 1, Sheep: 1, Grain: 1 },
  city: { Grain: 2, Stone: 3 },
  development: { Sheep: 1, Grain: 1, Stone: 1 },
};

const BOARD_RADIUS = 3;
const RESOURCE_BANK_SIZE = 19;
const DEVELOPMENT_CARDS = [
  ...Array(14).fill('Knight'),
  ...Array(5).fill('Victory Point'),
  ...Array(2).fill('Road Building'),
  ...Array(2).fill('Year of Plenty'),
  ...Array(2).fill('Monopoly'),
];
const HARBOR_TYPES = [
  { type: 'generic' }, { type: 'specific', resource: 'Wood' },
  { type: 'generic' }, { type: 'specific', resource: 'Brick' },
  { type: 'specific', resource: 'Sheep' }, { type: 'generic' },
  { type: 'specific', resource: 'Grain' }, { type: 'generic' },
  { type: 'specific', resource: 'Stone' },
];
const TERRAIN_BAG = [
  'Wood', 'Wood', 'Wood', 'Wood', 'Wood', 'Wood', 'Wood', 'Wood',
  'Brick', 'Brick', 'Brick', 'Brick', 'Brick', 'Brick',
  'Sheep', 'Sheep', 'Sheep', 'Sheep', 'Sheep', 'Sheep', 'Sheep', 'Sheep',
  'Grain', 'Grain', 'Grain', 'Grain', 'Grain', 'Grain', 'Grain', 'Grain',
  'Stone', 'Stone', 'Stone', 'Stone', 'Stone', 'Stone',
  'Lagoon',
];
const NUMBER_BAG = [
  2, 2,
  3, 3, 3, 3,
  4, 4, 4, 4,
  5, 5, 5, 5,
  6, 6, 6, 6,
  8, 8, 8, 8,
  9, 9, 9, 9,
  10, 10, 10, 10,
  11, 11, 11, 11,
  12, 12,
];
const COLORS = ['#d47c61', '#6ba9d5', '#89b76f', '#d2ad54'];
const VICTORY_SCORE = 8;

function shuffle(items, random) {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[other]] = [shuffled[other], shuffled[index]];
  }
  return shuffled;
}

function getHexCorner(q, r, index) {
  const angle = (Math.PI / 180) * (60 * index - 30);
  const x = Math.sqrt(3) * (q + r / 2) + Math.cos(angle);
  const y = 1.5 * r + Math.sin(angle);
  const xKey = Math.round(x * 1000);
  const yKey = Math.round(y * 1000);
  return { id: `v${xKey}_${yKey}`, x: xKey / 1000, y: yKey / 1000 };
}

export function createBoard(random = Math.random) {
  const coordinates = [];
  for (let q = -BOARD_RADIUS; q <= BOARD_RADIUS; q++) {
    for (let r = -BOARD_RADIUS; r <= BOARD_RADIUS; r++) {
      if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= BOARD_RADIUS) {
        coordinates.push({ q, r });
      }
    }
  }

  const resources = shuffle(TERRAIN_BAG, random);
  const numbers = shuffle(NUMBER_BAG, random);
  const nodes = new Map();
  const routes = new Map();
  let numberIndex = 0;
  const tiles = coordinates.map(({ q, r }, id) => {
    const resource = resources[id];
    const corners = Array.from({ length: 6 }, (_, index) => getHexCorner(q, r, index));

    corners.forEach((corner) => {
      let node = nodes.get(corner.id);
      if (!node) {
        node = {
          id: corner.id,
          x: corner.x,
          y: corner.y,
          owner: null,
          level: 0,
          tiles: [],
          neighbors: [],
        };
        nodes.set(corner.id, node);
      }
      node.tiles.push(id);

      const next = corners[(corners.indexOf(corner) + 1) % corners.length];
      const [a, b] = [corner.id, next.id].sort();
      const routeId = `${a}|${b}`;
      if (!routes.has(routeId)) routes.set(routeId, { id: routeId, a, b, owner: null });
    });

    return {
      id,
      q,
      r,
      resource,
      number: resource === 'Lagoon' ? null : numbers[numberIndex++],
      corners: corners.map((corner) => corner.id),
    };
  });

  for (const route of routes.values()) {
    nodes.get(route.a).neighbors.push(route.b);
    nodes.get(route.b).neighbors.push(route.a);
  }

  const boardNodes = [...nodes.values()];
  const coastalRoutes = [...routes.values()]
    .filter((route) => nodes.get(route.a).tiles.length < 3 && nodes.get(route.b).tiles.length < 3)
    .sort((left, right) => {
      const midpoint = (route) => {
        const a = nodes.get(route.a);
        const b = nodes.get(route.b);
        return Math.atan2(a.y + b.y, a.x + b.x);
      };
      return midpoint(left) - midpoint(right);
    });
  const harbors = HARBOR_TYPES.map((harbor, index) => {
    const routeIndex = Math.floor(((index + 0.5) * coastalRoutes.length) / HARBOR_TYPES.length);
    return { ...harbor, nodes: [coastalRoutes[routeIndex].a, coastalRoutes[routeIndex].b] };
  });

  return { tiles, nodes: boardNodes, routes: [...routes.values()], harbors };
}

function newPlayer(id, name, index, isBot = false) {
  return {
    id,
    name,
    isBot,
    color: COLORS[index % COLORS.length],
    connected: true,
    score: 0,
    resources: Object.fromEntries(RESOURCE_TYPES.map((resource) => [resource, 0])),
    pieces: { routes: 0, settlements: 0, cities: 0 },
    developmentCards: [],
    knightsPlayed: 0,
  };
}

export function createRoom(code, host) {
  const player = newPlayer(host.id, host.name, 0);
  const board = createBoard();
  const lagoon = board.tiles.find((tile) => tile.resource === 'Lagoon');
  return {
    code,
    hostId: player.id,
    phase: 'lobby',
    players: [player],
    ...board,
    bank: Object.fromEntries(RESOURCE_TYPES.map((resource) => [resource, RESOURCE_BANK_SIZE])),
    developmentDeck: shuffle(DEVELOPMENT_CARDS, Math.random),
    turnIndex: 0,
    round: 1,
    dice: null,
    hasRolled: false,
    stormTile: lagoon.id,
    awaitingStormMove: false,
    offer: null,
    hasPlayedDevelopmentCard: false,
    longestRoadPlayerId: null,
    largestArmyPlayerId: null,
    awaitingDiscards: {},
    freeRoutesRemaining: 0,
    log: [`${player.name} charted a new expedition.`],
    winnerId: null,
  };
}

export function addPlayer(room, identity) {
  if (room.phase !== 'lobby') throw new Error('This expedition has already started.');
  if (room.players.length >= 4) throw new Error('This crew is full.');
  if (room.players.some((player) => player.id === identity.id)) {
    throw new Error('That player is already in this crew.');
  }

  const player = newPlayer(identity.id, identity.name, room.players.length, identity.isBot === true);
  room.players.push(player);
  room.log.push(`${player.name} joined the crew.`);
  return player;
}

function addBot(room, player) {
  if (room.phase !== 'lobby') throw new Error('Bots can only be added before the game starts.');
  if (room.hostId !== player.id) throw new Error('Only the crew captain can add a bot.');
  const botNumber = room.players.filter((member) => member.isBot).length + 1;
  addPlayer(room, { id: `bot-${randomUUID()}`, name: `Bot ${botNumber}`, isBot: true });
}

function getPlayer(room, playerId) {
  const player = room.players.find((member) => member.id === playerId);
  if (!player) throw new Error('You are not a member of this crew.');
  return player;
}

function getCurrentPlayer(room) {
  return room.players[room.turnIndex];
}

function requireTurn(room, playerId) {
  const player = getPlayer(room, playerId);
  if (room.phase !== 'playing') throw new Error('The expedition is not in progress.');
  if (room.winnerId) throw new Error('This expedition has already ended.');
  if (getCurrentPlayer(room)?.id !== playerId) throw new Error('Wait for your turn.');
  return player;
}

function requireRolled(room) {
  if (!room.hasRolled) throw new Error('Roll the tide before taking an action.');
  if (room.awaitingStormMove) throw new Error('Move the storm before taking another action.');
}

function rollDie(random) {
  return Math.floor(random() * 6) + 1;
}

function canAfford(player, cost) {
  return Object.entries(cost).every(([resource, amount]) => player.resources[resource] >= amount);
}

function pay(room, player, cost) {
  for (const [resource, amount] of Object.entries(cost)) {
    player.resources[resource] -= amount;
    room.bank[resource] = Math.min(RESOURCE_BANK_SIZE, room.bank[resource] + amount);
  }
}

function takeFromBank(room, player, resource, amount) {
  player.resources[resource] += amount;
  room.bank[resource] -= amount;
}

function canConnectRoute(room, playerId, nodeId) {
  const node = room.nodes.find((candidate) => candidate.id === nodeId);
  if (node.owner && node.owner !== playerId) return false;
  if (node.owner === playerId) return true;
  return room.routes.some(
    (route) => route.owner === playerId && (route.a === nodeId || route.b === nodeId),
  );
}

function longestRoadLength(room, playerId) {
  const ownedRoutes = room.routes.filter((route) => route.owner === playerId);
  const routesByNode = new Map();
  for (const route of ownedRoutes) {
    for (const nodeId of [route.a, route.b]) {
      const adjacent = routesByNode.get(nodeId) ?? [];
      adjacent.push(route);
      routesByNode.set(nodeId, adjacent);
    }
  }

  function walk(nodeId, usedRoutes) {
    const node = room.nodes.find((candidate) => candidate.id === nodeId);
    if (usedRoutes.size > 0 && node?.owner && node.owner !== playerId) return usedRoutes.size;
    let longest = usedRoutes.size;
    for (const route of routesByNode.get(nodeId) ?? []) {
      if (usedRoutes.has(route.id)) continue;
      usedRoutes.add(route.id);
      longest = Math.max(longest, walk(route.a === nodeId ? route.b : route.a, usedRoutes));
      usedRoutes.delete(route.id);
    }
    return longest;
  }

  return ownedRoutes.reduce(
    (longest, route) => Math.max(longest, walk(route.a, new Set()), walk(route.b, new Set())),
    0,
  );
}

function chooseAwardHolder(room, values, threshold, currentHolderId) {
  const highest = Math.max(0, ...values.values());
  if (highest < threshold) return null;
  const leaders = [...values.entries()].filter(([, value]) => value === highest).map(([id]) => id);
  if (leaders.includes(currentHolderId)) return currentHolderId;
  return leaders.length === 1 ? leaders[0] : null;
}

function refreshScores(room) {
  const roadLengths = new Map(room.players.map((player) => [player.id, longestRoadLength(room, player.id)]));
  const armySizes = new Map(room.players.map((player) => [player.id, player.knightsPlayed]));
  room.longestRoadPlayerId = chooseAwardHolder(room, roadLengths, 5, room.longestRoadPlayerId);
  room.largestArmyPlayerId = chooseAwardHolder(room, armySizes, 3, room.largestArmyPlayerId);

  for (const player of room.players) {
    const buildings = room.nodes
      .filter((node) => node.owner === player.id)
      .reduce((score, node) => score + node.level, 0);
    player.score = buildings
      + (room.longestRoadPlayerId === player.id ? 2 : 0)
      + (room.largestArmyPlayerId === player.id ? 2 : 0);
  }
}

function finishIfWon(room, activePlayerId) {
  refreshScores(room);
  const winner = room.players.find((player) => player.id === activePlayerId && (
    player.score + player.developmentCards.filter((card) => card.type === 'Victory Point').length >= VICTORY_SCORE
  ));
  if (!winner) return;
  room.phase = 'finished';
  room.winnerId = winner.id;
  room.offer = null;
  room.log.push(`${winner.name} reached ${VICTORY_SCORE} points and won the expedition!`);
}

function startExpedition(room, player) {
  if (room.phase !== 'lobby') throw new Error('The expedition has already started.');
  if (room.hostId !== player.id) throw new Error('Only the crew captain can start the expedition.');
  if (room.players.length < 2) throw new Error('Invite at least one friend before setting sail.');

  const selected = [];
  const placementOrder = [
    ...room.players.map((member) => ({ member, placement: 0 })),
    ...[...room.players].reverse().map((member) => ({ member, placement: 1 })),
  ];
  for (const { member, placement } of placementOrder) {
      const candidates = room.nodes.filter(
        (node) =>
          node.tiles.length === 3 &&
          node.owner === null &&
          node.neighbors.every((neighborId) => !selected.includes(neighborId)),
      );
      if (!candidates.length) throw new Error('Not enough room to place the starting settlements.');
      candidates.sort((left, right) => {
        const score = (node) =>
          selected.length
            ? Math.min(...selected.map((id) => {
                const other = room.nodes.find((candidate) => candidate.id === id);
                return (node.x - other.x) ** 2 + (node.y - other.y) ** 2;
              }))
            : node.x ** 2 + node.y ** 2;
        return score(right) - score(left);
      });

      const node = candidates[0];
      node.owner = member.id;
      node.level = 1;
      member.pieces.settlements++;
      selected.push(node.id);
      const route = room.routes.find(
        (candidate) => (candidate.a === node.id || candidate.b === node.id) && !candidate.owner,
      );
      if (!route) throw new Error('No starting route is available for this outpost.');
      route.owner = member.id;
      member.pieces.routes++;
      if (placement === 1) {
        for (const tileId of node.tiles) {
          const tile = room.tiles[tileId];
          if (tile.resource !== 'Lagoon' && room.bank[tile.resource] > 0) {
            takeFromBank(room, member, tile.resource, 1);
          }
        }
      }
  }
  room.phase = 'playing';
  refreshScores(room);
  room.log.push(`${player.name} began the expedition. Each sailor founded two outposts and two routes.`);
}

function rollForSupplies(room, player, random) {
  if (room.hasRolled) throw new Error('You have already rolled this turn.');
  const dice = [rollDie(random), rollDie(random)];
  room.dice = dice;
  room.hasRolled = true;
  const total = dice[0] + dice[1];

  if (total === 7) {
    room.awaitingStormMove = true;
    room.stormReason = 'seven';
    room.awaitingDiscards = Object.fromEntries(
      room.players
        .map((member) => [member.id, Object.values(member.resources).reduce((sum, amount) => sum + amount, 0)])
        .filter(([, count]) => count > 7)
        .map(([id, count]) => [id, Math.floor(count / 2)]),
    );
    const discardingPlayers = Object.keys(room.awaitingDiscards).length;
    room.log.push(
      discardingPlayers
        ? `${player.name} rolled a 7. Players with more than 7 supplies must discard half before moving the storm.`
        : `${player.name} rolled a 7. Move the storm to a new island.`,
    );
    return;
  }

  const production = new Map(RESOURCE_TYPES.map((resource) => [resource, new Map()]));
  for (const tile of room.tiles) {
    if (tile.number !== total || tile.id === room.stormTile || tile.resource === 'Lagoon') continue;
    for (const nodeId of tile.corners) {
      const node = room.nodes.find((candidate) => candidate.id === nodeId);
      if (node.owner && node.level > 0) {
        const payouts = production.get(tile.resource);
        payouts.set(node.owner, (payouts.get(node.owner) ?? 0) + node.level);
      }
    }
  }
  let produced = 0;
  for (const resource of RESOURCE_TYPES) {
    const payouts = production.get(resource);
    const requested = [...payouts.values()].reduce((sum, amount) => sum + amount, 0);
    if (requested > room.bank[resource]) {
      room.log.push(`The bank ran out of ${resource.toLowerCase()}; no one received it this roll.`);
      continue;
    }
    for (const [playerId, amount] of payouts) {
      takeFromBank(room, getPlayer(room, playerId), resource, amount);
      produced += amount;
    }
  }
  room.log.push(
    `${player.name} rolled a ${total}; ${produced} ${produced === 1 ? 'supply was' : 'supplies were'} gathered.`,
  );
}

function discardResources(room, player, action) {
  const remaining = room.awaitingDiscards[player.id];
  if (!remaining) throw new Error('You do not need to discard supplies.');
  if (!action.cards || typeof action.cards !== 'object') throw new Error('Choose supplies to discard.');
  const cards = Object.fromEntries(RESOURCE_TYPES.map((resource) => [resource, action.cards[resource] ?? 0]));
  if (Object.entries(cards).some(([resource, amount]) =>
    !Number.isInteger(amount) || amount < 0 || amount > player.resources[resource],
  )) {
    throw new Error('Choose a valid number of supplies to discard.');
  }
  if (Object.values(cards).reduce((sum, amount) => sum + amount, 0) !== remaining) {
    throw new Error(`Discard exactly ${remaining} supplies.`);
  }
  for (const [resource, amount] of Object.entries(cards)) {
    player.resources[resource] -= amount;
    room.bank[resource] = Math.min(RESOURCE_BANK_SIZE, room.bank[resource] + amount);
  }
  delete room.awaitingDiscards[player.id];
  room.log.push(`${player.name} discarded ${remaining} supplies.`);
}

function moveStorm(room, player, action, random) {
  if (!room.awaitingStormMove) throw new Error('The storm does not need to move.');
  if (Object.keys(room.awaitingDiscards).length) throw new Error('Wait for all players to discard supplies.');
  const tile = room.tiles.find((candidate) => candidate.id === action.tileId);
  if (!tile) throw new Error('Choose an island for the storm.');
  if (tile.id === room.stormTile) throw new Error('Move the storm to a different island.');

  room.stormTile = tile.id;
  room.awaitingStormMove = false;
  const reason = room.stormReason;
  room.stormReason = null;
  const victims = [...new Set(tile.corners
    .map((nodeId) => room.nodes.find((node) => node.id === nodeId)?.owner)
    .filter((ownerId) => ownerId && ownerId !== player.id))]
    .map((ownerId) => getPlayer(room, ownerId))
    .filter((victim) => RESOURCE_TYPES.some((resource) => victim.resources[resource] > 0));

  if (victims.length) {
    const victim = victims[Math.floor(random() * victims.length)];
    const available = RESOURCE_TYPES.filter((resource) => victim.resources[resource] > 0);
    const resource = available[Math.floor(random() * available.length)];
    victim.resources[resource]--;
    player.resources[resource]++;
    room.log.push(`${player.name} moved the storm and took 1 ${resource.toLowerCase()} from ${victim.name}.`);
  } else {
    room.log.push(`${player.name} moved the storm to the ${tile.resource.toLowerCase()} island.`);
  }
  if (reason === 'knight') room.log.push(`${player.name} played a Knight card.`);
}

function build(room, player, action, free = false) {
  const cost = free ? {} : BUILD_COSTS[action.kind];
  if (!cost) throw new Error('Choose a route, outpost, or city.');
  if (!free && !canAfford(player, cost)) throw new Error(`Not enough supplies to build a ${action.kind}.`);
  if (free && action.kind !== 'route') throw new Error('Only routes can be built for free.');

  if (action.kind === 'route') {
    const route = room.routes.find((candidate) => candidate.id === action.targetId);
    if (!route) throw new Error('Select a route on the map.');
    if (route.owner) throw new Error('That route is already claimed.');
    if (player.pieces.routes >= 15) throw new Error('You have built all 15 routes.');
    if (!canConnectRoute(room, player.id, route.a) && !canConnectRoute(room, player.id, route.b)) {
      throw new Error('A route must connect to one of your outposts or routes.');
    }
    if (!free) pay(room, player, cost);
    route.owner = player.id;
    player.pieces.routes++;
    if (free) room.freeRoutesRemaining--;
    room.log.push(`${player.name} ${free ? 'placed a free route' : 'charted a new sea route'}.`);
    finishIfWon(room, player.id);
    return;
  }

  const node = room.nodes.find((candidate) => candidate.id === action.targetId);
  if (!node) throw new Error('Select a building site on the map.');

  if (action.kind === 'settlement') {
    if (node.owner) throw new Error('That site already has an outpost.');
    if (player.pieces.settlements >= 5) throw new Error('You have built all five outposts.');
    if (node.neighbors.some((neighborId) => room.nodes.find((other) => other.id === neighborId)?.owner)) {
      throw new Error('Leave at least one empty site between outposts.');
    }
    const hasRoute = room.routes.some(
      (route) => route.owner === player.id && (route.a === node.id || route.b === node.id),
    );
    if (!hasRoute) throw new Error('An outpost must connect to one of your routes.');
    pay(room, player, cost);
    node.owner = player.id;
    node.level = 1;
    player.pieces.settlements++;
    room.log.push(`${player.name} founded a new outpost.`);
    finishIfWon(room, player.id);
    return;
  }

  if (node.owner !== player.id || node.level !== 1) {
    throw new Error('Choose one of your outposts to upgrade.');
  }
  if (player.pieces.cities >= 4) throw new Error('You have built all four cities.');
  pay(room, player, cost);
  node.level = 2;
  player.pieces.settlements--;
  player.pieces.cities++;
  room.log.push(`${player.name} upgraded an outpost to a city.`);
  finishIfWon(room, player.id);
}

function getHarborTradeRate(room, player, resource) {
  let rate = 4;
  for (const harbor of room.harbors) {
    if (!harbor.nodes.some((nodeId) => room.nodes.find((node) => node.id === nodeId)?.owner === player.id)) continue;
    if (harbor.type === 'specific' && harbor.resource === resource) return 2;
    if (harbor.type === 'generic') rate = 3;
  }
  return rate;
}

function bankTrade(room, player, action) {
  if (!RESOURCE_TYPES.includes(action.give) || !RESOURCE_TYPES.includes(action.receive)) {
    throw new Error('Choose valid supplies to exchange.');
  }
  if (action.give === action.receive) throw new Error('Choose two different supplies.');
  const rate = getHarborTradeRate(room, player, action.give);
  if (player.resources[action.give] < rate) {
    throw new Error(`You need ${rate} ${action.give.toLowerCase()} to exchange supplies.`);
  }
  if (room.bank[action.receive] < 1) throw new Error(`The bank has no ${action.receive.toLowerCase()} to trade.`);
  player.resources[action.give] -= rate;
  room.bank[action.give] = Math.min(RESOURCE_BANK_SIZE, room.bank[action.give] + rate);
  takeFromBank(room, player, action.receive, 1);
}

function buyDevelopmentCard(room, player) {
  if (!room.developmentDeck.length) throw new Error('No development cards remain.');
  if (!canAfford(player, BUILD_COSTS.development)) throw new Error('Not enough supplies to buy a development card.');
  pay(room, player, BUILD_COSTS.development);
  player.developmentCards.push({
    type: room.developmentDeck.pop(),
    boughtRound: room.round,
  });
  room.log.push(`${player.name} bought a development card.`);
  finishIfWon(room, player.id);
}

function playDevelopmentCard(room, player, action) {
  if (room.awaitingStormMove || Object.keys(room.awaitingDiscards).length) {
    throw new Error('Resolve the storm and any required discards before playing a development card.');
  }
  if (room.hasPlayedDevelopmentCard) throw new Error('You have already played a development card this turn.');
  const cardIndex = player.developmentCards.findIndex(
    (card) => card.type === action.card && card.boughtRound !== room.round,
  );
  if (cardIndex < 0) throw new Error('You cannot play that development card this turn.');
  const card = player.developmentCards[cardIndex];
  if (card.type === 'Victory Point') throw new Error('Victory Point cards are revealed automatically when they win the game.');

  if (card.type === 'Monopoly') {
    if (!RESOURCE_TYPES.includes(action.resource)) throw new Error('Choose a resource for Monopoly.');
    let collected = 0;
    for (const rival of room.players) {
      if (rival.id === player.id) continue;
      collected += rival.resources[action.resource];
      rival.resources[action.resource] = 0;
    }
    player.resources[action.resource] += collected;
    room.log.push(`${player.name} played Monopoly and collected ${collected} ${action.resource.toLowerCase()}.`);
  } else if (card.type === 'Year of Plenty') {
    if (!Array.isArray(action.resources) || action.resources.length !== 2 ||
      action.resources.some((resource) => !RESOURCE_TYPES.includes(resource))) {
      throw new Error('Choose two supplies for Year of Plenty.');
    }
    const requested = Object.fromEntries(RESOURCE_TYPES.map((resource) => [
      resource,
      action.resources.filter((choice) => choice === resource).length,
    ]));
    if (Object.entries(requested).some(([resource, amount]) => room.bank[resource] < amount)) {
      throw new Error('The bank does not have those supplies available.');
    }
    for (const [resource, amount] of Object.entries(requested)) {
      if (amount) takeFromBank(room, player, resource, amount);
    }
    room.log.push(`${player.name} played Year of Plenty.`);
  } else if (card.type === 'Road Building') {
    room.freeRoutesRemaining = Math.min(2, 15 - player.pieces.routes);
    room.log.push(`${player.name} played Road Building.`);
  } else if (card.type === 'Knight') {
    player.knightsPlayed++;
    room.awaitingStormMove = true;
    room.stormReason = 'knight';
    room.log.push(`${player.name} played a Knight. Move the storm to another island.`);
  } else {
    throw new Error('Unknown development card.');
  }

  player.developmentCards.splice(cardIndex, 1);
  room.hasPlayedDevelopmentCard = true;
  finishIfWon(room, player.id);
}

function offerTrade(room, player, action) {
  if (room.offer) throw new Error('Resolve the pending offer before sending another.');
  const target = getPlayer(room, action.toPlayerId);
  const offer = {
    id: randomUUID(),
    fromPlayerId: player.id,
    toPlayerId: target.id,
    give: action.give,
    giveAmount: action.giveAmount,
    receive: action.receive,
    receiveAmount: action.receiveAmount,
  };
  if (target.id === player.id) throw new Error('Choose another player for your offer.');
  if (!RESOURCE_TYPES.includes(offer.give) || !RESOURCE_TYPES.includes(offer.receive)) {
    throw new Error('Choose valid supplies for your offer.');
  }
  if (
    !Number.isInteger(offer.giveAmount) ||
    !Number.isInteger(offer.receiveAmount) ||
    offer.giveAmount < 1 ||
    offer.giveAmount > 4 ||
    offer.receiveAmount < 1 ||
    offer.receiveAmount > 4
  ) {
    throw new Error('Offer amounts must be between 1 and 4.');
  }
  if (offer.give === offer.receive) throw new Error('Choose two different supplies for the trade.');
  if (player.resources[offer.give] < offer.giveAmount) {
    throw new Error(`You do not have enough ${offer.give.toLowerCase()}.`);
  }
  room.offer = offer;
  room.log.push(`${player.name} offered a trade to ${target.name}.`);
}

function respondToOffer(room, player, action) {
  if (room.phase !== 'playing') throw new Error('The expedition is not in progress.');
  const offer = room.offer;
  if (!offer || offer.id !== action.offerId) throw new Error('That offer is no longer available.');
  if (offer.toPlayerId !== player.id) throw new Error('This trade offer is for another player.');
  if (typeof action.accept !== 'boolean') throw new Error('Choose whether to accept or decline.');

  if (action.accept) {
    const sender = getPlayer(room, offer.fromPlayerId);
    if (sender.resources[offer.give] < offer.giveAmount) {
      room.offer = null;
      room.log.push(`${sender.name}'s trade offer expired because they no longer had the supplies.`);
      return;
    }
    if (player.resources[offer.receive] < offer.receiveAmount) {
      throw new Error(`You do not have enough ${offer.receive.toLowerCase()} to accept.`);
    }
    sender.resources[offer.give] -= offer.giveAmount;
    player.resources[offer.give] += offer.giveAmount;
    player.resources[offer.receive] -= offer.receiveAmount;
    sender.resources[offer.receive] += offer.receiveAmount;
    room.log.push(`${sender.name} and ${player.name} completed a trade.`);
  } else {
    room.log.push(`${player.name} declined the trade offer.`);
  }
  room.offer = null;
}

export function applyAction(room, playerId, action, random = Math.random) {
  const player = getPlayer(room, playerId);

  if (action.action === 'start') {
    startExpedition(room, player);
    return;
  }

  if (action.action === 'addBot') {
    addBot(room, player);
    return;
  }

  if (action.action === 'offerReply') {
    respondToOffer(room, player, action);
    return;
  }

  if (action.action === 'discard') {
    discardResources(room, player, action);
    return;
  }

  const activePlayer = requireTurn(room, playerId);
  if (action.action === 'roll') {
    if (room.hasRolled) throw new Error('You have already rolled this turn.');
    if (room.awaitingStormMove) throw new Error('Move the storm before rolling.');
    rollForSupplies(room, activePlayer, random);
    return;
  }
  if (action.action === 'moveStorm') {
    moveStorm(room, activePlayer, action, random);
    return;
  }

  if (action.action === 'playDevelopmentCard') {
    playDevelopmentCard(room, activePlayer, action);
    return;
  }

  if (
    action.action === 'build' &&
    action.kind === 'route' &&
    room.freeRoutesRemaining > 0 &&
    !room.awaitingStormMove
  ) {
    build(room, activePlayer, action, true);
    return;
  }

  requireRolled(room);

  if (action.action === 'build') {
    build(room, activePlayer, action);
    return;
  }
  if (action.action === 'buyDevelopmentCard') {
    buyDevelopmentCard(room, activePlayer);
    return;
  }
  if (action.action === 'trade') {
    bankTrade(room, activePlayer, action);
    room.log.push(`${activePlayer.name} exchanged supplies at the harbor.`);
    return;
  }
  if (action.action === 'offer') {
    offerTrade(room, activePlayer, action);
    return;
  }
  if (action.action === 'end') {
    room.turnIndex = (room.turnIndex + 1) % room.players.length;
    if (room.turnIndex === 0) room.round++;
    room.hasRolled = false;
    room.hasPlayedDevelopmentCard = false;
    room.dice = null;
    room.awaitingStormMove = false;
    room.stormReason = null;
    room.awaitingDiscards = {};
    room.freeRoutesRemaining = 0;
    room.offer = null;
    room.log.push(`${activePlayer.name} ended their turn.`);
    return;
  }

  throw new Error('Unknown action.');
}

export function resolveBotDiscards(room) {
  for (const bot of room.players) {
    const remaining = room.awaitingDiscards[bot.id];
    if (!bot.isBot || !remaining) continue;

    const cards = Object.fromEntries(RESOURCE_TYPES.map((resource) => [resource, 0]));
    let toDiscard = remaining;
    for (const resource of RESOURCE_TYPES) {
      const amount = Math.min(bot.resources[resource], toDiscard);
      cards[resource] = amount;
      toDiscard -= amount;
      if (toDiscard === 0) break;
    }
    applyAction(room, bot.id, { action: 'discard', cards });
  }
}

function botCanConnectRoute(room, playerId, nodeId) {
  const node = room.nodes.find((candidate) => candidate.id === nodeId);
  if (!node || (node.owner && node.owner !== playerId)) return false;
  if (node.owner === playerId) return true;
  return room.routes.some(
    (route) => route.owner === playerId && (route.a === nodeId || route.b === nodeId),
  );
}

function getBotBuildAction(room, bot) {
  if (bot.pieces.cities < 4 && canAfford(bot, BUILD_COSTS.city)) {
    const node = room.nodes.find((candidate) => candidate.owner === bot.id && candidate.level === 1);
    if (node) return { action: 'build', kind: 'city', targetId: node.id };
  }

  if (bot.pieces.settlements < 5 && canAfford(bot, BUILD_COSTS.settlement)) {
    const node = room.nodes.find((candidate) =>
      candidate.owner === null &&
      candidate.neighbors.every((neighborId) => !room.nodes.find((neighbor) => neighbor.id === neighborId)?.owner) &&
      room.routes.some(
        (route) => route.owner === bot.id && (route.a === candidate.id || route.b === candidate.id),
      ),
    );
    if (node) return { action: 'build', kind: 'settlement', targetId: node.id };
  }

  if (bot.pieces.routes < 15 && canAfford(bot, BUILD_COSTS.route)) {
    const route = room.routes.find((candidate) =>
      candidate.owner === null &&
      (botCanConnectRoute(room, bot.id, candidate.a) || botCanConnectRoute(room, bot.id, candidate.b)),
    );
    if (route) return { action: 'build', kind: 'route', targetId: route.id };
  }

  return null;
}

export function playBotTurn(room, random = Math.random) {
  const bot = room.players[room.turnIndex];
  if (room.phase !== 'playing' || !bot?.isBot) return false;

  if (!room.hasRolled) applyAction(room, bot.id, { action: 'roll' }, random);
  resolveBotDiscards(room);
  if (Object.keys(room.awaitingDiscards).length) return false;

  if (room.awaitingStormMove) {
    const candidates = room.tiles
      .filter((tile) => tile.id !== room.stormTile)
      .map((tile) => ({
        tile,
        rivals: new Set(tile.corners
          .map((nodeId) => room.nodes.find((node) => node.id === nodeId)?.owner)
          .filter((ownerId) => ownerId && ownerId !== bot.id)).size,
      }))
      .sort((left, right) => right.rivals - left.rivals);
    applyAction(room, bot.id, { action: 'moveStorm', tileId: candidates[0].tile.id }, random);
  }

  for (let builds = 0; builds < 3 && room.phase === 'playing'; builds++) {
    const action = getBotBuildAction(room, bot);
    if (!action) break;
    applyAction(room, bot.id, action, random);
  }

  if (room.phase === 'playing') applyAction(room, bot.id, { action: 'end' }, random);
  return true;
}
