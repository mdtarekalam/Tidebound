import { useEffect, useRef, useState } from 'react';
import './App.css';

type Resource = 'Wood' | 'Brick' | 'Sheep' | 'Grain' | 'Stone';
type TileResource = Resource | 'Lagoon';
type Phase = 'lobby' | 'playing' | 'finished';
type BuildKind = 'route' | 'settlement' | 'city';
type DevelopmentCardType = 'Knight' | 'Victory Point' | 'Road Building' | 'Year of Plenty' | 'Monopoly';
type DevelopmentCard = { type: DevelopmentCardType; boughtRound: number };

type Player = {
  id: string;
  name: string;
  isBot: boolean;
  color: string;
  connected: boolean;
  score: number;
  resources: Record<Resource, number>;
  pieces: { routes: number; settlements: number; cities: number };
  developmentCards: DevelopmentCard[];
  developmentCardCount: number;
  knightsPlayed: number;
};

type Tile = {
  id: number;
  q: number;
  r: number;
  resource: TileResource;
  number: number | null;
  corners: string[];
};

type BoardNode = {
  id: string;
  x: number;
  y: number;
  owner: string | null;
  level: 0 | 1 | 2;
  tiles: number[];
  neighbors: string[];
};

type Route = { id: string; a: string; b: string; owner: string | null };
type Harbor = { type: 'generic' | 'specific'; resource?: Resource; nodes: string[] };
type TradeOffer = {
  id: string;
  fromPlayerId: string;
  toPlayerId: string;
  give: Resource;
  giveAmount: number;
  receive: Resource;
  receiveAmount: number;
};

type Room = {
  code: string;
  hostId: string;
  phase: Phase;
  players: Player[];
  tiles: Tile[];
  nodes: BoardNode[];
  routes: Route[];
  harbors: Harbor[];
  bank: Record<Resource, number>;
  developmentDeckCount: number;
  turnIndex: number;
  round: number;
  dice: [number, number] | null;
  hasRolled: boolean;
  stormTile: number;
  awaitingStormMove: boolean;
  stormReason: 'seven' | 'knight' | null;
  awaitingDiscards: Record<string, number>;
  freeRoutesRemaining: number;
  hasPlayedDevelopmentCard: boolean;
  longestRoadPlayerId: string | null;
  largestArmyPlayerId: string | null;
  offer: TradeOffer | null;
  log: string[];
  winnerId: string | null;
};

type ServerMessage =
  | { type: 'state'; room: Room; playerId: string }
  | { type: 'error'; message: string };
type ConnectMessage =
  | { type: 'create'; name: string }
  | { type: 'join'; name: string; code: string }
  | { type: 'rejoin'; code: string; playerId: string };

const RESOURCES: Resource[] = ['Wood', 'Brick', 'Sheep', 'Grain', 'Stone'];
const RESOURCE_META: Record<Resource, { icon: string; color: string }> = {
  Wood: { icon: '🌲', color: '#638d54' },
  Brick: { icon: '🧱', color: '#b66b4c' },
  Sheep: { icon: '🐑', color: '#88a95c' },
  Grain: { icon: '🌾', color: '#c69a37' },
  Stone: { icon: '🪨', color: '#858b90' },
};
const TILE_META: Record<TileResource, { icon: string; label: string; color: string }> = {
  Wood: { ...RESOURCE_META.Wood, label: 'FOREST' },
  Brick: { ...RESOURCE_META.Brick, label: 'HILLS' },
  Sheep: { ...RESOURCE_META.Sheep, label: 'PASTURE' },
  Grain: { ...RESOURCE_META.Grain, label: 'FIELDS' },
  Stone: { ...RESOURCE_META.Stone, label: 'MOUNTAINS' },
  Lagoon: { icon: '✦', label: 'LAGOON', color: '#4e9caa' },
};
const BUILD_COSTS: Record<BuildKind, Partial<Record<Resource, number>>> = {
  route: { Wood: 1, Brick: 1 },
  settlement: { Wood: 1, Brick: 1, Sheep: 1, Grain: 1 },
  city: { Grain: 2, Stone: 3 },
};
const DEVELOPMENT_COST: Partial<Record<Resource, number>> = { Sheep: 1, Grain: 1, Stone: 1 };
const BUILD_LABELS: Record<BuildKind, string> = {
  route: 'ROAD',
  settlement: 'SETTLEMENT',
  city: 'CITY',
};
const STORAGE_KEY = 'tidebound-room';
const EMPTY_RESOURCE_COUNTS: Record<Resource, number> = {
  Wood: 0,
  Brick: 0,
  Sheep: 0,
  Grain: 0,
  Stone: 0,
};
const MAP_TILE_SPACING = 34;

function hexPoints(x: number, y: number, radius: number) {
  return Array.from({ length: 6 }, (_, index) => {
    const angle = (Math.PI / 180) * (60 * index - 30);
    return `${x + radius * Math.cos(angle)},${y + radius * Math.sin(angle)}`;
  }).join(' ');
}

function tilePosition(tile: Tile) {
  return {
    x: 400 + Math.sqrt(3) * MAP_TILE_SPACING * (tile.q + tile.r / 2),
    y: 282 + 1.5 * MAP_TILE_SPACING * tile.r,
  };
}

function nodePosition(node: BoardNode) {
  return { x: 400 + MAP_TILE_SPACING * node.x, y: 282 + MAP_TILE_SPACING * node.y };
}

function buildCostLabel(kind: BuildKind) {
  return Object.entries(BUILD_COSTS[kind])
    .map(([resource, amount]) => `${amount} ${resource}`)
    .join(' · ');
}

function App() {
  const [name, setName] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [room, setRoom] = useState<Room | null>(null);
  const [playerId, setPlayerId] = useState('');
  const [selectedTile, setSelectedTile] = useState<number | null>(null);
  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  const [buildMode, setBuildMode] = useState<BuildKind>('route');
  const [tradeGive, setTradeGive] = useState<Resource>('Wood');
  const [tradeReceive, setTradeReceive] = useState<Resource>('Grain');
  const [tradeTarget, setTradeTarget] = useState('');
  const [offerGive, setOfferGive] = useState<Resource>('Wood');
  const [offerReceive, setOfferReceive] = useState<Resource>('Grain');
  const [offerGiveAmount, setOfferGiveAmount] = useState(1);
  const [offerReceiveAmount, setOfferReceiveAmount] = useState(1);
  const [discardCounts, setDiscardCounts] = useState(EMPTY_RESOURCE_COUNTS);
  const [selectedDevelopmentCard, setSelectedDevelopmentCard] = useState<DevelopmentCardType | null>(null);
  const [developmentResource, setDevelopmentResource] = useState<Resource>('Wood');
  const [plentyFirst, setPlentyFirst] = useState<Resource>('Wood');
  const [plentySecond, setPlentySecond] = useState<Resource>('Brick');
  const [notice, setNotice] = useState('');
  const [connection, setConnection] = useState('Not connected');
  const socketRef = useRef<WebSocket | null>(null);

  function openConnection(message: ConnectMessage) {
    setNotice('');
    setConnection('Connecting…');
    socketRef.current?.close();
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${window.location.host}/socket`);
    socketRef.current = socket;

    socket.onopen = () => socket.send(JSON.stringify(message));
    socket.onmessage = (event: MessageEvent<string>) => {
      const data = JSON.parse(event.data) as ServerMessage;
      if (data.type === 'error') {
        setNotice(data.message);
        setConnection('Connection issue');
        return;
      }

      setRoom(data.room);
      setPlayerId(data.playerId);
      setConnection('Connected');
      sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ code: data.room.code, playerId: data.playerId }),
      );
    };
    socket.onerror = () => {
      setConnection('Connection issue');
      setNotice('Could not reach the game server. Make sure the game server is running.');
    };
    socket.onclose = () => {
      if (socketRef.current === socket) setConnection('Disconnected');
    };
  }

  useEffect(() => {
    const saved = sessionStorage.getItem(STORAGE_KEY);
    let reconnectTimer: number | undefined;
    if (saved) {
      try {
        const session = JSON.parse(saved) as { code: string; playerId: string };
        reconnectTimer = window.setTimeout(() => {
          openConnection({
            type: 'rejoin',
            code: session.code,
            playerId: session.playerId,
          });
        }, 0);
      } catch {
        sessionStorage.removeItem(STORAGE_KEY);
      }
    }

    return () => {
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
      socketRef.current?.close();
    };
  }, []);

  function handleCreate() {
    if (!name.trim()) {
      setNotice('Enter a name before creating a crew.');
      return;
    }
    openConnection({ type: 'create', name: name.trim() });
  }

  function handleJoin() {
    if (!name.trim() || !roomCode.trim()) {
      setNotice('Enter your name and the crew code to join.');
      return;
    }
    openConnection({ type: 'join', name: name.trim(), code: roomCode.trim() });
  }

  function send(data: Record<string, string | number | boolean | string[] | Record<string, number>>) {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setNotice('You are disconnected. Refresh the page to try reconnecting.');
      return;
    }
    socket.send(JSON.stringify(data));
    setNotice('');
  }

  const currentPlayer = room?.players[room.turnIndex];
  const me = room?.players.find((player) => player.id === playerId);
  const isHost = room?.hostId === playerId;
  const isMyTurn = room?.phase === 'playing' && currentPlayer?.id === playerId;
  const canAct = isMyTurn && room?.hasRolled && !room.awaitingStormMove;
  const nodeMap = new Map((room?.nodes ?? []).map((node) => [node.id, node]));
  const ownedHarbors = (room?.harbors ?? []).filter((harbor) =>
    harbor.nodes.some((nodeId) => nodeMap.get(nodeId)?.owner === playerId),
  );
  const tradeRate = ownedHarbors.reduce((rate, harbor) => {
    if (harbor.type === 'specific' && harbor.resource === tradeGive) return 2;
    return harbor.type === 'generic' ? Math.min(rate, 3) : rate;
  }, 4);
  const discardRemaining = room?.awaitingDiscards[playerId] ?? 0;
  const pendingDiscardPlayers = Object.values(room?.awaitingDiscards ?? {}).length;
  const discardTotal = Object.values(discardCounts).reduce((sum, amount) => sum + amount, 0);
  const playableCards = me?.developmentCards.filter((card) =>
    card.boughtRound !== room?.round && card.type !== 'Victory Point',
  ) ?? [];
  const pendingDevelopmentCard = playableCards.find((card) => card.type === selectedDevelopmentCard);
  const selectedTileData = selectedTile === null ? undefined : room?.tiles[selectedTile];
  const hasOpenSite = selectedNode ? nodeMap.get(selectedNode)?.owner === null : false;
  const canBuildMode = (mode: BuildKind) => {
    if (!canAct || !room) return false;
    if (mode === 'route') return Boolean(selectedEdge && room.routes.find((route) => route.id === selectedEdge)?.owner === null);
    if (mode === 'settlement') return Boolean(hasOpenSite);
    return Boolean(selectedNode && nodeMap.get(selectedNode)?.owner === playerId && nodeMap.get(selectedNode)?.level === 1);
  };
  const offerSender = room?.offer ? room.players.find((player) => player.id === room.offer?.fromPlayerId) : undefined;
  const offerRecipient = room?.offer ? room.players.find((player) => player.id === room.offer?.toPlayerId) : undefined;

  if (!room) {
    return (
      <main className="landing">
        <div className="landing-glow" />
        <header className="landing-header">
          <a className="wordmark" href="/" aria-label="Tidebound home">
            <span className="brand-mark">T</span>
            <span>TIDEBOUND</span>
          </a>
          <span className="connection-indicator">
            <i className={connection === 'Connected' ? 'online' : ''} />
            {connection}
          </span>
        </header>

        <section className="welcome">
          <p className="kicker">A STRATEGY GAME FOR FRIENDS</p>
          <h1>Build your<br /><em>island empire.</em></h1>
          <p className="welcome-copy">
            Gather resources, build roads and settlements, and race your friends
            to victory.
          </p>

          <div className="room-card">
            <label htmlFor="player-name">PLAYER NAME</label>
            <input
              id="player-name"
              maxLength={18}
              placeholder="A name your friends know"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <button className="primary-button" onClick={handleCreate}>
              CREATE GAME <span aria-hidden="true">↗</span>
            </button>
            <div className="card-divider"><span>OR JOIN A GAME</span></div>
            <div className="join-controls">
              <input
                aria-label="Crew code"
                maxLength={6}
                placeholder="CREW CODE"
                value={roomCode}
                onChange={(event) => setRoomCode(event.target.value.toUpperCase())}
              />
              <button className="join-button" onClick={handleJoin}>JOIN</button>
            </div>
            <p className="room-note">Up to four players · Share the six-character crew code</p>
            {notice && <p className="notice" role="alert">{notice}</p>}
          </div>
        </section>

        <div className="island-art" aria-hidden="true">
          <div className="sun" />
          <div className="art-island island-back"><span>♧</span></div>
          <div className="art-island island-front"><span>⌂</span></div>
          <div className="art-water water-one" />
          <div className="art-water water-two" />
        </div>
        <footer className="landing-footer">
          <span>AN ORIGINAL ONLINE ISLAND STRATEGY GAME</span>
          <span>MADE FOR FRIENDS, WHEREVER THEY ARE</span>
        </footer>
      </main>
    );
  }

  return (
    <main className="game-shell">
      <header className="game-header">
        <a className="wordmark" href="/" onClick={(event) => event.preventDefault()}>
          <span className="brand-mark">T</span>
          <span>TIDEBOUND</span>
        </a>
        <div className="header-room">
          <span className="connection-indicator"><i className={connection === 'Connected' ? 'online' : ''} />{connection}</span>
          <span className="room-code">{room.code}</span>
          <button
            className="copy-button"
            onClick={() => {
              navigator.clipboard.writeText(room.code)
                .then(() => setNotice('Crew code copied. Send it to your friends.'))
                .catch(() => setNotice(`Share crew code ${room.code} with your friends.`));
            }}
          >
            COPY INVITE
          </button>
        </div>
      </header>

      <div className="game-grid">
        <aside className="players-panel panel">
          <div className="panel-heading">
            <div><span className="kicker">PLAYERS</span><h2>Game lobby</h2></div>
            <span className="player-count">{room.players.length}/4</span>
          </div>
          <div className="player-list">
            {room.players.map((player) => (
              <div
                className={`player-card ${currentPlayer?.id === player.id && room.phase === 'playing' ? 'turn-active' : ''}`}
                key={player.id}
              >
                <span className="player-avatar" style={{ backgroundColor: player.color }}>
                  {player.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="player-identity">
                  <strong>{player.name}{player.id === playerId ? ' (you)' : ''}</strong>
                  <small>
                    {player.isBot ? 'Bot player' : !player.connected ? 'Reconnecting' : player.id === room.hostId ? 'Crew captain' : room.phase === 'lobby' ? 'Ready to sail' : 'On the islands'}
                    {player.id === room.longestRoadPlayerId ? ' · Longest route' : ''}
                    {player.id === room.largestArmyPlayerId ? ' · Largest crew' : ''}
                  </small>
                </span>
                <span className="player-score">{player.score}<small>VP</small></span>
              </div>
            ))}
            {Array.from({ length: Math.max(0, 4 - room.players.length) }, (_, index) => (
              <div className="empty-seat" key={index}><span>+</span><small>Waiting for a friend</small></div>
            ))}
          </div>

          {room.phase === 'lobby' ? (
            <div className="lobby-box">
              <span className="status-pulse" />
              <div>
                <strong>CREW LOBBY</strong>
                <p>{room.players.length < 2 ? 'Invite a friend or add a bot to start.' : 'Your crew is ready when you are.'}</p>
              </div>
              {isHost && (
                <div className="lobby-actions">
                  <button
                    className="secondary-button"
                    disabled={room.players.length >= 4}
                    onClick={() => send({ type: 'action', action: 'addBot' })}
                  >
                    ADD BOT
                  </button>
                  <button
                    className="primary-button"
                    disabled={room.players.length < 2}
                    onClick={() => send({ type: 'action', action: 'start' })}
                  >
                    START GAME
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="resource-panel">
              <div className="section-title"><span>RESOURCES</span><small>{me ? Object.values(me.resources).reduce((sum, value) => sum + value, 0) : 0} TOTAL</small></div>
              {RESOURCES.map((resource) => (
                <div className="resource-line" key={resource}>
                  <span><i style={{ backgroundColor: RESOURCE_META[resource].color }}>{RESOURCE_META[resource].icon}</i>{resource}</span>
                  <strong>{me?.resources[resource] ?? 0}</strong>
                </div>
              ))}
              <div className="pieces-list">
                <span>Routes <b>{me?.pieces.routes ?? 0}/15</b></span>
                <span>Outposts <b>{me?.pieces.settlements ?? 0}/5</b></span>
                <span>Cities <b>{me?.pieces.cities ?? 0}/4</b></span>
              </div>
            </div>
          )}
        </aside>

        <section className="map-panel panel">
          <div className="map-heading">
            <div><span className="kicker">BOARD</span><h1>Island map</h1></div>
            <div className="turn-chip">
              <span>{room.phase === 'lobby' ? 'WAITING TO SAIL' : room.phase === 'finished' ? 'EXPEDITION COMPLETE' : `ROUND ${room.round}`}</span>
              {room.phase === 'playing' && <strong>{currentPlayer?.name ?? '—'}’s turn</strong>}
            </div>
          </div>

          <div className="map-wrap">
            <svg className="island-map" viewBox="0 0 800 570" role="img" aria-label="Hex map of the Isles of Aster">
              <defs>
                <radialGradient id="ocean" cx="48%" cy="42%">
                  <stop offset="0%" stopColor="#20566a" />
                  <stop offset="100%" stopColor="#123b50" />
                </radialGradient>
              </defs>
              <rect width="800" height="570" fill="url(#ocean)" />
              <path className="current current-a" d="M75 165 C210 95 267 252 421 175 S633 116 739 205" />
              <path className="current current-b" d="M58 391 C203 321 302 469 452 385 S637 317 760 422" />
              {room.tiles.map((tile) => {
                const { x, y } = tilePosition(tile);
                const meta = TILE_META[tile.resource];
                return (
                  <g
                    className={`hex ${selectedTile === tile.id ? 'hex-selected' : ''} ${room.stormTile === tile.id ? 'stormed-hex' : ''}`}
                    key={tile.id}
                    onClick={() => {
                      setSelectedTile(tile.id);
                      setSelectedNode(null);
                      setSelectedEdge(null);
                    }}
                    role="button"
                    tabIndex={0}
                    aria-label={`${meta.label}${tile.number ? `, token ${tile.number}` : ''}${room.stormTile === tile.id ? ', storm' : ''}`}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') setSelectedTile(tile.id);
                    }}
                  >
                    <polygon points={hexPoints(x, y, 31)} fill={meta.color} />
                    <text x={x} y={y + 2} className="tile-symbol">{meta.icon}</text>
                    <text x={x} y={y + 21} className="tile-name">{meta.label}</text>
                    {tile.number !== null && (
                      <g>
                        <circle cx={x + 20} cy={y - 18} r="9" className={`number-token ${tile.number === 6 || tile.number === 8 ? 'token-hot' : ''}`} />
                        <text x={x + 20} y={y - 15} className="number-text">{tile.number}</text>
                      </g>
                    )}
                    {room.stormTile === tile.id && (
                      <g className="storm-token" pointerEvents="none">
                        <circle cx={x} cy={y - 2} r="10" />
                        <text x={x} y={y + 2}>S</text>
                      </g>
                    )}
                  </g>
                );
              })}

              {room.harbors.map((harbor, index) => {
                const first = nodeMap.get(harbor.nodes[0]);
                const second = nodeMap.get(harbor.nodes[1]);
                if (!first || !second) return null;
                const start = nodePosition(first);
                const end = nodePosition(second);
                const label = harbor.type === 'generic'
                  ? '3:1'
                  : `2:1 ${harbor.resource ? RESOURCE_META[harbor.resource].icon : ''}`;
                return (
                  <g className="harbor-marker" key={`harbor-${index}`} pointerEvents="none">
                    <circle cx={(start.x + end.x) / 2} cy={(start.y + end.y) / 2} r="12" />
                    <text x={(start.x + end.x) / 2} y={(start.y + end.y) / 2 + 2}>{label}</text>
                  </g>
                );
              })}

              {room.routes.map((route) => {
                const a = nodeMap.get(route.a);
                const b = nodeMap.get(route.b);
                if (!a || !b) return null;
                const start = nodePosition(a);
                const end = nodePosition(b);
                const owner = room.players.find((player) => player.id === route.owner);
                return (
                  <g
                    className={`route-edge ${selectedEdge === route.id ? 'route-selected' : ''}`}
                    key={route.id}
                    onClick={() => {
                      setSelectedEdge(route.id);
                      setSelectedNode(null);
                      setSelectedTile(null);
                    }}
                    role="button"
                    tabIndex={0}
                    aria-label={`${owner ? `${owner.name}'s` : 'Unclaimed'} sea route`}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setSelectedEdge(route.id);
                        setSelectedNode(null);
                        setSelectedTile(null);
                      }
                    }}
                  >
                    <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} className="route-hit-area" />
                    <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} className="route-line" stroke={owner?.color ?? '#d9d4b8'} />
                  </g>
                );
              })}

              {room.nodes.map((node) => {
                const { x, y } = nodePosition(node);
                const owner = room.players.find((player) => player.id === node.owner);
                return (
                  <g
                    className={`board-node ${selectedNode === node.id ? 'node-selected' : ''}`}
                    key={node.id}
                    onClick={() => {
                      setSelectedNode(node.id);
                      setSelectedEdge(null);
                      setSelectedTile(null);
                    }}
                    role="button"
                    tabIndex={0}
                    aria-label={`${owner ? `${owner.name}'s ${node.level === 2 ? 'city' : 'outpost'}` : 'Open building site'}`}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setSelectedNode(node.id);
                        setSelectedEdge(null);
                        setSelectedTile(null);
                      }
                    }}
                  >
                    <circle cx={x} cy={y} r="9" className="node-hit-area" />
                    {selectedNode === node.id && <circle cx={x} cy={y} r="8" className="node-selection-ring" />}
                    {node.level === 1 && (
                      <g className="settlement-marker" fill={owner?.color ?? 'rgba(230, 230, 202, .65)'}>
                        <path d={`M ${x - 6} ${y - 1} L ${x} ${y - 6} L ${x + 6} ${y - 1} V ${y + 5} H ${x - 6} Z`} />
                        <path d={`M ${x - 1.5} ${y + 5} V ${y + 1} H ${x + 1.5} V ${y + 5}`} className="building-detail" />
                      </g>
                    )}
                    {node.level === 2 && (
                      <g className="city-marker" fill={owner?.color}>
                        <path d={`M ${x - 6} ${y + 5} V ${y - 5} H ${x - 3} V ${y - 7} H ${x - 1} V ${y - 5} H ${x + 1} V ${y - 7} H ${x + 3} V ${y - 5} H ${x + 6} V ${y + 5} Z`} />
                        <path d={`M ${x - 1.5} ${y + 5} V ${y + 1} H ${x + 1.5} V ${y + 5}`} className="building-detail" />
                      </g>
                    )}
                  </g>
                );
              })}
              <text x="400" y="540" className="sea-label">ASTERIAN SEA</text>
            </svg>
            <div className="map-compass">N <span>↑</span></div>
          </div>

          <div className="map-legend">
            {RESOURCES.map((resource) => (
              <span key={resource}><i style={{ backgroundColor: RESOURCE_META[resource].color }} />{resource}</span>
            ))}
            <span><i className="lagoon-dot" />Lagoon</span>
            <span><i className="storm-dot" />Storm</span>
          </div>
          <div className="map-foot">
            <span>37 ISLAND TERRITORIES · 96 SITES</span>
            <span>
              {selectedTileData
                ? `${TILE_META[selectedTileData.resource].label}${selectedTileData.number ? ` · TOKEN ${selectedTileData.number}` : ''}${room.stormTile === selectedTileData.id ? ' · STORM' : ''}`
                : selectedNode
                  ? nodeMap.get(selectedNode)?.owner
                    ? `${room.players.find((player) => player.id === nodeMap.get(selectedNode)?.owner)?.name.toUpperCase()}’S ${nodeMap.get(selectedNode)?.level === 2 ? 'CITY' : 'OUTPOST'}`
                    : 'OPEN BUILDING SITE'
                  : selectedEdge
                    ? room.routes.find((route) => route.id === selectedEdge)?.owner
                      ? 'CLAIMED ROUTE'
                      : 'OPEN SEA ROUTE'
                    : 'SELECT AN ISLAND, SITE, OR ROUTE'}
            </span>
          </div>
        </section>

        <aside className="actions-panel panel">
          <div className="section-title"><span>GAME</span><small>{room.phase === 'lobby' ? 'LOBBY' : room.phase.toUpperCase()}</small></div>
          {room.phase === 'playing' && room.dice ? (
            <>
              <div className="dice-display">
                <span>{room.dice[0]}</span><b>+</b><span>{room.dice[1]}</span>
              </div>
              <p className="dice-caption">LAST TIDE ROLL · {room.dice[0] + room.dice[1]}</p>
            </>
          ) : (
            <div className="voyage-placeholder"><span>⌁</span><p>{room.phase === 'lobby' ? 'Invite your crew to reveal the islands.' : 'The crew has charted the archipelago.'}</p></div>
          )}

          {room.phase === 'playing' && (
            <div className="turn-actions">
              {isMyTurn && me && me.developmentCardCount > 0 && (
                <div className="development-panel">
                  <div className="section-title">
                    <span>DEVELOPMENT CARDS</span>
                    <small>{room.developmentDeckCount} LEFT</small>
                  </div>
                  <p className="action-hint">
                    Victory Point cards stay hidden until they decide the game. Your hand: {me.developmentCardCount}.
                  </p>
                  <div className="development-card-list">
                    {me.developmentCards.map((card, index) => (
                      <button
                        className={selectedDevelopmentCard === card.type ? 'development-card selected' : 'development-card'}
                        key={`${card.type}-${card.boughtRound}-${index}`}
                        disabled={
                          room.hasPlayedDevelopmentCard ||
                          card.type === 'Victory Point' ||
                          card.boughtRound === room.round
                        }
                        onClick={() => setSelectedDevelopmentCard(card.type)}
                      >
                        {card.type}
                        {card.boughtRound === room.round ? ' · NEW' : ''}
                      </button>
                    ))}
                  </div>
                  {pendingDevelopmentCard && (
                    <div className="development-choice">
                      {pendingDevelopmentCard.type === 'Monopoly' && (
                        <select
                          aria-label="Monopoly resource"
                          value={developmentResource}
                          onChange={(event) => setDevelopmentResource(event.target.value as Resource)}
                        >
                          {RESOURCES.map((resource) => <option key={resource}>{resource}</option>)}
                        </select>
                      )}
                      {pendingDevelopmentCard.type === 'Year of Plenty' && (
                        <div className="trade-selects">
                          <select aria-label="First supply" value={plentyFirst} onChange={(event) => setPlentyFirst(event.target.value as Resource)}>
                            {RESOURCES.map((resource) => <option key={resource}>{resource}</option>)}
                          </select>
                          <select aria-label="Second supply" value={plentySecond} onChange={(event) => setPlentySecond(event.target.value as Resource)}>
                            {RESOURCES.map((resource) => <option key={resource}>{resource}</option>)}
                          </select>
                        </div>
                      )}
                      <button
                        className="exchange-button"
                        disabled={room.hasPlayedDevelopmentCard}
                        onClick={() => send({
                          type: 'action',
                          action: 'playDevelopmentCard',
                          card: pendingDevelopmentCard.type,
                          resource: developmentResource,
                          resources: [plentyFirst, plentySecond],
                        })}
                      >
                        PLAY {pendingDevelopmentCard.type.toUpperCase()}
                      </button>
                    </div>
                  )}
                  {room.hasPlayedDevelopmentCard && <small className="action-hint">You have played a development card this turn.</small>}
                </div>
              )}

              {pendingDiscardPlayers > 0 && (
                <div className="discard-action">
                  {discardRemaining > 0 ? (
                    <>
                      <p>You rolled a 7. Discard exactly {discardRemaining} supplies.</p>
                      {RESOURCES.map((resource) => (
                        <label className="discard-line" key={resource}>
                          <span>{RESOURCE_META[resource].icon} {resource} ({me?.resources[resource] ?? 0})</span>
                          <input
                            aria-label={`Discard ${resource}`}
                            type="number"
                            min="0"
                            max={me?.resources[resource] ?? 0}
                            value={discardCounts[resource]}
                            onChange={(event) => setDiscardCounts((current) => ({
                              ...current,
                              [resource]: Math.max(0, Math.min(Number(event.target.value) || 0, me?.resources[resource] ?? 0)),
                            }))}
                          />
                        </label>
                      ))}
                      <p className="action-hint">Selected {discardTotal} of {discardRemaining}.</p>
                      <button
                        className="primary-button"
                        disabled={discardTotal !== discardRemaining}
                        onClick={() => {
                          send({ type: 'action', action: 'discard', cards: discardCounts });
                          setDiscardCounts(EMPTY_RESOURCE_COUNTS);
                        }}
                      >
                        DISCARD SUPPLIES
                      </button>
                    </>
                  ) : (
                    <p>Waiting for {pendingDiscardPlayers} player{pendingDiscardPlayers === 1 ? '' : 's'} to discard before the storm moves.</p>
                  )}
                </div>
              )}

              {!room.hasRolled && isMyTurn && (
                <button
                  className="primary-button"
                  disabled={room.awaitingStormMove}
                  onClick={() => send({ type: 'action', action: 'roll' })}
                >
                  ROLL DICE <span>↗</span>
                </button>
              )}

              {room.awaitingStormMove && isMyTurn && pendingDiscardPlayers === 0 && (
                <div className="storm-action">
                  <p>{room.stormReason === 'knight' ? 'Your Knight moves the storm and may steal from a nearby rival.' : 'The storm blocks production. Select a different island to move it.'}</p>
                  <button
                    className="primary-button"
                    disabled={selectedTile === null || selectedTile === room.stormTile}
                    onClick={() => selectedTile !== null && send({ type: 'action', action: 'moveStorm', tileId: selectedTile })}
                  >
                    MOVE THE STORM
                  </button>
                </div>
              )}

              {isMyTurn && room.freeRoutesRemaining > 0 && (
                <div className="storm-action">
                  <p>Road Building: place up to {room.freeRoutesRemaining} free routes. Select a connected open route.</p>
                  <button
                    className="primary-button"
                    disabled={!selectedEdge || room.routes.find((route) => route.id === selectedEdge)?.owner !== null}
                    onClick={() => selectedEdge && send({ type: 'action', action: 'build', kind: 'route', targetId: selectedEdge })}
                  >
                    PLACE FREE ROUTE
                  </button>
                </div>
              )}

              {canAct && (
                <>
                  <div className="build-picker" aria-label="Choose what to build">
                    {(['route', 'settlement', 'city'] as const).map((kind) => (
                      <button
                        className={buildMode === kind ? 'build-choice build-choice-active' : 'build-choice'}
                        key={kind}
                        onClick={() => setBuildMode(kind)}
                        aria-pressed={buildMode === kind}
                      >
                        {BUILD_LABELS[kind]}
                      </button>
                    ))}
                  </div>
                  <p className="cost-hint">{buildCostLabel(buildMode)}</p>
                  <button
                    className="primary-button"
                    disabled={!canBuildMode(buildMode)}
                    onClick={() => {
                      const targetId = buildMode === 'route' ? selectedEdge : selectedNode;
                      if (targetId) send({ type: 'action', action: 'build', kind: buildMode, targetId });
                    }}
                  >
                    BUILD {BUILD_LABELS[buildMode]}
                  </button>
                  <p className="action-hint">
                    {buildMode === 'route'
                      ? 'Select an open route connected to your network.'
                      : buildMode === 'settlement'
                        ? 'Select an open site connected to your route.'
                        : 'Select one of your outposts to upgrade.'}
                  </p>

                  <details className="trade-controls advanced-section">
                    <summary>Trade with bank <span>{tradeRate}:1</span></summary>
                    <p className="action-hint">Trade at 4:1, or use a harbor for a better rate.</p>
                    <div className="trade-selects">
                      <select aria-label="Supply to exchange" value={tradeGive} onChange={(event) => setTradeGive(event.target.value as Resource)}>
                        {RESOURCES.map((resource) => <option key={resource}>{resource}</option>)}
                      </select>
                      <span>→</span>
                      <select aria-label="Supply to receive" value={tradeReceive} onChange={(event) => setTradeReceive(event.target.value as Resource)}>
                        {RESOURCES.map((resource) => <option key={resource}>{resource}</option>)}
                      </select>
                    </div>
                    <button
                      className="exchange-button"
                      disabled={tradeGive === tradeReceive || (me?.resources[tradeGive] ?? 0) < tradeRate || (room.bank[tradeReceive] ?? 0) < 1}
                      onClick={() => send({ type: 'action', action: 'trade', give: tradeGive, receive: tradeReceive })}
                    >
                      EXCHANGE {tradeRate}:1
                    </button>
                  </details>

                  <details className="trade-controls advanced-section">
                    <summary>Buy development card <span>{room.developmentDeckCount} left</span></summary>
                    <p className="cost-hint">1 Sheep · 1 Grain · 1 Stone</p>
                    <button
                      className="exchange-button"
                      disabled={
                        room.developmentDeckCount === 0 ||
                        RESOURCES.some((resource) => (me?.resources[resource] ?? 0) < (DEVELOPMENT_COST[resource] ?? 0))
                      }
                      onClick={() => send({ type: 'action', action: 'buyDevelopmentCard' })}
                    >
                      BUY DEVELOPMENT CARD
                    </button>
                  </details>

                  {room.players.length > 1 && (
                    <details className="player-trade advanced-section">
                      <summary>Trade with a player</summary>
                      <select aria-label="Trade partner" value={tradeTarget} onChange={(event) => setTradeTarget(event.target.value)}>
                        <option value="">Choose a player</option>
                        {room.players.filter((player) => player.id !== playerId).map((player) => (
                          <option key={player.id} value={player.id}>{player.name}</option>
                        ))}
                      </select>
                      <div className="trade-selects">
                        <select aria-label="Your offered supply" value={offerGive} onChange={(event) => setOfferGive(event.target.value as Resource)}>
                          {RESOURCES.map((resource) => <option key={resource}>{resource}</option>)}
                        </select>
                        <input aria-label="Offered amount" type="number" min="1" max="4" value={offerGiveAmount} onChange={(event) => setOfferGiveAmount(Number(event.target.value))} />
                        <span>↔</span>
                        <input aria-label="Requested amount" type="number" min="1" max="4" value={offerReceiveAmount} onChange={(event) => setOfferReceiveAmount(Number(event.target.value))} />
                        <select aria-label="Supply requested" value={offerReceive} onChange={(event) => setOfferReceive(event.target.value as Resource)}>
                          {RESOURCES.map((resource) => <option key={resource}>{resource}</option>)}
                        </select>
                      </div>
                      <button
                        className="exchange-button"
                        disabled={!tradeTarget || Boolean(room.offer)}
                        onClick={() => send({
                          type: 'action',
                          action: 'offer',
                          toPlayerId: tradeTarget,
                          give: offerGive,
                          giveAmount: offerGiveAmount,
                          receive: offerReceive,
                          receiveAmount: offerReceiveAmount,
                        })}
                      >
                        SEND OFFER
                      </button>
                    </details>
                  )}
                  <button className="end-turn-button" disabled={room.awaitingStormMove} onClick={() => send({ type: 'action', action: 'end' })}>END YOUR TURN <span>→</span></button>
                </>
              )}

              {!isMyTurn && <div className="waiting-turn">Waiting for <strong>{currentPlayer?.name ?? 'the next player'}</strong> to make their move.</div>}
            </div>
          )}

          {room.offer && (
            <div className="offer-card">
              <div className="section-title"><span>TRADE OFFER</span><small>LIVE</small></div>
              <p>
                <strong>{offerSender?.name}</strong> offers {room.offer.giveAmount} {room.offer.give}
                {' '}for {room.offer.receiveAmount} {room.offer.receive}.
              </p>
              {room.offer.toPlayerId === playerId ? (
                <div className="offer-buttons">
                  <button onClick={() => send({ type: 'action', action: 'offerReply', offerId: room.offer?.id ?? '', accept: true })}>ACCEPT</button>
                  <button onClick={() => send({ type: 'action', action: 'offerReply', offerId: room.offer?.id ?? '', accept: false })}>DECLINE</button>
                </div>
              ) : (
                <small>Waiting for {offerRecipient?.name} to respond.</small>
              )}
            </div>
          )}

          {room.phase === 'finished' && (
            <div className="winner-card">
              <span>✦</span>
              <strong>{room.players.find((player) => player.id === room.winnerId)?.name} wins!</strong>
              <p>The Isles of Aster have a new steward.</p>
            </div>
          )}

          <details className="log-panel advanced-section">
            <summary>Game log <span>recent actions</span></summary>
            <ul>
              {room.log.slice(-5).reverse().map((entry, index) => <li key={`${entry}-${index}`}>{entry}</li>)}
            </ul>
          </details>
          {notice && <p className="notice game-notice" role="status">{notice}</p>}
        </aside>
      </div>
      <footer className="game-footer"><span>TIDEBOUND · ISLES OF ASTER</span><span>EXPAND WITH CARE. EXPLORE TOGETHER.</span></footer>
    </main>
  );
}

export default App;
