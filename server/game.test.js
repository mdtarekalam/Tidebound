import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addPlayer,
  applyAction,
  BUILD_COSTS,
  createBoard,
  createRoom,
  playBotTurn,
  resolveBotDiscards,
  RESOURCE_TYPES,
} from './game.js';

function twoPlayerRoom() {
  const room = createRoom('ABC123', { id: 'host', name: 'Sailor' });
  addPlayer(room, { id: 'guest', name: 'Friend' });
  return room;
}

function stock(player, amount = 20) {
  for (const resource of Object.keys(player.resources)) player.resources[resource] = amount;
}

test('uses only wood, brick, sheep, grain, and stone resources', () => {
  const board = createBoard(() => 0.5);

  assert.deepEqual(RESOURCE_TYPES, ['Wood', 'Brick', 'Sheep', 'Grain', 'Stone']);
  assert.deepEqual(BUILD_COSTS, {
    route: { Wood: 1, Brick: 1 },
    settlement: { Wood: 1, Brick: 1, Sheep: 1, Grain: 1 },
    city: { Grain: 2, Stone: 3 },
    development: { Sheep: 1, Grain: 1, Stone: 1 },
  });
  assert.deepEqual(new Set(board.tiles.map((tile) => tile.resource)), new Set([...RESOURCE_TYPES, 'Lagoon']));
});

test('creates a connected hex board with shared corners and routes', () => {
  const board = createBoard(() => 0.5);

  assert.equal(board.tiles.length, 37);
  assert.equal(board.nodes.length, 96);
  assert.equal(board.routes.length, 132);
  assert.equal(new Set(board.tiles.map((tile) => `${tile.q},${tile.r}`)).size, 37);
  assert.equal(board.tiles.filter((tile) => tile.resource === 'Lagoon').length, 1);
  assert.equal(board.tiles.filter((tile) => tile.number === null).length, 1);
  assert.equal(board.tiles.filter((tile) => tile.number !== null).length, 36);
  assert.ok(board.tiles.every((tile) => tile.corners.length === 6));
  assert.equal(board.harbors.length, 9);
});

test('only the captain starts, and starting outposts are spaced with a resource grant', () => {
  const room = createRoom('ABC123', { id: 'host', name: 'Sailor' });
  assert.throws(() => applyAction(room, 'host', { action: 'start' }), /at least one friend/);

  addPlayer(room, { id: 'guest', name: 'Friend' });
  assert.throws(() => applyAction(room, 'guest', { action: 'start' }), /captain/);
  applyAction(room, 'host', { action: 'start' });

  const occupied = room.nodes.filter((node) => node.owner);
  assert.equal(occupied.length, 4);
  assert.deepEqual(room.players.map((player) => player.score), [2, 2]);
  assert.ok(room.players.every((player) => player.pieces.routes === 2));
  assert.ok(room.players.every((player) => Object.values(player.resources).reduce((sum, amount) => sum + amount, 0) >= 2));
  assert.ok(occupied.every((node) => node.neighbors.every((id) => !room.nodes.find((other) => other.id === id)?.owner)));
});

test('only the captain can add bots to an open crew, up to four players', () => {
  const room = createRoom('ABC123', { id: 'host', name: 'Sailor' });
  addPlayer(room, { id: 'guest', name: 'Friend' });

  assert.throws(() => applyAction(room, 'guest', { action: 'addBot' }), /Only the crew captain/);
  applyAction(room, 'host', { action: 'addBot' });
  applyAction(room, 'host', { action: 'addBot' });

  assert.equal(room.players.length, 4);
  assert.deepEqual(room.players.filter((player) => player.isBot).map((player) => player.name), ['Bot 1', 'Bot 2']);
  assert.throws(() => applyAction(room, 'host', { action: 'addBot' }), /This crew is full/);

  applyAction(room, 'host', { action: 'start' });
  assert.ok(room.players.every((player) => player.score === 2));
});

test('bots discard resources and take their turn automatically', () => {
  const room = createRoom('ABC123', { id: 'host', name: 'Sailor' });
  applyAction(room, 'host', { action: 'addBot' });
  applyAction(room, 'host', { action: 'start' });
  const bot = room.players.find((player) => player.isBot);
  assert.ok(bot);

  bot.resources.Wood = 8;
  const rolls = [0, 0.999];
  applyAction(room, 'host', { action: 'roll' }, () => rolls.shift());
  const botSuppliesBeforeDiscard = Object.values(bot.resources).reduce((sum, amount) => sum + amount, 0);
  const botDiscardCount = room.awaitingDiscards[bot.id];
  resolveBotDiscards(room);
  assert.equal(
    Object.values(bot.resources).reduce((sum, amount) => sum + amount, 0),
    botSuppliesBeforeDiscard - botDiscardCount,
  );
  assert.equal(room.awaitingDiscards[bot.id], undefined);

  const stormTarget = room.tiles.find((tile) => tile.id !== room.stormTile);
  applyAction(room, 'host', { action: 'moveStorm', tileId: stormTarget.id }, () => 0);
  applyAction(room, 'host', { action: 'end' });
  for (const resource of RESOURCE_TYPES) bot.resources[resource] = 20;
  assert.equal(playBotTurn(room, () => 0), true);
  assert.equal(room.turnIndex, 0);
  assert.equal(room.hasRolled, false);
  assert.ok(room.log.some((entry) => entry.includes('Bot 1 ended their turn')));
});

test('the expanded board has enough spaced starting sites for four players', () => {
  const room = createRoom('ABC123', { id: 'host', name: 'Sailor' });
  addPlayer(room, { id: 'guest-1', name: 'Friend 1' });
  addPlayer(room, { id: 'guest-2', name: 'Friend 2' });
  addPlayer(room, { id: 'guest-3', name: 'Friend 3' });

  applyAction(room, 'host', { action: 'start' });

  assert.equal(room.nodes.filter((node) => node.owner).length, 8);
  assert.ok(room.players.every((player) => player.score === 2));
  assert.ok(room.nodes.filter((node) => node.owner).every((node) =>
    node.neighbors.every((id) => !room.nodes.find((other) => other.id === id)?.owner),
  ));
});

test('dice produce for outposts and double for cities while the storm blocks one island', () => {
  const room = twoPlayerRoom();
  applyAction(room, 'host', { action: 'start' });
  const hostNode = room.nodes.find((node) => node.owner === 'host');
  const guestNode = room.nodes.find((node) => node.owner === 'guest');
  assert.ok(hostNode);
  assert.ok(guestNode);
  const hostTile = room.tiles.find((tile) => hostNode.tiles.includes(tile.id) && tile.id !== room.stormTile);
  const guestTile = room.tiles.find((tile) => guestNode.tiles.includes(tile.id) && tile.id !== room.stormTile && tile.id !== hostTile?.id);
  assert.ok(hostTile);
  assert.ok(guestTile);
  hostTile.resource = 'Wood';
  hostTile.number = 2;
  hostNode.level = 2;
  guestTile.resource = 'Grain';
  guestTile.number = 2;
  const hostBefore = room.players[0].resources.Wood;
  const guestBefore = room.players[1].resources.Grain;
  const expectedYield = (playerId, resource) =>
    room.tiles
      .filter((tile) => tile.number === 2 && tile.resource === resource && tile.id !== room.stormTile)
      .flatMap((tile) => tile.corners)
      .reduce((sum, nodeId) => {
        const node = room.nodes.find((candidate) => candidate.id === nodeId);
        return sum + (node.owner === playerId ? node.level : 0);
      }, 0);
  const hostYield = expectedYield('host', 'Wood');
  const guestYield = expectedYield('guest', 'Grain');

  applyAction(room, 'host', { action: 'roll' }, () => 0);

  assert.equal(room.players[0].resources.Wood - hostBefore, hostYield);
  assert.equal(room.players[1].resources.Grain - guestBefore, guestYield);
});

test('a resource is not produced when the bank cannot cover every settlement owed', () => {
  const room = twoPlayerRoom();
  applyAction(room, 'host', { action: 'start' });
  const hostNode = room.nodes.find((node) => node.owner === 'host');
  const tile = room.tiles.find((candidate) => hostNode.tiles.includes(candidate.id) && candidate.id !== room.stormTile);
  tile.resource = 'Wood';
  tile.number = 2;
  room.bank.Wood = 0;
  const before = room.players.map((player) => player.resources.Wood);

  applyAction(room, 'host', { action: 'roll' }, () => 0);

  assert.deepEqual(room.players.map((player) => player.resources.Wood), before);
  assert.ok(room.log.some((entry) => entry.includes('bank ran out of wood')));
});

test('a seven requires moving the storm and can steal a supply from an adjacent rival', () => {
  const room = twoPlayerRoom();
  applyAction(room, 'host', { action: 'start' });
  const guestNode = room.nodes.find((node) => node.owner === 'guest');
  assert.ok(guestNode);
  const targetTileId = guestNode.tiles.find((id) => id !== room.stormTile);
  assert.notEqual(targetTileId, undefined);
  room.players[1].resources.Wood = 1;
  const hostBefore = room.players[0].resources.Wood;

  const diceRolls = [0, 0.999];
  applyAction(room, 'host', { action: 'roll' }, () => diceRolls.shift());
  assert.equal(room.awaitingStormMove, true);
  assert.throws(() => applyAction(room, 'host', { action: 'end' }), /Move the storm/);

  applyAction(room, 'host', { action: 'moveStorm', tileId: targetTileId }, () => 0);
  assert.equal(room.stormTile, targetTileId);
  assert.equal(room.awaitingStormMove, false);
  assert.equal(room.players[0].resources.Wood, hostBefore + 1);
  assert.equal(room.players[1].resources.Wood, 0);
});

test('a seven requires each player with over seven supplies to discard before the storm moves', () => {
  const room = twoPlayerRoom();
  applyAction(room, 'host', { action: 'start' });
  for (const player of room.players) {
    for (const resource of Object.keys(player.resources)) player.resources[resource] = 0;
  }
  room.players[0].resources.Wood = 8;
  room.players[1].resources.Grain = 10;

  const diceRolls = [0, 0.999];
  applyAction(room, 'host', { action: 'roll' }, () => diceRolls.shift());

  assert.deepEqual(room.awaitingDiscards, { host: 4, guest: 5 });
  const targetTileId = room.tiles.find((tile) =>
    tile.id !== room.stormTile && tile.corners.every((nodeId) => !room.nodes.find((node) => node.id === nodeId)?.owner),
  ).id;
  assert.throws(() => applyAction(room, 'host', { action: 'moveStorm', tileId: targetTileId }), /discard supplies/);
  applyAction(room, 'host', { action: 'discard', cards: { Wood: 4 } });
  applyAction(room, 'guest', { action: 'discard', cards: { Grain: 5 } });
  assert.deepEqual(room.awaitingDiscards, {});

  applyAction(room, 'host', { action: 'moveStorm', tileId: targetTileId }, () => 0);
  assert.equal(room.stormTile, targetTileId);
  assert.equal(room.players[0].resources.Wood, 4);
  assert.equal(room.players[1].resources.Grain, 5);
});

test('routes connect settlements and cities upgrade owned outposts', () => {
  const room = twoPlayerRoom();
  applyAction(room, 'host', { action: 'start' });
  applyAction(room, 'host', { action: 'roll' }, () => 0);
  const settlements = room.nodes.filter((node) => node.owner === 'host').map((node) => node.id);
  const targets = room.nodes.filter(
    (node) =>
      node.owner === null &&
      node.neighbors.every((id) => !room.nodes.find((other) => other.id === id)?.owner),
  );
  let path;

  for (const target of targets) {
    const parents = new Map([[target.id, null]]);
    const queue = [target.id];
    for (let index = 0; index < queue.length && !settlements.some((id) => parents.has(id)); index++) {
      const currentId = queue[index];
      const current = room.nodes.find((node) => node.id === currentId);
      for (const neighborId of current.neighbors) {
        const neighbor = room.nodes.find((node) => node.id === neighborId);
        if (parents.has(neighborId) || (neighbor.owner && neighbor.owner !== 'host')) continue;
        parents.set(neighborId, currentId);
        queue.push(neighborId);
      }
    }

    const startId = settlements.find((id) => parents.has(id));
    if (startId) {
      path = [startId];
      let nextId = startId;
      while (nextId !== target.id) {
        nextId = parents.get(nextId);
        path.push(nextId);
      }
      break;
    }
  }

  assert.ok(path);
  const pathRoutes = [];
  for (let index = 0; index < path.length - 1; index++) {
    const [a, b] = [path[index], path[index + 1]].sort();
    pathRoutes.push(room.routes.find((route) => route.a === a && route.b === b));
  }
  assert.ok(pathRoutes.every(Boolean));

  for (const route of pathRoutes) {
    stock(room.players[0]);
    applyAction(room, 'host', { action: 'build', kind: 'route', targetId: route.id });
  }
  assert.ok(pathRoutes.every((route) => route.owner === 'host'));

  const settlementSiteId = path[path.length - 1];
  const settlementSite = room.nodes.find((node) => node.id === settlementSiteId);
  assert.ok(settlementSite);
  stock(room.players[0]);
  applyAction(room, 'host', { action: 'build', kind: 'settlement', targetId: settlementSiteId });
  assert.equal(settlementSite.owner, 'host');
  assert.equal(room.players[0].score, 5);

  stock(room.players[0]);
  applyAction(room, 'host', { action: 'build', kind: 'city', targetId: settlementSiteId });
  assert.equal(settlementSite.level, 2);
  assert.equal(room.players[0].score, 6);
  assert.equal(room.players[0].pieces.cities, 1);
});

test('player trade offers are accepted by the named recipient and exchange supplies', () => {
  const room = twoPlayerRoom();
  applyAction(room, 'host', { action: 'start' });
  applyAction(room, 'host', { action: 'roll' }, () => 0);
  room.players[0].resources.Wood = 2;
  room.players[0].resources.Grain = 0;
  room.players[1].resources.Wood = 0;
  room.players[1].resources.Grain = 1;
  applyAction(room, 'host', {
    action: 'offer',
    toPlayerId: 'guest',
    give: 'Wood',
    giveAmount: 2,
    receive: 'Grain',
    receiveAmount: 1,
  });
  const offerId = room.offer.id;

  applyAction(room, 'guest', { action: 'offerReply', offerId, accept: true });

  assert.equal(room.players[0].resources.Wood, 0);
  assert.equal(room.players[0].resources.Grain, 1);
  assert.equal(room.players[1].resources.Wood, 2);
  assert.equal(room.players[1].resources.Grain, 0);
  assert.equal(room.offer, null);
});

test('development cards cannot be played on the turn they are bought', () => {
  const room = twoPlayerRoom();
  applyAction(room, 'host', { action: 'start' });
  applyAction(room, 'host', { action: 'roll' }, () => 0);
  stock(room.players[0]);
  room.developmentDeck = ['Knight'];

  applyAction(room, 'host', { action: 'buyDevelopmentCard' });
  assert.equal(room.players[0].developmentCards[0].type, 'Knight');
  assert.throws(
    () => applyAction(room, 'host', { action: 'playDevelopmentCard', card: 'Knight' }),
    /cannot play that development card this turn/,
  );

  applyAction(room, 'host', { action: 'end' });
  applyAction(room, 'guest', { action: 'roll' }, () => 0);
  applyAction(room, 'guest', { action: 'end' });
  applyAction(room, 'host', { action: 'playDevelopmentCard', card: 'Knight' });
  assert.equal(room.players[0].knightsPlayed, 1);
  assert.equal(room.awaitingStormMove, true);
  assert.equal(room.players[0].developmentCards.length, 0);
  assert.throws(() => applyAction(room, 'host', { action: 'roll' }), /Move the storm/);
});

test('Monopoly and Year of Plenty move resources without minting bank cards', () => {
  const monopolyRoom = twoPlayerRoom();
  applyAction(monopolyRoom, 'host', { action: 'start' });
  monopolyRoom.players[0].developmentCards.push({ type: 'Monopoly', boughtRound: 0 });
  monopolyRoom.players[1].resources.Grain = 3;
  const hostGrain = monopolyRoom.players[0].resources.Grain;
  applyAction(monopolyRoom, 'host', {
    action: 'playDevelopmentCard',
    card: 'Monopoly',
    resource: 'Grain',
  });
  assert.equal(monopolyRoom.players[1].resources.Grain, 0);
  assert.equal(monopolyRoom.players[0].resources.Grain, hostGrain + 3);

  const plentyRoom = twoPlayerRoom();
  applyAction(plentyRoom, 'host', { action: 'start' });
  plentyRoom.players[0].developmentCards.push({ type: 'Year of Plenty', boughtRound: 0 });
  const stoneBefore = plentyRoom.players[0].resources.Stone;
  const stoneBank = plentyRoom.bank.Stone;
  applyAction(plentyRoom, 'host', {
    action: 'playDevelopmentCard',
    card: 'Year of Plenty',
    resources: ['Stone', 'Stone'],
  });
  assert.equal(plentyRoom.players[0].resources.Stone, stoneBefore + 2);
  assert.equal(plentyRoom.bank.Stone, stoneBank - 2);
});

test('Road Building places two connected routes without charging resources', () => {
  const room = twoPlayerRoom();
  applyAction(room, 'host', { action: 'start' });
  room.players[0].developmentCards.push({ type: 'Road Building', boughtRound: 0 });
  const woodBefore = room.players[0].resources.Wood;
  const brickBefore = room.players[0].resources.Brick;
  applyAction(room, 'host', { action: 'playDevelopmentCard', card: 'Road Building' });

  for (let routeCount = 0; routeCount < 2; routeCount++) {
    const target = room.routes.find((route) =>
      !route.owner &&
      [route.a, route.b].some((nodeId) => room.nodes.find((node) => node.id === nodeId)?.owner === 'host'),
    );
    assert.ok(target);
    applyAction(room, 'host', { action: 'build', kind: 'route', targetId: target.id });
  }

  assert.equal(room.freeRoutesRemaining, 0);
  assert.equal(room.players[0].pieces.routes, 4);
  assert.equal(room.players[0].resources.Wood, woodBefore);
  assert.equal(room.players[0].resources.Brick, brickBefore);
});

test('the first player to ten public points wins immediately', () => {
  const room = twoPlayerRoom();
  applyAction(room, 'host', { action: 'start' });
  applyAction(room, 'host', { action: 'roll' }, () => 0);
  const outpost = room.nodes.find((node) => node.owner === 'host' && node.level === 1);
  assert.ok(outpost);
  for (const node of room.nodes.filter((candidate) => candidate.owner === null).slice(0, 7)) {
    node.owner = 'host';
    node.level = 1;
  }
  stock(room.players[0]);

  applyAction(room, 'host', { action: 'build', kind: 'city', targetId: outpost.id });

  assert.equal(room.phase, 'finished');
  assert.equal(room.winnerId, 'host');
  assert.equal(room.players[0].score, 10);
});

test('harbor exchanges enforce costs and turn advancement resets turn flags', () => {
  const room = twoPlayerRoom();
  applyAction(room, 'host', { action: 'start' });
  applyAction(room, 'host', { action: 'roll' }, () => 0);
  room.players[0].resources.Wood = 4;
  const grainBefore = room.players[0].resources.Grain;
  applyAction(room, 'host', { action: 'trade', give: 'Wood', receive: 'Grain' });

  assert.equal(room.players[0].resources.Wood, 0);
  assert.equal(room.players[0].resources.Grain, grainBefore + 1);
  applyAction(room, 'host', { action: 'end' });
  assert.equal(room.players[room.turnIndex].id, 'guest');
  assert.equal(room.round, 1);
  assert.equal(room.hasRolled, false);
  assert.throws(() => applyAction(room, 'host', { action: 'roll' }), /Wait for your turn/);
  applyAction(room, 'guest', { action: 'roll' }, () => 0);
  applyAction(room, 'guest', { action: 'end' });
  assert.equal(room.round, 2);
});

test('a general harbor improves bank trades to three supplies for one', () => {
  const room = twoPlayerRoom();
  applyAction(room, 'host', { action: 'start' });
  applyAction(room, 'host', { action: 'roll' }, () => 0);
  const harbor = room.harbors.find((candidate) => candidate.type === 'generic');
  room.nodes.find((node) => node.id === harbor.nodes[0]).owner = 'host';
  room.players[0].resources.Wood = 3;
  const grainBefore = room.players[0].resources.Grain;

  applyAction(room, 'host', { action: 'trade', give: 'Wood', receive: 'Grain' });

  assert.equal(room.players[0].resources.Wood, 0);
  assert.equal(room.players[0].resources.Grain, grainBefore + 1);
});
