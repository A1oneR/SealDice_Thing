'use strict';

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
let canvasApi;
try { canvasApi = require('@napi-rs/canvas'); }
catch (error) { canvasApi = require('canvas'); }
const { createCanvas, loadImage, GlobalFonts } = canvasApi;
const { GifEncoder } = require('./gif-encoder');
const blackjackEngine = require('./blackjack_engine');
const fourknifeEngine = require('./fourknife_engine');
const webGamesRouter = require('./web_games_router');

// Auto-register bundled Modern Unicode Emoji fonts (supports Unicode 13.0~15.0 on Windows Server 2019 / Linux)
const FONTS_DIR = path.join(__dirname, 'assets', 'fonts');
let modernEmojiFontActive = false;
if (GlobalFonts) {
  try {
    const customEmojiPath = path.join(FONTS_DIR, 'seguiemj.ttf');
    if (fs.existsSync(customEmojiPath)) {
      GlobalFonts.registerFromPath(customEmojiPath, 'ModernSegoeEmoji');
      try { GlobalFonts.setAlias('Segoe UI Emoji', 'ModernSegoeEmoji'); } catch (_) {}
      modernEmojiFontActive = true;
      console.log('[Renderer] Loaded bundled Modern Unicode Emoji font from:', customEmojiPath);
    }
    if (fs.existsSync(FONTS_DIR)) {
      GlobalFonts.loadFontsFromDir(FONTS_DIR);
    }
  } catch (err) {
    console.warn('[Renderer] Bundled fonts auto-registration notice:', err.message);
  }
}

// Global safe emoji fallback map for missing glyph defense
const SAFE_EMOJI_MAP = {
  '\u{1FAB6}': '🕊️', // 🪶 feather -> dove
  '\u{1FABF}': '🦢', // 🪿 goose -> swan
  '\u{1FAA8}': '⛰️', // 🪨 rock -> mountain
  '\u{1FA99}': '🟡', // 🪙 coin -> gold circle
  '\u{1FA9E}': '🧊', // 🪞 mirror -> crystal cube
  '\u{1FAAB}': '🔋', // 🪫 low battery -> battery
  '\u{1FAF0}': '💖', // 🫰 heart hand -> heart
  '\u{1FAD0}': '🍇', // 🫐 blueberry -> grapes
  '\u{1F9A4}': '🦃', // 🦤 dodo -> turkey
  '\u{1FA90}': '🚀'  // 🪐 ringed planet -> rocket (universal Unicode fallback)
};

function sanitizeEmojis(text) {
  if (typeof text !== 'string' || !text) return text;
  let res = text;
  for (const [bad, good] of Object.entries(SAFE_EMOJI_MAP)) {
    if (res.includes(bad)) res = res.replaceAll(bad, good);
  }
  return res;
}

const PORT = Math.max(1, Math.min(65535, Number.parseInt(process.env.AFFECTION_RENDER_PORT || '3891', 10)));
const HOST = process.env.AFFECTION_RENDER_HOST || '0.0.0.0';
const RENDER_TTL_MS = Math.max(60_000, Math.min(3_600_000, Number.parseInt(process.env.AFFECTION_IMAGE_TTL_MS || '600000', 10)));
const MAX_RENDERED_IMAGES = Math.max(10, Math.min(1000, Number.parseInt(process.env.AFFECTION_IMAGE_CACHE_MAX || '200', 10)));
const ASSET_DIR = path.join(__dirname, 'assets');
const DEFAULT_FISH_SPRITE_DIR = path.join(ASSET_DIR, 'fish-sprites');
const ALCHEMY_ASSET_DIR = path.join(ASSET_DIR, 'alchemy');
const BACKGROUNDS = {
  casino: path.join(ASSET_DIR, 'casino-table.png'),
  dice: path.join(ASSET_DIR, 'dice-table.png'),
  fishing: path.join(ASSET_DIR, 'fishing-water.png'),
  auction: path.join(ASSET_DIR, 'auction-yard.png'),
  auctionOpen: path.join(ASSET_DIR, 'auction-open.png'),
  bountyHunt: path.join(ASSET_DIR, 'bounty-hunt.png'),
  bountyResult: path.join(ASSET_DIR, 'bounty-result.png'),
    alchemy: path.join(ASSET_DIR, 'alchemy', 'alchemy-background.png')
};
const imageCache = new Map();
const renderedImages = new Map();

function pruneRenderedImages(now = Date.now()) {
  for (const [id, entry] of renderedImages) {
    if (entry.expiresAt <= now) renderedImages.delete(id);
  }
  while (renderedImages.size >= MAX_RENDERED_IMAGES) {
    const oldest = renderedImages.keys().next().value;
    if (!oldest) break;
    renderedImages.delete(oldest);
  }
}

function storeRenderedImage(buffer, mime = 'image/png') {
  pruneRenderedImages();
  const id = crypto.randomBytes(12).toString('hex');
  renderedImages.set(id, { buffer, mime, expiresAt: Date.now() + RENDER_TTL_MS });
  return id;
}

const webRenderDelivery=require('./web_render_delivery').createWebRenderDelivery({renderView,renderSlotGif,normalizeView,createCanvas,loadImage});

function backgroundFor(kind) {
  if (['poker', 'blackjack', 'dmd', 'love', 'videoPoker', 'demon', 'fourKnife', 'slot', '老虎机', 'cthulhudle', '克一把', 'store', '商店', '商城', 'estate', '楼市', 'market', '市场', 'help', '帮助', '菜单', '导航', 'milestones', '里程碑', 'exchange', '证券', '交易', '外汇', '股市'].includes(kind)) return BACKGROUNDS.casino;
  if (kind === 'fishing') return BACKGROUNDS.fishing;
  if (kind === 'fishingCard' || kind === '钓鱼牌') return BACKGROUNDS.fishing;
  if (kind === 'auction' || kind === 'farm' || kind === '农场' || kind === 'ranch' || kind === '牧场' || kind === 'estateHub' || kind === '庄园' || kind === 'warehouse' || kind === '仓库') return BACKGROUNDS.auction;
  if (kind === 'tomb') return BACKGROUNDS.auctionOpen;
  if (kind === 'bounty' || kind === 'security' || kind === '安保' || kind === 'stealRadar' || kind === '偷菜' || kind === '偷' || kind === '偷牧场' || kind === '偷租') return BACKGROUNDS.bountyHunt;
  if (kind === 'alchemy') return BACKGROUNDS.alchemy;
  return BACKGROUNDS.dice;
}

function accentFor(kind) {
  if (kind === 'exchange' || kind === '证券' || kind === '交易' || kind === '外汇' || kind === '股市') return '#38bdf8';
  if (['poker', 'blackjack', 'dmd', 'videoPoker', 'fourKnife', 'store', '商店', '商城'].includes(kind)) return '#f3c969';
  if (kind === 'slot' || kind === '老虎机' || kind === 'cthulhudle' || kind === '克一把') return '#2de296';
  if (kind === 'demon') return '#d84f63';
  if (kind === 'love') return '#7edc9d';
  if (kind === 'fishing') return '#82d5d0';
  if (kind === 'fishingCard' || kind === '钓鱼牌') return '#d3424b';
  if (kind === 'auction') return '#f0c84b';
  if (kind === 'tomb') return '#d7a84f';
  if (kind === 'bounty') return '#c89549';
  if (kind === 'alchemy') return '#b895f5';
  if (kind === 'farm' || kind === '农场') return '#48bb78';
  if (kind === 'ranch' || kind === '牧场') return '#ed8936';
  if (kind === 'estate' || kind === '楼市') return '#ecc94b';
  if (kind === 'estateHub' || kind === '庄园') return '#9f7aea';
  if (kind === 'market' || kind === '市场') return '#4299e1';
  if (kind === 'warehouse' || kind === '仓库') return '#38a169';
  if (kind === 'security' || kind === '安保' || kind === 'stealRadar' || kind === '偷菜' || kind === '偷' || kind === '偷牧场' || kind === '偷租') return '#e53e3e';
  if (kind === 'industry' || kind === '工业' || kind === '工厂' || kind === 'industryMarket' || kind === 'industryWarehouse') return '#e57e25';
  if (kind === 'help' || kind === '帮助' || kind === '菜单' || kind === '导航') return '#ecc94b';
  if (kind === 'milestones' || kind === '里程碑' || kind === '成就') return '#ecc94b';
  return '#ef8d7f';
}

async function cachedImage(file) {
  // node-canvas on Windows can fail to fopen paths containing non-ASCII characters.
  if (!imageCache.has(file)) imageCache.set(file, loadImage(fs.readFileSync(file)));
  return imageCache.get(file);
}

async function cachedFishSprite(file) {
  if (!imageCache.has(file)) imageCache.set(file, loadImage(fs.readFileSync(file)));
  return imageCache.get(file);
}

function fishAssetInfo(asset) {
  const match = /^fish-(\d{3})$/.exec(String(asset || ''));
  if (!match) return null;
  const number = Number(match[1]);
  if (number < 1 || number > 96) return null;
  return { number, asset: `fish-${String(number).padStart(3, '0')}` };
}

function fishSpritePath(asset) {
  const info = fishAssetInfo(asset);
  if (!info) return '';
  const directory = process.env.AFFECTION_FISH_SPRITE_DIR || DEFAULT_FISH_SPRITE_DIR;
  return path.join(directory, `${info.asset}.png`);
}

async function loadFishingSprites(scene) {
  const assetNames = new Set();
  const collect = (fish) => {
    const info = fishAssetInfo(fish && fish.asset);
    if (info) assetNames.add(info.asset);
  };
  (scene.haul || []).forEach(collect);
  (scene.dexEntries || []).forEach(collect);
  (scene.pondOptions || []).forEach((option) => (option.representatives || []).forEach(collect));
  collect(scene.biggestFish); collect(scene.smallestFish);
  const sprites = new Map();
  await Promise.all(Array.from(assetNames).map(async (asset) => {
    const file = fishSpritePath(asset);
    if (!fs.existsSync(file)) return;
    try { sprites.set(asset, await cachedFishSprite(file)); }
    catch (error) { /* Missing or invalid optional portraits use the vector fallback. */ }
  }));
  return sprites;
}

function sanitizeText(value, max = 240) {
  return String(value == null ? '' : value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max);
}

function safeNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function normalizeTone(value) {
  return ['accent', 'positive', 'negative', 'neutral'].includes(value) ? value : 'neutral';
}

function normalizePlayingCard(card) {
  if (!card) return null;
  return {
    rank: sanitizeText(card.rank, 3), suit: ['S', 'H', 'D', 'C'].includes(card.suit) ? card.suit : 'S',
    hidden: Boolean(card.hidden)
  };
}

function normalizeNumberCard(card) {
  if (!card) return null;
  return { value: Math.max(1, Math.min(99, Math.floor(safeNumber(card.value, 1)))), hidden: Boolean(card.hidden) };
}

function normalizeDmdCard(card) {
  if (!card || typeof card !== 'object') return null;
  const suit = ['M', 'T', 'D', 'G', 'C', 'Y', 'B', 'H', 'P', 'Z'].includes(card.suit) ? card.suit : 'M';
  return {
    suit, name: sanitizeText(card.name, 12), value: Math.max(0, Math.min(9, Math.floor(safeNumber(card.value)))),
    code: sanitizeText(card.code, 8)
  };
}

function normalizeAlchemyCard(card) {
  if (!card || typeof card !== 'object') return null;
  const attr = ['SPIRIT', 'WATER', 'FIRE', 'EARTH', 'AIR', 'CONSERVATION', 'DARKSACRIFICE', 'SNATCH', 'ORACLE', 'TIMEMACHINE'].includes(card.attr) ? card.attr : 'SPIRIT';
  return { attr, type: card.type === 'MAGIC' ? 'MAGIC' : 'ELEMENT', hidden: Boolean(card.hidden) };
}

function normalizeAlchemyTable(table) {
  const raw = table && typeof table === 'object' ? table : {};
  return {
    status: ['menu', 'waiting', 'playing', 'finished'].includes(raw.status) ? raw.status : 'menu',
    round: Math.max(0, Math.floor(safeNumber(raw.round))), maxRounds: Math.max(1, Math.floor(safeNumber(raw.maxRounds, 12))),
    current: sanitizeText(raw.current, 20), deckCount: Math.max(0, Math.floor(safeNumber(raw.deckCount))), discardCount: Math.max(0, Math.floor(safeNumber(raw.discardCount))),
    lastAction: sanitizeText(raw.lastAction, 160),
    poolClearNotice: sanitizeText(raw.poolClearNotice, 180),
    players: (Array.isArray(raw.players) ? raw.players : []).slice(0, 4).map((player) => ({
      name: sanitizeText(player && player.name, 18) || '玩家', isBot: Boolean(player && player.isBot), score: safeNumber(player && player.score),
      handCount: Math.max(0, Math.floor(safeNumber(player && player.handCount))), poolCount: Math.max(0, Math.floor(safeNumber(player && player.poolCount))),
      isTurn: Boolean(player && player.isTurn), lastAction: sanitizeText(player && player.lastAction, 80),
      hand: (Array.isArray(player && player.hand) ? player.hand : []).slice(0, 16).map(normalizeAlchemyCard).filter(Boolean),
      played: (Array.isArray(player && player.played) ? player.played : []).slice(0, 12).map(normalizeAlchemyCard).filter(Boolean),
      playedGroups: (Array.isArray(player && player.playedGroups) ? player.playedGroups : []).slice(0, 64).map((group) => (Array.isArray(group) ? group : []).slice(0, 16).map(normalizeAlchemyCard).filter(Boolean)),
      playedGroupCount: Math.max(0, Math.floor(safeNumber(player && player.playedGroupCount, Array.isArray(player && player.playedGroups) ? player.playedGroups.length : 0))),
      collected: player && player.collected && typeof player.collected === 'object' ? Object.keys(player.collected).slice(0, 6).map((key) => ({ key: sanitizeText(key, 16), value: Math.max(0, Math.floor(safeNumber(player.collected[key]))) })) : []
    })),
    logs: (Array.isArray(raw.logs) ? raw.logs : []).slice(-12).map((line) => sanitizeText(line, 140)),
    ranking: (Array.isArray(raw.ranking) ? raw.ranking : []).slice(0, 4).map((row, index) => ({
      rank: Math.max(1, Math.floor(safeNumber(row && row.rank, index + 1))), name: sanitizeText(row && row.name, 18) || '玩家',
      score: safeNumber(row && row.score), coinReward: safeNumber(row && row.coinReward), affectionDelta: safeNumber(row && row.affectionDelta)
    })),
    settlement: raw.settlement && typeof raw.settlement === 'object' ? {
      title: sanitizeText(raw.settlement.title, 40), subtitle: sanitizeText(raw.settlement.subtitle, 100),
      logs: (Array.isArray(raw.settlement.logs) ? raw.settlement.logs : []).slice(0, 8).map((line) => sanitizeText(line, 140))
    } : null
  };
}

function normalizeFarkleTurn(turn) {
  if (!turn || typeof turn !== 'object') return null;
  return {
    name: sanitizeText(turn.name, 18) || '玩家', isBot: Boolean(turn.isBot), farkled: Boolean(turn.farkled),
    dice: (Array.isArray(turn.dice) ? turn.dice : []).slice(0, 6).map((die) => Math.max(1, Math.min(6, Math.floor(safeNumber(die, 1))))),
    lostScore: Math.max(0, safeNumber(turn.lostScore)), gained: Math.max(0, safeNumber(turn.gained)), total: Math.max(0, safeNumber(turn.total))
  };
}

function normalizeWorkScene(scene) {
  const raw = scene && typeof scene === 'object' ? scene : {};
  const rawPuzzle = raw.puzzle && typeof raw.puzzle === 'object' ? raw.puzzle : null;
  const rawPuzzleText = rawPuzzle ? sanitizeText(rawPuzzle.puzzle, 100) : '';
  const rawBlankCount = rawPuzzle ? Math.max(0, Math.floor(safeNumber(rawPuzzle.blankCount))) : 0;
  return {
    mode: ['menu', 'active', 'solved', 'revealed', 'summary', 'stats'].includes(raw.mode) ? raw.mode : 'menu',
    type: sanitizeText(raw.type, 16), typeName: sanitizeText(raw.typeName, 20), name: sanitizeText(raw.name, 18) || '玩家',
    coins: Math.max(0, Math.floor(safeNumber(raw.coins))), workLimit: Math.max(0, Math.floor(safeNumber(raw.workLimit, 200))),
    attemptsLeft: Math.max(0, Math.floor(safeNumber(raw.attemptsLeft))), wrongCount: Math.max(0, Math.floor(safeNumber(raw.wrongCount))), elapsedMs: Math.max(0, safeNumber(raw.elapsedMs)), questionNo: Math.max(0, Math.floor(safeNumber(raw.questionNo))), formal: Boolean(raw.formal), difficultyScore: safeNumber(raw.difficultyScore), difficultyLabel: sanitizeText(raw.difficultyLabel, 16), difficultyMethod: sanitizeText(raw.difficultyMethod, 40), difficultyTier: sanitizeText(raw.difficultyTier, 40), lastResult: raw.lastResult && typeof raw.lastResult === 'object' ? { durationMs: Math.max(0, safeNumber(raw.lastResult.durationMs)), reward: Math.max(0, safeNumber(raw.lastResult.reward)), gross: Math.max(0, safeNumber(raw.lastResult.gross)), difficulty: sanitizeText(raw.lastResult.difficulty, 16), difficultyScore: safeNumber(raw.lastResult.difficultyScore), formal: Boolean(raw.lastResult.formal) } : null,
    puzzle: rawPuzzle ? {
      numbers: (Array.isArray(rawPuzzle.numbers) ? rawPuzzle.numbers : []).slice(0, 4).map((value) => safeNumber(value)), target: Math.max(1, Math.floor(safeNumber(rawPuzzle.target, 24))),
      decimal: Boolean(rawPuzzle.decimal), noSolution: Boolean(rawPuzzle.noSolution), unique: Boolean(rawPuzzle.unique), blankCount: rawBlankCount || (rawPuzzleText ? (rawPuzzleText.match(/0/g) || []).length : 0), puzzle: rawPuzzleText, answer: raw.mode === 'revealed' ? sanitizeText(rawPuzzle.answer, 100) : '', difficultyMethod: sanitizeText(rawPuzzle.difficultyMethod, 40), difficultyTier: sanitizeText(rawPuzzle.difficultyTier, 40), width: Math.max(1, Math.floor(safeNumber(rawPuzzle.width))), height: Math.max(1, Math.floor(safeNumber(rawPuzzle.height))),
      count: Math.max(0, Math.floor(safeNumber(rawPuzzle.count))), statements: (Array.isArray(rawPuzzle.statements) ? rawPuzzle.statements : []).slice(0, 8).map((statement) => sanitizeText(statement && statement.text, 80)), clues: (Array.isArray(rawPuzzle.clues) ? rawPuzzle.clues : []).slice(0, 13).map((line) => sanitizeText(line, 20)),
      level: Math.max(0, Math.floor(safeNumber(rawPuzzle.level))), stepLimit: Math.max(0, Math.floor(safeNumber(rawPuzzle.stepLimit))), stepsLeft: Math.max(0, Math.floor(safeNumber(rawPuzzle.stepsLeft))), value: sanitizeText(rawPuzzle.value, 32), options: (Array.isArray(rawPuzzle.options) ? rawPuzzle.options : []).slice(0, 8).map((option, index) => ({ index: Math.max(1, Math.floor(safeNumber(option && option.index, index + 1))), label: sanitizeText(option && option.label, 24), needsArg: Boolean(option && option.needsArg), color: /^#[0-9a-f]{6}$/i.test(String(option && option.color || '')) ? String(option.color) : '#db7633' })), history: (Array.isArray(rawPuzzle.history) ? rawPuzzle.history : []).slice(-12).map((item) => ({ option: Math.max(1, Math.floor(safeNumber(item && item.option))), label: sanitizeText(item && item.label, 24), before: sanitizeText(item && item.before, 32), after: sanitizeText(item && item.after, 32) }))
    } : null,
    batch: raw.batch && typeof raw.batch === 'object' ? { issued: Math.max(0, Math.floor(safeNumber(raw.batch.issued))), completed: Math.max(0, Math.floor(safeNumber(raw.batch.completed))), solved: Math.max(0, Math.floor(safeNumber(raw.batch.solved))), failed: Math.max(0, Math.floor(safeNumber(raw.batch.failed))), skipped: Math.max(0, Math.floor(safeNumber(raw.batch.skipped))), wrongAnswers: Math.max(0, Math.floor(safeNumber(raw.batch.wrongAnswers))), gross: Math.max(0, Math.floor(safeNumber(raw.batch.gross))), paid: Math.max(0, Math.floor(safeNumber(raw.batch.paid))), averageDifficulty: safeNumber(raw.batch.averageDifficulty), averageSolveSeconds: Math.max(0, Math.floor(safeNumber(raw.batch.averageSolveSeconds))), elapsedMs: Math.max(0, safeNumber(raw.batch.elapsedMs)) } : null,
    summary: raw.summary && typeof raw.summary === 'object' ? { issued: Math.max(0, Math.floor(safeNumber(raw.summary.issued))), completed: Math.max(0, Math.floor(safeNumber(raw.summary.completed))), solved: Math.max(0, Math.floor(safeNumber(raw.summary.solved))), failed: Math.max(0, Math.floor(safeNumber(raw.summary.failed))), skipped: Math.max(0, Math.floor(safeNumber(raw.summary.skipped))), wrongAnswers: Math.max(0, Math.floor(safeNumber(raw.summary.wrongAnswers))), gross: Math.max(0, Math.floor(safeNumber(raw.summary.gross))), paid: Math.max(0, Math.floor(safeNumber(raw.summary.paid))), averageDifficulty: safeNumber(raw.summary.averageDifficulty), averageSolveSeconds: Math.max(0, Math.floor(safeNumber(raw.summary.averageSolveSeconds))), elapsedMs: Math.max(0, safeNumber(raw.summary.elapsedMs)) } : null,
    stats: raw.stats && typeof raw.stats === 'object' ? {
      questions: Math.max(0, Math.floor(safeNumber(raw.stats.questions))), solved: Math.max(0, Math.floor(safeNumber(raw.stats.solved))), wrong: Math.max(0, Math.floor(safeNumber(raw.stats.wrong))), streak: Math.max(0, Math.floor(safeNumber(raw.stats.streak))), bestStreak: Math.max(0, Math.floor(safeNumber(raw.stats.bestStreak))), bestReward: Math.max(0, Math.floor(safeNumber(raw.stats.bestReward))), grossReward: Math.max(0, Math.floor(safeNumber(raw.stats.grossReward))), coinsEarned: Math.max(0, Math.floor(safeNumber(raw.stats.coinsEarned))), averageSeconds: Math.max(0, Math.floor(safeNumber(raw.stats.averageSeconds))), math24: Math.max(0, Math.floor(safeNumber(raw.stats.math24))), decimal: Math.max(0, Math.floor(safeNumber(raw.stats.decimal))), noSolution: Math.max(0, Math.floor(safeNumber(raw.stats.noSolution))), sudoku: Math.max(0, Math.floor(safeNumber(raw.stats.sudoku))), knights: Math.max(0, Math.floor(safeNumber(raw.stats.knights))), creek: Math.max(0, Math.floor(safeNumber(raw.stats.creek))), calculator: Math.max(0, Math.floor(safeNumber(raw.stats.calculator))), calculatorSolved: Math.max(0, Math.floor(safeNumber(raw.stats.calculatorSolved)))
    } : null
  };
}

function normalizeLoveCard(card) {
  if (!card || typeof card !== 'object') return null;
  if (card.hidden) return { type: '', name: '', color: '#26333a', emoji: '', hidden: true, count: 0 };
  const type = ['S', 'R', 'P', 'L', 'C'].includes(card.type) ? card.type : 'S';
  const defaults = {
    S: ['剪刀', '#3f8ee8', '✂'], R: ['石头', '#e0525b', '✊'], P: ['布', '#e4bd42', '✋'],
    L: ['爱', '#51b878', '🫰'], C: ['骗子', '#e56aa6', '🤞']
  };
  const fallback = defaults[type];
  return {
    type, name: sanitizeText(card.name, 8) || fallback[0], color: /^#[0-9a-f]{6}$/i.test(String(card.color || '')) ? String(card.color) : fallback[1],
    emoji: sanitizeText(card.emoji, 4) || fallback[2], hidden: false, count: Math.max(0, Math.floor(safeNumber(card.count)))
  };
}

function normalizeLovePlayer(player) {
  return {
    name: sanitizeText(player && player.name, 18) || '玩家', chips: Math.max(0, Math.floor(safeNumber(player && player.chips))),
    streetBet: Math.max(0, Math.floor(safeNumber(player && player.streetBet))), committed: Math.max(0, Math.floor(safeNumber(player && player.committed))),
    isBot: Boolean(player && player.isBot), isGuest: Boolean(player && player.isGuest), isTurn: Boolean(player && player.isTurn),
    isStarter: Boolean(player && player.isStarter), folded: Boolean(player && player.folded), revealedIndex: Math.floor(safeNumber(player && player.revealedIndex, -1)),
    declaration: sanitizeText(player && player.declaration, 18), declarationLabel: sanitizeText(player && player.declarationLabel, 12), publicAs: sanitizeText(player && player.publicAs, 8), revealLocked: Boolean(player && player.revealLocked),
    roundsWon: Math.max(0, Math.floor(safeNumber(player && player.roundsWon))), affectionDelta: safeNumber(player && player.affectionDelta),
    coinReward: Math.max(0, Math.floor(safeNumber(player && player.coinReward))),
    cards: (Array.isArray(player && player.cards) ? player.cards : []).slice(0, 3).map(normalizeLoveCard).filter(Boolean)
  };
}

// ---- 钓鱼牌（福建钓鱼牌）视图 ----
function normalizeFishingCard(card) {
  if (!card || typeof card !== 'object') return null;
  const color = card.color === 'black' || card.color === '黑' || card.color === 'B' ? 'black' : 'red';
  return {
    id: sanitizeText(card.id, 12), name: sanitizeText(card.name || card.rank || card.label || card.text, 4),
    color, point: Math.max(1, Math.min(8, Math.floor(safeNumber(card.point, card.value || 1)))),
    hidden: Boolean(card.hidden), owner: sanitizeText(card.owner, 18), eaten: Boolean(card.eaten),
    status: sanitizeText(card.status, 12)
  };
}

function normalizeFishingCardTable(table) {
  const raw = table && typeof table === 'object' ? table : {};
  const cardList = (value, max) => (Array.isArray(value) ? value : []).slice(0, max).map(normalizeFishingCard).filter(Boolean);
  return {
    status: ['menu', 'waiting', 'dealing', 'playing', 'round_result', 'finished'].includes(raw.status) ? raw.status : 'menu',
    mode: sanitizeText(raw.mode || raw.matchMode, 16) || 'single',
    matchMode: sanitizeText(raw.matchMode || raw.kind, 16),
    round: Math.max(0, Math.floor(safeNumber(raw.round, 1))),
    maxRounds: Math.max(1, Math.floor(safeNumber(raw.maxRounds, 1))),
    current: Math.max(0, Math.floor(safeNumber(raw.current, raw.currentIndex))),
    currentName: sanitizeText(raw.currentName, 18),
    phase: sanitizeText(raw.phase || raw.phaseLabel, 32),
    deckCount: Math.max(0, Math.floor(safeNumber(raw.deckCount, raw.drawPileCount == null ? raw.drawCount : raw.drawPileCount))),
    drawPileCount: Math.max(0, Math.floor(safeNumber(raw.drawPileCount, raw.deckCount == null ? raw.drawCount : raw.deckCount))),
    publicCards: cardList(raw.publicCards || raw.publicPool || raw.pool || raw.board || raw.common, 30),
    board: cardList(raw.board || raw.publicCards || raw.publicPool || raw.pool || raw.common, 30),
    scent: normalizeFishingCard(raw.scent || raw.topCard),
    deal: raw.deal && typeof raw.deal === 'object' ? {
      phase: sanitizeText(raw.deal.phase, 24), distributor: Math.max(-1, Math.floor(safeNumber(raw.deal.distributor, -1))),
      dealerDraws: cardList(raw.deal.dealerDraws, 8), selected: (Array.isArray(raw.deal.selected) ? raw.deal.selected : []).slice(0, 10).map((x) => Math.floor(safeNumber(x))),
      order: (Array.isArray(raw.deal.order) ? raw.deal.order : []).slice(0, 10).map((x) => Math.floor(safeNumber(x))),
      revealed: cardList(raw.deal.revealed, 8), head: Math.max(-1, Math.floor(safeNumber(raw.deal.head, -1))), direction: sanitizeText(raw.deal.direction, 12),
      piles: (Array.isArray(raw.deal.piles) ? raw.deal.piles : []).slice(0, 11).map((pile, i) => ({ index: Math.max(1, Math.floor(safeNumber(pile && pile.index, i + 1))), count: Math.max(0, Math.floor(safeNumber(pile && pile.count, Array.isArray(pile && pile.cards) ? pile.cards.length : 0))), cards: cardList(pile && pile.cards, 6) })),
      logs: (Array.isArray(raw.deal.logs) ? raw.deal.logs : []).slice(-8).map((line) => sanitizeText(line, 140))
    } : null,
    result: raw.result && typeof raw.result === 'object' ? {
      winnerName: sanitizeText(raw.result.winnerName, 18), reason: sanitizeText(raw.result.reason, 120),
      score: safeNumber(raw.result.score), reward: safeNumber(raw.result.reward), affectionDelta: safeNumber(raw.result.affectionDelta)
    } : null,
    players: (Array.isArray(raw.players) ? raw.players : []).slice(0, 4).map((player, index) => ({
      name: sanitizeText(player && player.name, 18) || `玩家${index + 1}`,
      isBot: Boolean(player && player.isBot), isGuest: Boolean(player && player.isGuest), isTurn: Boolean(player && player.isTurn),
      score: safeNumber(player && player.score), roundScore: safeNumber(player && (player.roundScore == null ? player.turnScore : player.roundScore)),
      handCount: Math.max(0, Math.floor(safeNumber(player && player.handCount, Array.isArray(player && player.hand) ? player.hand.length : 0))),
      eatenCount: Math.max(0, Math.floor(safeNumber(player && (player.eatenCount == null ? player.cardsEaten : player.eatenCount)))),
      hand: cardList(player && (player.hand || player.cards), 16), eaten: cardList(player && (player.eaten || player.collected || player.scoring), 30),
      lastAction: sanitizeText(player && player.lastAction, 80), rank: Math.max(0, Math.floor(safeNumber(player && player.rank))),
      reward: safeNumber(player && (player.reward == null ? player.coinReward : player.reward)), affectionDelta: safeNumber(player && player.affectionDelta)
    })),
    logs: (Array.isArray(raw.logs) ? raw.logs : []).slice(-8).map((line) => sanitizeText(line, 140)),
    help: (Array.isArray(raw.help) ? raw.help : []).slice(0, 5).map((line) => sanitizeText(line, 100)),
    quote: sanitizeText(raw.quote, 180)
  };
}

function normalizeLotteryTicket(ticket) {
  if (!ticket || typeof ticket !== 'object') return null;
  return {
    id: sanitizeText(ticket.id, 28), issue: sanitizeText(ticket.issue, 16), cost: Math.max(0, Math.floor(safeNumber(ticket.cost))), count: Math.max(1, Math.floor(safeNumber(ticket.count, 1))),
    red: (Array.isArray(ticket.red) ? ticket.red : []).slice(0, 5).map((value) => Math.max(1, Math.min(15, Math.floor(safeNumber(value, 1))))),
    blue: Math.max(0, Math.min(4, Math.floor(safeNumber(ticket.blue)))),
    drawRed: (Array.isArray(ticket.drawRed) ? ticket.drawRed : []).slice(0, 5).map((value) => Math.max(1, Math.min(15, Math.floor(safeNumber(value, 1))))),
    drawBlue: Math.max(0, Math.min(4, Math.floor(safeNumber(ticket.drawBlue)))),
    redMatches: Math.max(0, Math.min(5, Math.floor(safeNumber(ticket.redMatches)))), blueMatch: Boolean(ticket.blueMatch),
    tier: sanitizeText(ticket.tier, 16), prize: Math.max(0, Math.floor(safeNumber(ticket.prize))), status: sanitizeText(ticket.status, 16)
  };
}

function normalizeLotteryDraw(draw) {
  if (!draw || typeof draw !== 'object') return null;
  return {
    issue: sanitizeText(draw.issue, 16), drawnAt: Math.max(0, safeNumber(draw.drawnAt)),
    red: (Array.isArray(draw.red) ? draw.red : []).slice(0, 5).map((value) => Math.max(1, Math.min(15, Math.floor(safeNumber(value, 1))))),
    blue: Math.max(0, Math.min(4, Math.floor(safeNumber(draw.blue))))
  };
}

function normalizeSlotScene(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const rawGrid = Array.isArray(raw.grid) ? raw.grid : [];
  const grid = [];
  for (let r = 0; r < 3; r++) {
    const row = Array.isArray(rawGrid[r]) ? rawGrid[r] : [];
    grid.push([
      sanitizeText(row[0], 24) || 'PARCHMENT',
      sanitizeText(row[1], 24) || 'PARCHMENT',
      sanitizeText(row[2], 24) || 'PARCHMENT',
      sanitizeText(row[3], 24) || 'PARCHMENT',
      sanitizeText(row[4], 24) || 'PARCHMENT'
    ]);
  }
  const rawWinLines = Array.isArray(raw.winLines) ? raw.winLines : [];
  const winLines = rawWinLines.slice(0, 20).map((wl) => ({
    lineIndex: Math.max(1, Math.floor(safeNumber(wl && wl.lineIndex, 1))),
    lineName: sanitizeText(wl && wl.lineName, 24) || '',
    symbol: sanitizeText(wl && wl.symbol, 24) || 'PARCHMENT',
    count: Math.max(3, Math.min(5, Math.floor(safeNumber(wl && wl.count, 3)))),
    multiplier: Math.max(0, safeNumber(wl && wl.multiplier, 0)),
    payout: Math.max(0, Math.floor(safeNumber(wl && wl.payout, 0))),
    positions: (Array.isArray(wl && wl.positions) ? wl.positions : []).slice(0, 5).map((pos) => (
      Array.isArray(pos) ? [Math.max(0, Math.min(4, Math.floor(safeNumber(pos[0])))), Math.max(0, Math.min(2, Math.floor(safeNumber(pos[1]))))] : [0, 0]
    ))
  }));
  const rawScatters = Array.isArray(raw.scatters) ? raw.scatters : [];
  const scatters = rawScatters.slice(0, 15).map((pos) => (
    Array.isArray(pos) ? [Math.max(0, Math.min(4, Math.floor(safeNumber(pos[0])))), Math.max(0, Math.min(2, Math.floor(safeNumber(pos[1]))))] : [0, 0]
  ));
  const rawFs = raw.freeSpins && typeof raw.freeSpins === 'object' ? raw.freeSpins : {};
  const isFreeSpin = Boolean(raw.isFreeSpin || rawFs.isFreeSpin);
  return {
    playerName: sanitizeText(raw.playerName, 24) || '调查员',
    bet: Math.max(0, Math.floor(safeNumber(raw.bet, 20))),
    lineBet: Math.max(1, Math.floor(safeNumber(raw.lineBet, 1))),
    totalPayout: Math.max(0, Math.floor(safeNumber(raw.totalPayout, 0))),
    netProfit: Math.floor(safeNumber(raw.netProfit, 0)),
    affectionDelta: Math.floor(safeNumber(raw.affectionDelta, 0)),
    quote: sanitizeText(raw.quote, 200),
    grid,
    winLines,
    scatters,
    isFreeSpin,
    freeSpins: {
      triggered: Boolean(rawFs.triggered),
      isFreeSpin,
      current: Math.max(0, Math.floor(safeNumber(rawFs.current, 0))),
      remaining: Math.max(0, Math.floor(safeNumber(rawFs.remaining, 0))),
      totalSpins: Math.max(0, Math.floor(safeNumber(rawFs.totalSpins || rawFs.total, 0))),
      count: Math.max(0, Math.floor(safeNumber(rawFs.count, 0))),
      multiplier: Math.max(1, Math.floor(safeNumber(rawFs.multiplier, 2))),
      instantPay: Math.max(0, Math.floor(safeNumber(rawFs.instantPay, 0))),
      totalWon: Math.max(0, Math.floor(safeNumber(rawFs.totalWon, 0)))
    },
    static: Boolean(raw.static)
  };
}

function normalizeCthulhudleScene(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const rawGuesses = Array.isArray(raw.guesses) ? raw.guesses : [];
  const guesses = rawGuesses.slice(0, 8).map((g) => {
    if (!g || typeof g !== 'object') return null;
    const normCell = (cell) => {
      const c = cell && typeof cell === 'object' ? cell : { text: String(cell || '') };
      const match = ['green', 'yellow', 'gray'].includes(c.match) ? c.match : 'gray';
      const arrow = ['up', 'down', 'none'].includes(c.arrow) ? c.arrow : 'none';
      return { text: sanitizeText(c.text, 36), match, arrow };
    };
    return {
      name: normCell(g.name),
      category: normCell(g.category),
      siz: normCell(g.siz),
      db: normCell(g.db),
      sc: normCell(g.sc),
      mov: normCell(g.mov),
      isWin: Boolean(g.isWin)
    };
  }).filter(Boolean);

  return {
    mode: raw.mode === 'multi' ? 'multi' : 'single',
    status: ['playing', 'finished'].includes(raw.status) ? raw.status : 'playing',
    maxGuesses: Math.max(1, Math.min(20, Math.floor(safeNumber(raw.maxGuesses, 8)))),
    guesses,
    isWin: Boolean(raw.isWin),
    targetName: sanitizeText(raw.targetName, 36),
    targetCategory: sanitizeText(raw.targetCategory, 36),
    rewardCoins: Math.floor(safeNumber(raw.rewardCoins, 0)),
    penaltyCoins: Math.floor(safeNumber(raw.penaltyCoins, 100)),
    lastAction: sanitizeText(raw.lastAction, 120),
    notice: sanitizeText(raw.notice, 160),
    pendingChoices: Array.isArray(raw.pendingChoices)
      ? raw.pendingChoices.slice(0, 10).map((c) => sanitizeText(c, 36)).filter(Boolean)
      : [],
    pendingType: sanitizeText(raw.pendingType, 24)
  };
}

function normalizeStoreScene(raw, input) {
  if (!raw || typeof raw !== 'object') return null;
  const rawUser = raw.user || {};
  let defaultUserName = '玩家';
  if (input && input.subtitle) {
    const p = input.subtitle.split('·')[0];
    if (p) defaultUserName = p.trim();
  }
  const user = {
    name: sanitizeText(rawUser.name || defaultUserName, 32),
    coins: Math.max(0, Math.floor(safeNumber(rawUser.coins, 0))),
    affection: Math.floor(safeNumber(rawUser.affection, 0)),
    relationName: sanitizeText(rawUser.relationName || '普通', 20),
    relationColor: sanitizeText(rawUser.relationColor || '#f3c969', 20)
  };

  const rawModels = Array.isArray(raw.models) ? raw.models : [];
  const models = rawModels.map((m, idx) => {
    if (!m || typeof m !== 'object') return null;
    return {
      index: Math.max(1, Math.floor(safeNumber(m.index, idx + 1))),
      code: sanitizeText(m.code, 24),
      modelName: sanitizeText(m.modelName, 40),
      price: Math.max(0, Math.floor(safeNumber(m.price, 0))),
      affection: Math.floor(safeNumber(m.affection, 0)),
      owned: Math.max(0, Math.floor(safeNumber(m.owned, 0)))
    };
  }).filter(Boolean);

  const rawPrompt = raw.promptItem || {};
  const promptItem = {
    code: sanitizeText(rawPrompt.code || '提示词', 20),
    name: sanitizeText(rawPrompt.name || '额外编写配置提示词', 40),
    price: Math.max(0, Math.floor(safeNumber(rawPrompt.price, 200))),
    affection: Math.floor(safeNumber(rawPrompt.affection, 10)),
    owned: Math.max(0, Math.floor(safeNumber(rawPrompt.owned, 0))),
    desc: sanitizeText(rawPrompt.desc || '突破每日1次自定义提示词创建上限，超出后自动消耗此配额', 120)
  };

  const rawInstructions = Array.isArray(raw.instructions) ? raw.instructions : [];
  const instructions = (rawInstructions.length ? rawInstructions : [
    '• 选购指令: .yan 购买 <代号|提示词> [数量]  (亦支持快捷指令 .购买，如: .yan 购买 deepseek 3)',
    '• 智能调用: 在 LogAI 战报分析或角色扮演时附带代号即可自动切换 (如: .logai deepseek <链接>)',
    '• 好感加持: 每次购买大模型或提示词均可实时获得骰娘好感加持，好感越高关系越亲密！'
  ]).map((s) => sanitizeText(s, 160));

  const rawPage = raw.page || (input && (input.storePage || input.profilePage)) || 1;
  const rawTotalPages = raw.totalPages || (input && (input.storeTotalPages || input.profileTotalPages)) || 1;
  const rawTotalModels = raw.totalModels != null ? raw.totalModels : (Array.isArray(raw.allModels) ? raw.allModels.length : models.length);

  return {
    user,
    models,
    allModels: Array.isArray(raw.allModels) ? raw.allModels : models,
    page: Math.max(1, Math.floor(safeNumber(rawPage, 1))),
    totalPages: Math.max(1, Math.floor(safeNumber(rawTotalPages, 1))),
    totalModels: Math.max(0, Math.floor(safeNumber(rawTotalModels, models.length))),
    promptItem,
    instructions,
    categoryTitle: sanitizeText(raw.categoryTitle || 'LogAI 智能模型专区', 40),
    featuredTitle: sanitizeText(raw.featuredTitle || 'LogAI 功能特权专区', 40)
  };
}

function defaultHelpCategories() {
  return [
    {
      icon: '🌾',
      title: '庄园生态',
      subtitle: '深度经营 / 种植养殖 / 商业地产',
      color: '#48bb78',
      items: [
        { cmd: '.庄园', desc: '总览大厅，物价指数与突发新闻' },
        { cmd: '.农场', desc: '开垦播种收获，20种农作物自选' },
        { cmd: '.牧场', desc: '扩建兽栏育雏，10种禽畜养殖产出' },
        { cmd: '.楼市', desc: '商业地产建造升级，每日躺平收租' },
        { cmd: '.偷菜', desc: '踩点潜入好友庄园顺手牵羊' },
        { cmd: '.市场 / .仓库', desc: '实时物价买卖，背包存货清仓' }
      ]
    },
    {
      icon: '🃏',
      title: '经典棋牌',
      subtitle: '多人对决 / 牌技博弈 / 经典竞技',
      color: '#ecc94b',
      items: [
        { cmd: '.德州', desc: '德州扑克，人机对战/开房/盲注进阶' },
        { cmd: '.斗地主', desc: '经典斗地主，三人单副/四人双副' },
        { cmd: '.四只刀', desc: '福建经典四支刀，前墩后墩刁牌博弈' },
        { cmd: '.21点', desc: '王牌二十一点，生化7王牌对抗' },
        { cmd: '.钓鱼牌', desc: '福建56张象棋牌，同字吃碰摸胡' }
      ]
    },
    {
      icon: '🎰',
      title: '休闲博彩',
      subtitle: '惊险心跳 / 幸运乐透 / 极限翻盘',
      color: '#2de296',
      items: [
        { cmd: '.恶魔', desc: '恶魔轮盘赌，实弹空包道具对轰对弈' },
        { cmd: '.双色球', desc: '每日18:00开奖，机选高倍返奖' },
        { cmd: '.刮刮', desc: '即开型刮刮乐，多档面额趣味彩票' },
        { cmd: '.视频扑克', desc: '经典电玩扑克，换牌赢取大彩金' },
        { cmd: '.生死骰 / .借款', desc: '孤注一掷全部身家，破产急速救济' }
      ]
    },
    {
      icon: '🧩',
      title: '探险解谜',
      subtitle: '克苏鲁猜谜 / 智力打工 / 摸金夺宝',
      color: '#4299e1',
      items: [
        { cmd: '.克一把', desc: '克苏鲁Wordle多维推导神话生物' },
        { cmd: '.打工', desc: '24点/数独/计算器等智力打工' },
        { cmd: '.钓鱼', desc: '三级水域休闲钓鱼，收集鱼图鉴' },
        { cmd: '.古墓', desc: '古墓摸金夺宝，耐久决策撤离' },
        { cmd: '.赏金 / .神抽', desc: '战术网格赏金对决，亡命神抽' }
      ]
    },
    {
      icon: '💖',
      title: '互动养成',
      subtitle: '好感羁绊 / 个人成就 / 全服争霸',
      color: '#ed64a6',
      items: [
        { cmd: '.签到', desc: '每日签到打卡，领取好感与游戏币' },
        { cmd: '.投喂', desc: '投喂骰娘特色美食，拉升好感羁绊' },
        { cmd: '.我的', desc: '个人综合档案，好感与全项目战绩' },
        { cmd: '.商店', desc: '游戏道具/特权礼包/提示词配额' },
        { cmd: '.排行', desc: '综合/好感/财富/各游戏全服排行榜' }
      ]
    },
    {
      icon: '🚀',
      title: '快捷指引',
      subtitle: '新手入门 / 安全防御 / 交互指令',
      color: '#9f7aea',
      items: [
        { cmd: '.注册 <名字>', desc: '新人首次必填，绑定专属游戏档案' },
        { cmd: '.改名 <新名>', desc: '随时更改角色昵称（限9字内）' },
        { cmd: '.安保', desc: '雇佣1-8级庄园警卫防偷并反噬罚金' },
        { cmd: '.帮助 <游戏名>', desc: '查询指定游戏的详细规则与指令' },
        { cmd: '官方Bot按钮', desc: '点选底部快捷菜单免打字操作' }
      ]
    }
  ];
}

function normalizeHelpCategory(rawCat) {
  if (!rawCat || typeof rawCat !== 'object') return null;
  const items = (Array.isArray(rawCat.items) ? rawCat.items : []).slice(0, 8).map((it) => {
    if (typeof it === 'string') {
      const parts = it.split(/\s*[-—|：:]\s*/);
      return { cmd: sanitizeText(parts[0] || '', 24), desc: sanitizeText(parts.slice(1).join(' ') || '', 60) };
    }
    return {
      cmd: sanitizeText(it && it.cmd, 24),
      desc: sanitizeText(it && it.desc, 60),
      tag: sanitizeText(it && it.tag, 16)
    };
  });
  return {
    icon: sanitizeText(rawCat.icon, 8) || '🎮',
    title: sanitizeText(rawCat.title, 24) || '功能分类',
    subtitle: sanitizeText(rawCat.subtitle, 40) || '',
    color: sanitizeText(rawCat.color, 16) || '#ecc94b',
    items
  };
}

function normalizeHelpScene(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const categories = (Array.isArray(raw.categories) ? raw.categories : []).map(normalizeHelpCategory).filter(Boolean);
  return {
    userName: sanitizeText(raw.userName, 24) || '冒险家',
    coins: Math.max(0, Math.floor(safeNumber(raw.coins, 0))),
    affection: Math.floor(safeNumber(raw.affection, 0)),
    tip: sanitizeText(raw.tip, 180) || '所有游戏均支持「.入口」直接发起，亦可使用「.yan 入口」；查阅详细玩法请输入「.帮助 游戏名」或对应教程！',
    categories: categories.length > 0 ? categories.slice(0, 6) : defaultHelpCategories()
  };
}

function normalizeView(input) {
  const rawLines = Array.isArray(input && input.lines) ? input.lines : [];
  const rawMeters = Array.isArray(input && input.meters) ? input.meters : [];
  const rawRankings = Array.isArray(input && input.rankings) ? input.rankings : [];
  const rawModules = Array.isArray(input && input.modules) ? input.modules : [];
  const rawTiles = Array.isArray(input && input.tiles) ? input.tiles : [];
  const rawPoker = input && input.pokerTable && typeof input.pokerTable === 'object' ? input.pokerTable : null;
  const rawBlackjack = input && input.blackjackTable && typeof input.blackjackTable === 'object' ? input.blackjackTable : null;
  const rawTutorial = input && input.tutorial && typeof input.tutorial === 'object' ? input.tutorial : null;
  const rawScratch = input && input.scratchTicket && typeof input.scratchTicket === 'object' ? input.scratchTicket : null;
  const rawLottery = input && input.lotteryScene && typeof input.lotteryScene === 'object' ? input.lotteryScene : null;
  const rawDeathDice = input && input.deathDiceScene && typeof input.deathDiceScene === 'object' ? input.deathDiceScene : null;
  const rawLoan = input && input.loanScene && typeof input.loanScene === 'object' ? input.loanScene : null;
  const rawVideoPoker = input && input.videoPokerScene && typeof input.videoPokerScene === 'object' ? input.videoPokerScene : null;
  const rawDmd = input && input.dmdTable && typeof input.dmdTable === 'object' ? input.dmdTable : null;
  const rawFarkle = input && input.farkleTable && typeof input.farkleTable === 'object' ? input.farkleTable : null;
  const rawLove = input && input.loveTable && typeof input.loveTable === 'object' ? input.loveTable : null;
  // 钓鱼牌模块使用独立的牌桌视图；同时兼容 fishingCardScene 命名，便于旧版插件迁移。
  const rawFishingCard = input && input.fishingCardTable && typeof input.fishingCardTable === 'object' ? input.fishingCardTable
    : (input && input.fishingCardScene && typeof input.fishingCardScene === 'object' ? input.fishingCardScene : null);
  const rawFishing = input && input.fishingScene && typeof input.fishingScene === 'object' ? input.fishingScene : null;
  const rawDaily = input && input.dailyScene && typeof input.dailyScene === 'object' ? input.dailyScene : null;
  const rawGift = input && input.giftScene && typeof input.giftScene === 'object' ? input.giftScene : null;
  const rawAuction = input && input.auctionScene && typeof input.auctionScene === 'object' ? input.auctionScene : null;
  const rawTomb = input && input.tombScene && typeof input.tombScene === 'object' ? input.tombScene : null;
  const rawBounty = input && input.bountyScene && typeof input.bountyScene === 'object' ? input.bountyScene : null;
  const rawDemon = input && input.demonScene && typeof input.demonScene === 'object' ? input.demonScene : null;
  const rawLandlord = input && input.landlordTable && typeof input.landlordTable === 'object' ? input.landlordTable : null;
  const rawWork = input && input.workScene && typeof input.workScene === 'object' ? input.workScene : null;
  const rawAlchemy = input && input.alchemyTable && typeof input.alchemyTable === 'object' ? input.alchemyTable : null;
  const rawFourKnife = input && input.fourKnifeTable && typeof input.fourKnifeTable === 'object' ? input.fourKnifeTable : null;
  const rawSlot = input && input.slotScene && typeof input.slotScene === 'object' ? input.slotScene
    : (input && input.slotTable && typeof input.slotTable === 'object' ? input.slotTable : null);
  const rawCthulhudle = input && input.cthulhudleScene && typeof input.cthulhudleScene === 'object' ? input.cthulhudleScene
    : (input && (input.kind === 'cthulhudle' || input.kind === '克一把') ? input : null);
  const rawStore = input && input.storeScene && typeof input.storeScene === 'object' ? input.storeScene
    : (input && (input.kind === 'store' || input.kind === '商店' || input.kind === '商城') ? input : null);
  const rawEstateHub = input && input.estateHubScene && typeof input.estateHubScene === 'object' ? input.estateHubScene : null;
  const rawFarm = input && input.farmScene && typeof input.farmScene === 'object' ? input.farmScene : null;
  const rawRanch = input && input.ranchScene && typeof input.ranchScene === 'object' ? input.ranchScene : null;
  const rawEstate = input && input.estateScene && typeof input.estateScene === 'object' ? input.estateScene : null;
  const rawEstateCollect = input && input.estateCollectScene && typeof input.estateCollectScene === 'object' ? input.estateCollectScene
    : (input && (input.kind === 'estateCollect' || input.kind === '收租') ? input : null);
  const rawMarket = input && input.marketScene && typeof input.marketScene === 'object' ? input.marketScene : null;
  const rawSecurity = input && input.securityScene && typeof input.securityScene === 'object' ? input.securityScene : null;
  const rawSeedStore = input && input.seedStoreScene && typeof input.seedStoreScene === 'object' ? input.seedStoreScene : null;
  const rawCubStore = input && input.cubStoreScene && typeof input.cubStoreScene === 'object' ? input.cubStoreScene : null;
  const rawBuildingStore = input && input.buildingStoreScene && typeof input.buildingStoreScene === 'object' ? input.buildingStoreScene : null;
  const rawStealRadar = input && input.stealRadarScene && typeof input.stealRadarScene === 'object' ? input.stealRadarScene : null;
  const rawWarehouse = input && input.warehouseScene && typeof input.warehouseScene === 'object' ? input.warehouseScene : null;
  const rawIndustry = input && input.industryScene && typeof input.industryScene === 'object' ? input.industryScene : null;
  const rawIndustryMarket = input && input.industryMarketScene && typeof input.industryMarketScene === 'object' ? input.industryMarketScene : null;
  const rawIndustryWarehouse = input && input.industryWarehouseScene && typeof input.industryWarehouseScene === 'object' ? input.industryWarehouseScene : null;
  const rawIndustryPreview = input && input.industryPreviewScene && typeof input.industryPreviewScene === 'object' ? input.industryPreviewScene : null;
  const rawMilestones = input && input.milestonesScene && typeof input.milestonesScene === 'object' ? input.milestonesScene
    : (input && (input.kind === 'milestones' || input.kind === '里程碑' || input.kind === '成就') ? input : null);
  const rawHelp = input && input.helpScene && typeof input.helpScene === 'object' ? input.helpScene
    : (input && (input.kind === 'help' || input.kind === '帮助' || input.kind === '菜单' || input.kind === '导航') ? input : null);
  const rawExchange = input && input.exchangeScene && typeof input.exchangeScene === 'object' ? input.exchangeScene
    : (input && (input.kind === 'exchange' || input.kind === '证券' || input.kind === '交易' || input.kind === '外汇' || input.kind === '股市') ? input : null);
  return {
    kind: sanitizeText(input && input.kind, 32) || 'profile',
    title: sanitizeText(input && input.title, 80) || '骰娘好感度',
    subtitle: sanitizeText(input && input.subtitle, 160),
    coins: Math.max(0, Math.floor(safeNumber(input && input.coins, 0))),
    name: sanitizeText(input && input.name, 32),
    profilePage: Math.max(1, Math.floor(safeNumber(input && input.profilePage, 1))),
    profileTotalPages: Math.max(1, Math.floor(safeNumber(input && input.profileTotalPages, 1))),
    profilePageSize: Math.max(1, Math.floor(safeNumber(input && input.profilePageSize, 6))),
    quote: sanitizeText(input && input.quote, 300),
    lines: rawLines.slice(0, 24).map((line) => {
      if (line && typeof line === 'object') return `${sanitizeText(line.label, 80)}：${sanitizeText(line.value, 180)}`;
      return sanitizeText(line, 240);
    }),
    meters: rawMeters.slice(0, 8).map((meter) => ({
      label: sanitizeText(meter && meter.label, 40),
      text: sanitizeText(meter && meter.text, 60),
      value: safeNumber(meter && meter.value),
      min: safeNumber(meter && meter.min),
      max: safeNumber(meter && meter.max, 1)
    })),
    rankings: rawRankings.slice(0, 10).map((row, index) => ({
      rank: Math.max(1, Math.floor(safeNumber(row && row.rank, index + 1))),
      name: sanitizeText(row && row.name, 24) || '玩家',
      primary: sanitizeText(row && row.primary, 48),
      secondary: sanitizeText(row && row.secondary, 80),
      ratio: Math.max(0, Math.min(1, safeNumber(row && row.ratio))),
      details: (Array.isArray(row && row.details) ? row.details : []).slice(0, 5).map((detail) => ({
        label: sanitizeText(detail && detail.label, 12), value: sanitizeText(detail && detail.value, 16),
        tone: normalizeTone(detail && detail.tone)
      }))
    })),
    // 资料卡由插件按页提供模块；这里保留足够空间，避免最后一页被旧的8项上限截断。
    modules: rawModules.slice(0, 24).map((module) => ({
      key: sanitizeText(module && module.key, 20), name: sanitizeText(module && module.name, 30),
      plays: safeNumber(module && module.plays), wins: safeNumber(module && module.wins),
      losses: safeNumber(module && module.losses), draws: safeNumber(module && module.draws),
      best: safeNumber(module && module.best), profit: safeNumber(module && module.profit),
      affection: safeNumber(module && module.affection), affectionGained: safeNumber(module && module.affectionGained),
      affectionLost: safeNumber(module && module.affectionLost), grandSlams: safeNumber(module && module.grandSlams),
      bestPokerHand: sanitizeText(module && module.bestPokerHand, 20),
      hitRate:sanitizeText(module?.hitRate,16),maxOdds:sanitizeText(module?.maxOdds,16)
    })),
    tiles: rawTiles.slice(0, 15).map((tile) => ({
      label: sanitizeText(tile && tile.label, 30), value: sanitizeText(tile && tile.value, 40),
      tone: normalizeTone(tile && tile.tone)
    })),
    pokerTable: rawPoker ? {
      status: ['waiting', 'playing', 'between_hands', 'finished'].includes(rawPoker.status) ? rawPoker.status : 'playing',
      handNo: Math.max(0, Math.floor(safeNumber(rawPoker.handNo))),
      stage: sanitizeText(rawPoker.stage, 32), pot: Math.max(0, safeNumber(rawPoker.pot)), currentBet: Math.max(0, safeNumber(rawPoker.currentBet)),
      board: (Array.isArray(rawPoker.board) ? rawPoker.board : []).slice(0, 5).map(normalizePlayingCard),
      seats: (Array.isArray(rawPoker.seats) ? rawPoker.seats : []).slice(0, 6).map((seat) => ({
        name: sanitizeText(seat && seat.name, 18) || '玩家', stack: Math.max(0, safeNumber(seat && seat.stack)),
        roundBet: Math.max(0, safeNumber(seat && seat.roundBet)), totalBet: Math.max(0, safeNumber(seat && seat.totalBet)),
        status: sanitizeText(seat && seat.status, 18), isTurn: Boolean(seat && seat.isTurn),
        isDealer: Boolean(seat && seat.isDealer), isBot: Boolean(seat && seat.isBot), isGuest: Boolean(seat && seat.isGuest),
        cards: (Array.isArray(seat && seat.cards) ? seat.cards : []).slice(0, 2).map(normalizePlayingCard).filter(Boolean)
      })),
      lastAction: sanitizeText(rawPoker.lastAction, 160), nextAction: sanitizeText(rawPoker.nextAction, 180)
    } : null,
    blackjackTable: rawBlackjack ? {
      round: Math.max(1, Math.floor(safeNumber(rawBlackjack.round, 1))), target: Math.max(1, Math.floor(safeNumber(rawBlackjack.target, 21))),
      turn: rawBlackjack.turn === 'enemy' ? 'enemy' : 'player', phase: rawBlackjack.phase === 'round_result' ? 'round_result' : 'playing',
      player: normalizeBlackjackActor(rawBlackjack.player, false), enemy: normalizeBlackjackActor(rawBlackjack.enemy, true),
      buffs: (Array.isArray(rawBlackjack.buffs) ? rawBlackjack.buffs : []).slice(0, 16).map((buff) => ({
        name: sanitizeText(buff && buff.name, 20), side: buff && buff.side === 'enemy' ? 'enemy' : 'player'
      })),
      roundResult: rawBlackjack.roundResult && typeof rawBlackjack.roundResult === 'object' ? {
        playerSum: Math.max(0, Math.floor(safeNumber(rawBlackjack.roundResult.playerSum))),
        enemySum: Math.max(0, Math.floor(safeNumber(rawBlackjack.roundResult.enemySum))),
        tie: Boolean(rawBlackjack.roundResult.tie), winnerName: sanitizeText(rawBlackjack.roundResult.winnerName, 24),
        loserName: sanitizeText(rawBlackjack.roundResult.loserName, 24), damage: Math.max(0, Math.floor(safeNumber(rawBlackjack.roundResult.damage))),
        nextStarter: rawBlackjack.roundResult.nextStarter === 'enemy' ? 'enemy' : 'player',
        nextStarterName: sanitizeText(rawBlackjack.roundResult.nextStarterName, 24),
        matchFinished: Boolean(rawBlackjack.roundResult.matchFinished)
      } : null,
      recentActions: (Array.isArray(rawBlackjack.recentActions) ? rawBlackjack.recentActions : []).slice(-2).map((line) => sanitizeText(line, 180)),
      lastAction: sanitizeText(rawBlackjack.lastAction, 180)
    } : null,
    tutorial: rawTutorial ? {
      layout: rawTutorial.layout === 'table' ? 'table' : 'cards', page: Math.max(1, Math.floor(safeNumber(rawTutorial.page, 1))), total: Math.max(1, Math.floor(safeNumber(rawTutorial.total, 1))),
      entries: (Array.isArray(rawTutorial.entries) ? rawTutorial.entries : []).slice(0, 10).map((entry) => ({
        title: sanitizeText(entry && entry.title, 30), description: sanitizeText(entry && entry.description, 180), tag: sanitizeText(entry && entry.tag, 24)
      })),
      columns: (Array.isArray(rawTutorial.columns) ? rawTutorial.columns : []).slice(0, 12).map((column) => ({ title: sanitizeText(Array.isArray(column) ? column[0] : column && column.title, 24), width: Math.max(30, Math.min(500, safeNumber(Array.isArray(column) ? column[1] : column && column.width, 80))) })),
      rows: (Array.isArray(rawTutorial.rows) ? rawTutorial.rows : []).slice(0, 12).map((row) => (Array.isArray(row) ? row : []).slice(0, 12).map((cell) => sanitizeText(cell, 100)))
    } : null,
    scratchTicket: rawScratch ? {
      denom: Math.max(1, Math.floor(safeNumber(rawScratch.denom, 10))), type: sanitizeText(rawScratch.type, 24),
      revealed: Boolean(rawScratch.revealed), maxPrize: Math.max(0, Math.floor(safeNumber(rawScratch.maxPrize))),
      prize: Math.max(0, Math.floor(safeNumber(rawScratch.prize))), multiplier: Math.max(0, safeNumber(rawScratch.multiplier)), affectionDelta: safeNumber(rawScratch.affectionDelta),
      lucky: rawScratch.lucky == null ? null : sanitizeText(rawScratch.lucky, 12), serial: sanitizeText(rawScratch.serial, 20),
      cells: (Array.isArray(rawScratch.cells) ? rawScratch.cells : []).slice(0, 9).map((cell) => ({
        symbol: sanitizeText(cell && cell.symbol, 24), value: Math.max(0, safeNumber(cell && cell.value)), winning: Boolean(cell && cell.winning)
      }))
    } : null,
    slotScene: rawSlot ? normalizeSlotScene(rawSlot) : null,
    cthulhudleScene: rawCthulhudle ? normalizeCthulhudleScene(rawCthulhudle) : null,
    storeScene: rawStore ? normalizeStoreScene(rawStore, input) : null,
    estateHubScene: rawEstateHub,
    farmScene: rawFarm,
    ranchScene: rawRanch,
    estateScene: rawEstate,
    estateCollectScene: rawEstateCollect,
    marketScene: rawMarket,
    securityScene: rawSecurity,
    rentalScene: input && input.rentalScene && typeof input.rentalScene === 'object' ? input.rentalScene : null,
    seedStoreScene: rawSeedStore,
    cubStoreScene: rawCubStore,
    buildingStoreScene: rawBuildingStore,
    stealRadarScene: rawStealRadar,
    warehouseScene: rawWarehouse,
    industryScene: rawIndustry,
    industryMarketScene: rawIndustryMarket,
    industryWarehouseScene: rawIndustryWarehouse,
    industryPreviewScene: rawIndustryPreview,
    milestonesScene: rawMilestones,
    overview: (input && input.overview) || (rawMilestones && rawMilestones.overview) || null,
    targetQuery: sanitizeText(input && input.targetQuery, 64),
    targetMilestone: (input && input.targetMilestone && typeof input.targetMilestone === 'object') ? input.targetMilestone : null,
    marketReceiptScene: input && input.marketReceiptScene && typeof input.marketReceiptScene === 'object' ? input.marketReceiptScene : null,
    helpScene: rawHelp ? normalizeHelpScene(rawHelp) : null,
    exchangeScene: rawExchange,
    lotteryScene: rawLottery ? {
      mode: ['menu', 'ticket', 'status', 'result', 'history'].includes(rawLottery.mode) ? rawLottery.mode : 'menu',
      issue: sanitizeText(rawLottery.issue, 16), price: Math.max(0, Math.floor(safeNumber(rawLottery.price))),
      drawAt: Math.max(0, safeNumber(rawLottery.drawAt)), expiresAt: Math.max(0, safeNumber(rawLottery.expiresAt)), status: sanitizeText(rawLottery.status, 160),
      selectedRed: (Array.isArray(rawLottery.selectedRed) ? rawLottery.selectedRed : []).slice(0, 5).map((value) => Math.max(1, Math.min(15, Math.floor(safeNumber(value, 1))))),
      selectedBlue: Math.max(0, Math.min(4, Math.floor(safeNumber(rawLottery.selectedBlue)))),
      drawnRed: (Array.isArray(rawLottery.drawnRed) ? rawLottery.drawnRed : []).slice(0, 5).map((value) => Math.max(1, Math.min(15, Math.floor(safeNumber(value, 1))))),
      drawnBlue: Math.max(0, Math.min(4, Math.floor(safeNumber(rawLottery.drawnBlue)))),
      redMatches: Math.max(0, Math.min(5, Math.floor(safeNumber(rawLottery.redMatches)))), blueMatch: Boolean(rawLottery.blueMatch),
      tier: sanitizeText(rawLottery.tier, 16), prize: Math.max(0, Math.floor(safeNumber(rawLottery.prize))), totalPrize: Math.max(0, Math.floor(safeNumber(rawLottery.totalPrize))),
      grandJackpot: Math.max(0, safeNumber(rawLottery.grandJackpot)),
      totalTickets: Math.max(0, Math.floor(safeNumber(rawLottery.totalTickets))),
      totalRows: Math.max(0, Math.floor(safeNumber(rawLottery.totalRows))),
      page: Math.max(1, Math.floor(safeNumber(rawLottery.page, 1))),
      totalPages: Math.max(1, Math.floor(safeNumber(rawLottery.totalPages, 1))),
      pageSize: Math.max(1, Math.min(6, Math.floor(safeNumber(rawLottery.pageSize, 6)))),
      tickets: (Array.isArray(rawLottery.tickets) ? rawLottery.tickets : []).slice(0, 6).map(normalizeLotteryTicket).filter(Boolean),
      history: (Array.isArray(rawLottery.history) ? rawLottery.history : []).slice(0, 6).map(normalizeLotteryTicket).filter(Boolean),
      draws: (Array.isArray(rawLottery.draws) ? rawLottery.draws : []).slice(0, 6).map(normalizeLotteryDraw).filter(Boolean),
      prizeTable: (Array.isArray(rawLottery.prizeTable) ? rawLottery.prizeTable : []).slice(0, 10).map((row) => ({
        label: sanitizeText(row && row.label, 20), tier: sanitizeText(row && row.tier, 16), prize: Math.max(0, Math.floor(safeNumber(row && row.prize)))
      }))
    } : null,
    deathDiceScene: rawDeathDice ? {
      mode: rawDeathDice.mode === 'result' ? 'result' : 'menu', difficulty: rawDeathDice.difficulty === '困难' ? '困难' : '简单',
      stake: Math.max(0, Math.floor(safeNumber(rawDeathDice.stake))), multiplier: Math.max(0, safeNumber(rawDeathDice.multiplier)),
      roll: Math.max(0, Math.min(6, Math.floor(safeNumber(rawDeathDice.roll)))), survived: Boolean(rawDeathDice.survived),
      payout: Math.max(0, Math.floor(safeNumber(rawDeathDice.payout))), balance: Math.max(0, Math.floor(safeNumber(rawDeathDice.balance))),
      faces: (Array.isArray(rawDeathDice.faces) ? rawDeathDice.faces : []).slice(0, 6).map((face) => sanitizeText(face, 8)),
      loanRepaid: Math.max(0, Math.floor(safeNumber(rawDeathDice.loanRepaid))), affectionRestored: Math.max(0, Math.floor(safeNumber(rawDeathDice.affectionRestored)))
    } : null,
    loanScene: rawLoan ? {
      mode: ['status', 'borrowed', 'ineligible', 'repaid', 'refused'].includes(rawLoan.mode) ? rawLoan.mode : 'status',
      balance: Math.max(0, Math.floor(safeNumber(rawLoan.balance))), affection: Math.floor(safeNumber(rawLoan.affection)),
      eligible: Boolean(rawLoan.eligible), refused: Boolean(rawLoan.refused), canRepay: Boolean(rawLoan.canRepay),
      inLowestTier: Boolean(rawLoan.inLowestTier), lastChanceUsed: Boolean(rawLoan.lastChanceUsed), isLastChance: Boolean(rawLoan.isLastChance),
      outstanding: Math.max(0, Math.floor(safeNumber(rawLoan.outstanding))), debt: Math.max(0, Math.floor(safeNumber(rawLoan.debt))),
      threshold: Math.max(0, Math.floor(safeNumber(rawLoan.threshold))), nextPenalty: Math.max(0, Math.floor(safeNumber(rawLoan.nextPenalty))),
      borrowed: Math.max(0, Math.floor(safeNumber(rawLoan.borrowed))), affectionDelta: Math.floor(safeNumber(rawLoan.affectionDelta)),
      repaid: Math.max(0, Math.floor(safeNumber(rawLoan.repaid))), restored: Math.max(0, Math.floor(safeNumber(rawLoan.restored))),
      totalBorrowed: Math.max(0, Math.floor(safeNumber(rawLoan.totalBorrowed))), totalRepaid: Math.max(0, Math.floor(safeNumber(rawLoan.totalRepaid))),
      totalAffectionLost: Math.max(0, Math.floor(safeNumber(rawLoan.totalAffectionLost))), totalAffectionRestored: Math.max(0, Math.floor(safeNumber(rawLoan.totalAffectionRestored))),
      lastSettlement: rawLoan.lastSettlement && typeof rawLoan.lastSettlement === 'object' ? {
        at: Math.max(0, safeNumber(rawLoan.lastSettlement.at)), count: Math.max(0, Math.floor(safeNumber(rawLoan.lastSettlement.count))),
        repaid: Math.max(0, Math.floor(safeNumber(rawLoan.lastSettlement.repaid))), restored: Math.max(0, Math.floor(safeNumber(rawLoan.lastSettlement.restored))),
        balance: Math.max(0, Math.floor(safeNumber(rawLoan.lastSettlement.balance)))
      } : null
    } : null,
    videoPokerScene: rawVideoPoker ? {
      mode: ['menu', 'deal', 'result', 'gamble', 'revive', 'stats'].includes(rawVideoPoker.mode) ? rawVideoPoker.mode : 'menu',
      variant: sanitizeText(rawVideoPoker.variant, 24), stake: Math.max(1,Math.floor(safeNumber(rawVideoPoker.stake,10))), customStake: Boolean(rawVideoPoker.customStake),
      phase: sanitizeText(rawVideoPoker.phase, 20),
      paytable: (Array.isArray(rawVideoPoker.paytable) ? rawVideoPoker.paytable : []).slice(0, 10).map((row) => ({
        label: sanitizeText(row && row.label, 24), multiplier: Math.max(0, safeNumber(row && row.multiplier))
      })),
      initialHand: (Array.isArray(rawVideoPoker.initialHand) ? rawVideoPoker.initialHand : []).slice(0, 5).map(normalizePlayingCard).filter(Boolean),
      hand: (Array.isArray(rawVideoPoker.hand) ? rawVideoPoker.hand : []).slice(0, 5).map(normalizePlayingCard).filter(Boolean),
      hands: (Array.isArray(rawVideoPoker.hands) ? rawVideoPoker.hands : []).slice(0, 5).map((hand) => (Array.isArray(hand) ? hand : []).slice(0, 5).map(normalizePlayingCard).filter(Boolean)),
      held: (Array.isArray(rawVideoPoker.held) ? rawVideoPoker.held : []).slice(0, 5).map(Boolean),
      handNames: (Array.isArray(rawVideoPoker.handNames) ? rawVideoPoker.handNames : []).slice(0, 5).map((name) => sanitizeText(name, 24)),
      handPayouts: (Array.isArray(rawVideoPoker.handPayouts) ? rawVideoPoker.handPayouts : []).slice(0, 5).map((value) => Math.max(0, safeNumber(value))),
      totalPayout: Math.max(0, safeNumber(rawVideoPoker.totalPayout)), pendingPrize: Math.max(0, safeNumber(rawVideoPoker.pendingPrize)),
      finalPayout: Math.max(0, Math.floor(safeNumber(rawVideoPoker.finalPayout))), jackpot: Math.max(0, safeNumber(rawVideoPoker.jackpot)),
      jackpotAward: Math.max(0, Math.floor(safeNumber(rawVideoPoker.jackpotAward))),
      anchorCard: normalizePlayingCard(rawVideoPoker.anchorCard), previousCard: normalizePlayingCard(rawVideoPoker.previousCard), drawnCard: normalizePlayingCard(rawVideoPoker.drawnCard),
      guess: sanitizeText(rawVideoPoker.guess, 12), correct: rawVideoPoker.correct == null ? null : Boolean(rawVideoPoker.correct),
      streak: Math.max(0, Math.min(13, Math.floor(safeNumber(rawVideoPoker.streak)))), reviveCost: Math.max(0, safeNumber(rawVideoPoker.reviveCost)),
      reviveRound: Math.max(0, Math.min(13, Math.floor(safeNumber(rawVideoPoker.reviveRound)))),
      reviveRate: Math.max(0, Math.min(1, safeNumber(rawVideoPoker.reviveRate))), cashoutLocked: Boolean(rawVideoPoker.cashoutLocked),
      balance: Math.max(0, Math.floor(safeNumber(rawVideoPoker.balance))),
      help: (Array.isArray(rawVideoPoker.help) ? rawVideoPoker.help : []).slice(0, 5).map((line) => sanitizeText(line, 90)),
      stats: rawVideoPoker.stats && typeof rawVideoPoker.stats === 'object' ? {
        plays: Math.max(0, Math.floor(safeNumber(rawVideoPoker.stats.plays))), hands: Math.max(0, Math.floor(safeNumber(rawVideoPoker.stats.hands))),
        handsWon: Math.max(0, Math.floor(safeNumber(rawVideoPoker.stats.handsWon))), wagered: Math.max(0, Math.floor(safeNumber(rawVideoPoker.stats.wagered))),
        won: Math.max(0, Math.floor(safeNumber(rawVideoPoker.stats.won))), profit: Math.floor(safeNumber(rawVideoPoker.stats.profit)),
        bestPayout: Math.max(0, Math.floor(safeNumber(rawVideoPoker.stats.bestPayout))), bestHand: sanitizeText(rawVideoPoker.stats.bestHand, 28),
        highLowWins: Math.max(0, Math.floor(safeNumber(rawVideoPoker.stats.highLowWins))), bestStreak: Math.max(0, Math.floor(safeNumber(rawVideoPoker.stats.bestStreak))),
        revives: Math.max(0, Math.floor(safeNumber(rawVideoPoker.stats.revives))), jackpots: Math.max(0, Math.floor(safeNumber(rawVideoPoker.stats.jackpots))),
        jackpotWon: Math.max(0, Math.floor(safeNumber(rawVideoPoker.stats.jackpotWon)))
      } : null
    } : null,
    dmdTable: rawDmd ? {
      status: ['menu', 'waiting', 'playing', 'finished'].includes(rawDmd.status) ? rawDmd.status : 'playing',
      deckCount: Math.max(0, Math.floor(safeNumber(rawDmd.deckCount))), discardCount: Math.max(0, Math.floor(safeNumber(rawDmd.discardCount))),
      forcedDraws: Math.max(0, Math.floor(safeNumber(rawDmd.forcedDraws))), currentName: sanitizeText(rawDmd.currentName, 18),
      board: (Array.isArray(rawDmd.board) ? rawDmd.board : []).slice(0, 10).map(normalizeDmdCard).filter(Boolean),
      lastAction: sanitizeText(rawDmd.lastAction, 180),
      pending: rawDmd.pending && typeof rawDmd.pending === 'object' ? {
        type: sanitizeText(rawDmd.pending.type, 4), name: sanitizeText(rawDmd.pending.name, 16), mandatory: Boolean(rawDmd.pending.mandatory),
        options: (Array.isArray(rawDmd.pending.options) ? rawDmd.pending.options : []).slice(0, 20).map((option, index) => ({
          index: Math.max(1, Math.floor(safeNumber(option && option.index, index + 1))), playerName: sanitizeText(option && option.playerName, 14),
          ...normalizeDmdCard(option)
        }))
      } : null,
      players: (Array.isArray(rawDmd.players) ? rawDmd.players : []).slice(0, 6).map((player) => ({
        name: sanitizeText(player && player.name, 18) || '玩家', score: Math.max(0, safeNumber(player && player.score)),
        collectedTypes: Math.max(0, Math.min(10, Math.floor(safeNumber(player && player.collectedTypes)))),
        grandSlams: Math.max(0, Math.floor(safeNumber(player && player.grandSlams))), isTurn: Boolean(player && player.isTurn),
        isBot: Boolean(player && player.isBot), isGuest: Boolean(player && player.isGuest), status: sanitizeText(player && player.status, 30), rank: Math.max(0, Math.floor(safeNumber(player && player.rank))),
        affectionDelta: safeNumber(player && player.affectionDelta), coinReward: Math.max(0, safeNumber(player && player.coinReward)),
        collection: (Array.isArray(player && player.collection) ? player.collection : []).slice(0, 10).map((item) => ({
          ...normalizeDmdCard(item), count: Math.max(0, Math.floor(safeNumber(item && item.count)))
        }))
      })),
      help: (Array.isArray(rawDmd.help) ? rawDmd.help : []).slice(0, 6).map((line) => sanitizeText(line, 90))
    } : null,
    landlordTable: rawLandlord ? {
      status: ['menu', 'waiting', 'bidding', 'landlordReveal', 'reportChoice', 'reportPlayChoice', 'playing', 'finished'].includes(rawLandlord.status) ? rawLandlord.status : 'waiting',
      mode: sanitizeText(rawLandlord.mode, 16), round: Math.max(1, Math.floor(safeNumber(rawLandlord.round, 1))), maxRounds: Math.max(1, Math.floor(safeNumber(rawLandlord.maxRounds, 1))),
      multiplier: Math.max(1, Math.floor(safeNumber(rawLandlord.multiplier, 1))), current: Math.max(0, Math.floor(safeNumber(rawLandlord.current))),
      openLandlord: Boolean(rawLandlord.openLandlord),
      displayPlayerName: sanitizeText(rawLandlord.displayPlayerName, 18), displayPassed: Boolean(rawLandlord.displayPassed),
      revealPlayerName: sanitizeText(rawLandlord.revealPlayerName, 18), revealPlayerIndex: Math.max(-1, Math.floor(safeNumber(rawLandlord.revealPlayerIndex, -1))),
      revealCard: rawLandlord.revealCard && typeof rawLandlord.revealCard === 'object' ? { rank: sanitizeText(rawLandlord.revealCard.rank, 3), suit: sanitizeText(rawLandlord.revealCard.suit, 2) } : null,
      // 叫地主前隐藏底牌；只有地主确定并进入明牌选择/出牌阶段后才下发牌面。
      bottom: rawLandlord.status !== 'bidding' && rawLandlord.status !== 'waiting'
        ? (Array.isArray(rawLandlord.bottom) ? rawLandlord.bottom : []).slice(0, 8).map((card) => ({ rank: sanitizeText(card && card.rank, 3), suit: sanitizeText(card && card.suit, 2) }))
        : [],
      currentPlay: (Array.isArray(rawLandlord.currentPlay) ? rawLandlord.currentPlay : []).slice(0, 20).map((card) => ({ rank: sanitizeText(card && card.rank, 3), suit: sanitizeText(card && card.suit, 2) })),
      players: (Array.isArray(rawLandlord.players) ? rawLandlord.players : []).slice(0, 4).map((player) => ({
        name: sanitizeText(player && player.name, 18) || '玩家', role: sanitizeText(player && player.role, 10), handCount: Math.max(0, Math.floor(safeNumber(player && player.handCount))),
        isBot: Boolean(player && player.isBot), botLevel: Math.max(0, Math.min(4, Math.floor(safeNumber(player && player.botLevel)))), isTurn: Boolean(player && player.isTurn), lastAction: sanitizeText(player && player.lastAction, 30), hand: (Array.isArray(player && player.hand) ? player.hand : []).slice(0, 54).map((card) => ({ rank: sanitizeText(card && card.rank, 3), suit: sanitizeText(card && card.suit, 2) }))
      })), logs: (Array.isArray(rawLandlord.logs) ? rawLandlord.logs : []).slice(-8).map((line) => sanitizeText(line, 160))
    } : null,
    farkleTable: rawFarkle ? {
      status: ['menu', 'waiting', 'playing', 'finished'].includes(rawFarkle.status) ? rawFarkle.status : 'playing',
      phase: ['turn', 'rolled', 'kept'].includes(rawFarkle.phase) ? rawFarkle.phase : 'turn',
      phaseLabel: sanitizeText(rawFarkle.phaseLabel, 32), target: Math.max(1, safeNumber(rawFarkle.target, 5000)), ruleSet: safeNumber(rawFarkle.ruleSet, 1) === 2 ? 2 : 1,
      currentName: sanitizeText(rawFarkle.currentName, 18), remaining: Math.max(0, Math.min(6, Math.floor(safeNumber(rawFarkle.remaining, 6)))),
      dice: (Array.isArray(rawFarkle.dice) ? rawFarkle.dice : []).slice(0, 6).map((die) => Math.max(1, Math.min(6, Math.floor(safeNumber(die, 1))))),
      diceReview: Boolean(rawFarkle.diceReview), reviewTurn: normalizeFarkleTurn(rawFarkle.reviewTurn), lastBotTurn: normalizeFarkleTurn(rawFarkle.lastBotTurn),
      suggestedScore: Math.max(0, safeNumber(rawFarkle.suggestedScore)), lastAction: sanitizeText(rawFarkle.lastAction, 180),
      players: (Array.isArray(rawFarkle.players) ? rawFarkle.players : []).slice(0, 6).map((player) => ({
        name: sanitizeText(player && player.name, 18) || '玩家', score: Math.max(0, safeNumber(player && player.score)),
        turnScore: Math.max(0, safeNumber(player && player.turnScore)), bestTurn: Math.max(0, safeNumber(player && player.bestTurn)),
        isTurn: Boolean(player && player.isTurn), isBot: Boolean(player && player.isBot), isGuest: Boolean(player && player.isGuest), status: sanitizeText(player && player.status, 30),
        rank: Math.max(0, Math.floor(safeNumber(player && player.rank))), affectionDelta: safeNumber(player && player.affectionDelta),
        coinReward: Math.max(0, safeNumber(player && player.coinReward))
      })),
      help: (Array.isArray(rawFarkle.help) ? rawFarkle.help : []).slice(0, 6).map((line) => sanitizeText(line, 80))
    } : null,
    loveTable: rawLove ? {
      status: ['menu', 'waiting', 'playing', 'finished'].includes(rawLove.status) ? rawLove.status : 'playing',
      phase: ['menu', 'waiting', 'bet1', 'reveal', 'reveal_confirm', 'bet2', 'round_result', 'finished'].includes(rawLove.phase) ? rawLove.phase : 'waiting',
      phaseLabel: sanitizeText(rawLove.phaseLabel, 40), round: Math.max(0, Math.floor(safeNumber(rawLove.round))),
      cycleRound: Math.max(0, Math.floor(safeNumber(rawLove.cycleRound))), shuffleCount: Math.max(0, Math.floor(safeNumber(rawLove.shuffleCount))),
      maxRounds: Math.max(1, Math.floor(safeNumber(rawLove.maxRounds, 7))), deckCount: Math.max(0, Math.floor(safeNumber(rawLove.deckCount))),
      discardCount: Math.max(0, Math.floor(safeNumber(rawLove.discardCount))), pot: Math.max(0, Math.floor(safeNumber(rawLove.pot))),
      carryPot: Math.max(0, Math.floor(safeNumber(rawLove.carryPot))), currentBet: Math.max(0, Math.floor(safeNumber(rawLove.currentBet))),
      currentName: sanitizeText(rawLove.currentName, 18), common: normalizeLoveCard(rawLove.common),
      cards: (Array.isArray(rawLove.cards) ? rawLove.cards : []).slice(0, 5).map(normalizeLoveCard).filter(Boolean),
      players: (Array.isArray(rawLove.players) ? rawLove.players : []).slice(0, 2).map(normalizeLovePlayer),
      result: rawLove.result && typeof rawLove.result === 'object' ? {
        round: Math.max(0, Math.floor(safeNumber(rawLove.result.round))), winnerIndex: Math.floor(safeNumber(rawLove.result.winnerIndex, -1)),
        winnerName: sanitizeText(rawLove.result.winnerName, 18), tie: Boolean(rawLove.result.tie), pot: Math.max(0, Math.floor(safeNumber(rawLove.result.pot))),
        penalty: Math.max(0, Math.floor(safeNumber(rawLove.result.penalty))), cheatTieLoss: Boolean(rawLove.result.cheatTieLoss), allInShowdown: Boolean(rawLove.result.allInShowdown), reason: sanitizeText(rawLove.result.reason, 120),
        evaluations: (Array.isArray(rawLove.result.evaluations) ? rawLove.result.evaluations : []).slice(0, 2).map((evaluation) => evaluation && typeof evaluation === 'object' ? {
          key: sanitizeText(evaluation.key, 16), name: sanitizeText(evaluation.name, 18), rank: Math.max(0, Math.floor(safeNumber(evaluation.rank)))
        } : null)
      } : null,
      ranking: (Array.isArray(rawLove.ranking) ? rawLove.ranking : []).slice(0, 2).map((row, index) => ({
        rank: Math.max(1, Math.floor(safeNumber(row && row.rank, index + 1))), name: sanitizeText(row && row.name, 18), chips: Math.max(0, Math.floor(safeNumber(row && row.chips))),
        roundsWon: Math.max(0, Math.floor(safeNumber(row && row.roundsWon))), guest: Boolean(row && row.guest),
        affectionDelta: safeNumber(row && row.affectionDelta), coinReward: Math.max(0, Math.floor(safeNumber(row && row.coinReward)))
      })),
      help: (Array.isArray(rawLove.help) ? rawLove.help : []).slice(0, 5).map((line) => sanitizeText(line, 100))
    } : null,
    fishingCardTable: rawFishingCard ? normalizeFishingCardTable(rawFishingCard) : null,
    fishingScene: rawFishing ? {
      status: ['menu', 'playing', 'banked', 'lost', 'dex'].includes(rawFishing.status) ? rawFishing.status : 'playing',
      outcome: sanitizeText(rawFishing.outcome, 16), name: sanitizeText(rawFishing.name, 18), pond: sanitizeText(rawFishing.pond, 18),
      cost: Math.max(0, safeNumber(rawFishing.cost)), stage: Math.max(0, Math.floor(safeNumber(rawFishing.stage))),
      maxStage: Math.max(1, Math.floor(safeNumber(rawFishing.maxStage, 5))), risk: Math.max(0, Math.min(100, safeNumber(rawFishing.risk))),
      value: Math.max(0, safeNumber(rawFishing.value)), reward: Math.max(0, safeNumber(rawFishing.reward)),
      affectionDelta: safeNumber(rawFishing.affectionDelta), event: sanitizeText(rawFishing.event, 180),
      lostValue: Math.max(0, safeNumber(rawFishing.lostValue)), lostCount: Math.max(0, Math.floor(safeNumber(rawFishing.lostCount))),
      haul: (Array.isArray(rawFishing.haul) ? rawFishing.haul : []).slice(0, 5).map((fish) => ({
        name: sanitizeText(fish && fish.name, 24), asset: fishAssetInfo(fish && fish.asset) ? String(fish.asset) : '', rarity: Math.max(0, Math.min(3, Math.floor(safeNumber(fish && fish.rarity)))),
        rarityName: sanitizeText(fish && fish.rarityName, 12), size: Math.max(0, safeNumber(fish && fish.size)), value: Math.max(0, safeNumber(fish && fish.value))
      })),
      pondOptions: (Array.isArray(rawFishing.pondOptions) ? rawFishing.pondOptions : []).slice(0, 3).map((option) => ({
        name: sanitizeText(option && option.name, 18), cost: Math.max(0, safeNumber(option && option.cost)),
        risk: Math.max(0, Math.min(100, safeNumber(option && option.risk))), maxValue: Math.max(0, safeNumber(option && option.maxValue)),
        speciesCount: Math.max(0, Math.floor(safeNumber(option && option.speciesCount))),
        fish: (Array.isArray(option && option.fish) ? option.fish : []).slice(0, 4).map((name) => sanitizeText(name, 20)),
        representatives: (Array.isArray(option && option.representatives) ? option.representatives : []).slice(0, 4).map((fish) => ({
          name: sanitizeText(fish && fish.name, 24), asset: fishAssetInfo(fish && fish.asset) ? String(fish.asset) : '',
          rarity: Math.max(0, Math.min(3, Math.floor(safeNumber(fish && fish.rarity))))
        }))
      })),
      page: Math.max(1, Math.floor(safeNumber(rawFishing.page, 1))), totalPages: Math.max(1, Math.floor(safeNumber(rawFishing.totalPages, 1))),
      unlockedCount: Math.max(0, Math.floor(safeNumber(rawFishing.unlockedCount))), totalSpecies: Math.max(0, Math.floor(safeNumber(rawFishing.totalSpecies))),
      biggestFish: rawFishing.biggestFish && typeof rawFishing.biggestFish === 'object' ? {
        name: sanitizeText(rawFishing.biggestFish.name, 24), asset: fishAssetInfo(rawFishing.biggestFish.asset) ? String(rawFishing.biggestFish.asset) : '',
        rarity: Math.max(0, Math.min(3, Math.floor(safeNumber(rawFishing.biggestFish.rarity)))), size: Math.max(0, safeNumber(rawFishing.biggestFish.size))
      } : null,
      smallestFish: rawFishing.smallestFish && typeof rawFishing.smallestFish === 'object' ? {
        name: sanitizeText(rawFishing.smallestFish.name, 24), asset: fishAssetInfo(rawFishing.smallestFish.asset) ? String(rawFishing.smallestFish.asset) : '',
        rarity: Math.max(0, Math.min(3, Math.floor(safeNumber(rawFishing.smallestFish.rarity)))), size: Math.max(0, safeNumber(rawFishing.smallestFish.size))
      } : null,
      dexEntries: (Array.isArray(rawFishing.dexEntries) ? rawFishing.dexEntries : []).slice(0, 16).map((fish) => ({
        name: sanitizeText(fish && fish.name, 24), pond: sanitizeText(fish && fish.pond, 18),
        asset: fishAssetInfo(fish && fish.asset) ? String(fish.asset) : '', rarity: Math.max(0, Math.min(3, Math.floor(safeNumber(fish && fish.rarity)))),
        rarityName: sanitizeText(fish && fish.rarityName, 12), unlocked: Boolean(fish && fish.unlocked),
        count: Math.max(0, Math.floor(safeNumber(fish && fish.count))), largestSize: Math.max(0, safeNumber(fish && fish.largestSize)),
        smallestSize: Math.max(0, safeNumber(fish && fish.smallestSize))
      }))
    } : null,
    dailyScene: rawDaily ? {
      status: ['menu','already'].includes(rawDaily.status) ? rawDaily.status : 'claimed', name: sanitizeText(rawDaily.name, 18) || '玩家',
      date: sanitizeText(rawDaily.date, 16), tier: ['basic', 'better', 'best'].includes(rawDaily.tier) ? rawDaily.tier : 'basic', tierName: sanitizeText(rawDaily.tierName, 16) || '日常待遇', coinsReward: Math.max(0, safeNumber(rawDaily.coinsReward)),
      affectionReward: safeNumber(rawDaily.affectionReward), coins: Math.max(0, safeNumber(rawDaily.coins)),
      affection: safeNumber(rawDaily.affection), relation: sanitizeText(rawDaily.relation, 16),
      relationProgress: Math.max(0, Math.min(1, safeNumber(rawDaily.relationProgress)))
    } : null,
    giftScene: rawGift ? {
      mode: ['menu', 'result', 'insufficient'].includes(rawGift.mode) ? rawGift.mode : 'menu',
      name: sanitizeText(rawGift.name, 18) || '玩家', item: sanitizeText(rawGift.item, 24),
      count: Math.max(1, Math.floor(safeNumber(rawGift.count, 1))),
      category: sanitizeText(rawGift.category, 16), cost: Math.max(0, safeNumber(rawGift.cost)),
      singleCost: Math.max(0, safeNumber(rawGift.singleCost)),
      affectionGain: safeNumber(rawGift.affectionGain),
      singleAffection: safeNumber(rawGift.singleAffection),
      coins: Math.max(0, safeNumber(rawGift.coins)),
      affection: safeNumber(rawGift.affection), relation: sanitizeText(rawGift.relation, 16),
      relationProgress: Math.max(0, Math.min(1, safeNumber(rawGift.relationProgress))),
      gifts: (Array.isArray(rawGift.gifts) ? rawGift.gifts : []).slice(0, 40).map((gift) => ({
        name: sanitizeText(gift && gift.name, 24), category: sanitizeText(gift && gift.category, 16),
        cost: Math.max(0, safeNumber(gift && gift.cost)), affection: safeNumber(gift && gift.affection)
      }))
    } : null,
    auctionScene: rawAuction ? {
      mode: ['assistant', 'menu', 'waiting', 'bidding', 'result', 'collection'].includes(rawAuction.mode) ? rawAuction.mode : 'menu',
      round: Math.max(0, Math.floor(safeNumber(rawAuction.round))), maxRounds: Math.max(1, Math.floor(safeNumber(rawAuction.maxRounds, 5))),
      auctionRate: Math.max(1, Math.floor(safeNumber(rawAuction.auctionRate, 10000))),
      autoConfirm: Boolean(rawAuction.autoConfirm),
      assistant: rawAuction.assistant && typeof rawAuction.assistant === 'object' ? {
        name: sanitizeText(rawAuction.assistant.name, 18), skill: sanitizeText(rawAuction.assistant.skill, 24),
        description: sanitizeText(rawAuction.assistant.description, 120), used: Boolean(rawAuction.assistant.used),
        kind: ['reveal', 'valuation', 'statistics', 'hybrid'].includes(rawAuction.assistant.kind) ? rawAuction.assistant.kind : 'reveal',
        typeLabel: sanitizeText(rawAuction.assistant.typeLabel, 18), triggerLabel: sanitizeText(rawAuction.assistant.triggerLabel, 28),
        color: /^#[0-9a-f]{6}$/i.test(String(rawAuction.assistant.color || '')) ? String(rawAuction.assistant.color) : '#f0c84b'
    } : null,
      assistants: (Array.isArray(rawAuction.assistants) ? rawAuction.assistants : []).slice(0, 12).map((assistant) => ({
        name: sanitizeText(assistant && assistant.name, 18), skill: sanitizeText(assistant && assistant.skill, 24),
        description: sanitizeText(assistant && assistant.description, 120),
        kind: ['reveal', 'valuation', 'statistics', 'hybrid'].includes(assistant && assistant.kind) ? assistant.kind : 'reveal',
        typeLabel: sanitizeText(assistant && assistant.typeLabel, 18), triggerLabel: sanitizeText(assistant && assistant.triggerLabel, 28),
        color: /^#[0-9a-f]{6}$/i.test(String(assistant && assistant.color || '')) ? String(assistant.color) : '#f0c84b'
      })),
      assistantReport: rawAuction.assistantReport && typeof rawAuction.assistantReport === 'object' ? {
        kind: ['reveal', 'valuation', 'statistics', 'hybrid'].includes(rawAuction.assistantReport.kind) ? rawAuction.assistantReport.kind : 'reveal',
        typeLabel: sanitizeText(rawAuction.assistantReport.typeLabel, 18), triggerLabel: sanitizeText(rawAuction.assistantReport.triggerLabel, 28),
        round: Math.max(0, Math.floor(safeNumber(rawAuction.assistantReport.round))), summary: sanitizeText(rawAuction.assistantReport.summary, 180),
        stats: (Array.isArray(rawAuction.assistantReport.stats) ? rawAuction.assistantReport.stats : []).slice(0, 4).map((stat) => ({
          label: sanitizeText(stat && stat.label, 16), value: sanitizeText(stat && stat.value, 20),
          tone: ['positive', 'negative', 'warning', 'accent', 'neutral'].includes(stat && stat.tone) ? stat.tone : 'neutral'
        })),
        valuation: rawAuction.assistantReport.valuation && typeof rawAuction.assistantReport.valuation === 'object' ? {
          label: sanitizeText(rawAuction.assistantReport.valuation.label, 28), low: Math.max(0, safeNumber(rawAuction.assistantReport.valuation.low)),
          high: Math.max(0, safeNumber(rawAuction.assistantReport.valuation.high)), confidence: sanitizeText(rawAuction.assistantReport.valuation.confidence, 16)
        } : null
      } : null,
      venues: (Array.isArray(rawAuction.venues) ? rawAuction.venues : []).slice(0, 8).map((venue) => ({
        name: sanitizeText(venue && venue.name, 20), tagline: sanitizeText(venue && venue.tagline, 60),
        minItems: Math.max(0, Math.floor(safeNumber(venue && venue.minItems))), maxItems: Math.max(0, Math.floor(safeNumber(venue && venue.maxItems)))
      })),
      selectedVenue: sanitizeText(rawAuction.selectedVenue, 20) || '新手仓',
      container: rawAuction.container && typeof rawAuction.container === 'object' ? {
        code: sanitizeText(rawAuction.container.code, 28), theme: sanitizeText(rawAuction.container.theme, 28), venue: sanitizeText(rawAuction.container.venue, 20),
        clue: sanitizeText(rawAuction.container.clue, 140), silhouette: sanitizeText(rawAuction.container.silhouette, 140),
        seal: sanitizeText(rawAuction.container.seal, 60), gridWidth: Math.max(1, Math.min(12, Math.floor(safeNumber(rawAuction.container.gridWidth, 10)))),
        gridHeight: Math.max(1, Math.min(10, Math.floor(safeNumber(rawAuction.container.gridHeight, 7))))
      } : null,
      ownBid: Math.max(0, safeNumber(rawAuction.ownBid)), budget: Math.max(0, safeNumber(rawAuction.budget)), minimumEstimate: Math.max(0, safeNumber(rawAuction.minimumEstimate)), intel: sanitizeText(rawAuction.intel, 180),
      publicIntel: sanitizeText(rawAuction.publicIntel, 180), exploredCount: Math.max(0, Math.floor(safeNumber(rawAuction.exploredCount))),
      totalCells: Math.max(0, Math.floor(safeNumber(rawAuction.totalCells))), personalExploreUsed: Boolean(rawAuction.personalExploreUsed),
      playerBand: sanitizeText(rawAuction.playerBand, 20), marketHeat: sanitizeText(rawAuction.marketHeat, 20), spread: sanitizeText(rawAuction.spread, 24),
      submittedCount: Math.max(0, Math.floor(safeNumber(rawAuction.submittedCount))), activeCount: Math.max(0, Math.floor(safeNumber(rawAuction.activeCount))),
      players: (Array.isArray(rawAuction.players) ? rawAuction.players : []).slice(0, 8).map((player) => ({
        name: sanitizeText(player && player.name, 20), isBot: Boolean(player && player.isBot), isGuest: Boolean(player && player.isGuest),
        active: Boolean(player && player.active), submitted: Boolean(player && player.submitted), confirmed: Boolean(player && player.confirmed),
        status: sanitizeText(player && player.status, 28), rank: Math.max(0, Math.floor(safeNumber(player && player.rank))),
        rankRound: Math.max(0, Math.floor(safeNumber(player && player.rankRound))),
        rankHistory: (Array.isArray(player && player.rankHistory) ? player.rankHistory : []).slice(0, 5).map((rank) => Math.max(0, Math.floor(safeNumber(rank)))),
        isViewer: Boolean(player && player.isViewer), ownBid: Math.max(0, safeNumber(player && player.ownBid))
      })),
      tools: (Array.isArray(rawAuction.tools) ? rawAuction.tools : []).slice(0, 6).map((tool) => ({
        name: sanitizeText(tool && tool.name, 20), description: sanitizeText(tool && tool.description, 90)
      })),
      feedback: (Array.isArray(rawAuction.feedback) ? rawAuction.feedback : []).slice(0, 6).map((line) => sanitizeText(line, 180)),
      sold: Boolean(rawAuction.sold), winnerName: sanitizeText(rawAuction.winnerName, 20), winningBid: Math.max(0, safeNumber(rawAuction.winningBid)),
      saleValue: Math.max(0, safeNumber(rawAuction.saleValue)), profit: safeNumber(rawAuction.profit), coinDelta: safeNumber(rawAuction.coinDelta),
      affectionDelta: safeNumber(rawAuction.affectionDelta),
      cells: (Array.isArray(rawAuction.cells) ? rawAuction.cells : []).slice(0, 120).map((cell) => ({
        x: Math.max(0, Math.min(11, Math.floor(safeNumber(cell && cell.x)))), y: Math.max(0, Math.min(9, Math.floor(safeNumber(cell && cell.y)))),
        label: sanitizeText(cell && cell.label, 4), revealed: Boolean(cell && cell.revealed), public: Boolean(cell && cell.public),
        personal: Boolean(cell && cell.personal), occupied: Boolean(cell && cell.occupied),
        rarity: Math.max(-1, Math.min(4, Math.floor(safeNumber(cell && cell.rarity, -1)))), rarityName: sanitizeText(cell && cell.rarityName, 12)
      })),
      items: (Array.isArray(rawAuction.items) ? rawAuction.items : []).slice(0, 28).map((item) => ({
        id: sanitizeText(item && item.id, 16), slot: Math.max(0, Math.floor(safeNumber(item && item.slot))), name: sanitizeText(item && item.name, 24), category: sanitizeText(item && item.category, 18),
        rarity: Math.max(-1, Math.min(4, Math.floor(safeNumber(item && item.rarity, -1)))), rarityName: sanitizeText(item && item.rarityName, 12),
        condition: sanitizeText(item && item.condition, 18), value: Math.max(0, safeNumber(item && (item.value == null ? item.bestValue : item.value))),
        width: Math.max(1, Math.min(4, Math.floor(safeNumber(item && item.width, 1)))), height: Math.max(1, Math.min(3, Math.floor(safeNumber(item && item.height, 1)))), sizeLabel: sanitizeText(item && item.sizeLabel, 8),
        authenticity: sanitizeText(item && item.authenticity, 18), count: Math.max(0, Math.floor(safeNumber(item && item.count))), repaired: Boolean(item && item.repaired),
        shapeKnown: Boolean(item && item.shapeKnown), rarityKnown: Boolean(item && item.rarityKnown), categoryKnown: Boolean(item && item.categoryKnown), fullyRevealed: Boolean(item && item.fullyRevealed),
        conditionKnown: Boolean(item && item.conditionKnown), authenticityKnown: Boolean(item && item.authenticityKnown),
        visualType: sanitizeText(item && item.visualType, 18) || 'unknown', visualKnown: Boolean(item && item.visualKnown),
        gridX: Math.max(0, Math.floor(safeNumber(item && item.gridX))), gridY: Math.max(0, Math.floor(safeNumber(item && item.gridY))),
        shape: (Array.isArray(item && item.shape) ? item.shape : [[0, 0]]).slice(0, 12).map((cell) => [Math.max(0, Math.floor(safeNumber(cell && cell[0]))), Math.max(0, Math.floor(safeNumber(cell && cell[1])))])
      })),
      dexUnlocked: Math.max(0, Math.floor(safeNumber(rawAuction.dexUnlocked))), dexTotal: Math.max(0, Math.floor(safeNumber(rawAuction.dexTotal))),
      dexPercent: Math.max(0, Math.min(100, safeNumber(rawAuction.dexPercent))), highestBid: Math.max(0, safeNumber(rawAuction.highestBid)),
      bestProfit: safeNumber(rawAuction.bestProfit), mostItems: Math.max(0, Math.floor(safeNumber(rawAuction.mostItems))),
      totalSpend: Math.max(0, safeNumber(rawAuction.totalSpend)), totalRevenue: Math.max(0, safeNumber(rawAuction.totalRevenue)),
      containers: Math.max(0, Math.floor(safeNumber(rawAuction.containers))), topItem: sanitizeText(rawAuction.topItem, 80),
      sizeHints: (Array.isArray(rawAuction.sizeHints) ? rawAuction.sizeHints : []).slice(0, 8).map((hint) => ({
        sizeLabel: sanitizeText(hint && hint.sizeLabel, 8), width: Math.max(1, Math.min(4, Math.floor(safeNumber(hint && hint.width, 1)))),
        height: Math.max(1, Math.min(3, Math.floor(safeNumber(hint && hint.height, 1)))), count: Math.max(0, Math.floor(safeNumber(hint && hint.count))),
        names: (Array.isArray(hint && hint.names) ? hint.names : []).slice(0, 5).map((name) => sanitizeText(name, 18))
      })),
      venueStats: (Array.isArray(rawAuction.venueStats) ? rawAuction.venueStats : []).slice(0, 8).map((row) => ({
        name: sanitizeText(row && row.name, 20), plays: Math.max(0, Math.floor(safeNumber(row && row.plays))),
        wins: Math.max(0, Math.floor(safeNumber(row && row.wins))), profit: safeNumber(row && row.profit), items: Math.max(0, Math.floor(safeNumber(row && row.items)))
      }))
    } : null,
    tombScene: rawTomb ? {
      mode: ['menu', 'waiting', 'playing', 'between_games', 'finished'].includes(rawTomb.mode) ? rawTomb.mode : 'menu',
      format: rawTomb.format === 'durable' ? 'durable' : 'normal', formatName: sanitizeText(rawTomb.formatName, 16),
      gameNo: Math.max(0, Math.floor(safeNumber(rawTomb.gameNo))), maxGames: Math.max(1, Math.min(4, Math.floor(safeNumber(rawTomb.maxGames, 1)))),
      round: Math.max(0, Math.floor(safeNumber(rawTomb.round))), maxRounds: Math.max(1, Math.min(12, Math.floor(safeNumber(rawTomb.maxRounds, 8)))),
      currentName: sanitizeText(rawTomb.currentName, 20), secondsRemaining: Math.max(0, Math.min(60, Math.floor(safeNumber(rawTomb.secondsRemaining)))),
      order: (Array.isArray(rawTomb.order) ? rawTomb.order : []).slice(0, 4).map((name) => sanitizeText(name, 18)),
      poolSize: Math.max(0, Math.min(5, Math.floor(safeNumber(rawTomb.poolSize, 5)))), nextPoolSize: Math.max(4, Math.min(5, Math.floor(safeNumber(rawTomb.nextPoolSize, 5)))),
      treasures: (Array.isArray(rawTomb.treasures) ? rawTomb.treasures : []).slice(0, 5).map((item) => ({
        slot: Math.max(1, Math.min(5, Math.floor(safeNumber(item && item.slot, 1)))), name: sanitizeText(item && item.name, 24),
        icon: sanitizeText(item && item.icon, 16), rarity: sanitizeText(item && item.rarity, 12),
        weight: safeNumber(item && item.weight), magic: safeNumber(item && item.magic), scarabs: safeNumber(item && item.scarabs), value: safeNumber(item && item.value),
        effectText: sanitizeText(item && item.effectText, 42), claimedById: sanitizeText(item && item.claimedById, 60),
        claimedByName: sanitizeText(item && item.claimedByName, 24), claimedOrder: Math.max(0, Math.min(4, Math.floor(safeNumber(item && item.claimedOrder))))
      })),
      swallowed: rawTomb.swallowed && typeof rawTomb.swallowed === 'object' ? { name: sanitizeText(rawTomb.swallowed.name, 24), icon: sanitizeText(rawTomb.swallowed.icon, 16) } : null,
      players: (Array.isArray(rawTomb.players) ? rawTomb.players : []).slice(0, 4).map((player) => ({
        name: sanitizeText(player && player.name, 24), isBot: Boolean(player && player.isBot), isGuest: Boolean(player && player.isGuest), isTurn: Boolean(player && player.isTurn),
        weight: safeNumber(player && player.weight), magic: safeNumber(player && player.magic), scarabs: safeNumber(player && player.scarabs), value: safeNumber(player && player.value),
        setBonus: safeNumber(player && player.setBonus), extractedValue: safeNumber(player && player.extractedValue), survivals: safeNumber(player && player.survivals), status: sanitizeText(player && player.status, 30),
        bag: (Array.isArray(player && player.bag) ? player.bag : []).slice(0, 8).map((item) => ({ name: sanitizeText(item && item.name, 20), icon: sanitizeText(item && item.icon, 16), rarity: sanitizeText(item && item.rarity, 12) }))
      })),
      lastAction: sanitizeText(rawTomb.lastAction, 180),
      settlement: rawTomb.settlement && typeof rawTomb.settlement === 'object' ? {
        gameNo: Math.max(0, Math.floor(safeNumber(rawTomb.settlement.gameNo))), allDead: Boolean(rawTomb.settlement.allDead),
        survivors: (Array.isArray(rawTomb.settlement.survivors) ? rawTomb.settlement.survivors : []).slice(0, 4).map((id) => sanitizeText(id, 60)),
        stages: (Array.isArray(rawTomb.settlement.stages) ? rawTomb.settlement.stages : []).slice(0, 3).map((stage) => ({ name: sanitizeText(stage && stage.name, 18), detail: sanitizeText(stage && stage.detail, 120), victims: (Array.isArray(stage && stage.victims) ? stage.victims : []).slice(0, 4).map((id) => sanitizeText(id, 60)) }))
      } : null,
      ranking: (Array.isArray(rawTomb.ranking) ? rawTomb.ranking : []).slice(0, 4).map((row, index) => ({
        rank: Math.max(1, Math.floor(safeNumber(row && row.rank, index + 1))), name: sanitizeText(row && row.name, 24), value: safeNumber(row && row.value),
        survivals: safeNumber(row && row.survivals), reward: safeNumber(row && row.reward), affectionDelta: safeNumber(row && row.affectionDelta)
      })),
      help: (Array.isArray(rawTomb.help) ? rawTomb.help : []).slice(0, 5).map((line) => sanitizeText(line, 100))
    } : null,
    bountyScene: rawBounty ? {
      mode: ['menu', 'waiting', 'playing', 'finished'].includes(rawBounty.mode) ? rawBounty.mode : 'menu',
      menuMode: ['home', 'warehouse', 'info'].includes(rawBounty.menuMode) ? rawBounty.menuMode : 'home', menuTitle: sanitizeText(rawBounty.menuTitle, 36), menuNotice: sanitizeText(rawBounty.menuNotice, 260), menuPage: Math.max(1, Math.floor(safeNumber(rawBounty.menuPage, 1))), menuTotal: Math.max(1, Math.floor(safeNumber(rawBounty.menuTotal, 1))),
      menuEntries: (Array.isArray(rawBounty.menuEntries) ? rawBounty.menuEntries : []).slice(0, 20).map((entry) => ({ title: sanitizeText(entry && entry.title, 36), tag: sanitizeText(entry && entry.tag, 28), detail: sanitizeText(entry && entry.detail, 130), extra: sanitizeText(entry && entry.extra, 160), selected: Boolean(entry && entry.selected), disabled: Boolean(entry && entry.disabled) })),
      mapName: sanitizeText(rawBounty.mapName, 36), width: Math.max(1, Math.min(13, Math.floor(safeNumber(rawBounty.width, 13)))), height: Math.max(1, Math.min(13, Math.floor(safeNumber(rawBounty.height, 13)))),
      round: Math.max(0, Math.floor(safeNumber(rawBounty.round))), maxRounds: Math.max(1, Math.floor(safeNumber(rawBounty.maxRounds, 40))), exits: (Array.isArray(rawBounty.exits) ? rawBounty.exits : []).slice(0, 6).map((v) => sanitizeText(v, 4)), clues: (Array.isArray(rawBounty.clues) ? rawBounty.clues : []).slice(0, 3).map((v) => sanitizeText(v, 4)), bossArea: (Array.isArray(rawBounty.bossArea) ? rawBounty.bossArea : []).slice(0, 9).map((v) => sanitizeText(v, 4)),
      cells: (Array.isArray(rawBounty.cells) ? rawBounty.cells : []).slice(0, 169).map((cell) => { const enemyCount = Math.max(0, Math.min(6, Math.floor(safeNumber(cell && cell.enemyCount)))); return { x: Math.max(0, Math.min(12, Math.floor(safeNumber(cell && cell.x)))), y: Math.max(0, Math.min(12, Math.floor(safeNumber(cell && cell.y)))), terrain: ['P', 'F', 'H', 'W', 'G'].includes(cell && cell.terrain) ? cell.terrain : 'P', marker: sanitizeText(cell && cell.marker, 8), enemyCount, downedEnemyCount: Math.max(0, Math.min(enemyCount, Math.floor(safeNumber(cell && cell.downedEnemyCount)))), event: sanitizeText(cell && cell.event, 20), eventMarker: sanitizeText(cell && cell.eventMarker, 4), monster: sanitizeText(cell && cell.monster, 20), bossArea: Boolean(cell && cell.bossArea), exit: Boolean(cell && cell.exit), clue: Boolean(cell && cell.clue), known: Boolean(cell && cell.known), landmark: sanitizeText(cell && cell.landmark, 28) }; }),
      players: (Array.isArray(rawBounty.players) ? rawBounty.players : []).slice(0, 6).map((player) => ({ name: sanitizeText(player && player.name, 18), teamId: Math.max(0, Math.floor(safeNumber(player && player.teamId))), level: Math.max(1, Math.floor(safeNumber(player && player.level, 1))), skillPoints: Math.max(5, Math.floor(safeNumber(player && player.skillPoints, 5))), fieldTraitCount: Math.max(0, Math.floor(safeNumber(player && player.fieldTraitCount))), fieldTraits: (Array.isArray(player && player.fieldTraits) ? player.fieldTraits : []).slice(0, 4).map((name) => sanitizeText(name, 16)), traits: (Array.isArray(player && player.traits) ? player.traits : []).slice(0, 8).map((name) => sanitizeText(name, 18)), items: (Array.isArray(player && player.items) ? player.items : []).slice(0, 4).map((name) => sanitizeText(name, 18)), status: sanitizeText(player && player.status, 18), isBot: Boolean(player && player.isBot), isGuest: Boolean(player && player.isGuest), bounty: Boolean(player && player.bounty), pos: sanitizeText(player && player.pos, 4), hp: Math.max(0, safeNumber(player && player.hp)), maxHp: Math.max(1, safeNumber(player && player.maxHp, 150)), stamina: Math.max(0, Math.min(3, safeNumber(player && player.stamina))), weapon: sanitizeText(player && player.weapon, 24), weapons: (Array.isArray(player && player.weapons) ? player.weapons : []).slice(0, 2).map((name) => sanitizeText(name, 28)), activeWeaponIndex: Math.max(0, Math.min(1, Math.floor(safeNumber(player && player.activeWeaponIndex)))), ammo: Math.max(0, safeNumber(player && player.ammo)), reserve: Math.max(0, safeNumber(player && player.reserve)), kills: Math.max(0, safeNumber(player && player.kills)), clues: Math.max(0, safeNumber(player && player.clues)) })),
      events: (Array.isArray(rawBounty.events) ? rawBounty.events : []).slice(0, 12).map((event) => ({ type: sanitizeText(event && event.type, 20), name: sanitizeText(event && event.name, 24), pos: sanitizeText(event && event.pos, 4), state: sanitizeText(event && event.state, 12) })),
      monsters: (Array.isArray(rawBounty.monsters) ? rawBounty.monsters : []).slice(0, 12).map((monster) => ({ type: sanitizeText(monster && monster.type, 20), name: sanitizeText(monster && monster.name, 20), pos: sanitizeText(monster && monster.pos, 4), hp: Math.max(0, safeNumber(monster && monster.hp)), maxHp: Math.max(1, safeNumber(monster && monster.maxHp, 1)), status: sanitizeText(monster && monster.status, 16) })),
      activeEventCount: Math.max(0, Math.floor(safeNumber(rawBounty.activeEventCount))), aliveMonsterCount: Math.max(0, Math.floor(safeNumber(rawBounty.aliveMonsterCount))), weather: sanitizeText(rawBounty.weather, 16),
      publicEvents: (Array.isArray(rawBounty.publicEvents) ? rawBounty.publicEvents : []).slice(-8).map((line) => sanitizeText(line, 140)), ownLogs: (Array.isArray(rawBounty.ownLogs) ? rawBounty.ownLogs : []).slice(-4).map((line) => sanitizeText(line, 140)), ownActions: (Array.isArray(rawBounty.ownActions) ? rawBounty.ownActions : []).slice(0, 2).map((action) => sanitizeText(action && action.type, 18)),
      help: (Array.isArray(rawBounty.help) ? rawBounty.help : []).slice(0, 6).map((line) => sanitizeText(line, 100))
    } : null,
    demonScene: rawDemon ? {
      mode: sanitizeText(rawDemon.mode, 16), menuTab: sanitizeText(rawDemon.menuTab, 16), roomId: sanitizeText(rawDemon.roomId, 32), modeKey: sanitizeText(rawDemon.modeKey, 16), modeMultiplier: Math.max(0.1, Math.min(3, safeNumber(rawDemon.modeMultiplier, 1))),
      round: Math.max(0, Math.floor(safeNumber(rawDemon.round))), turn: sanitizeText(rawDemon.turn, 24), viewerCurrent: Boolean(rawDemon.viewerCurrent), viewerItems: Array.isArray(rawDemon.viewerItems) ? rawDemon.viewerItems.slice(0, 12).map((x) => sanitizeText(x, 18)) : [],
      shells: rawDemon.shells == null ? null : (Array.isArray(rawDemon.shells) ? rawDemon.shells.slice(0, 16).map((v) => v ? 1 : 0) : []),
      shellCount: Math.max(0, Math.floor(safeNumber(rawDemon.shellCount))), shellLive: Math.max(0, Math.floor(safeNumber(rawDemon.shellLive))), shellBlank: Math.max(0, Math.floor(safeNumber(rawDemon.shellBlank))), glassActive: Boolean(rawDemon.glassActive), glassResult: rawDemon.glassActive ? sanitizeText(rawDemon.glassResult, 8) : '', logTitle: sanitizeText(rawDemon.logTitle, 24), rules: sanitizeText(rawDemon.rules, 180),
      players: (Array.isArray(rawDemon.players) ? rawDemon.players : []).slice(0, 4).map((p, i) => ({ index: Math.max(1, Math.floor(safeNumber(p && p.index, i + 1))), name: sanitizeText(p && p.name, 24) || '玩家', hp: Math.max(0, safeNumber(p && p.hp)), maxHp: Math.max(1, safeNumber(p && p.maxHp, 1)), amulets: Math.max(0, Math.floor(safeNumber(p && p.amulets))), items: Array.isArray(p && p.items) ? p.items.slice(0, 12).map((x) => sanitizeText(x, 18)) : Math.max(0, Math.floor(safeNumber(p && p.items))), runes: Array.isArray(p && p.runes) ? p.runes.slice(0, 8).map((x) => sanitizeText(x, 18)) : [], current: Boolean(p && p.current), dead: Boolean(p && p.dead), damage: Math.max(0, safeNumber(p && p.damage)), kills: Math.max(0, safeNumber(p && p.kills)) })),
      logs: (Array.isArray(rawDemon.logs) ? rawDemon.logs : []).slice(-24).map((x) => sanitizeText(x, 120)),
      modes: (Array.isArray(rawDemon.modes) ? rawDemon.modes : []).slice(0, 12).map((m) => ({ name: sanitizeText(m && m.name, 16), hp: Array.isArray(m && m.hp) ? m.hp.slice(0, 2).map((value) => sanitizeText(value, 8)).join('/') : sanitizeText(m && m.hp, 12), desc: sanitizeText(m && m.desc, 100), multiplier: Math.max(0.1, Math.min(3, safeNumber(m && m.multiplier, 1))) })),
      items: (Array.isArray(rawDemon.items) ? rawDemon.items : []).slice(0, 16).map((m) => ({ name: sanitizeText(m && m.name, 16), desc: sanitizeText(m && m.desc, 100) })),
      runes: (Array.isArray(rawDemon.runes) ? rawDemon.runes : []).slice(0, 12).map((m) => ({ name: sanitizeText(m && m.name, 16), desc: sanitizeText(m && m.desc, 100) }))
    } : null,
    workScene: rawWork ? normalizeWorkScene(rawWork) : null,
    alchemyTable: rawAlchemy ? normalizeAlchemyTable(rawAlchemy) : null,
    fourKnifeTable: normalizeFourKnifeTable(rawFourKnife)
  };
}

function normalizeFourKnifeTable(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    status: ['menu', 'waiting', 'arranging', 'betting', 'showdown', 'finished'].includes(raw.status) ? raw.status : 'waiting',
    mode: sanitizeText(raw.mode, 16) || 'pve',
    phase: sanitizeText(raw.phase, 16) || '',
    round: Math.max(1, Math.floor(safeNumber(raw.round, 1))),
    pot: Math.max(0, safeNumber(raw.pot)),
    carryPot: Math.max(0, safeNumber(raw.carryPot)),
    isRollover: Boolean(raw.isRollover),
    currentTurn: Math.max(0, Math.floor(safeNumber(raw.currentTurn))),
    highestBet: Math.max(0, safeNumber(raw.highestBet)),
    lastAction: sanitizeText(raw.lastAction, 160),
    nextAction: sanitizeText(raw.nextAction, 160),
    seats: (Array.isArray(raw.seats) ? raw.seats : []).slice(0, 6).map((seat) => ({
      id: sanitizeText(seat && seat.id, 64),
      name: sanitizeText(seat && seat.name, 18) || '玩家',
      isBot: Boolean(seat && seat.isBot),
      isGuest: Boolean(seat && seat.isGuest),
      isTurn: Boolean(seat && seat.isTurn),
      chips: safeNumber(seat && seat.chips),
      currentBet: Math.max(0, safeNumber(seat && seat.currentBet)),
      folded: Boolean(seat && seat.folded),
      arranged: Boolean(seat && seat.arranged),
      isFoul: Boolean(seat && seat.isFoul),
      isLeader: Boolean(seat && seat.isLeader),
      isFourOfAKind: Boolean(seat && seat.isFourOfAKind),
      isSweepWinner: Boolean(seat && seat.isSweepWinner),
      isFrontWinner: Boolean(seat && seat.isFrontWinner),
      isBackWinner: Boolean(seat && seat.isBackWinner),
      cards: (Array.isArray(seat && seat.cards) ? seat.cards : []).slice(0, 4).map(normalizePlayingCard).filter(Boolean),
      front: (Array.isArray(seat && seat.front) ? seat.front : []).slice(0, 2).map(normalizePlayingCard).filter(Boolean),
      back: (Array.isArray(seat && seat.back) ? seat.back : []).slice(0, 2).map(normalizePlayingCard).filter(Boolean),
      frontHand: seat && seat.frontHand && typeof seat.frontHand === 'object' ? {
        level: safeNumber(seat.frontHand.level),
        text: sanitizeText(seat.frontHand.text, 30),
        name: sanitizeText(seat.frontHand.name, 20),
        score: safeNumber(seat.frontHand.score)
      } : null,
      backHand: seat && seat.backHand && typeof seat.backHand === 'object' ? {
        level: safeNumber(seat.backHand.level),
        text: sanitizeText(seat.backHand.text, 30),
        name: sanitizeText(seat.backHand.name, 20),
        score: safeNumber(seat.backHand.score)
      } : null
    })),
    logs: (Array.isArray(raw.logs) ? raw.logs : []).slice(-6).map((x) => sanitizeText(x, 180))
  };
}

function normalizeBlackjackActor(actor, hideTrumps) {
  const raw = actor && typeof actor === 'object' ? actor : {};
  const hp = Math.max(0, safeNumber(raw.hp)); const maxHp = Math.max(1, safeNumber(raw.maxHp, Math.max(5, hp)));
  return {
    name: sanitizeText(raw.name, 18) || '玩家', hp, maxHp,
    sum: raw.sum == null ? null : Math.max(0, safeNumber(raw.sum)),
    hand: (Array.isArray(raw.hand) ? raw.hand : []).slice(0, 11).map(normalizeNumberCard).filter(Boolean),
    trumps: hideTrumps ? [] : (Array.isArray(raw.trumps) ? raw.trumps : []).slice(0, 20).map((name) => sanitizeText(name, 20)),
    trumpCount: Math.max(0, Math.floor(safeNumber(raw.trumpCount))), stand: Boolean(raw.stand), busted: Boolean(raw.busted),
    status: sanitizeText(raw.status, 32)
  };
}

function drawCover(ctx, image, width, height) {
  const scale = Math.max(width / image.width, height / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;
  ctx.drawImage(image, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
}

function hexToRgba(hex, alpha = 1) {
  if (!hex || typeof hex !== 'string') return `rgba(236, 201, 75, ${alpha})`;
  let h = hex.replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (h.length >= 6) {
    const r = parseInt(h.slice(0, 2), 16) || 0;
    const g = parseInt(h.slice(2, 4), 16) || 0;
    const b = parseInt(h.slice(4, 6), 16) || 0;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `rgba(236, 201, 75, ${alpha})`;
}

function roundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function wrapLine(ctx, text, maxWidth) {
  const chars = Array.from(text);
  const rows = [];
  let current = '';
  for (const char of chars) {
    const next = current + char;
    if (current && ctx.measureText(next).width > maxWidth) {
      rows.push(current);
      current = char;
    } else current = next;
  }
  if (current || !rows.length) rows.push(current);
  return rows;
}

function meterRatio(meter) {
  if (meter.max <= meter.min) return meter.value >= meter.max ? 1 : 0;
  return Math.max(0, Math.min(1, (meter.value - meter.min) / (meter.max - meter.min)));
}

function drawMeters(ctx, meters, accent, startY) {
  if (!meters.length) return startY;
  const palette = [accent, '#82d5d0', '#ef8d7f', '#f2b5d4', '#b4d58d', '#ffd166', '#9bb7d4', '#d7c49e'];
  const columns = meters.length === 1 ? 1 : 2;
  const gap = 28;
  const fullWidth = 992;
  const columnWidth = columns === 1 ? fullWidth : (fullWidth - gap) / 2;
  const rowHeight = 68;
  meters.forEach((meter, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const x = 104 + column * (columnWidth + gap);
    const y = startY + row * rowHeight;
    ctx.font = '600 18px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
    ctx.fillStyle = '#f2efe8';
    ctx.textAlign = 'left';
    ctx.fillText(meter.label, x, y + 19, columnWidth * 0.58);
    ctx.fillStyle = '#cfd7d4';
    ctx.textAlign = 'right';
    ctx.fillText(meter.text, x + columnWidth, y + 19, columnWidth * 0.4);
    ctx.textAlign = 'left';
    roundedRect(ctx, x, y + 31, columnWidth, 13, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fill();
    const fillWidth = columnWidth * meterRatio(meter);
    if (fillWidth > 0) {
      roundedRect(ctx, x, y + 31, fillWidth, 13, 6);
      ctx.fillStyle = palette[index % palette.length];
      ctx.fill();
    }
  });
  return startY + Math.ceil(meters.length / columns) * rowHeight + 2;
}

function toneColor(tone, accent) {
  if (tone === 'positive') return '#82d5d0';
  if (tone === 'negative') return '#ef8d7f';
  if (tone === 'accent') return accent;
  return '#cfd7d4';
}

function signedNumber(value) {
  return `${value >= 0 ? '+' : ''}${value}`;
}

function drawModules(ctx, modules, startY) {
  if (!modules.length) return startY;
  const colors = ['#f3c969', '#82d5d0', '#ef8d7f', '#f2b5d4', '#b4d58d', '#9bb7d4'];
  const gap = 20;
  const columnWidth = (992 - gap) / 2;
  const rowHeight = 116;
  modules.forEach((module, index) => {
    const x = 104 + (index % 2) * (columnWidth + gap);
    const y = startY + Math.floor(index / 2) * rowHeight;
    const color = colors[index % colors.length];
    roundedRect(ctx, x, y, columnWidth, 104, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillRect(x, y, 6, 104);

    ctx.font = '700 19px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
    ctx.fillStyle = color;
    ctx.fillText(module.name, x + 20, y + 27, 265);
    if (module.key==='cricket') {
      ctx.fillStyle='#f2efe8';
      ctx.font='17px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
      ctx.fillText(module.plays+'场 · '+module.wins+'胜 / '+module.losses+'负',x+20,y+55,columnWidth-40);
      ctx.fillStyle='#bfc9c6';
      ctx.fillText('中奖率 '+module.hitRate+' · 最高赔率 '+module.maxOdds,x+20,y+83,columnWidth-40);
      return;
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = module.affection >= 0 ? '#82d5d0' : '#ef8d7f';
    ctx.fillText(`好感净值 ${signedNumber(module.affection)}`, x + columnWidth - 16, y + 27, 180);
    ctx.textAlign = 'left';

    ctx.font = '16px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
    ctx.fillStyle = '#f2efe8';
    const recordLine = `${module.plays}局 · ${module.wins}胜 / ${module.losses}负 / ${module.draws}平${module.key === 'poker' && module.bestPokerHand ? ` · 牌型${module.bestPokerHand}` : ''}`;
    ctx.fillText(recordLine, x + 20, y + 53, columnWidth - 40);
    ctx.fillStyle = '#bfc9c6';
    ctx.fillText(`最高 ${module.best} · 收益 ${signedNumber(module.profit)}`, x + 20, y + 78, 235);
    ctx.fillStyle = '#82d5d0';
    ctx.fillText(`+${module.affectionGained}`, x + 265, y + 78, 75);
    ctx.fillStyle = '#ef8d7f';
    ctx.fillText(`-${module.affectionLost}`, x + 340, y + 78, 75);

    roundedRect(ctx, x + 20, y + 89, columnWidth - 40, 6, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fill();
    const rate = module.plays ? Math.max(0, Math.min(1, module.wins / module.plays)) : 0;
    if (rate > 0) {
      roundedRect(ctx, x + 20, y + 89, (columnWidth - 40) * rate, 6, 3);
      ctx.fillStyle = color;
      ctx.fill();
    }
  });
  return startY + Math.ceil(modules.length / 2) * rowHeight;
}

function drawTiles(ctx, tiles, accent, startY) {
  if (!tiles.length) return startY;
  const gap = 18;
  const columnWidth = (992 - gap * 2) / 3;
  const dense = tiles.length > 12; const rowHeight = dense ? 96 : 112; const tileHeight = dense ? 82 : 96;
  tiles.forEach((tile, index) => {
    const x = 104 + (index % 3) * (columnWidth + gap);
    const y = startY + Math.floor(index / 3) * rowHeight;
    const color = toneColor(tile.tone, accent);
    roundedRect(ctx, x, y, columnWidth, tileHeight, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillRect(x, y, 5, tileHeight);
    ctx.font = `${dense ? 14 : 16}px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`;
    ctx.fillStyle = '#bfc9c6';
    ctx.fillText(tile.label, x + 20, y + (dense ? 25 : 29), columnWidth - 40);
    ctx.font = `700 ${dense ? 24 : 29}px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`;
    ctx.fillStyle = color;
    ctx.fillText(tile.value, x + 20, y + (dense ? 60 : 69), columnWidth - 40);
  });
  return startY + Math.ceil(tiles.length / 3) * rowHeight;
}

function drawRankings(ctx, rankings, accent) {
  const palette = ['#f3c969', '#82d5d0', '#ef8d7f'];
  const rowHeight = rankings.length > 8 ? 55 : 62;
  let y = 218;
  rankings.forEach((row, index) => {
    const color = palette[index] || accent;
    ctx.fillStyle = index < 3 ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.05)';
    roundedRect(ctx, 94, y, 1012, rowHeight - 7, 6);
    ctx.fill();

    ctx.fillStyle = color;
    ctx.font = '700 21px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
    ctx.fillText(`#${row.rank}`, 112, y + 24, 55);
    ctx.fillStyle = '#f7f3ea';
    ctx.fillText(row.name, 178, y + 24, 360);
    ctx.textAlign = 'right';
    ctx.fillStyle = color;
    ctx.fillText(row.primary, 1084, y + 24, 300);
    ctx.textAlign = 'left';

    const hasDetails = row.details.length > 0;
    const trackWidth = hasDetails ? 270 : 550;
    roundedRect(ctx, 178, y + 36, trackWidth, 8, 4);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fill();
    if (row.ratio > 0) {
      roundedRect(ctx, 178, y + 36, trackWidth * row.ratio, 8, 4);
      ctx.fillStyle = color;
      ctx.fill();
    }
    ctx.fillStyle = '#bfc9c6';
    ctx.font = '16px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
    if (hasDetails) {
      ctx.fillText(row.secondary, 466, y + 44, 245);
      const detailWidth = 70;
      row.details.forEach((detail, detailIndex) => {
        ctx.fillStyle = toneColor(detail.tone, accent);
        ctx.font = '600 13px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
        ctx.fillText(`${detail.label}${detail.value}`, 724 + detailIndex * detailWidth, y + 44, detailWidth - 4);
      });
    } else ctx.fillText(row.secondary, 748, y + 44, 330);
    y += rowHeight;
  });
}

function drawSceneHeader(ctx, view, accent) {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.textAlign = 'left';
  roundedRect(ctx, 36, 24, 1128, 72, 8);
  ctx.fillStyle = 'rgba(9, 13, 14, 0.86)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.fillRect(58, 43, 6, 34);
  ctx.fillStyle = '#f7f3ea';
  ctx.font = '700 31px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
  ctx.fillText(view.title, 82, 64, 650);
  ctx.fillStyle = '#c8d0cd';
  ctx.font = '17px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
  ctx.fillText(view.subtitle, 82, 86, 760);
  ctx.textAlign = 'right';
  ctx.fillStyle = accent;
  ctx.font = '700 17px "Microsoft YaHei", sans-serif';
  ctx.fillText('YAN GAME TABLE', 1136, 67);
  ctx.textAlign = 'left';
  ctx.restore();
}

function drawPlayingCardSuit(ctx, suit, centerX, centerY, size) {
  const s = Math.max(8, size);
  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.beginPath();
  if (suit === 'H') {
    ctx.moveTo(0, s * 0.48);
    ctx.bezierCurveTo(-s * 0.10, s * 0.34, -s * 0.50, s * 0.08, -s * 0.50, -s * 0.18);
    ctx.bezierCurveTo(-s * 0.50, -s * 0.44, -s * 0.17, -s * 0.55, 0, -s * 0.29);
    ctx.bezierCurveTo(s * 0.17, -s * 0.55, s * 0.50, -s * 0.44, s * 0.50, -s * 0.18);
    ctx.bezierCurveTo(s * 0.50, s * 0.08, s * 0.10, s * 0.34, 0, s * 0.48);
    ctx.closePath();
  } else if (suit === 'D') {
    ctx.moveTo(0, -s * 0.52);
    ctx.lineTo(s * 0.36, 0);
    ctx.lineTo(0, s * 0.52);
    ctx.lineTo(-s * 0.36, 0);
    ctx.closePath();
  } else if (suit === 'C') {
    ctx.moveTo(s * 0.21, -s * 0.22);
    ctx.arc(0, -s * 0.22, s * 0.21, 0, Math.PI * 2);
    ctx.moveTo(s * 0.01, s * 0.03);
    ctx.arc(-s * 0.20, s * 0.03, s * 0.21, 0, Math.PI * 2);
    ctx.moveTo(s * 0.41, s * 0.03);
    ctx.arc(s * 0.20, s * 0.03, s * 0.21, 0, Math.PI * 2);
    ctx.moveTo(-s * 0.07, s * 0.10);
    ctx.lineTo(-s * 0.12, s * 0.45);
    ctx.lineTo(s * 0.12, s * 0.45);
    ctx.lineTo(s * 0.07, s * 0.10);
    ctx.closePath();
  } else {
    ctx.moveTo(0, -s * 0.52);
    ctx.bezierCurveTo(-s * 0.10, -s * 0.35, -s * 0.48, -s * 0.08, -s * 0.48, s * 0.16);
    ctx.bezierCurveTo(-s * 0.48, s * 0.39, -s * 0.16, s * 0.41, 0, s * 0.18);
    ctx.bezierCurveTo(s * 0.16, s * 0.41, s * 0.48, s * 0.39, s * 0.48, s * 0.16);
    ctx.bezierCurveTo(s * 0.48, -s * 0.08, s * 0.10, -s * 0.35, 0, -s * 0.52);
    ctx.closePath();
    ctx.moveTo(-s * 0.07, s * 0.13);
    ctx.lineTo(-s * 0.13, s * 0.48);
    ctx.lineTo(s * 0.13, s * 0.48);
    ctx.lineTo(s * 0.07, s * 0.13);
    ctx.closePath();
  }
  ctx.fill();
  ctx.restore();
}

function drawPlayingCard(ctx, card, x, y, width, height) {
  roundedRect(ctx, x, y, width, height, Math.max(4, Math.floor(width * 0.12)));
  if (!card || card.hidden) {
    ctx.fillStyle = '#162f39';
    ctx.fill();
    ctx.strokeStyle = '#d7bc71';
    ctx.lineWidth = 2;
    ctx.stroke();
    roundedRect(ctx, x + 5, y + 5, width - 10, height - 10, 3);
    ctx.strokeStyle = 'rgba(215,188,113,0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = 'rgba(215,188,113,0.22)';
    for (let offset = -height; offset < width; offset += 12) {
      ctx.fillRect(x + Math.max(6, offset), y + 6, 2, height - 12);
    }
    ctx.fillStyle = '#d7bc71';
    ctx.font = `700 ${Math.max(12, Math.floor(width * 0.28))}px "Microsoft YaHei", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('YAN', x + width / 2, y + height / 2 + 5, width - 8);
    ctx.textAlign = 'left';
    return;
  }
  ctx.fillStyle = '#f8f5ed';
  ctx.fill();
  ctx.strokeStyle = 'rgba(15,20,22,0.55)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  const red = card.suit === 'H' || card.suit === 'D' || card.rank === '大王';
  ctx.fillStyle = red ? '#c83f49' : '#172124';
  const rank = String(card.rank || '');
  const rankFontSize = rank.length > 1
    ? Math.max(12, Math.floor(height * 0.28))
    : Math.max(14, Math.floor(height * 0.34));
  ctx.font = `700 ${rankFontSize}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.fillText(rank, x + width / 2, y + Math.round(height * 0.38), width - 6);
  ctx.textAlign = 'left';
  if (rank === '大王' || rank === '小王') {
    ctx.font = `700 ${Math.max(9, Math.floor(width * 0.20))}px Arial, sans-serif`;
    ctx.textAlign = 'center'; ctx.fillText('JOKER', x + width / 2, y + Math.round(height * 0.75), width - 10); ctx.textAlign = 'left';
  } else drawPlayingCardSuit(ctx, card.suit, x + width / 2, y + Math.round(height * 0.70), Math.min(width * 0.40, height * 0.28));
}

function pokerSeatPositions(count) {
  const points = {
    top: { x: 600, y: 139, side: 'top' }, upperRight: { x: 1000, y: 245, side: 'right' },
    lowerRight: { x: 970, y: 650, side: 'right' }, bottom: { x: 600, y: 728, side: 'bottom' },
    lowerLeft: { x: 230, y: 650, side: 'left' }, upperLeft: { x: 200, y: 245, side: 'left' }
  };
  if (count <= 2) return [points.top, points.bottom];
  if (count === 3) return [points.top, points.lowerRight, points.lowerLeft];
  if (count === 4) return [points.top, points.upperRight, points.bottom, points.upperLeft];
  if (count === 5) return [points.top, points.upperRight, points.lowerRight, points.lowerLeft, points.upperLeft];
  return [points.top, points.upperRight, points.lowerRight, points.bottom, points.lowerLeft, points.upperLeft];
}

function drawPokerSeat(ctx, seat, position, accent) {
  const width = 208; const height = 78; const x = position.x - width / 2; const y = position.y - height / 2;
  const isOut = seat.status === '已淘汰';
  if (seat.isTurn) {
    ctx.shadowColor = '#ffe48a'; ctx.shadowBlur = 18;
  }
  roundedRect(ctx, x, y, width, height, 7);
  ctx.fillStyle = seat.status === '弃牌' || isOut ? 'rgba(34,38,39,0.9)' : 'rgba(11,19,20,0.94)';
  ctx.fill();
  ctx.strokeStyle = seat.isTurn ? '#ffe48a' : seat.status === '全押' ? '#ef8d7f' : seat.isGuest ? '#bba56f' : isOut ? 'rgba(122,132,129,0.45)' : 'rgba(255,255,255,0.30)';
  ctx.lineWidth = seat.isTurn ? 3 : 1.5;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = seat.isTurn ? '#ffe48a' : '#f4f1e9';
  ctx.font = '700 18px "Microsoft YaHei", sans-serif';
  ctx.fillText(seat.name, x + 16, y + 27, seat.isGuest ? 108 : 130);
  if (seat.isGuest) {
    ctx.fillStyle = '#d9c487'; ctx.font = '700 11px "Microsoft YaHei", sans-serif';
    ctx.fillText('游客', x + 131, y + 26, 38);
  }
  ctx.fillStyle = '#d9bf70';
  ctx.font = '700 16px "Microsoft YaHei", sans-serif';
  ctx.fillText(`${Math.floor(seat.stack)} 筹码`, x + 16, y + 53, 105);
  ctx.textAlign = 'right';
  ctx.fillStyle = seat.status === '弃牌' || isOut ? '#8e9996' : seat.status === '全押' ? '#ef8d7f' : seat.status === '冠军' ? '#ffe48a' : '#9bcfc8';
  ctx.font = '15px "Microsoft YaHei", sans-serif';
  ctx.fillText(seat.status, x + width - 14, y + 53, 70);
  ctx.textAlign = 'left';
  if (seat.isDealer) {
    ctx.beginPath(); ctx.arc(x + width - 22, y + 20, 13, 0, Math.PI * 2);
    ctx.fillStyle = '#f5eee0'; ctx.fill();
    ctx.fillStyle = '#253034'; ctx.font = '700 13px Arial'; ctx.textAlign = 'center'; ctx.fillText('D', x + width - 22, y + 25); ctx.textAlign = 'left';
  }

  const betY = y + height + 9;
  ctx.beginPath(); ctx.arc(position.x - 34, betY + 11, 10, 0, Math.PI * 2);
  ctx.fillStyle = seat.roundBet > 0 ? '#d8ba64' : '#596361'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = seat.roundBet > 0 ? '#f3d880' : '#aab2af';
  ctx.font = '600 14px "Microsoft YaHei", sans-serif';
  ctx.fillText(`本轮下注 ${Math.floor(seat.roundBet)}`, position.x - 17, betY + 16, 130);

  let cardX; let cardY;
  if (position.side === 'top') { cardX = position.x - 48; cardY = y + height + 43; }
  else if (position.side === 'bottom') { cardX = position.x - 48; cardY = y - 83; }
  else if (position.side === 'left') { cardX = x + width + 13; cardY = position.y - 35; }
  else { cardX = x - 109; cardY = position.y - 35; }
  seat.cards.forEach((card, index) => drawPlayingCard(ctx, card, cardX + index * 49, cardY, 44, 64));
}

function drawPokerTable(ctx, view, accent) {
  const table = view.pokerTable;
  drawSceneHeader(ctx, view, accent);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.65)'; ctx.shadowBlur = 30;
  ctx.beginPath(); ctx.ellipse(600, 447, 468, 278, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(20, 72, 58, 0.96)'; ctx.fill(); ctx.restore();
  ctx.beginPath(); ctx.ellipse(600, 447, 468, 278, 0, 0, Math.PI * 2);
  ctx.strokeStyle = '#7e5636'; ctx.lineWidth = 18; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(600, 447, 448, 258, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(239,213,151,0.42)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  ctx.beginPath(); ctx.ellipse(600, 447, 365, 185, 0, 0, Math.PI * 2); ctx.fill();

  ctx.textAlign = 'center';
  roundedRect(ctx, 515, 292, 170, 34, 17); ctx.fillStyle = 'rgba(5,18,17,0.82)'; ctx.fill();
  ctx.strokeStyle = 'rgba(244,210,118,0.52)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#d9e2de'; ctx.font = '700 16px "Microsoft YaHei", sans-serif';
  ctx.fillText(table.stage || '等待', 600, 315, 145);
  ctx.fillStyle = '#f4d276'; ctx.font = '700 20px "Microsoft YaHei", sans-serif';
  ctx.fillText(`底池 ${Math.floor(table.pot)}`, 490, 347, 185);
  ctx.fillStyle = '#bfc9c6'; ctx.font = '15px "Microsoft YaHei", sans-serif';
  ctx.fillText(`当前注 ${Math.floor(table.currentBet)}`, 710, 347, 185);
  const cardWidth = 72; const gap = 13; const boardWidth = cardWidth * 5 + gap * 4; const startX = 600 - boardWidth / 2;
  for (let index = 0; index < 5; index++) {
    const card = table.board[index] || null; const x = startX + index * (cardWidth + gap);
    if (card) drawPlayingCard(ctx, card, x, 357, cardWidth, 104);
    else {
      roundedRect(ctx, x, 357, cardWidth, 104, 6); ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.24)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.30)'; ctx.font = '15px Arial'; ctx.fillText(String(index + 1), x + cardWidth / 2, 414);
    }
  }
  roundedRect(ctx, 335, 485, 530, 54, 6); ctx.fillStyle = 'rgba(5,18,17,0.72)'; ctx.fill();
  ctx.fillStyle = '#e9e6dd'; ctx.font = '17px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  const actionRows = wrapLine(ctx, table.lastAction || '等待行动。', 490).slice(0, 2);
  actionRows.forEach((row, index) => ctx.fillText(row, 600, 508 + index * 21, 490));
  if (table.nextAction) {
    roundedRect(ctx, 350, 548, 500, 40, 20); ctx.fillStyle = 'rgba(121,72,39,0.90)'; ctx.fill();
    ctx.strokeStyle = 'rgba(244,210,118,0.58)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#fff1c4'; ctx.font = '700 14px "Microsoft YaHei", sans-serif';
    ctx.fillText(table.nextAction, 600, 574, 468);
  }
  ctx.textAlign = 'left';

  const positions = pokerSeatPositions(table.seats.length);
  table.seats.forEach((seat, index) => drawPokerSeat(ctx, seat, positions[index], accent));
  ctx.fillStyle = 'rgba(255,255,255,0.62)'; ctx.font = '14px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'right'; ctx.fillText(view.quote || '公开桌面默认隐藏所有底牌', 1146, 876, 1040); ctx.textAlign = 'left';
}

function fourKnifeSeatPositions(count) {
  const points = [
    { x: 600, y: 155, side: 'top' },
    { x: 990, y: 270, side: 'right' },
    { x: 970, y: 630, side: 'right' },
    { x: 600, y: 720, side: 'bottom' },
    { x: 230, y: 630, side: 'left' },
    { x: 210, y: 270, side: 'left' }
  ];
  if (count <= 2) return [points[0], points[3]];
  if (count === 3) return [points[0], points[2], points[4]];
  if (count === 4) return [points[0], points[1], points[3], points[5]];
  if (count === 5) return [points[0], points[1], points[2], points[4], points[5]];
  return points;
}

function drawFourKnifeSeat(ctx, seat, pos, isCurrentTurn) {
  const width = 246;
  const height = 132;
  const x = Math.round(pos.x - width / 2);
  const y = Math.round(pos.y - height / 2);

  if (isCurrentTurn) {
    ctx.save();
    ctx.shadowColor = '#ffe48a';
    ctx.shadowBlur = 16;
  }
  roundedRect(ctx, x, y, width, height, 8);
  ctx.fillStyle = seat.folded ? 'rgba(25, 30, 32, 0.92)' : 'rgba(12, 22, 24, 0.94)';
  ctx.fill();

  let strokeColor = 'rgba(255,255,255,0.22)';
  let strokeWidth = 1.5;
  if (isCurrentTurn) { strokeColor = '#ffe48a'; strokeWidth = 2.8; }
  else if (seat.isSweepWinner) { strokeColor = '#ffd700'; strokeWidth = 2.5; }
  else if (seat.isFoul) { strokeColor = '#ef5350'; strokeWidth = 2.2; }
  else if (seat.isLeader) { strokeColor = '#4fc3f7'; strokeWidth = 2; }
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = strokeWidth;
  ctx.stroke();
  if (isCurrentTurn) ctx.restore();

  // 1. 玩家头部信息
  ctx.fillStyle = isCurrentTurn ? '#ffe48a' : seat.isSweepWinner ? '#ffd700' : '#f4f1e9';
  ctx.font = '700 17px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(seat.name, x + 12, y + 24, 120);

  // 标签 tags (AI / 游客 / 领跑免底注)
  let tagX = x + 135;
  if (seat.isBot) {
    roundedRect(ctx, tagX, y + 10, 28, 16, 4);
    ctx.fillStyle = 'rgba(126, 220, 157, 0.22)'; ctx.fill();
    ctx.strokeStyle = '#7edc9d'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#7edc9d'; ctx.font = '700 11px "Microsoft YaHei", sans-serif'; ctx.fillText('AI', tagX + 6, y + 22);
    tagX += 34;
  }
  if (seat.isGuest) {
    roundedRect(ctx, tagX, y + 10, 38, 16, 4);
    ctx.fillStyle = 'rgba(239, 141, 127, 0.22)'; ctx.fill();
    ctx.strokeStyle = '#ef8d7f'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#ef8d7f'; ctx.font = '700 11px "Microsoft YaHei", sans-serif'; ctx.fillText('游客', tagX + 5, y + 22);
    tagX += 44;
  }
  if (seat.isLeader) {
    roundedRect(ctx, x + width - 78, y + 10, 68, 16, 4);
    ctx.fillStyle = 'rgba(79, 195, 247, 0.25)'; ctx.fill();
    ctx.strokeStyle = '#4fc3f7'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#4fc3f7'; ctx.font = '700 11px "Microsoft YaHei", sans-serif'; ctx.fillText('领跑免注', x + width - 69, y + 22);
  }

  // 2. 下注与状态行
  ctx.fillStyle = '#f3c969';
  ctx.font = '700 13px "Microsoft YaHei", sans-serif';
  ctx.fillText(`下注: ${seat.currentBet}`, x + 12, y + 42, 90);

  ctx.textAlign = 'right';
  let statusText = seat.arranged ? '已刁牌' : '待刁牌';
  let statusColor = seat.arranged ? '#81c784' : '#fff1c4';
  if (seat.folded) { statusText = '已弃牌'; statusColor = '#8e9996'; }
  else if (seat.isFourOfAKind) { statusText = '四支刀'; statusColor = '#ce93d8'; }
  else if (seat.isSweepWinner) { statusText = '独赢通吃'; statusColor = '#ffd700'; }
  else if (seat.isFoul) { statusText = '相公判负'; statusColor = '#ef5350'; }
  else if (seat.isFrontWinner && seat.isBackWinner) { statusText = '前后双赢'; statusColor = '#ffd700'; }
  else if (seat.isFrontWinner) { statusText = '前墩领先'; statusColor = '#4dd0e1'; }
  else if (seat.isBackWinner) { statusText = '后墩领先'; statusColor = '#4dd0e1'; }
  ctx.fillStyle = statusColor;
  ctx.font = '700 13px "Microsoft YaHei", sans-serif';
  ctx.fillText(statusText, x + width - 12, y + 42, 120);
  ctx.textAlign = 'left';

  // 分割线
  ctx.beginPath();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1;
  ctx.moveTo(x + 10, y + 48);
  ctx.lineTo(x + width - 10, y + 48);
  ctx.stroke();

  // 3. 卡牌展示区
  const hasSplit = Array.isArray(seat.front) && seat.front.length === 2 && Array.isArray(seat.back) && seat.back.length === 2;
  const cardW = 34;
  const cardH = 48;

  if (hasSplit) {
    const frontX = x + 12;
    drawPlayingCard(ctx, seat.front[0], frontX, y + 54, cardW, cardH);
    drawPlayingCard(ctx, seat.front[1], frontX + cardW + 4, y + 54, cardW, cardH);

    ctx.beginPath();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1;
    ctx.moveTo(x + 122, y + 54);
    ctx.lineTo(x + 122, y + 124);
    ctx.stroke();

    const backX = x + 130;
    drawPlayingCard(ctx, seat.back[0], backX, y + 54, cardW, cardH);
    drawPlayingCard(ctx, seat.back[1], backX + cardW + 4, y + 54, cardW, cardH);

    ctx.font = '700 11px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = seat.isFrontWinner ? '#ffe48a' : 'rgba(255,255,255,0.72)';
    const fText = seat.frontHand ? seat.frontHand.text : (seat.arranged ? '前墩 锁定' : '前墩');
    ctx.fillText(fText, frontX, y + 120, 104);

    ctx.fillStyle = seat.isBackWinner ? '#ffe48a' : 'rgba(255,255,255,0.72)';
    const bText = seat.backHand ? seat.backHand.text : (seat.arranged ? '后墩 锁定' : '后墩');
    ctx.fillText(bText, backX, y + 120, 104);
  } else if (Array.isArray(seat.cards) && seat.cards.length === 4) {
    const startCardsX = x + 16;
    for (let i = 0; i < 4; i++) {
      drawPlayingCard(ctx, seat.cards[i], startCardsX + i * (cardW + 18), y + 54, cardW, cardH);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = '11px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('手牌待刁牌', x + width / 2, y + 120, 140);
    ctx.textAlign = 'left';
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.font = '13px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('等待发牌...', x + width / 2, y + 88, 140);
    ctx.textAlign = 'left';
  }
}

function drawFourKnifeTable(ctx, view) {
  const table = view.fourKnifeTable || {};
  drawSceneHeader(ctx, view, '#f3c969');

  if (table.status === 'menu') {
    roundedRect(ctx, 54, 112, 1092, 716, 18);
    ctx.fillStyle = 'rgba(18, 48, 38, 0.95)';
    ctx.fill();
    ctx.strokeStyle = '#9a713c';
    ctx.lineWidth = 10;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#f3c969';
    ctx.font = '700 34px "Microsoft YaHei", sans-serif';
    ctx.fillText('四只刀 (Four-Knife Poker) · 牌桌大厅', 600, 168);

    const cards = [
      {
        x: 88, y: 212, title: '人机对战 (PvE)', color: '#5fae91',
        lines: ['1 真人 + 3 位 AI 机器人', '底注 100 游戏币 · 独赢通吃', '暗牌防窥 · 快速开局开打', '指令：.四只刀 人机']
      },
      {
        x: 430, y: 212, title: '组队开房 (PvP)', color: '#6d93c9',
        lines: ['2～6 人群友实时联机对战', '房主可随时添加机器人补位', '游客低保保护 · 真实筹码结算', '指令：.四只刀 开房']
      },
      {
        x: 772, y: 212, title: '延长滚存赛', color: '#e57373',
        lines: ['无人双赢时底池全额滚存', '平手领跑者下局免收底注', '输家可买进上诉继续争夺', '指令：.四只刀 下一局']
      }
    ];
    cards.forEach((card) => {
      roundedRect(ctx, card.x, card.y, 300, 285, 14);
      ctx.fillStyle = 'rgba(7, 18, 16, 0.84)'; ctx.fill();
      ctx.strokeStyle = card.color; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = card.color; ctx.font = '700 24px "Microsoft YaHei", sans-serif';
      ctx.fillText(card.title, card.x + 150, card.y + 46);
      ctx.fillStyle = '#e6ece8'; ctx.font = '15px "Microsoft YaHei", sans-serif';
      card.lines.forEach((line, i) => ctx.fillText(line, card.x + 150, card.y + 98 + i * 36, 260));
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      roundedRect(ctx, card.x + 28, card.y + 235, 244, 34, 17); ctx.fill();
    });

    roundedRect(ctx, 100, 525, 1000, 225, 14);
    ctx.fillStyle = 'rgba(7, 18, 16, 0.80)'; ctx.fill();
    ctx.strokeStyle = 'rgba(243, 201, 105, 0.4)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#f3c969'; ctx.font = '700 20px "Microsoft YaHei", sans-serif';
    ctx.fillText('牌型层级与核心规则', 600, 558);
    ctx.fillStyle = '#ffd54f'; ctx.font = '700 16px "Microsoft YaHei", sans-serif';
    ctx.fillText('四支刀(起手4同点通吃)  >  对子(AA~22)  >  罗梭(任意人头公牌等大)  >  点数牌(9.5点~0点)', 600, 592, 930);
    ctx.fillStyle = '#d7dfdb'; ctx.font = '15px "Microsoft YaHei", sans-serif';
    ctx.fillText('刁牌约束：手牌拆为前墩2张与后墩2张，后墩必须 ≥ 前墩，违规判相公直接判负！', 600, 628, 930);
    ctx.fillText('获胜约束：唯有在前墩与后墩同时击败所有其他玩家（双赢）方能通吃彩池！', 600, 662, 930);
    ctx.fillText('操作指令：.四只刀 人机 / 开房 / 加入 / 机器人 / 刁牌 1,2 / 智能 / 看牌 / 跟注 / 弃牌', 600, 696, 930);

    ctx.fillStyle = '#bfc9c6'; ctx.font = '14px "Microsoft YaHei", sans-serif';
    ctx.fillText(view.quote || '点击下方按钮或发送指令开启四只刀对决；公开桌面默认隐藏手牌，点击私聊看牌查看。', 600, 792, 1000);
    ctx.textAlign = 'left';
    return;
  }

  // 1. 中央赌桌绿呢与木质边框 (德州风格)
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = 35;
  ctx.beginPath();
  ctx.ellipse(600, 447, 470, 280, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(18, 65, 52, 0.96)';
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.ellipse(600, 447, 470, 280, 0, 0, Math.PI * 2);
  ctx.strokeStyle = '#754b28';
  ctx.lineWidth = 18;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(600, 447, 448, 258, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(239,213,151,0.42)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  ctx.beginPath();
  ctx.ellipse(600, 447, 365, 185, 0, 0, Math.PI * 2);
  ctx.fill();

  // 2. 牌桌中央主信息徽章
  const stageMap = {
    waiting: '等待入座',
    arranging: '刁牌中 (前2+后2)',
    betting: '押注轮',
    showdown: table.isRollover ? '平手滚存' : '比牌结算',
    finished: '比赛结束'
  };
  const stageName = stageMap[table.status] || table.status || '对局中';

  ctx.textAlign = 'center';
  roundedRect(ctx, 515, 285, 170, 32, 16);
  ctx.fillStyle = 'rgba(5, 18, 17, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(244, 210, 118, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#e8efe9';
  ctx.font = '700 15px "Microsoft YaHei", sans-serif';
  ctx.fillText(`第 ${table.round || 1} 局 · ${stageName}`, 600, 307, 160);

  // 彩池区域
  const potVal = Math.floor(table.pot || 0);
  const carryVal = Math.floor(table.carryPot || 0);
  if (carryVal > 0) {
    roundedRect(ctx, 410, 324, 380, 38, 19);
    ctx.fillStyle = 'rgba(180, 36, 36, 0.90)';
    ctx.fill();
    ctx.strokeStyle = '#ffd700';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 16px "Microsoft YaHei", sans-serif';
    ctx.fillText(`【滚存彩池 ${carryVal} 币】  总奖池 ${potVal + carryVal} 币`, 600, 348, 360);
  } else {
    ctx.fillStyle = '#f4d276';
    ctx.font = '700 22px "Microsoft YaHei", sans-serif';
    ctx.fillText(`底池 ${potVal} 游戏币`, 490, 348, 190);
    ctx.fillStyle = '#bfc9c6';
    ctx.font = '16px "Microsoft YaHei", sans-serif';
    ctx.fillText(`当前注 ${Math.floor(table.highestBet || 0)} 币`, 710, 348, 190);
  }

  // 3. 中央日志 / 动作面板 (德州扑克风格)
  roundedRect(ctx, 335, 470, 530, 60, 8);
  ctx.fillStyle = 'rgba(5, 18, 17, 0.82)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#e9e6dd';
  ctx.font = '16px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  const actionText = table.lastAction || '牌桌等待下一步操作。';
  const actionRows = wrapLine(ctx, actionText, 490).slice(0, 2);
  actionRows.forEach((row, index) => ctx.fillText(row, 600, 494 + index * 22, 490));

  if (table.nextAction) {
    roundedRect(ctx, 350, 542, 500, 38, 19);
    ctx.fillStyle = 'rgba(121, 72, 39, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(244, 210, 118, 0.58)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#fff1c4';
    ctx.font = '700 14px "Microsoft YaHei", sans-serif';
    ctx.fillText(table.nextAction, 600, 566, 468);
  }
  ctx.textAlign = 'left';

  // 4. 渲染各玩家座位卡片
  const seats = Array.isArray(table.seats) ? table.seats : [];
  const positions = fourKnifeSeatPositions(seats.length || 2);
  seats.forEach((seat, idx) => {
    drawFourKnifeSeat(ctx, seat, positions[idx], Boolean(seat.isTurn));
  });

  // 5. 底部引言与防窥说明
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.font = '14px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(view.quote || '公开桌面默认隐藏所有底牌，发送【.四只刀 看牌】或点击按钮私聊查看', 1146, 876, 1040);
  ctx.textAlign = 'left';
}

function drawNumberCard(ctx, card, x, y, width, height) {
  roundedRect(ctx, x, y, width, height, 7);
  if (!card || card.hidden) {
    ctx.fillStyle = '#5a171d'; ctx.fill(); ctx.strokeStyle = '#e6b55f'; ctx.lineWidth = 2; ctx.stroke();
    roundedRect(ctx, x + 7, y + 7, width - 14, height - 14, 4); ctx.strokeStyle = 'rgba(230,181,95,0.6)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#e6b55f'; ctx.font = `700 ${Math.floor(width * 0.3)}px Georgia, serif`; ctx.textAlign = 'center';
    ctx.fillText('?', x + width / 2, y + height / 2 + 9); ctx.textAlign = 'left'; return;
  }
  const value = Math.floor(card.value);
  ctx.fillStyle = '#eee7d7'; ctx.fill(); ctx.strokeStyle = value > 9 ? '#d8a94f' : '#5b161d'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#5b161d'; ctx.font = `700 ${Math.floor(width * 0.58)}px Georgia, serif`; ctx.textAlign = 'center';
  ctx.fillText(String(value), x + width / 2, y + height * 0.62, width - 10);
  ctx.fillStyle = '#b58a45'; ctx.font = '700 12px "Microsoft YaHei", sans-serif'; ctx.fillText('BLACKJACK', x + width / 2, y + height - 12, width - 8); ctx.textAlign = 'left';
}

function drawBlackjackActor(ctx, actor, x, y, width, isTurn, accent, concealed) {
  roundedRect(ctx, x, y, width, 66, 7); ctx.fillStyle = 'rgba(12,16,18,0.90)'; ctx.fill();
  ctx.strokeStyle = isTurn ? accent : 'rgba(255,255,255,0.24)'; ctx.lineWidth = isTurn ? 2.5 : 1; ctx.stroke();
  ctx.fillStyle = isTurn ? accent : '#f4f1e9'; ctx.font = '700 21px "Microsoft YaHei", sans-serif'; ctx.fillText(actor.name, x + 18, y + 27, 250);
  ctx.fillStyle = actor.busted ? '#ef8d7f' : actor.stand ? '#bfc9c6' : '#82d5d0'; ctx.font = '15px "Microsoft YaHei", sans-serif';
  ctx.fillText(actor.status, x + 18, y + 51, 300);
  ctx.fillStyle = '#f4f1e9'; ctx.font = '700 20px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'right';
  ctx.fillText(concealed && actor.sum == null ? '点数 ?' : `点数 ${Math.floor(actor.sum || 0)}`, x + width - 18, y + 28, 150);
  ctx.fillStyle = '#d6b75d'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.fillText(`HP ${Math.floor(actor.hp)}/${Math.floor(actor.maxHp)}`, x + width - 18, y + 52, 130); ctx.textAlign = 'left';
  roundedRect(ctx, x + width - 238, y + 43, 86, 9, 4); ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fill();
  const hpWidth = 86 * Math.max(0, Math.min(1, actor.hp / actor.maxHp)); if (hpWidth > 0) { roundedRect(ctx, x + width - 238, y + 43, hpWidth, 9, 4); ctx.fillStyle = actor.hp <= Math.ceil(actor.maxHp * 0.3) ? '#ef8d7f' : '#82d5d0'; ctx.fill(); }
}

function drawNumberHand(ctx, hand, centerX, y) {
  if (!hand.length) return;
  const width = hand.length > 9 ? 60 : 68; const height = 96; const gap = hand.length > 9 ? 6 : 10;
  const total = hand.length * width + (hand.length - 1) * gap; const startX = centerX - total / 2;
  hand.forEach((card, index) => drawNumberCard(ctx, card, startX + index * (width + gap), y, width, height));
}

function drawBuffColumn(ctx, title, buffs, x, y, color) {
  ctx.fillStyle = color; ctx.font = '700 15px "Microsoft YaHei", sans-serif'; ctx.fillText(title, x, y);
  const visible = buffs.slice(0, 5);
  visible.forEach((buff, index) => {
    roundedRect(ctx, x, y + 12 + index * 33, 225, 26, 5); ctx.fillStyle = 'rgba(5,9,10,0.70)'; ctx.fill();
    ctx.fillStyle = color; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(buff.name, x + 10, y + 31 + index * 33, 200);
  });
  if (buffs.length > visible.length) { ctx.fillStyle = '#c5cdca'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText(`另有 ${buffs.length - visible.length} 张`, x + 10, y + 31 + visible.length * 33); }
}

function drawBlackjackTable(ctx, view, accent) {
  const table = view.blackjackTable; drawSceneHeader(ctx, view, accent);
  const roundSettled = table.phase === 'round_result' && table.roundResult;
  roundedRect(ctx, 50, 111, 1100, 715, 26); ctx.fillStyle = 'rgba(28,48,40,0.90)'; ctx.fill();
  ctx.strokeStyle = '#805738'; ctx.lineWidth = 11; ctx.stroke();
  ctx.strokeStyle = 'rgba(230,199,126,0.32)'; ctx.lineWidth = 2; roundedRect(ctx, 68, 129, 1064, 679, 20); ctx.stroke();
  drawBlackjackActor(ctx, table.enemy, 260, 126, 680, !roundSettled && table.turn === 'enemy', accent, true);
  drawNumberHand(ctx, table.enemy.hand, 600, 207);
  ctx.fillStyle = '#d8bd70'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(`敌方王牌 ${table.enemy.trumpCount} 张（隐藏）`, 600, 321); ctx.textAlign = 'left';

  if (roundSettled) {
    roundedRect(ctx, 330, 342, 540, 118, 8); ctx.fillStyle = 'rgba(7,13,14,0.94)'; ctx.fill();
    ctx.strokeStyle = accent; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = '#d7c27e'; ctx.font = '700 15px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`第 ${table.round} 回合结算 · 目标 ${table.target}`, 600, 368);
    ctx.fillStyle = '#f4f1e9'; ctx.font = '700 27px "Microsoft YaHei", sans-serif';
    ctx.fillText(`${table.player.name} ${table.roundResult.playerSum}  :  ${table.roundResult.enemySum} ${table.enemy.name}`, 600, 402, 500);
    const resultText = table.roundResult.tie ? '本回合平局 · 双方不受伤害' : `${table.roundResult.winnerName} 获胜 · ${table.roundResult.loserName} -${table.roundResult.damage} HP`;
    ctx.fillStyle = table.roundResult.tie ? '#bfc9c6' : '#efc96f'; ctx.font = '700 16px "Microsoft YaHei", sans-serif'; ctx.fillText(resultText, 600, 429, 500);
    ctx.fillStyle = '#82d5d0'; ctx.font = '13px "Microsoft YaHei", sans-serif';
    ctx.fillText(table.roundResult.matchFinished ? '整场对决已经结束' : `下一回合 ${table.roundResult.nextStarterName} 先手 · 输入 .yan 21点 抽牌开局`, 600, 451, 500);
  } else {
    ctx.beginPath(); ctx.arc(600, 408, 62, 0, Math.PI * 2); ctx.fillStyle = 'rgba(8,13,14,0.88)'; ctx.fill();
    ctx.strokeStyle = accent; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#c8d0cd'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`第 ${table.round} 回合`, 600, 390);
    ctx.fillStyle = accent; ctx.font = '700 34px "Microsoft YaHei", sans-serif'; ctx.fillText(`目标 ${table.target}`, 600, 428);
  }
  const enemyBuffs = table.buffs.filter((buff) => buff.side === 'enemy'); const playerBuffs = table.buffs.filter((buff) => buff.side === 'player');
  drawBuffColumn(ctx, '敌方场上王牌', enemyBuffs, 92, 350, '#ef8d7f');
  drawBuffColumn(ctx, '己方场上王牌', playerBuffs, 884, 350, '#82d5d0');
  roundedRect(ctx, 320, 471, 560, 48, 6); ctx.fillStyle = 'rgba(4,11,11,0.72)'; ctx.fill();
  ctx.fillStyle = '#eeeae1'; ctx.font = '15px "Microsoft YaHei", sans-serif';
  const actionRows = table.recentActions.length ? table.recentActions : wrapLine(ctx, table.lastAction || '等待行动。', 520).slice(0, 2);
  actionRows.forEach((row, index) => ctx.fillText(row, 600, 490 + index * 20, 520));
  drawNumberHand(ctx, table.player.hand, 600, 528);
  drawBlackjackActor(ctx, table.player, 260, 637, 680, !roundSettled && table.turn === 'player', accent, false);

  const visibleTrumps = table.player.trumps.slice(0, 8); const trumpWidth = 119; const gap = 10; const total = visibleTrumps.length * trumpWidth + Math.max(0, visibleTrumps.length - 1) * gap;
  let trumpX = 600 - total / 2;
  visibleTrumps.forEach((name, index) => {
    roundedRect(ctx, trumpX + index * (trumpWidth + gap), 720, trumpWidth, 52, 6); ctx.fillStyle = 'rgba(78,20,28,0.95)'; ctx.fill();
    ctx.strokeStyle = '#d8b35d'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.fillStyle = '#f2dfaa'; ctx.font = '700 14px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(name, trumpX + index * (trumpWidth + gap) + trumpWidth / 2, 751, trumpWidth - 12);
  });
  ctx.textAlign = 'left';
  if (!visibleTrumps.length) { ctx.fillStyle = '#aab3b0'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('手中暂无王牌', 600, 751); ctx.textAlign = 'left'; }
  if (table.player.trumps.length > visibleTrumps.length) { ctx.fillStyle = '#f2dfaa'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'right'; ctx.fillText(`另有 ${table.player.trumps.length - visibleTrumps.length} 张`, 1115, 792); ctx.textAlign = 'left'; }
  ctx.fillStyle = 'rgba(255,255,255,0.66)'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(view.quote || '王牌可连续使用；只有摸牌或停牌才会交出行动权', 600, 855, 1080); ctx.textAlign = 'left';
}

function drawTutorial(ctx, view, accent) {
  const tutorial = view.tutorial; drawSceneHeader(ctx, view, accent);
  roundedRect(ctx, 52, 116, 1096, 712, 8); ctx.fillStyle = 'rgba(10,15,16,0.88)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1; ctx.stroke();
  if (tutorial.layout === 'table' && tutorial.columns.length && tutorial.rows.length) {
    const left = 76; const top = 148; const tableWidth = 1048; const sourceWidth = tutorial.columns.reduce((sum, column) => sum + column.width, 0); const scale = tableWidth / Math.max(1, sourceWidth); const headerHeight = 48; const rowHeight = Math.min(58, Math.floor(586 / Math.max(1, tutorial.rows.length)));
    roundedRect(ctx, left, top, tableWidth, headerHeight, 5); ctx.fillStyle = 'rgba(200,149,73,0.28)'; ctx.fill();
    let columnX = left;
    tutorial.columns.forEach((column, index) => { const columnWidth = column.width * scale; ctx.fillStyle = index % 2 ? '#d6e5df' : '#ffd66e'; ctx.font = '700 14px "Microsoft YaHei", sans-serif'; ctx.textAlign = index === 0 ? 'center' : 'left'; ctx.fillText(column.title, columnX + (index === 0 ? columnWidth / 2 : 8), top + 30, columnWidth - 12); ctx.strokeStyle = 'rgba(255,255,255,0.13)'; ctx.strokeRect(columnX, top, columnWidth, headerHeight); columnX += columnWidth; });
    tutorial.rows.forEach((row, rowIndex) => { const rowY = top + headerHeight + rowIndex * rowHeight; ctx.fillStyle = rowIndex % 2 ? 'rgba(255,255,255,0.035)' : 'rgba(255,255,255,0.075)'; ctx.fillRect(left, rowY, tableWidth, rowHeight); columnX = left; tutorial.columns.forEach((column, columnIndex) => { const columnWidth = column.width * scale; const value = row[columnIndex] || ''; ctx.fillStyle = columnIndex === 1 ? '#f7f1e6' : columnIndex === tutorial.columns.length - 1 ? '#b9cbc5' : '#d6dfda'; ctx.font = `${columnIndex === 1 ? '700 ' : ''}${rowHeight <= 50 ? 12 : 13}px "Microsoft YaHei", sans-serif`; ctx.textAlign = columnIndex === 0 ? 'center' : 'left'; ctx.fillText(value, columnX + (columnIndex === 0 ? columnWidth / 2 : 8), rowY + rowHeight / 2 + 5, columnWidth - 12); ctx.strokeStyle = 'rgba(255,255,255,0.09)'; ctx.strokeRect(columnX, rowY, columnWidth, rowHeight); columnX += columnWidth; }); }); ctx.textAlign = 'left';
  } else {
    const gapX = 22; const cardWidth = (1024 - gapX) / 2; const rowHeight = tutorial.entries.length > 8 ? 112 : 128;
    tutorial.entries.forEach((entry, index) => {
      const column = index % 2; const row = Math.floor(index / 2); const x = 88 + column * (cardWidth + gapX); const y = 154 + row * rowHeight;
      roundedRect(ctx, x, y, cardWidth, rowHeight - 16, 7); ctx.fillStyle = 'rgba(255,255,255,0.065)'; ctx.fill();
      ctx.fillStyle = index % 3 === 0 ? accent : index % 3 === 1 ? '#82d5d0' : '#ef8d7f'; ctx.fillRect(x, y, 5, rowHeight - 16);
      ctx.fillStyle = '#f5f1e8'; ctx.font = '700 19px "Microsoft YaHei", sans-serif'; ctx.fillText(entry.title, x + 20, y + 29, 270);
      ctx.textAlign = 'right'; ctx.fillStyle = '#d5ba70'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText(entry.tag, x + cardWidth - 16, y + 27, 150); ctx.textAlign = 'left';
      ctx.fillStyle = '#c7cfcc'; ctx.font = '15px "Microsoft YaHei", sans-serif';
      const rows = wrapLine(ctx, entry.description, cardWidth - 40).slice(0, 3);
      rows.forEach((line, lineIndex) => ctx.fillText(line, x + 20, y + 57 + lineIndex * 21, cardWidth - 40));
    });
  }
  const quoteY = tutorial.layout === 'table' ? 814 : 748; const quoteRows = wrapLine(ctx, view.quote || '', 960).slice(0, tutorial.layout === 'table' ? 1 : 2);
  if (quoteRows.length) { ctx.fillStyle = accent; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; quoteRows.forEach((line, index) => ctx.fillText(line, 600, quoteY + index * 20, 960)); ctx.textAlign = 'left'; }
  const dotsWidth = tutorial.total * 18; const startX = 600 - dotsWidth / 2;
  for (let page = 1; page <= tutorial.total; page++) {
    ctx.beginPath(); ctx.arc(startX + (page - 1) * 18, 791, page === tutorial.page ? 5 : 3, 0, Math.PI * 2);
    ctx.fillStyle = page === tutorial.page ? accent : 'rgba(255,255,255,0.35)'; ctx.fill();
  }
}

function scratchRule(type) {
  if (type === '幸运数字') return '刮出与幸运数字相同的号码';
  if (type === '三同符号') return '任意三枚相同符号即可中奖';
  if (type === '金库钥匙') return '找到金钥匙，开启本票奖金';
  return '基础奖金 × 倍率 = 最终奖金';
}

function drawFoilLayer(ctx, x, y, width, height, index) {
  roundedRect(ctx, x, y, width, height, 10);
  const gradient = ctx.createLinearGradient(x, y, x + width, y + height);
  gradient.addColorStop(0, '#6d777b'); gradient.addColorStop(0.45, '#c4cbcc'); gradient.addColorStop(1, '#737d80');
  ctx.fillStyle = gradient; ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.72)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.save(); roundedRect(ctx, x + 3, y + 3, width - 6, height - 6, 8); ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,0.24)'; ctx.lineWidth = 2;
  for (let offset = -height; offset < width + height; offset += 18) {
    ctx.beginPath(); ctx.moveTo(x + offset, y); ctx.lineTo(x + offset - height, y + height); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(45,55,58,0.22)'; ctx.lineWidth = 1;
  for (let row = 0; row < 4; row++) {
    ctx.beginPath();
    for (let step = 0; step <= 12; step++) {
      const px = x + step * width / 12; const py = y + height * (0.25 + row * 0.16) + Math.sin(step + index * 1.7 + row) * 5;
      if (step === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.restore();
  ctx.fillStyle = 'rgba(37,48,51,0.72)'; ctx.font = '700 15px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(`刮开 ${index + 1}`, x + width / 2, y + height / 2 + 5, width - 20); ctx.textAlign = 'left';
}

function drawRevealedScratchCell(ctx, cell, x, y, width, height, index) {
  roundedRect(ctx, x, y, width, height, 10);
  ctx.fillStyle = cell.winning ? '#fff1b8' : index % 2 ? '#f7f3ea' : '#edf7f4'; ctx.fill();
  ctx.strokeStyle = cell.winning ? '#e5a933' : 'rgba(29,55,57,0.24)'; ctx.lineWidth = cell.winning ? 4 : 1.5; ctx.stroke();
  if (cell.winning) {
    ctx.fillStyle = '#d1424c'; ctx.font = '700 13px "Microsoft YaHei", sans-serif'; ctx.fillText('WIN', x + 12, y + 20);
  }
  const symbol = cell.symbol || '—'; const fontSize = symbol.length > 4 ? 24 : symbol.length > 2 ? 30 : 40;
  ctx.fillStyle = cell.winning ? '#a42834' : '#173c3d'; ctx.font = `700 ${fontSize}px "Microsoft YaHei", sans-serif`; ctx.textAlign = 'center';
  ctx.fillText(symbol, x + width / 2, y + height * 0.58, width - 24);
  if (cell.value > 0) {
    ctx.fillStyle = '#9a6720'; ctx.font = '700 15px "Microsoft YaHei", sans-serif';
    ctx.fillText(`奖金 ${Math.floor(cell.value)}`, x + width / 2, y + height - 14, width - 20);
  }
  ctx.textAlign = 'left';
}

function scratchGridLayout(ticket) {
  const count = ticket.cells.length;
  if (count <= 3) return { columns: Math.max(1, count), x: 190, y: 365, width: 260, height: 156, gapX: 20, gapY: 18 };
  if (count <= 6) return { columns: 3, x: 228, y: 320, width: 235, height: 126, gapX: 18, gapY: 18 };
  if (ticket.type === '幸运数字') return { columns: 3, x: 342, y: 294, width: 205, height: 96, gapX: 14, gapY: 14 };
  return { columns: 3, x: 250, y: 294, width: 220, height: 96, gapX: 18, gapY: 14 };
}

function drawScratchTicket(ctx, view, accent) {
  const ticket = view.scratchTicket; const x = 70; const y = 58; const width = 1060; const height = 770;
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.72)'; ctx.shadowBlur = 32; ctx.shadowOffsetY = 12;
  roundedRect(ctx, x, y, width, height, 24); ctx.fillStyle = '#f4e8d2'; ctx.fill(); ctx.restore();
  roundedRect(ctx, x, y, width, height, 24); ctx.strokeStyle = '#e9bc55'; ctx.lineWidth = 5; ctx.stroke();
  ctx.fillStyle = '#0f5a58'; ctx.fillRect(x + 18, y + 18, 10, height - 36);
  ctx.fillStyle = '#c83d4b'; ctx.fillRect(x + width - 28, y + 18, 10, height - 36);

  for (let holeY = y + 48; holeY < y + height - 28; holeY += 42) {
    ctx.beginPath(); ctx.arc(x, holeY, 8, 0, Math.PI * 2); ctx.fillStyle = 'rgba(10,14,15,0.82)'; ctx.fill();
    ctx.beginPath(); ctx.arc(x + width, holeY, 8, 0, Math.PI * 2); ctx.fill();
  }

  roundedRect(ctx, x + 38, y + 26, width - 76, 124, 16);
  const headerGradient = ctx.createLinearGradient(x + 38, y + 26, x + width - 38, y + 150);
  headerGradient.addColorStop(0, '#9f2635'); headerGradient.addColorStop(0.55, '#c8434d'); headerGradient.addColorStop(1, '#0e6662');
  ctx.fillStyle = headerGradient; ctx.fill();
  ctx.fillStyle = '#fff5da'; ctx.font = '700 19px "Microsoft YaHei", sans-serif'; ctx.fillText('YAN LUCKY · 即开型彩票', x + 68, y + 60);
  ctx.font = '700 47px "Microsoft YaHei", sans-serif'; ctx.fillText(ticket.type, x + 68, y + 112, 560);
  ctx.fillStyle = 'rgba(255,255,255,0.80)'; ctx.font = '15px "Microsoft YaHei", sans-serif';
  ctx.fillText(`票号 ${ticket.serial || '00000000'}  ·  单票最高 ${Math.floor(ticket.maxPrize)} 币`, x + 70, y + 138, 600);
  ctx.beginPath(); ctx.arc(x + width - 115, y + 88, 60, 0, Math.PI * 2); ctx.fillStyle = '#ffd66e'; ctx.fill();
  ctx.strokeStyle = '#fff1bd'; ctx.lineWidth = 4; ctx.stroke();
  ctx.fillStyle = '#742432'; ctx.textAlign = 'center'; ctx.font = '700 17px "Microsoft YaHei", sans-serif'; ctx.fillText('面额', x + width - 115, y + 75);
  ctx.font = '700 32px "Microsoft YaHei", sans-serif'; ctx.fillText(`${Math.floor(ticket.denom)}币`, x + width - 115, y + 111); ctx.textAlign = 'left';

  ctx.fillStyle = '#163f40'; ctx.font = '700 19px "Microsoft YaHei", sans-serif'; ctx.fillText(scratchRule(ticket.type), x + 82, y + 192);
  ctx.fillStyle = '#7b5140'; ctx.font = '15px "Microsoft YaHei", sans-serif';
  ctx.fillText(ticket.revealed ? '涂层已经刮开，票面结果如下' : '银色涂层完整 · 刮开全部区域即可核对结果', x + 82, y + 219);
  ctx.strokeStyle = 'rgba(119,83,62,0.32)'; ctx.setLineDash([7, 7]); ctx.beginPath(); ctx.moveTo(x + 70, y + 239); ctx.lineTo(x + width - 70, y + 239); ctx.stroke(); ctx.setLineDash([]);

  if (ticket.type === '幸运数字') {
    roundedRect(ctx, 112, 333, 195, 218, 14); ctx.fillStyle = '#155d5b'; ctx.fill();
    ctx.strokeStyle = '#e0bd62'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#d9f1eb'; ctx.font = '700 18px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('幸运数字', 209, 377);
    if (ticket.revealed) {
      ctx.beginPath(); ctx.arc(209, 452, 54, 0, Math.PI * 2); ctx.fillStyle = '#ffd66e'; ctx.fill();
      ctx.fillStyle = '#7a2431'; ctx.font = '700 47px Georgia, serif'; ctx.fillText(ticket.lucky || '?', 209, 468);
    } else drawFoilLayer(ctx, 144, 400, 130, 104, 9);
    ctx.fillStyle = '#b8d9d3'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText('命中任意一格即中奖', 209, 532); ctx.textAlign = 'left';
  }

  const layout = scratchGridLayout(ticket);
  ticket.cells.forEach((cell, index) => {
    const column = index % layout.columns; const row = Math.floor(index / layout.columns);
    const cellX = layout.x + column * (layout.width + layout.gapX); const cellY = layout.y + row * (layout.height + layout.gapY);
    if (ticket.revealed) drawRevealedScratchCell(ctx, cell, cellX, cellY, layout.width, layout.height, index);
    else drawFoilLayer(ctx, cellX, cellY, layout.width, layout.height, index);
  });

  roundedRect(ctx, x + 58, y + 625, width - 116, 88, 14);
  ctx.fillStyle = ticket.revealed && ticket.prize > 0 ? '#fff0b0' : ticket.revealed ? '#e1ece9' : '#183f40'; ctx.fill();
  ctx.strokeStyle = ticket.revealed && ticket.prize > 0 ? '#d59b2c' : 'rgba(21,93,91,0.45)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.textAlign = 'center';
  if (!ticket.revealed) {
    ctx.fillStyle = '#e9d28c'; ctx.font = '700 25px "Microsoft YaHei", sans-serif'; ctx.fillText('等待刮开', 600, y + 662);
    ctx.fillStyle = '#bed3cf'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.fillText('涂层下已经封存本票结果', 600, y + 690);
  } else if (ticket.prize > 0) {
    ctx.fillStyle = '#a02735'; ctx.font = '700 30px "Microsoft YaHei", sans-serif'; ctx.fillText(`中奖 ${Math.floor(ticket.prize)} 游戏币`, 600, y + 663);
    ctx.fillStyle = '#865b24'; ctx.font = '700 17px "Microsoft YaHei", sans-serif'; ctx.fillText(`${ticket.multiplier} 倍票面回报`, 600, y + 692);
  } else {
    ctx.fillStyle = '#315b59'; ctx.font = '700 28px "Microsoft YaHei", sans-serif'; ctx.fillText('本票未中奖', 600, y + 667);
    ctx.fillStyle = ticket.affectionDelta < 0 ? '#a02735' : '#6f7774'; ctx.font = '700 16px "Microsoft YaHei", sans-serif';
    ctx.fillText(ticket.affectionDelta < 0 ? `好感 ${Math.floor(ticket.affectionDelta)}` : '票面已经完成核验', 600, y + 693);
  }
  ctx.fillStyle = '#725346'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(view.quote || '骰娘好感度 · 刮刮乐发行中心', 600, y + 748, 900); ctx.textAlign = 'left';
}

const SLOT_SYMBOL_NAMES = {
  PARCHMENT: '古旧羊皮纸',
  REVOLVER: '左轮手枪',
  POTION: '可疑药剂',
  ELDER_SIGN: '旧印石雕',
  EYE: '修格斯复眼',
  NECRONOMICON: '死灵之书',
  STATUE: '拉莱耶金像',
  WILD: '时空裂隙',
  SCATTER: '奈亚面具'
};

const SLOT_SYMBOL_COLORS = {
  PARCHMENT: '#e2d5b5',
  REVOLVER: '#94a3b8',
  POTION: '#34d399',
  ELDER_SIGN: '#38bdf8',
  EYE: '#c084fc',
  NECRONOMICON: '#f87171',
  STATUE: '#fbbf24',
  WILD: '#ec4899',
  SCATTER: '#f43f5e'
};

const SLOT_ALL_SYMBOLS = ['PARCHMENT', 'REVOLVER', 'POTION', 'ELDER_SIGN', 'EYE', 'NECRONOMICON', 'STATUE', 'WILD', 'SCATTER'];

function drawSlotSymbol(ctx, symbol, cx, cy, size, isHighlight) {
  ctx.save();
  ctx.translate(cx, cy);
  if (isHighlight) {
    ctx.shadowColor = '#facc15';
    ctx.shadowBlur = 16;
  }
  const s = size / 100;
  ctx.scale(s, s);

  switch (symbol) {
    case 'PARCHMENT': {
      ctx.fillStyle = '#e8d8b5'; ctx.strokeStyle = '#8c6d3b'; ctx.lineWidth = 3;
      roundedRect(ctx, -32, -38, 64, 76, 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#c7ab77';
      ctx.beginPath(); ctx.ellipse(0, -38, 34, 8, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, 38, 34, 8, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(70, 48, 20, 0.65)'; ctx.lineWidth = 2;
      for (let y = -20; y <= 20; y += 10) {
        ctx.beginPath(); ctx.moveTo(-22, y); ctx.lineTo(22, y); ctx.stroke();
      }
      ctx.fillStyle = '#dc2626'; ctx.beginPath(); ctx.arc(14, 18, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fbbf24'; ctx.beginPath(); ctx.arc(14, 18, 5, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'REVOLVER': {
      ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 2;
      ctx.fillStyle = '#94a3b8'; ctx.fillRect(-35, -12, 45, 10); ctx.strokeRect(-35, -12, 45, 10);
      ctx.fillStyle = '#64748b'; roundedRect(ctx, 10, -18, 22, 22, 4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#334155'; ctx.fillRect(14, -14, 14, 4); ctx.fillRect(14, -4, 14, 4);
      ctx.fillStyle = '#475569'; ctx.fillRect(28, -20, 10, 14);
      ctx.fillStyle = '#92400e'; ctx.beginPath();
      ctx.moveTo(26, 0); ctx.lineTo(40, 10); ctx.lineTo(34, 38); ctx.lineTo(18, 34); ctx.lineTo(20, 6);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#475569'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(16, 12, 10, 0, Math.PI); ctx.stroke();
      ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(16, 4); ctx.lineTo(14, 14); ctx.stroke();
      break;
    }
    case 'POTION': {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.15)'; ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-10, -32); ctx.lineTo(10, -32); ctx.lineTo(10, -15); ctx.lineTo(34, 25);
      ctx.arcTo(34, 35, 24, 35, 10); ctx.lineTo(-24, 35); ctx.arcTo(-34, 35, -34, 25, 10); ctx.lineTo(-10, -15);
      ctx.closePath(); ctx.stroke();
      ctx.fillStyle = '#10b981'; ctx.beginPath();
      ctx.moveTo(-20, 2); ctx.bezierCurveTo(-10, -4, 10, 8, 20, 2); ctx.lineTo(30, 25);
      ctx.arcTo(30, 32, 22, 32, 8); ctx.lineTo(-22, 32); ctx.arcTo(-30, 32, -30, 25, 8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#6ee7b7';
      ctx.beginPath(); ctx.arc(-8, 12, 4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(10, 18, 3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(2, 6, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#b45309'; ctx.fillRect(-8, -40, 16, 10);
      break;
    }
    case 'ELDER_SIGN': {
      ctx.fillStyle = '#334155'; ctx.strokeStyle = '#64748b'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, 38, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#38bdf8'; ctx.shadowColor = '#0284c7'; ctx.shadowBlur = 10; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.ellipse(0, 0, 10, 6, 0, 0, Math.PI * 2);
      ctx.moveTo(0, -3); ctx.lineTo(0, 3);
      ctx.moveTo(0, -6); ctx.lineTo(0, -30);
      ctx.moveTo(-4, -18); ctx.lineTo(-14, -26); ctx.moveTo(4, -18); ctx.lineTo(14, -26);
      ctx.moveTo(8, -2); ctx.lineTo(28, -12); ctx.moveTo(18, -7); ctx.lineTo(24, 4);
      ctx.moveTo(6, 4); ctx.lineTo(20, 26); ctx.moveTo(12, 16); ctx.lineTo(24, 18);
      ctx.moveTo(-6, 4); ctx.lineTo(-20, 26); ctx.moveTo(-12, 16); ctx.lineTo(-24, 18);
      ctx.moveTo(-8, -2); ctx.lineTo(-28, -12); ctx.moveTo(-18, -7); ctx.lineTo(-24, 4);
      ctx.stroke();
      break;
    }
    case 'EYE': {
      ctx.fillStyle = '#581c87'; ctx.beginPath(); ctx.ellipse(0, 0, 38, 30, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#6b21a8';
      ctx.beginPath(); ctx.arc(-30, 15, 10, 0, Math.PI * 2); ctx.arc(30, 12, 12, 0, Math.PI * 2); ctx.arc(0, 30, 11, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fef08a'; ctx.beginPath(); ctx.ellipse(0, 0, 24, 16, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#991b1b'; ctx.beginPath(); ctx.ellipse(0, 0, 6, 16, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fbbf24'; ctx.beginPath(); ctx.arc(-18, -14, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(-18, -14, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fbbf24'; ctx.beginPath(); ctx.arc(18, -12, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(18, -12, 2, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'NECRONOMICON': {
      ctx.fillStyle = '#7f1d1d'; ctx.strokeStyle = '#450a0a'; ctx.lineWidth = 3;
      roundedRect(ctx, -32, -38, 64, 76, 5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#450a0a'; ctx.fillRect(-32, -38, 12, 76);
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath(); ctx.moveTo(32, -38); ctx.lineTo(16, -38); ctx.lineTo(32, -22); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(32, 38); ctx.lineTo(16, 38); ctx.lineTo(32, 22); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(4, 0, 16, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(4, 0, 6, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'STATUE': {
      ctx.fillStyle = '#b45309'; ctx.fillRect(-28, 24, 56, 14); ctx.strokeRect(-28, 24, 56, 14);
      ctx.fillStyle = '#f59e0b'; ctx.strokeStyle = '#78350f'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, -12, 18, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-12, -18); ctx.lineTo(-36, -30); ctx.lineTo(-24, -4); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(12, -18); ctx.lineTo(36, -30); ctx.lineTo(24, -4); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.lineWidth = 3; ctx.strokeStyle = '#f59e0b';
      for (let offset of [-10, -5, 0, 5, 10]) {
        ctx.beginPath(); ctx.moveTo(offset, 0); ctx.quadraticCurveTo(offset * 1.8, 14, offset * 1.2, 24); ctx.stroke();
      }
      ctx.fillStyle = '#fef08a'; ctx.beginPath(); ctx.arc(-4, -15, 3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(4, -15, 3, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'WILD': {
      const grad = ctx.createRadialGradient(0, 0, 5, 0, 0, 38);
      grad.addColorStop(0, '#f472b6'); grad.addColorStop(0.4, '#a855f7'); grad.addColorStop(0.8, '#3b82f6'); grad.addColorStop(1, '#0f172a');
      ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(0, 0, 38, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(-14, -12, 2, 0, Math.PI * 2); ctx.arc(18, 16, 2.5, 0, Math.PI * 2); ctx.arc(-16, 18, 1.5, 0, Math.PI * 2); ctx.arc(12, -20, 2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fbbf24'; ctx.strokeStyle = '#000'; ctx.lineWidth = 3; ctx.font = '800 24px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.strokeText('WILD', 0, 0); ctx.fillText('WILD', 0, 0);
      break;
    }
    case 'SCATTER': {
      ctx.fillStyle = '#1e293b'; ctx.strokeStyle = '#f43f5e'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(0, -38); ctx.bezierCurveTo(28, -38, 32, 0, 20, 24); ctx.lineTo(0, 36); ctx.lineTo(-20, 24); ctx.bezierCurveTo(-32, 0, -28, -38, 0, -38);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath(); ctx.ellipse(-10, -6, 7, 4, -0.3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(10, -6, 7, 4, 0.3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fbbf24'; ctx.beginPath(); ctx.arc(0, -22, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fbbf24'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.font = '800 13px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.strokeText('SCATTER', 0, 16); ctx.fillText('SCATTER', 0, 16);
      break;
    }
  }
  ctx.restore();
}

function drawSlotFrame(ctx, table, frameIndex = 12, isFinal = false) {
  const width = 1200;
  const height = 900;

  // Background: Cthulhu Temple dark stone with vignette
  ctx.fillStyle = '#0a1012';
  ctx.fillRect(0, 0, width, height);

  const bgGrad = ctx.createRadialGradient(600, 450, 100, 600, 450, 700);
  bgGrad.addColorStop(0, 'rgba(16, 44, 36, 0.7)');
  bgGrad.addColorStop(0.6, 'rgba(8, 24, 20, 0.85)');
  bgGrad.addColorStop(1, 'rgba(3, 10, 8, 0.98)');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Outer gold & rune border
  roundedRect(ctx, 40, 36, 1120, 828, 14);
  ctx.fillStyle = 'rgba(8, 14, 13, 0.88)';
  ctx.fill();
  ctx.strokeStyle = '#c99a3e';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#eab308';
  ctx.fillRect(40, 36, 16, 16);
  ctx.fillRect(1144, 36, 16, 16);
  ctx.fillRect(40, 848, 16, 16);
  ctx.fillRect(1144, 848, 16, 16);

  // 1. Header
  ctx.fillStyle = '#fef08a';
  ctx.font = '800 30px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('拉莱耶之轮 · WHEEL OF R\'LYEH', 70, 76);

  const isFree = Boolean(table.isFreeSpin || (table.freeSpins && table.freeSpins.isFreeSpin));
  if (isFree) {
    ctx.fillStyle = '#fb7185';
    ctx.font = '700 15px "Microsoft YaHei", sans-serif';
    ctx.fillText(`【免费旋转狂欢中】（第 ${table.freeSpins.current || 1}/${table.freeSpins.totalSpins || table.freeSpins.count || 1} 轮 · 剩余 ${table.freeSpins.remaining || 0} 次）· 全线派彩 ×2`, 70, 104);
  } else {
    ctx.fillStyle = '#5eead4';
    ctx.font = '700 15px "Microsoft YaHei", sans-serif';
    ctx.fillText('20线全押 · 克苏鲁神话经典连线 · 免费旋转倍率 ×2', 70, 104);
  }

  // Info chips at top-right
  const chips = [
    { label: '玩家', value: table.playerName || '调查员', color: '#93c5fd' },
    { label: isFree ? '免费狂欢' : '总押注', value: isFree ? `${table.freeSpins.current || 1}/${table.freeSpins.totalSpins || table.freeSpins.count || 1}` : `${table.bet || 20} 币`, color: isFree ? '#f43f5e' : '#fde047' },
    { label: '单线注', value: `${table.lineBet || 1} 币`, color: '#cbd5e1' },
    { label: '中奖', value: `${table.totalPayout || 0} 币`, color: (table.totalPayout > 0 ? '#4ade80' : '#94a3b8') },
    { label: '好感', value: `${table.affectionDelta >= 0 ? '+' : ''}${table.affectionDelta || 0}`, color: (table.affectionDelta >= 0 ? '#f472b6' : '#94a3b8') }
  ];

  let chipX = 610;
  chips.forEach((c) => {
    roundedRect(ctx, chipX, 56, 102, 54, 6);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(201, 154, 62, 0.4)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '12px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(c.label, chipX + 51, 74);

    ctx.fillStyle = c.color;
    ctx.font = '700 14px "Microsoft YaHei", sans-serif';
    ctx.fillText(c.value, chipX + 51, 98);
    chipX += 108;
  });

  // 2. Reel Frame Grid: 5 Columns × 3 Rows
  const gridX = 70;
  const gridY = 135;
  const gridW = 1060;
  const gridH = 500;

  roundedRect(ctx, gridX, gridY, gridW, gridH, 10);
  ctx.fillStyle = '#050a09';
  ctx.fill();
  ctx.strokeStyle = '#374151';
  ctx.lineWidth = 2;
  ctx.stroke();

  const highlightMap = new Map();
  if (frameIndex >= 9 && table.winLines && table.winLines.length) {
    table.winLines.forEach((wl, idx) => {
      (wl.positions || []).forEach(([col, row]) => {
        highlightMap.set(`${col},${row}`, idx);
      });
    });
  }
  if (frameIndex >= 10 && table.scatters) {
    table.scatters.forEach(([col, row]) => {
      highlightMap.set(`${col},${row}`, 99);
    });
  }

  const colLocked = [
    frameIndex >= 4,
    frameIndex >= 5,
    frameIndex >= 6,
    frameIndex >= 7,
    frameIndex >= 8
  ];

  const colWidth = 204;
  const colGap = 8;
  const rowHeight = 156;
  const rowGap = 8;

  for (let c = 0; c < 5; c++) {
    const colX = gridX + 8 + c * (colWidth + colGap);
    const isLocked = colLocked[c];

    roundedRect(ctx, colX, gridY + 8, colWidth, gridH - 16, 8);
    ctx.fillStyle = isLocked ? '#0b1414' : '#081a18';
    ctx.fill();
    ctx.strokeStyle = isLocked ? '#1f2937' : '#0d9488';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    if (!isLocked) {
      ctx.save();
      ctx.rect(colX, gridY + 8, colWidth, gridH - 16);
      ctx.clip();

      ctx.strokeStyle = 'rgba(45, 226, 150, 0.25)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        const lx = colX + 25 + i * 30;
        ctx.beginPath();
        ctx.moveTo(lx, gridY + 8);
        ctx.lineTo(lx, gridY + gridH - 8);
        ctx.stroke();
      }

      for (let r = 0; r < 4; r++) {
        const symIdx = (c * 3 + r + frameIndex * 2) % SLOT_ALL_SYMBOLS.length;
        const sym = SLOT_ALL_SYMBOLS[symIdx];
        const offset = ((frameIndex * 45 + c * 25) % 150) - 50;
        const sy = gridY + 20 + r * 140 + offset;
        ctx.globalAlpha = 0.65;
        drawSlotSymbol(ctx, sym, colX + colWidth / 2, sy, 70, false);
      }
      ctx.restore();
    } else {
      for (let r = 0; r < 3; r++) {
        const cellY = gridY + 12 + r * (rowHeight + rowGap);
        const cellW = colWidth - 12;
        const cellH = rowHeight - 6;
        const cellX = colX + 6;

        const sym = (table.grid && table.grid[r] && table.grid[r][c]) || 'PARCHMENT';
        const isHit = highlightMap.has(`${c},${r}`);

        roundedRect(ctx, cellX, cellY, cellW, cellH, 8);
        if (isHit) {
          ctx.fillStyle = 'rgba(234, 179, 8, 0.18)';
          ctx.fill();
          ctx.strokeStyle = '#facc15';
          ctx.lineWidth = 2.5;
          ctx.stroke();
        } else {
          ctx.fillStyle = '#11191a';
          ctx.fill();
          ctx.strokeStyle = '#1e293b';
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        drawSlotSymbol(ctx, sym, cellX + cellW / 2, cellY + cellH / 2 - 10, 80, isHit);

        ctx.fillStyle = isHit ? '#fef08a' : (SLOT_SYMBOL_COLORS[sym] || '#cbd5e1');
        ctx.font = '700 13px "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(SLOT_SYMBOL_NAMES[sym] || sym, cellX + cellW / 2, cellY + cellH - 12);
      }
    }
  }

  // 3. Draw winning paylines in frame >= 9
  if (frameIndex >= 9 && table.winLines && table.winLines.length) {
    const lineColors = ['#facc15', '#22d3ee', '#f43f5e', '#a855f7', '#4ade80'];
    table.winLines.forEach((wl, idx) => {
      const color = lineColors[idx % lineColors.length];
      const positions = wl.positions || [];
      if (positions.length >= 2) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 4;
        ctx.shadowColor = color;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        positions.forEach(([c, r], pIdx) => {
          const colX = gridX + 8 + c * (colWidth + colGap);
          const cellY = gridY + 12 + r * (rowHeight + rowGap);
          const px = colX + colWidth / 2;
          const py = cellY + (rowHeight - 6) / 2 - 10;
          if (pIdx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();

        positions.forEach(([c, r]) => {
          const colX = gridX + 8 + c * (colWidth + colGap);
          const cellY = gridY + 12 + r * (rowHeight + rowGap);
          const px = colX + colWidth / 2;
          const py = cellY + (rowHeight - 6) / 2 - 10;
          ctx.fillStyle = '#fff';
          ctx.beginPath();
          ctx.arc(px, py, 5, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.restore();
      }
    });
  }

  // 4. Bottom Settlement / Result Card
  const botY = 650;
  const botH = 194;
  roundedRect(ctx, 70, botY, 1060, botH, 10);
  ctx.fillStyle = 'rgba(10, 18, 17, 0.95)';
  ctx.fill();
  ctx.strokeStyle = table.totalPayout > 0 ? '#c99a3e' : '#334155';
  ctx.lineWidth = 2;
  ctx.stroke();

  if (frameIndex < 8) {
    ctx.fillStyle = '#5eead4';
    ctx.font = '800 24px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('【轮盘】 轮盘飞速旋转中... 正在召集旧日星图...', 600, botY + 105);
  } else {
    ctx.textAlign = 'left';
    if (table.totalPayout > 0) {
      ctx.fillStyle = '#fbbf24';
      ctx.font = '800 22px "Microsoft YaHei", sans-serif';
      const winCount = (table.winLines && table.winLines.length) || 0;
      let titleMsg = isFree
        ? `【狂欢中奖】 免费轮命中 ${winCount} 条线，赢得 ${table.totalPayout} 游戏币（派彩×2）！`
        : `【中奖】 恭喜命中 ${winCount} 条派彩线，共赢得 ${table.totalPayout} 游戏币！`;
      if (!isFree && table.freeSpins && table.freeSpins.triggered) {
        titleMsg += ` 【免费旋转】 触发 ${table.freeSpins.count} 次免费旋转！`;
      }
      ctx.fillText(titleMsg, 95, botY + 36);
    } else {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '800 20px "Microsoft YaHei", sans-serif';
      if (isFree) {
        ctx.fillText('【狂欢轮休】 本轮未命中有效连线，免费轮不扣除游戏币。', 95, botY + 36);
      } else {
        ctx.fillText('【失利】 本轮未命中有效连线，深渊悄无声息地收走了押注...', 95, botY + 36);
      }
    }

    let lineY = botY + 68;
    if (table.winLines && table.winLines.length) {
      table.winLines.slice(0, 3).forEach((wl) => {
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '15px "Microsoft YaHei", sans-serif';
        const symName = SLOT_SYMBOL_NAMES[wl.symbol] || wl.symbol;
        ctx.fillText(`· 线路 #${wl.lineIndex} [${wl.lineName || '连线'}]: ${symName} ${wl.count}连 (x${wl.multiplier}) → 赢得 ${wl.payout} 币`, 100, lineY);
        lineY += 24;
      });
      if (table.winLines.length > 3) {
        ctx.fillStyle = '#94a3b8';
        ctx.font = '13px "Microsoft YaHei", sans-serif';
        ctx.fillText(`... 及另外 ${table.winLines.length - 3} 条连线`, 100, lineY);
        lineY += 20;
      }
    } else {
      ctx.fillStyle = '#64748b';
      ctx.font = '15px "Microsoft YaHei", sans-serif';
      ctx.fillText('· 规则提示：从最左侧卷轴起向右连续命中3个及以上相同符号（或WILD）即可获赔。', 100, lineY);
      lineY += 24;
    }

    if (isFree) {
      ctx.fillStyle = '#fb7185';
      ctx.font = '700 15px "Microsoft YaHei", sans-serif';
      if (table.freeSpins && table.freeSpins.remaining > 0) {
        ctx.fillText(`【狂欢进行中】 剩余 ${table.freeSpins.remaining} 次免费旋转，当前狂欢累计赢得 ${table.freeSpins.totalWon || table.totalPayout} 游戏币！`, 100, lineY);
      } else {
        ctx.fillText(`【狂欢落幕】 本次免费旋转已全部结束，累计狂欢斩获 ${table.freeSpins.totalWon || table.totalPayout} 游戏币！`, 100, lineY);
      }
    } else if (table.freeSpins && table.freeSpins.triggered) {
      ctx.fillStyle = '#f43f5e';
      ctx.font = '700 15px "Microsoft YaHei", sans-serif';
      ctx.fillText(`【SCATTER 狂欢】 ${table.scatters.length} 个面具全盘分散，获得 ${table.freeSpins.instantPay} 币即时奖与 ${table.freeSpins.count} 次 2倍免费旋转！`, 100, lineY);
    } else {
      ctx.fillStyle = '#6ee7b7';
      ctx.font = 'italic 14px "Microsoft YaHei", sans-serif';
      ctx.fillText(`“${table.quote || '不可名状的齿轮咬合转动，群星归位于拉莱耶的深海...'}”`, 100, lineY);
    }

    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.font = '13px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('骰娘好感度 · 旧日连线：拉莱耶之轮', 1100, botY + botH - 16);
  }
}

function renderSlotGif(table, { web = false } = {}) {
  const width = 1200;
  const height = 900;
  const encoder = new GifEncoder(width, height, {deltaFrames:web});
  encoder.setRepeat(web ? -1 : 0);

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  // 12 frames: 前11帧过渡动画 (80~200ms)，最后一帧 30000cs (300秒) 锁定定格画面
  const delays = [8, 8, 9, 10, 10, 10, 12, 15, 18, 18, 20, web ? 20 : 30000];

  for (let i = 1; i <= 12; i++) {
    drawSlotFrame(ctx, table, i, i === 12);
    encoder.addFrame(ctx, delays[i - 1]);
  }

  return encoder.finish();
}

function drawLotteryBall(ctx, x, y, value, color, highlighted, radius = 24) {
  ctx.save();
  if (highlighted) { ctx.shadowColor = color; ctx.shadowBlur = 16; }
  ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2);
  const gradient = ctx.createRadialGradient(x - radius * 0.34, y - radius * 0.38, 2, x, y, radius);
  gradient.addColorStop(0, '#ffffff'); gradient.addColorStop(0.18, color === '#2878c7' ? '#9fd3ff' : '#ffb1b8'); gradient.addColorStop(1, color);
  ctx.fillStyle = gradient; ctx.fill(); ctx.shadowBlur = 0;
  ctx.strokeStyle = highlighted ? '#ffd66e' : 'rgba(255,255,255,0.68)'; ctx.lineWidth = highlighted ? 4 : 1.5; ctx.stroke();
  ctx.fillStyle = '#ffffff'; ctx.font = `800 ${Math.max(13, Math.floor(radius * 0.76))}px Arial, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(value || '?').padStart(value ? 2 : 1, '0'), x, y + 1); ctx.restore(); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
}

function drawLotteryNumbers(ctx, red, blue, x, y, hitRed = [], blueHit = false, radius = 22) {
  (red || []).forEach((value, index) => drawLotteryBall(ctx, x + index * (radius * 2 + 14), y, value, '#c72f42', hitRed.includes(value), radius));
  if (blue) drawLotteryBall(ctx, x + 5 * (radius * 2 + 14) + 12, y, blue, '#2878c7', blueHit, radius);
}

function drawLotteryTicketRow(ctx, ticket, x, y, width, showDraw) {
  roundedRect(ctx, x, y, width, 72, 6); ctx.fillStyle = 'rgba(249,245,233,0.94)'; ctx.fill();
  ctx.strokeStyle = 'rgba(151,42,56,0.25)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = '#742432'; ctx.font = '800 14px "Microsoft YaHei", sans-serif'; ctx.fillText(`${ticket.issue}期`, x + 16, y + 24, 100);
  ctx.fillStyle = '#7b675d'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText(`${ticket.tier || '待开奖'}${ticket.count > 1 ? ` · x${ticket.count}` : ''}`, x + 16, y + 48, 112);
  const hitValues = showDraw ? ticket.red.filter((value) => ticket.drawRed.includes(value)) : [];
  drawLotteryNumbers(ctx, ticket.red, ticket.blue, x + 132, y + 36, hitValues, showDraw && ticket.blueMatch, 17);
  ctx.textAlign = 'right'; ctx.fillStyle = ticket.prize > 0 ? '#b12b3c' : '#49605d'; ctx.font = '800 17px "Microsoft YaHei", sans-serif';
  ctx.fillText(showDraw ? `${ticket.prize}币` : '等待开奖', x + width - 18, y + 43, 100); ctx.textAlign = 'left';
}

function drawLotteryScene(ctx, view) {
  const scene = view.lotteryScene; drawSceneHeader(ctx, view, '#f05b68');
  roundedRect(ctx, 48, 112, 1104, 724, 10); ctx.fillStyle = 'rgba(244,232,210,0.96)'; ctx.fill();
  ctx.strokeStyle = '#e0b45a'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#a52b3d'; ctx.fillRect(48, 112, 1104, 82);
  ctx.fillStyle = '#fff3d8'; ctx.font = '800 30px "Microsoft YaHei", sans-serif'; ctx.fillText(`第 ${scene.issue} 期`, 82, 154);
  ctx.fillStyle = '#ffd6a3'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText('每日18:00静默开奖 · 兑奖有效期至下一次开奖', 82, 179);
  ctx.textAlign = 'right'; ctx.fillStyle = '#fff3d8'; ctx.font = '800 25px "Microsoft YaHei", sans-serif'; ctx.fillText(`${scene.price} 币 / 注`, 1114, 157); ctx.textAlign = 'left';
  ctx.fillStyle = '#7d2835'; ctx.font = '700 14px "Microsoft YaHei", sans-serif';
  ctx.fillText(`🎰 大奖储备 ${videoPokerNumber(scene.grandJackpot || 0)} 币 · 特等奖取开奖时储备的50%，由中奖注数平分`, 82, 211, 930);

  if (scene.mode === 'menu') {
    ctx.fillStyle = '#173f40'; ctx.font = '800 22px "Microsoft YaHei", sans-serif'; ctx.fillText('选号范围', 82, 238);
    for (let index = 0; index < 15; index++) drawLotteryBall(ctx, 112 + (index % 8) * 70, 284 + Math.floor(index / 8) * 65, index + 1, '#c72f42', false, 22);
    ctx.fillStyle = '#7b5140'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText('红球 1-15 中选5个，不可重复', 82, 407);
    for (let index = 0; index < 4; index++) drawLotteryBall(ctx, 650 + index * 70, 284, index + 1, '#2878c7', false, 22);
    ctx.fillText('蓝球 1-4 中选1个', 620, 337);
    roundedRect(ctx, 620, 355, 492, 46, 6); ctx.fillStyle = '#173f40'; ctx.fill();
    ctx.fillStyle = '#f7e4a6'; ctx.font = '800 16px "Microsoft YaHei", sans-serif'; ctx.fillText('单注  .双色球 1 2 3 4 5 1', 646, 384);
    roundedRect(ctx, 620, 409, 492, 46, 6); ctx.fillStyle = '#214d4d'; ctx.fill();
    ctx.fillStyle = '#d9f3d8'; ctx.font = '800 15px "Microsoft YaHei", sans-serif'; ctx.fillText('批量  机选10 · 多组用 / · 单组末尾xN', 646, 438);
    ctx.fillStyle = '#173f40'; ctx.font = '800 20px "Microsoft YaHei", sans-serif'; ctx.fillText('奖级与大奖规则', 82, 468);
    scene.prizeTable.forEach((row, index) => {
      const column = index % 4; const line = Math.floor(index / 4); const x = 82 + column * 257; const y = 492 + line * 78;
      roundedRect(ctx, x, y, 237, 62, 5); ctx.fillStyle = index < 4 ? '#fff0b0' : '#edf3ef'; ctx.fill();
      ctx.fillStyle = '#7d2835'; ctx.font = '800 14px "Microsoft YaHei", sans-serif'; ctx.fillText(`${row.tier} · ${row.label}`, x + 14, y + 24, 208);
      ctx.fillStyle = '#173f40'; ctx.font = '800 19px "Microsoft YaHei", sans-serif';
      ctx.fillText(row.tier === '特等奖' ? '开奖时取大奖储备50%' : `${row.prize} 游戏币`, x + 14, y + 49);
    });
  } else if (scene.mode === 'history') {
    ctx.fillStyle = '#173f40'; ctx.font = '800 20px "Microsoft YaHei", sans-serif'; ctx.fillText('个人兑奖记录', 78, 232); ctx.fillText('全局开奖记录', 650, 232);
    ctx.fillStyle = '#8c6254'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'right';
    ctx.fillText(`第 ${scene.page}/${scene.totalPages} 页 · ${scene.totalTickets}注 / ${scene.totalRows}组`, 1114, 232); ctx.textAlign = 'left';
    scene.history.slice(0, 6).forEach((ticket, index) => {
      const y = 255 + index * 68; roundedRect(ctx, 72, y, 530, 56, 5); ctx.fillStyle = 'rgba(255,255,255,0.66)'; ctx.fill();
      ctx.fillStyle = '#742432'; ctx.font = '800 13px "Microsoft YaHei", sans-serif'; ctx.fillText(`${ticket.issue}期 · ${ticket.tier}${ticket.count > 1 ? ` · x${ticket.count}` : ''}`, 88, y + 22, 210);
      ctx.fillStyle = '#49605d'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText(`命中${ticket.redMatches}红${ticket.blueMatch ? '+蓝' : ''}`, 88, y + 43);
      ctx.textAlign = 'right'; ctx.fillStyle = ticket.prize > 0 ? '#b12b3c' : '#647370'; ctx.font = '800 16px "Microsoft YaHei", sans-serif'; ctx.fillText(`${ticket.prize}币`, 584, y + 35); ctx.textAlign = 'left';
    });
    scene.draws.slice(0, 6).forEach((draw, index) => {
      const y = 255 + index * 68; roundedRect(ctx, 638, y, 482, 56, 5); ctx.fillStyle = 'rgba(255,255,255,0.66)'; ctx.fill();
      ctx.fillStyle = '#742432'; ctx.font = '800 13px "Microsoft YaHei", sans-serif'; ctx.fillText(`${draw.issue}期`, 654, y + 20);
      drawLotteryNumbers(ctx, draw.red, draw.blue, 770, y + 29, [], false, 13);
    });
  } else {
    if (scene.selectedRed.length) {
      ctx.fillStyle = '#173f40'; ctx.font = '800 18px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.mode === 'ticket' ? '本次选号' : '核验号码', 82, 233);
      drawLotteryNumbers(ctx, scene.selectedRed, scene.selectedBlue, 224, 225, [], false, 22);
    }
    if (scene.drawnRed.length) {
      ctx.fillStyle = '#173f40'; ctx.font = '800 18px "Microsoft YaHei", sans-serif'; ctx.fillText('开奖号码', 650, 233);
      drawLotteryNumbers(ctx, scene.drawnRed, scene.drawnBlue, 778, 225, [], false, 22);
    }
    roundedRect(ctx, 72, 276, 1048, 74, 6); ctx.fillStyle = scene.mode === 'result' && scene.totalPrize > 0 ? '#fff0b0' : '#e6f0ec'; ctx.fill();
    ctx.fillStyle = scene.mode === 'result' && scene.totalPrize > 0 ? '#a52b3d' : '#173f40'; ctx.font = '800 23px "Microsoft YaHei", sans-serif';
    ctx.fillText(scene.mode === 'ticket' ? '选号已封存，等待开奖' : scene.mode === 'result' ? `兑奖完成 · 合计 ${scene.totalPrize} 游戏币` : '当前彩票状态', 94, 310);
    ctx.fillStyle = '#66564e'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.status || '开奖后请主动兑奖。', 94, 335, 820);
    ctx.textAlign = 'right'; ctx.fillStyle = '#8c6254'; ctx.font = '13px "Microsoft YaHei", sans-serif';
    ctx.fillText(`第 ${scene.page}/${scene.totalPages} 页 · ${scene.totalTickets}注 / ${scene.totalRows}组`, 1110, 335); ctx.textAlign = 'left';
    const rows = scene.tickets.slice(0, 6); rows.forEach((ticket, index) => drawLotteryTicketRow(ctx, ticket, 72, 374 + index * 76, 1048, scene.mode === 'result' || ticket.tier !== '待开奖'));
    if (!rows.length) { ctx.fillStyle = '#7b675d'; ctx.font = '18px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('当前没有待处理的彩票', 600, 500); ctx.textAlign = 'left'; }
  }
  ctx.fillStyle = '#725346'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(view.quote || '双色球不计算好感度，开奖不会主动通知其他玩家。', 600, 816, 1000); ctx.textAlign = 'left';
}

function drawDeathDiceScene(ctx, view) {
  const scene = view.deathDiceScene; drawSceneHeader(ctx, view, scene.difficulty === '困难' ? '#ef626f' : '#82d5d0');
  roundedRect(ctx, 54, 116, 1092, 700, 8); ctx.fillStyle = 'rgba(9,13,14,0.88)'; ctx.fill();
  ctx.fillStyle = '#f7f3ea'; ctx.font = '800 31px "Microsoft YaHei", sans-serif'; ctx.fillText(`${scene.difficulty}模式`, 84, 169);
  ctx.fillStyle = '#b8c2bf'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.fillText(`全额押注 ${scene.stake} · 空白返还 ${scene.multiplier} 倍 · 不计算好感`, 84, 197);
  scene.faces.forEach((face, index) => {
    const x = 82 + index * 174; const selected = scene.mode === 'result' && scene.roll === index + 1; const death = face === '死亡';
    if (selected) { ctx.shadowColor = death ? '#ef626f' : '#82d5d0'; ctx.shadowBlur = 24; }
    roundedRect(ctx, x, 252, 146, 188, 9); ctx.fillStyle = death ? '#431f28' : '#153f3c'; ctx.fill(); ctx.shadowBlur = 0;
    ctx.strokeStyle = selected ? '#ffd66e' : death ? '#a84756' : '#4c9991'; ctx.lineWidth = selected ? 5 : 2; ctx.stroke();
    ctx.fillStyle = death ? '#ef8d7f' : '#82d5d0'; ctx.font = '800 16px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`第${index + 1}面`, x + 73, 288);
    ctx.font = '800 58px "Microsoft YaHei", sans-serif'; ctx.fillText(death ? '死' : '空', x + 73, 367);
    ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(death ? '余额归零' : '获得返还', x + 73, 414); ctx.textAlign = 'left';
  });
  roundedRect(ctx, 82, 488, 1036, 190, 8); ctx.fillStyle = scene.mode === 'result' ? (scene.survived ? 'rgba(24,86,79,0.84)' : 'rgba(91,28,40,0.86)') : 'rgba(255,255,255,0.06)'; ctx.fill();
  ctx.textAlign = 'center';
  if (scene.mode === 'result') {
    ctx.fillStyle = scene.survived ? '#82d5d0' : '#ef8d7f'; ctx.font = '800 40px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.survived ? '空白面 · 生还' : '死亡面 · 归零', 600, 548);
    ctx.fillStyle = '#f7f3ea'; ctx.font = '800 28px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.survived ? `返还 ${scene.payout} · 当前余额 ${scene.balance}` : `损失 ${scene.stake} · 当前余额 0`, 600, 594);
    if (scene.loanRepaid) { ctx.fillStyle = '#f3c969'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.fillText(`已自动归还借款 ${scene.loanRepaid}，恢复好感 ${scene.affectionRestored}`, 600, 632); }
  } else {
    ctx.fillStyle = '#f3c969'; ctx.font = '800 31px "Microsoft YaHei", sans-serif'; ctx.fillText('选择难度后立即投掷', 600, 559);
    ctx.fillStyle = '#b8c2bf'; ctx.font = '18px "Microsoft YaHei", sans-serif'; ctx.fillText('简单：5空1死 · 困难：1空5死 · 操作不可撤回', 600, 605);
  }
  ctx.fillStyle = '#b8c2bf'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText(view.quote || '骰子已经装入骰盅。', 600, 765, 980); ctx.textAlign = 'left';
}

function drawLoanScene(ctx, view) {
  const scene = view.loanScene; drawSceneHeader(ctx, view, '#e4b85c');
  roundedRect(ctx, 122, 120, 956, 700, 8); ctx.fillStyle = '#f4ecd9'; ctx.fill();
  ctx.strokeStyle = '#d7b466'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#a23b45'; ctx.fillRect(154, 120, 4, 700);
  for (let y = 214; y < 780; y += 42) { ctx.strokeStyle = 'rgba(75,113,119,0.18)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(158, y); ctx.lineTo(1046, y); ctx.stroke(); }
  ctx.fillStyle = '#173f40'; ctx.font = '800 33px "Microsoft YaHei", sans-serif'; ctx.fillText('借 款 账 页', 190, 177);
  ctx.textAlign = 'right'; ctx.fillStyle = '#a23b45'; ctx.font = '800 19px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.outstanding ? `未结清 ${scene.outstanding} 笔` : '当前无欠款', 1018, 174); ctx.textAlign = 'left';
  const metrics = [
    ['当前余额', `${scene.balance}币`, '#173f40'], ['当前好感', String(scene.affection), scene.affection >= 0 ? '#2f7c73' : '#a23b45'],
    ['未还本金利息', `${scene.debt}币`, scene.debt ? '#a23b45' : '#2f7c73'], ['下一笔好感损失', `-${scene.nextPenalty}`, '#a23b45']
  ];
  metrics.forEach((item, index) => {
    const x = 190 + (index % 2) * 430; const y = 246 + Math.floor(index / 2) * 112;
    ctx.fillStyle = '#725f54'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText(item[0], x, y);
    ctx.fillStyle = item[2]; ctx.font = '800 29px "Microsoft YaHei", sans-serif'; ctx.fillText(item[1], x, y + 40, 360);
  });
  roundedRect(ctx, 190, 478, 820, 94, 6); ctx.fillStyle = scene.outstanding ? '#fff0b0' : '#e2eee9'; ctx.fill();
  ctx.fillStyle = '#173f40'; ctx.font = '800 20px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.outstanding ? '还款规则' : '申请条件', 216, 512);
  ctx.fillStyle = '#725f54'; ctx.font = '15px "Microsoft YaHei", sans-serif';
  ctx.fillText(scene.outstanding ? '达到345币自动还款195(恢复50%好感)；亦可发送“.借款 还款”主动归还。' : '游戏币低于150时，可申请150游戏币；每笔固定应还195。', 216, 545, 760);
  ctx.fillStyle = '#725f54'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(`累计借入 ${scene.totalBorrowed} · 累计归还 ${scene.totalRepaid} · 好感扣除 ${scene.totalAffectionLost} · 已恢复 ${scene.totalAffectionRestored}`, 190, 625, 820);
  if (scene.mode === 'borrowed') {
    ctx.fillStyle = '#a23b45'; ctx.font = '800 24px "Microsoft YaHei", sans-serif'; ctx.fillText(`本次到账 +${scene.borrowed}币  ·  好感 ${scene.affectionDelta}${scene.isLastChance ? '（⚠️最后一次机会）' : ''}`, 190, 682);
  } else if (scene.mode === 'refused' || scene.refused) {
    ctx.fillStyle = '#a23b45'; ctx.font = '800 20px "Microsoft YaHei", sans-serif'; ctx.fillText('借贷已冻结：好感处于厌恶且用尽机会，好感回升(≥-100)前不可借款', 190, 682);
  } else if (scene.lastSettlement) {
    ctx.fillStyle = '#2f7c73'; ctx.font = '800 20px "Microsoft YaHei", sans-serif'; ctx.fillText(`最近还款：${scene.lastSettlement.count}笔 / ${scene.lastSettlement.repaid}币 / 恢复${scene.lastSettlement.restored}好感 (下调一档)`, 190, 682, 820);
  } else {
    ctx.fillStyle = scene.eligible ? '#2f7c73' : '#8a6f60'; ctx.font = '800 20px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.eligible ? (scene.inLowestTier ? '最后借贷机会：.借款 申请' : '可以申请：.借款 申请') : '当前不符合借款条件', 190, 682);
  }
  ctx.fillStyle = '#725346'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(view.quote || '借款次数越多，下一笔扣除的好感越多。', 600, 778, 820); ctx.textAlign = 'left';
}

function videoPokerNumber(value) {
  const number = Math.max(0, safeNumber(value));
  return Number.isInteger(number) ? String(number) : number.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

function drawVideoPokerPaytable(ctx, scene) {
  const rows = scene.paytable; const columns = 5; const gap = 10; const width = (1092 - gap * 4) / columns; const height = 55;
  rows.forEach((row, index) => {
    const x = 54 + (index % columns) * (width + gap); const y = 112 + Math.floor(index / columns) * 62;
    roundedRect(ctx, x, y, width, height, 7); ctx.fillStyle = index < 2 ? 'rgba(119,72,22,0.94)' : 'rgba(9,19,22,0.93)'; ctx.fill();
    ctx.strokeStyle = index < 2 ? '#ffd66e' : 'rgba(243,201,105,0.34)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = index < 2 ? '#fff0b0' : '#e8e2d4'; ctx.font = '800 13px "Microsoft YaHei", sans-serif'; ctx.fillText(row.label, x + 12, y + 21, width - 24);
    ctx.fillStyle = index < 2 ? '#fff7d8' : '#82d5d0'; ctx.font = '800 19px Arial, sans-serif'; ctx.textAlign = 'right'; ctx.fillText(`${videoPokerNumber(row.multiplier)}×`, x + width - 12, y + 43); ctx.textAlign = 'left';
  });
}

function drawVideoPokerFooter(ctx, view, scene) {
  roundedRect(ctx, 54, 787, 1092, 46, 7); ctx.fillStyle = 'rgba(7,14,16,0.92)'; ctx.fill();
  const help = scene.help.join('   ·   '); ctx.fillStyle = '#f3c969'; ctx.font = '800 14px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(help || '选择机台开始游戏', 600, 815, 1040);
  ctx.fillStyle = '#c4cfcc'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText(view.quote || `当前余额 ${scene.balance} 游戏币`, 600, 862, 1050); ctx.textAlign = 'left';
}

function drawVideoPokerCardRow(ctx, cards, held, y, compact) {
  const width = compact ? 52 : 138; const height = compact ? 72 : 190; const gap = compact ? 10 : 18;
  const total = cards.length * width + Math.max(0, cards.length - 1) * gap; const startX = 600 - total / 2;
  cards.forEach((card, index) => {
    const x = startX + index * (width + gap); drawPlayingCard(ctx, card, x, y, width, height);
    if (!compact) {
      roundedRect(ctx, x + 12, y + height + 9, width - 24, 28, 14); ctx.fillStyle = held[index] ? '#d6ad4d' : 'rgba(255,255,255,0.10)'; ctx.fill();
      ctx.fillStyle = held[index] ? '#172124' : '#aeb8b5'; ctx.font = '800 13px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(held[index] ? `保留 ${index + 1}` : `${index + 1}`, x + width / 2, y + height + 28); ctx.textAlign = 'left';
    }
  });
}

function drawVideoPokerMenu(ctx, scene) {
  const modes = [
    { stake: 10, title: 'J或更好', text: '单手换牌 · 有奖后可翻牌比大小', color: '#82d5d0', card: { rank: 'J', suit: 'H' } },
    { stake: 30, title: '狂野的2', text: '所有2都是万能牌 · 三条开始返奖', color: '#f2b5d4', card: { rank: '2', suit: 'D' } },
    { stake: 50, title: '五手扑克', text: '一次保留 · 独立完成五手 · 每手10币', color: '#f3c969', card: { rank: 'A', suit: 'S' } }
  ];
  modes.forEach((mode, index) => {
    const x = 72 + index * 358; const y = 270; roundedRect(ctx, x, y, 330, 405, 12); ctx.fillStyle = 'rgba(8,17,19,0.92)'; ctx.fill();
    ctx.strokeStyle = mode.color; ctx.lineWidth = 2; ctx.stroke(); drawPlayingCard(ctx, mode.card, x + 105, y + 36, 120, 166);
    ctx.fillStyle = mode.color; ctx.font = '800 30px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(mode.title, x + 165, y + 244, 290);
    ctx.fillStyle = '#f7f3ea'; ctx.font = '800 32px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.customStake ? '自定义投注' : `${mode.stake}`, x + 165, y + 298); ctx.fillStyle = '#aeb8b5'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.customStake ? '无固定最大额 · 以余额结算' : '游戏币 / 局', x + 165, y + 325);
    ctx.fillStyle = '#d3d9d6'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.customStake && mode.stake===50 ? '一次保留 · 独立五手 · 总注均分五手' : mode.text, x + 165, y + 365, 290); ctx.textAlign = 'left';
  });
  ctx.fillStyle = '#f3c969'; ctx.font = '800 20px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`渐进Jackpot · ${videoPokerNumber(scene.jackpot)} 游戏币`, 600, 731); ctx.textAlign = 'left';
}

function drawVideoPokerStats(ctx, scene) {
  const stats = scene.stats || {}; const metrics = [
    ['累计牌局', stats.plays, '#f3c969'], ['完成手数', stats.hands, '#cfd7d4'], ['中奖手数', stats.handsWon, '#82d5d0'],
    ['累计投入', stats.wagered, '#ef8d7f'], ['累计实收', stats.won, '#82d5d0'], ['净收益', `${stats.profit >= 0 ? '+' : ''}${stats.profit || 0}`, stats.profit >= 0 ? '#82d5d0' : '#ef8d7f'],
    ['单局最高', stats.bestPayout, '#f3c969'], ['最佳牌型', stats.bestHand || '尚无记录', '#f2b5d4'], ['翻牌猜中', stats.highLowWins, '#82d5d0'],
    ['最长连中', `${stats.bestStreak || 0}/13`, '#f3c969'], ['复活次数', stats.revives, '#9bb7d4'], ['Jackpot', `${stats.jackpots || 0}次 / ${stats.jackpotWon || 0}币`, '#f2b5d4']
  ];
  metrics.forEach((item, index) => {
    const x = 72 + (index % 3) * 358; const y = 272 + Math.floor(index / 3) * 112;
    roundedRect(ctx, x, y, 330, 94, 8); ctx.fillStyle = 'rgba(8,17,19,0.91)'; ctx.fill(); ctx.fillStyle = item[2]; ctx.fillRect(x, y, 5, 94);
    ctx.fillStyle = '#aeb8b5'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText(item[0], x + 22, y + 29, 286);
    ctx.fillStyle = item[2]; ctx.font = '800 27px "Microsoft YaHei", sans-serif'; ctx.fillText(String(item[1] == null ? 0 : item[1]), x + 22, y + 68, 286);
  });
  roundedRect(ctx, 72, 728, 1046, 40, 20); ctx.fillStyle = 'rgba(243,201,105,0.12)'; ctx.fill();
  ctx.fillStyle = '#f3c969'; ctx.font = '800 18px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`当前Jackpot ${videoPokerNumber(scene.jackpot)} 游戏币`, 600, 754); ctx.textAlign = 'left';
}

function drawVideoPokerFiveHands(ctx, scene) {
  scene.hands.forEach((hand, index) => {
    const y = 258 + index * 90; roundedRect(ctx, 72, y, 1046, 80, 8); ctx.fillStyle = index % 2 ? 'rgba(8,17,19,0.88)' : 'rgba(19,37,39,0.90)'; ctx.fill();
    ctx.fillStyle = '#f3c969'; ctx.font = '800 17px Arial, sans-serif'; ctx.fillText(`HAND ${index + 1}`, 92, y + 32);
    ctx.fillStyle = '#aeb8b5'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText(`每手${videoPokerNumber(scene.stake/5)}币`, 92, y + 56);
    const width = 48; const gap = 10; hand.forEach((card, cardIndex) => drawPlayingCard(ctx, card, 225 + cardIndex * (width + gap), y + 7, width, 66));
    ctx.fillStyle = scene.handPayouts[index] > 0 ? '#82d5d0' : '#aeb8b5'; ctx.font = '800 18px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.handNames[index] || '未成牌', 550, y + 32, 290);
    ctx.textAlign = 'right'; ctx.fillStyle = scene.handPayouts[index] > 0 ? '#f3c969' : '#77827f'; ctx.font = '800 24px "Microsoft YaHei", Arial, sans-serif'; ctx.fillText(`${videoPokerNumber(scene.handPayouts[index] || 0)}币`, 1090, y + 49); ctx.textAlign = 'left';
  });
  ctx.fillStyle = '#f7f3ea'; ctx.font = '800 24px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`五手合计 ${videoPokerNumber(scene.totalPayout)} · 实际入账 ${scene.finalPayout}`, 600, 750); ctx.textAlign = 'left';
}

function drawVideoPokerSingleHand(ctx, scene) {
  const cards = scene.mode === 'deal' ? scene.initialHand : (scene.hand.length ? scene.hand : scene.initialHand);
  ctx.fillStyle = '#c4cfcc'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(scene.mode === 'deal' ? '选择保留牌位后一次性换牌' : `最终牌型 · ${scene.handNames[0] || '未成牌'}`, 600, 286); ctx.textAlign = 'left';
  drawVideoPokerCardRow(ctx, cards, scene.held, 304, false);
  roundedRect(ctx, 152, 555, 896, 138, 10); ctx.fillStyle = 'rgba(8,17,19,0.92)'; ctx.fill();
  ctx.textAlign = 'center';
  if (scene.mode === 'deal') {
    ctx.fillStyle = '#f3c969'; ctx.font = '800 30px "Microsoft YaHei", sans-serif'; ctx.fillText(`已下注 ${scene.stake} 游戏币`, 600, 602);
    ctx.fillStyle = '#c4cfcc'; ctx.font = '17px "Microsoft YaHei", sans-serif'; ctx.fillText('保留指定牌位，或换掉指定牌位', 600, 642);
  } else {
    const pending = scene.phase === 'offer'; ctx.fillStyle = scene.totalPayout > 0 ? '#82d5d0' : '#ef8d7f'; ctx.font = '800 30px "Microsoft YaHei", sans-serif';
    ctx.fillText(scene.totalPayout > 0 ? `牌面奖金 ${videoPokerNumber(scene.totalPayout)}` : '没有形成返奖牌型', 600, 599);
    ctx.fillStyle = pending ? '#f3c969' : '#c4cfcc'; ctx.font = '17px "Microsoft YaHei", sans-serif';
    ctx.fillText(pending ? '奖金尚未入账 · 收下或翻牌挑战' : `实际入账 ${scene.finalPayout} · 当前余额 ${scene.balance}`, 600, 641);
    if (scene.jackpotAward) { ctx.fillStyle = '#f2b5d4'; ctx.font = '800 18px "Microsoft YaHei", sans-serif'; ctx.fillText(`Jackpot追加 ${scene.jackpotAward} 游戏币`, 600, 673); }
  }
  ctx.textAlign = 'left';
}

function drawVideoPokerGamble(ctx, scene) {
  const left = scene.previousCard || scene.anchorCard; const right = scene.drawnCard || { hidden: true };
  const actionLocked = scene.mode === 'revive' || scene.cashoutLocked;
  roundedRect(ctx, 110, 260, 980, 470, 12); ctx.fillStyle = 'rgba(8,17,19,0.93)'; ctx.fill();
  drawPlayingCard(ctx, left, 320, 314, 160, 220); drawPlayingCard(ctx, right, 720, 314, 160, 220);
  ctx.textAlign = 'center'; ctx.fillStyle = '#c4cfcc'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.previousCard ? '上张基准牌' : '当前基准牌', 400, 566); ctx.fillText(scene.drawnCard ? '本次翻牌' : '等待下一张', 800, 566);
  ctx.fillStyle = scene.correct === true ? '#82d5d0' : scene.correct === false ? '#ef8d7f' : '#f3c969'; ctx.font = '800 46px Arial, sans-serif';
  ctx.fillText(scene.correct === true ? '✓' : scene.correct === false ? '×' : '?', 600, 435);
  ctx.font = '800 18px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.guess || '比大 / 比小', 600, 474);
  roundedRect(ctx, 230, 606, 740, 82, 8); ctx.fillStyle = actionLocked ? 'rgba(99,31,43,0.82)' : 'rgba(23,77,70,0.78)'; ctx.fill();
  ctx.fillStyle = '#f7f3ea'; ctx.font = '800 26px "Microsoft YaHei", sans-serif'; ctx.fillText(`待领 ${videoPokerNumber(scene.pendingPrize)}  ·  连中 ${scene.streak}/13`, 600, 640);
  ctx.fillStyle = actionLocked ? '#f2b5d4' : '#c4cfcc'; ctx.font = '15px "Microsoft YaHei", sans-serif';
  const actionText = scene.mode === 'revive'
    ? `第${scene.reviveRound || scene.streak + 1}轮 · ${Math.round(scene.reviveRate * 100)}%复活费 ${videoPokerNumber(scene.reviveCost)}币 · 奖金不变`
    : scene.cashoutLocked ? '复活锁定中 · 再猜中1轮后才可收下奖金' : '猜中倍率 ×1.3 · 相同点数也算失败';
  ctx.fillText(actionText, 600, 671); ctx.textAlign = 'left';
  roundedRect(ctx, 300, 740, 600, 30, 15); ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fill();
  if (scene.streak > 0) { roundedRect(ctx, 300, 740, 600 * scene.streak / 13, 30, 15); ctx.fillStyle = '#f3c969'; ctx.fill(); }
  ctx.fillStyle = '#172124'; ctx.font = '800 13px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`${scene.streak} / 13`, 600, 760); ctx.textAlign = 'left';
}

function drawVideoPokerScene(ctx, view) {
  const scene = view.videoPokerScene; drawSceneHeader(ctx, view, '#f3c969'); drawVideoPokerPaytable(ctx, scene);
  if (scene.mode === 'menu') drawVideoPokerMenu(ctx, scene);
  else if (scene.mode === 'stats') drawVideoPokerStats(ctx, scene);
  else if (scene.mode === 'gamble' || scene.mode === 'revive') drawVideoPokerGamble(ctx, scene);
  else if (scene.variant === '五手扑克' && scene.hands.length) drawVideoPokerFiveHands(ctx, scene);
  else drawVideoPokerSingleHand(ctx, scene);
  drawVideoPokerFooter(ctx, view, scene);
}

function dmdSuitVisual(suit) {
  const visuals = {
    M: { short: '美', color: '#e98fa9' }, T: { short: '图', color: '#dcb45d' }, D: { short: '刀', color: '#d85a61' },
    G: { short: '钩', color: '#65c4b5' }, C: { short: '锚', color: '#91a3ad' }, Y: { short: '钥', color: '#f0cf64' },
    B: { short: '箱', color: '#c8925e' }, H: { short: '怪', color: '#9b82d6' }, P: { short: '炮', color: '#ef775f' }, Z: { short: '球', color: '#72a9df' }
  };
  return visuals[suit] || visuals.M;
}

function drawDmdCard(ctx, card, x, y, width, height, emphasized) {
  const visual = dmdSuitVisual(card.suit); ctx.save();
  if (emphasized) { ctx.shadowColor = visual.color; ctx.shadowBlur = 15; }
  roundedRect(ctx, x, y, width, height, 8); ctx.fillStyle = '#f2ead8'; ctx.fill();
  ctx.strokeStyle = visual.color; ctx.lineWidth = emphasized ? 4 : 2.5; ctx.stroke(); ctx.shadowBlur = 0;
  ctx.fillStyle = visual.color; ctx.fillRect(x + 5, y + 5, width - 10, 20);
  ctx.fillStyle = '#172326'; ctx.font = `700 ${Math.max(11, Math.floor(width * 0.18))}px "Microsoft YaHei", sans-serif`; ctx.textAlign = 'center';
  ctx.fillText(card.name || card.suit, x + width / 2, y + 20, width - 10);
  ctx.fillStyle = visual.color; ctx.font = `700 ${Math.max(25, Math.floor(width * 0.48))}px "Microsoft YaHei", sans-serif`;
  ctx.fillText(visual.short, x + width / 2, y + height * 0.58, width - 12);
  ctx.fillStyle = '#263336'; ctx.font = `700 ${Math.max(18, Math.floor(width * 0.3))}px Georgia, serif`; ctx.fillText(String(card.value || '?'), x + width / 2, y + height - 12);
  ctx.fillStyle = '#746b5b'; ctx.font = '10px Arial'; ctx.textAlign = 'left'; ctx.fillText(card.code || `${card.suit}${card.value}`, x + 7, y + height - 7, width - 12); ctx.restore();
}

function drawDmdPile(ctx, x, y, count, label, discarded) {
  for (let layer = 2; layer >= 0; layer--) {
    roundedRect(ctx, x - layer * 3, y - layer * 3, 76, 108, 8);
    ctx.fillStyle = discarded ? 'rgba(71,62,57,0.95)' : '#17353b'; ctx.fill(); ctx.strokeStyle = discarded ? '#9b8272' : '#d6b85f'; ctx.lineWidth = 1.5; ctx.stroke();
  }
  if (!discarded) {
    roundedRect(ctx, x + 8, y + 8, 60, 92, 5); ctx.strokeStyle = 'rgba(214,184,95,0.52)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#d6b85f'; ctx.font = '700 16px Arial'; ctx.textAlign = 'center'; ctx.fillText('DMD', x + 38, y + 58);
  } else {
    ctx.fillStyle = '#ad9a8e'; ctx.font = '700 29px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('弃', x + 38, y + 65);
  }
  ctx.fillStyle = '#f2eee4'; ctx.font = '700 14px "Microsoft YaHei", sans-serif'; ctx.fillText(`${label} ${Math.floor(count)}`, x + 38, y + 132); ctx.textAlign = 'left';
}

function dmdSeatPositions(count) {
  const positions = {
    top: { x: 600, y: 158 }, upperLeft: { x: 230, y: 174 }, upperRight: { x: 970, y: 174 },
    middleLeft: { x: 170, y: 475 }, middleRight: { x: 1030, y: 475 },
    lowerLeft: { x: 245, y: 714 }, lowerRight: { x: 955, y: 714 }, bottom: { x: 600, y: 742 }
  };
  if (count <= 2) return [positions.top, positions.bottom];
  if (count === 3) return [positions.top, positions.lowerRight, positions.lowerLeft];
  if (count === 4) return [positions.upperLeft, positions.upperRight, positions.lowerRight, positions.lowerLeft];
  if (count === 5) return [positions.top, positions.middleRight, positions.lowerRight, positions.lowerLeft, positions.middleLeft];
  return [positions.top, positions.middleRight, positions.lowerRight, positions.lowerLeft, positions.middleLeft, positions.bottom];
}

function drawDmdSeat(ctx, player, position) {
  const width = 270; const height = 128; const x = position.x - width / 2; const y = position.y - height / 2;
  const accent = player.isTurn ? '#f2cf68' : player.isBot ? '#72c9bd' : player.isGuest ? '#c6ad70' : '#e98fa9';
  ctx.save(); if (player.isTurn) { ctx.shadowColor = 'rgba(242,207,104,0.70)'; ctx.shadowBlur = 18; }
  roundedRect(ctx, x, y, width, height, 11); ctx.fillStyle = 'rgba(10,18,20,0.96)'; ctx.fill(); ctx.strokeStyle = accent; ctx.lineWidth = player.isTurn ? 3 : 1.5; ctx.stroke(); ctx.restore();
  ctx.fillStyle = accent; ctx.font = '700 18px "Microsoft YaHei", sans-serif'; ctx.fillText(player.isGuest ? `${player.name} · 游客` : player.name, x + 13, y + 24, 125);
  ctx.textAlign = 'right'; ctx.fillStyle = player.rank === 1 ? '#f2cf68' : '#a9b4b1'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText(player.status || '等待', x + width - 12, y + 23, 122); ctx.textAlign = 'left';
  ctx.fillStyle = '#f5f1e8'; ctx.font = '700 25px "Microsoft YaHei", sans-serif'; ctx.fillText(`${Math.floor(player.score)} 分`, x + 13, y + 57);
  ctx.textAlign = 'right'; ctx.fillStyle = '#c4cfcc'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText(`${player.collectedTypes}/10 花色`, x + width - 12, y + 52); ctx.textAlign = 'left';
  const collection = player.collection.length ? player.collection : Array.from({ length: 10 }, (_, index) => ({ suit: ['M', 'T', 'D', 'G', 'C', 'Y', 'B', 'H', 'P', 'Z'][index], value: 0 }));
  collection.slice(0, 10).forEach((item, index) => {
    const boxX = x + 13 + index * 24; const visual = dmdSuitVisual(item.suit);
    roundedRect(ctx, boxX, y + 68, 20, 25, 4); ctx.fillStyle = item.value > 0 ? visual.color : 'rgba(255,255,255,0.08)'; ctx.fill();
    ctx.fillStyle = item.value > 0 ? '#142124' : '#74807d'; ctx.font = '700 11px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(item.value > 0 ? String(item.value) : visual.short, boxX + 10, y + 85); ctx.textAlign = 'left';
  });
  ctx.fillStyle = '#9aa6a3'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText(`大满贯 ${Math.floor(player.grandSlams)}`, x + 13, y + 116);
  if (player.rank > 0) {
    ctx.textAlign = 'right'; ctx.fillStyle = player.isGuest ? '#c6ad70' : player.affectionDelta >= 0 ? '#72c9bd' : '#ef806f';
    ctx.fillText(player.isGuest ? '游客 · 不计档案' : `${player.affectionDelta >= 0 ? '+' : ''}${Math.floor(player.affectionDelta)}好感${player.coinReward ? ` · +${Math.floor(player.coinReward)}币` : ''}`, x + width - 12, y + 116, 150); ctx.textAlign = 'left';
  }
}

function drawDmdTable(ctx, view) {
  const table = view.dmdTable; drawSceneHeader(ctx, view, '#f2cf68');
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.68)'; ctx.shadowBlur = 30;
  ctx.beginPath(); ctx.ellipse(600, 442, 500, 280, 0, 0, Math.PI * 2); ctx.fillStyle = 'rgba(29,70,58,0.97)'; ctx.fill(); ctx.restore();
  ctx.beginPath(); ctx.ellipse(600, 442, 500, 280, 0, 0, Math.PI * 2); ctx.strokeStyle = '#704b31'; ctx.lineWidth = 18; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(600, 442, 476, 256, 0, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(242,207,104,0.36)'; ctx.lineWidth = 2; ctx.stroke();
  drawDmdPile(ctx, 118, 333, table.deckCount, '牌库', false); drawDmdPile(ctx, 1006, 333, table.discardCount, '弃牌', true);

  ctx.textAlign = 'center'; ctx.fillStyle = '#c4d0cc'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(table.status === 'finished' ? '本局已经结算' : table.status === 'waiting' ? '等待房主开始' : table.status === 'menu' ? '十花色甲板示例' : `当前行动 · ${table.currentName || '等待'}`, 600, 231);
  const uniqueSuits = new Set(table.board.map((card) => card.suit)).size;
  ctx.fillStyle = uniqueSuits >= 8 ? '#f2cf68' : '#f1eee6'; ctx.font = '700 24px "Microsoft YaHei", sans-serif'; ctx.fillText(`甲板 ${table.board.length} 张 · ${uniqueSuits}/10 花色`, 600, 260);
  if (table.forcedDraws > 0) { roundedRect(ctx, 485, 270, 230, 28, 14); ctx.fillStyle = '#8f2f39'; ctx.fill(); ctx.fillStyle = '#ffe0d7'; ctx.font = '700 13px "Microsoft YaHei", sans-serif'; ctx.fillText(`海怪后方还缺 ${table.forcedDraws} 张`, 600, 289); }

  const count = Math.max(1, table.board.length); const cardWidth = count > 8 ? 62 : count > 6 ? 70 : 78; const cardHeight = cardWidth * 1.42; const gap = count > 8 ? 7 : 10;
  const boardWidth = table.board.length ? table.board.length * cardWidth + (table.board.length - 1) * gap : 10 * 52 + 9 * 8;
  const boardX = 600 - boardWidth / 2; const boardY = 306;
  if (table.board.length) table.board.forEach((card, index) => drawDmdCard(ctx, card, boardX + index * (cardWidth + gap), boardY, cardWidth, cardHeight, index === table.board.length - 1));
  else {
    ['M', 'T', 'D', 'G', 'C', 'Y', 'B', 'H', 'P', 'Z'].forEach((suit, index) => {
      roundedRect(ctx, boardX + index * 60, boardY + 18, 52, 74, 6); ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fill(); ctx.strokeStyle = `${dmdSuitVisual(suit).color}66`; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(dmdSuitVisual(suit).short, boardX + index * 60 + 26, boardY + 61);
    });
  }

  if (table.pending) {
    roundedRect(ctx, 302, 446, 596, 154, 12); ctx.fillStyle = 'rgba(57,18,25,0.95)'; ctx.fill(); ctx.strokeStyle = '#ef806f'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = '#ffd9cf'; ctx.font = '700 18px "Microsoft YaHei", sans-serif'; ctx.fillText(`强制效果 · ${table.pending.name}`, 600, 474);
    ctx.fillStyle = '#e9beb6'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText('存在合法目标，必须选择并执行后才能继续', 600, 496);
    table.pending.options.slice(0, 10).forEach((option, index) => {
      const column = index % 5; const row = Math.floor(index / 5); const x = 326 + column * 111; const y = 510 + row * 36;
      roundedRect(ctx, x, y, 101, 29, 5); ctx.fillStyle = 'rgba(255,255,255,0.09)'; ctx.fill(); ctx.strokeStyle = dmdSuitVisual(option.suit).color; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#f4eee5'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText(`${option.index}.${option.playerName ? `${option.playerName}:` : ''}${option.code}`, x + 50, y + 20, 92);
    });
    ctx.fillStyle = '#e9beb6'; ctx.font = '12px "Microsoft YaHei", sans-serif';
    const pendingTip = table.pending.options.length > 10
      ? `另有 ${table.pending.options.length - 10} 个目标 · 发送：.yan 神抽 使用 ${table.pending.name} [序号/牌ID] [目标]`
      : `发送：.yan 神抽 使用 ${table.pending.name} [序号/牌ID] [目标]`;
    ctx.fillText(pendingTip, 600, 592, 555);
  } else {
    roundedRect(ctx, 330, 452, 540, 68, 10); ctx.fillStyle = 'rgba(5,16,17,0.80)'; ctx.fill();
    ctx.fillStyle = '#e8eeeb'; ctx.font = '15px "Microsoft YaHei", sans-serif'; const rows = wrapLine(ctx, table.lastAction || '等待行动。', 500).slice(0, 2);
    rows.forEach((line, index) => ctx.fillText(line, 600, 480 + index * 21, 500));
    roundedRect(ctx, 420, 536, 360, 36, 18); ctx.fillStyle = 'rgba(113,71,39,0.90)'; ctx.fill(); ctx.fillStyle = '#fff0bf'; ctx.font = '700 14px "Microsoft YaHei", sans-serif';
    const instruction = table.status === 'finished' ? '结算完成 · 清理后可开始下一局' : table.status === 'waiting' ? '添加玩家或机器人后由房主开始' : table.status === 'menu' ? '选择人机或创建多人房间' : '发送：.yan 神抽 抽牌  或  .yan 神抽 收手';
    ctx.fillText(instruction, 600, 560, 335);
  }

  if (table.status === 'menu' && table.help.length) {
    table.help.forEach((command, index) => {
      const column = index % 3; const row = Math.floor(index / 3); const x = 222 + column * 254; const y = 592 + row * 38;
      roundedRect(ctx, x, y, 234, 29, 6); ctx.fillStyle = 'rgba(5,18,19,0.88)'; ctx.fill(); ctx.fillStyle = index === 0 ? '#f2cf68' : '#d7e0dd'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText(command, x + 117, y + 20, 218);
    });
  }
  ctx.textAlign = 'left';
  const positions = dmdSeatPositions(table.players.length); table.players.forEach((player, index) => drawDmdSeat(ctx, player, positions[index]));
  ctx.fillStyle = 'rgba(255,255,255,0.68)'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(view.quote || '同花色第二张会引爆甲板，船锚可保护之前的牌', 600, 873, 1080); ctx.textAlign = 'left';
}

function farkleSeatPositions(count) {
  const positions = {
    top: { x: 600, y: 154 }, upperLeft: { x: 245, y: 175 }, upperRight: { x: 955, y: 175 },
    middleLeft: { x: 190, y: 436 }, middleRight: { x: 1010, y: 436 },
    lowerLeft: { x: 245, y: 710 }, lowerRight: { x: 955, y: 710 }, bottom: { x: 600, y: 735 }
  };
  if (count <= 2) return [positions.top, positions.bottom];
  if (count === 3) return [positions.top, positions.lowerRight, positions.lowerLeft];
  if (count === 4) return [positions.upperLeft, positions.upperRight, positions.lowerRight, positions.lowerLeft];
  if (count === 5) return [positions.top, positions.middleRight, positions.lowerRight, positions.lowerLeft, positions.middleLeft];
  return [positions.top, positions.middleRight, positions.lowerRight, positions.lowerLeft, positions.middleLeft, positions.bottom];
}

function drawFarkleDie(ctx, value, x, y, size, active) {
  ctx.save();
  if (active) { ctx.shadowColor = 'rgba(255,214,110,0.75)'; ctx.shadowBlur = 16; }
  roundedRect(ctx, x, y, size, size, 14);
  const gradient = ctx.createLinearGradient(x, y, x + size, y + size);
  gradient.addColorStop(0, '#fffaf0'); gradient.addColorStop(1, '#d9d5cb'); ctx.fillStyle = gradient; ctx.fill();
  ctx.strokeStyle = active ? '#ffd66e' : 'rgba(32,42,44,0.70)'; ctx.lineWidth = active ? 4 : 2; ctx.stroke();
  ctx.shadowBlur = 0;
  const pipMap = {
    1: [[0.5, 0.5]], 2: [[0.28, 0.28], [0.72, 0.72]], 3: [[0.28, 0.28], [0.5, 0.5], [0.72, 0.72]],
    4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
    5: [[0.28, 0.28], [0.72, 0.28], [0.5, 0.5], [0.28, 0.72], [0.72, 0.72]],
    6: [[0.28, 0.24], [0.72, 0.24], [0.28, 0.5], [0.72, 0.5], [0.28, 0.76], [0.72, 0.76]]
  };
  ctx.fillStyle = value === 1 || value === 5 ? '#b92e3d' : '#17272a';
  (pipMap[value] || pipMap[1]).forEach((pip) => {
    ctx.beginPath(); ctx.arc(x + size * pip[0], y + size * pip[1], size * 0.075, 0, Math.PI * 2); ctx.fill();
  });
  ctx.restore();
}

function drawFarkleGhostDie(ctx, x, y, size, enabled) {
  roundedRect(ctx, x, y, size, size, 14); ctx.fillStyle = enabled ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.10)'; ctx.fill();
  ctx.strokeStyle = enabled ? 'rgba(255,214,110,0.48)' : 'rgba(255,255,255,0.12)'; ctx.lineWidth = 2; ctx.setLineDash([7, 6]); ctx.stroke(); ctx.setLineDash([]);
}

function farkleTurnText(turn) {
  if (!turn) return '';
  if (turn.farkled) return `${turn.name} 上一轮 Farkle，${Math.floor(turn.lostScore)} 分暂存归零 · 总分 ${Math.floor(turn.total)}`;
  return `${turn.name} 上一轮入账 +${Math.floor(turn.gained)} 分 · 总分 ${Math.floor(turn.total)}`;
}

function drawFarkleSeat(ctx, player, position, target) {
  const width = 246; const height = 100; const x = position.x - width / 2; const y = position.y - height / 2;
  const color = player.isTurn ? '#ffd66e' : player.isBot ? '#82d5d0' : player.isGuest ? '#c6ad70' : '#ef8d7f';
  ctx.save(); if (player.isTurn) { ctx.shadowColor = 'rgba(255,214,110,0.65)'; ctx.shadowBlur = 19; }
  roundedRect(ctx, x, y, width, height, 12); ctx.fillStyle = 'rgba(10,20,22,0.95)'; ctx.fill();
  ctx.strokeStyle = color; ctx.lineWidth = player.isTurn ? 3 : 1.5; ctx.stroke(); ctx.restore();
  ctx.fillStyle = color; ctx.font = '700 18px "Microsoft YaHei", sans-serif'; ctx.fillText(player.isGuest ? `${player.name} · 游客` : player.name, x + 14, y + 25, 126);
  ctx.textAlign = 'right'; ctx.fillStyle = player.rank === 1 ? '#ffd66e' : '#aebbb8'; ctx.font = '13px "Microsoft YaHei", sans-serif';
  ctx.fillText(player.status || '等待', x + width - 13, y + 24, 92); ctx.textAlign = 'left';
  ctx.fillStyle = '#f4f1e9'; ctx.font = '700 24px "Microsoft YaHei", sans-serif'; ctx.fillText(`${Math.floor(player.score)} 分`, x + 14, y + 56, 120);
  ctx.fillStyle = player.turnScore > 0 ? '#ffd66e' : '#9ca8a5'; ctx.font = '14px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'right'; ctx.fillText(`暂存 +${Math.floor(player.turnScore)}`, x + width - 14, y + 52, 98); ctx.textAlign = 'left';
  roundedRect(ctx, x + 14, y + 68, width - 28, 10, 5); ctx.fillStyle = 'rgba(255,255,255,0.13)'; ctx.fill();
  const ratio = Math.max(0, Math.min(1, player.score / target)); const progressWidth = (width - 28) * ratio;
  if (progressWidth > 0) { roundedRect(ctx, x + 14, y + 68, progressWidth, 10, 5); ctx.fillStyle = color; ctx.fill(); }
  ctx.fillStyle = '#9da9a6'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText(`最佳回合 ${Math.floor(player.bestTurn)}`, x + 14, y + 94);
  if (player.rank > 0) {
    ctx.textAlign = 'right'; ctx.fillStyle = player.isGuest ? '#c6ad70' : player.affectionDelta >= 0 ? '#82d5d0' : '#ef8d7f';
    ctx.fillText(player.isGuest ? '游客 · 不计档案' : `${player.affectionDelta >= 0 ? '+' : ''}${Math.floor(player.affectionDelta)}好感${player.coinReward ? ` · +${Math.floor(player.coinReward)}币` : ''}`, x + width - 14, y + 94, 135); ctx.textAlign = 'left';
  }
}

function drawFarkleTable(ctx, view) {
  const table = view.farkleTable; drawSceneHeader(ctx, view, '#ffd66e');
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.68)'; ctx.shadowBlur = 30;
  ctx.beginPath(); ctx.ellipse(600, 438, 485, 274, 0, 0, Math.PI * 2); ctx.fillStyle = 'rgba(32,69,61,0.96)'; ctx.fill(); ctx.restore();
  ctx.beginPath(); ctx.ellipse(600, 438, 485, 274, 0, 0, Math.PI * 2); ctx.strokeStyle = '#684b32'; ctx.lineWidth = 18; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(600, 438, 462, 251, 0, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(255,214,110,0.38)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(600, 438, 348, 177, 0, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,0.035)'; ctx.fill();

  ctx.textAlign = 'center'; ctx.fillStyle = '#cbd7d3'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText('胜利目标', 600, 228);
   ctx.fillStyle = '#ffd66e'; ctx.font = '700 31px "Microsoft YaHei", sans-serif'; ctx.fillText(`${Math.floor(table.target)} 分`, 600, 261);
   roundedRect(ctx, 455, 276, 290, 42, 21); ctx.fillStyle = 'rgba(7,18,19,0.78)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,214,110,0.46)'; ctx.lineWidth = 1.5; ctx.stroke();
   ctx.fillStyle = '#f5f1e8'; ctx.font = '700 16px "Microsoft YaHei", sans-serif'; ctx.fillText(`规则${table.ruleSet === 2 ? '2 · 扩展' : '1 · 默认'} · ${table.phaseLabel || '等待行动'}`, 600, 303, 270);

  const dieSize = 82; const dieGap = 17; const totalWidth = 6 * dieSize + 5 * dieGap; const diceStart = 600 - totalWidth / 2;
  if (table.status === 'finished') {
    const winner = table.players.find((player) => player.rank === 1);
    ctx.fillStyle = '#ffd66e'; ctx.font = '700 35px "Microsoft YaHei", sans-serif'; ctx.fillText('本局结算', 600, 377);
    ctx.fillStyle = '#f4f1e9'; ctx.font = '700 24px "Microsoft YaHei", sans-serif'; ctx.fillText(winner ? `${winner.name} 获得第一名` : '排名已经生成', 600, 417, 560);
  } else {
    for (let index = 0; index < 6; index++) {
      const x = diceStart + index * (dieSize + dieGap);
      if (table.dice[index]) drawFarkleDie(ctx, table.dice[index], x, 345, dieSize, table.phase === 'rolled' && !table.diceReview);
      else drawFarkleGhostDie(ctx, x, 345, dieSize, index < table.remaining);
    }
    ctx.fillStyle = table.diceReview ? '#ef8d7f' : table.phase === 'rolled' ? '#ffd66e' : '#bac8c4'; ctx.font = '14px "Microsoft YaHei", sans-serif';
    const diceCaption = table.diceReview && table.reviewTurn ? `${table.reviewTurn.name} 上一轮爆骰回看 · ${Math.floor(table.reviewTurn.lostScore)} 分暂存归零` : table.phase === 'rolled' ? `本次 ${table.dice.length} 枚 · 推荐组合最高 ${Math.floor(table.suggestedScore)} 分` : `下次可投 ${table.remaining} 枚骰子`;
    ctx.fillText(diceCaption, 600, 450);
  }

  roundedRect(ctx, 330, 470, 540, 68, 10); ctx.fillStyle = 'rgba(5,16,17,0.78)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = '#e9eeeb'; ctx.font = '16px "Microsoft YaHei", sans-serif';
  const actionRows = wrapLine(ctx, table.lastAction || '六枚骰子已经放上桌。', 500).slice(0, table.lastBotTurn ? 1 : 2);
  actionRows.forEach((line, index) => ctx.fillText(line, 600, 497 + index * 22, 500));
  if (table.lastBotTurn) {
    ctx.fillStyle = table.lastBotTurn.farkled ? '#ef8d7f' : '#82d5d0'; ctx.font = '700 14px "Microsoft YaHei", sans-serif';
    ctx.fillText(farkleTurnText(table.lastBotTurn), 600, 522, 500);
  }

  let instruction = '发送：.快艇 投掷';
  if (table.status === 'waiting') instruction = '房主可添加机器人或等待玩家加入，然后发送“开始”';
  else if (table.status === 'finished') instruction = '结算已完成，可清理房间后开始下一局';
  else if (table.phase === 'rolled') instruction = '发送：.快艇 选择 1,1,5  或  115';
  else if (table.phase === 'kept') instruction = '发送：.快艇 投掷  或  .快艇 存分';
  roundedRect(ctx, 397, 555, 406, 38, 19); ctx.fillStyle = 'rgba(121,72,39,0.86)'; ctx.fill();
  ctx.fillStyle = '#fff1c4'; ctx.font = '700 14px "Microsoft YaHei", sans-serif'; ctx.fillText(instruction, 600, 580, 380);

  if (table.status === 'menu' && table.help.length) {
    table.help.forEach((command, index) => {
      const column = index % 3; const row = Math.floor(index / 3); const x = 224 + column * 252; const y = 608 + row * 40;
      roundedRect(ctx, x, y, 232, 31, 7); ctx.fillStyle = 'rgba(7,20,21,0.86)'; ctx.fill();
      ctx.fillStyle = index === 0 ? '#ffd66e' : '#d5dfdc'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText(command, x + 116, y + 21, 214);
    });
  }
  ctx.textAlign = 'left';

  const positions = farkleSeatPositions(table.players.length);
  table.players.forEach((player, index) => drawFarkleSeat(ctx, player, positions[index], table.target));
  ctx.fillStyle = 'rgba(255,255,255,0.68)'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(view.quote || '选择计分骰后，可继续冒险或立即存分', 600, 873, 1080); ctx.textAlign = 'left';
}

function drawLoveFingerHeart(ctx, centerX, centerY, size) {
  const scale = Math.max(0.45, size / 64);
  ctx.save(); ctx.translate(centerX, centerY); ctx.scale(scale, scale); ctx.translate(-7, -7);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 4.5;
  ctx.strokeStyle = '#fffdf7'; ctx.fillStyle = 'rgba(255,255,255,0.13)';

  ctx.beginPath();
  ctx.moveTo(-13, 7); ctx.bezierCurveTo(-20, 12, -18, 24, -8, 29);
  ctx.bezierCurveTo(0, 33, 12, 29, 16, 20); ctx.bezierCurveTo(19, 13, 17, 5, 12, 0);
  ctx.lineTo(5, 8); ctx.lineTo(-4, 1); ctx.closePath(); ctx.fill(); ctx.stroke();

  ctx.beginPath(); ctx.moveTo(-11, 15); ctx.lineTo(1, -13); ctx.bezierCurveTo(3, -18, 10, -17, 11, -12); ctx.lineTo(12, -5); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(14, 14); ctx.lineTo(-4, -2); ctx.bezierCurveTo(-8, -6, -14, -2, -12, 3); ctx.lineTo(-8, 9); ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(17, -12); ctx.bezierCurveTo(9, -19, 0, -10, 17, 3);
  ctx.bezierCurveTo(34, -10, 25, -19, 17, -12); ctx.closePath();
  ctx.fillStyle = '#ffd8e9'; ctx.fill(); ctx.strokeStyle = '#fffdf7'; ctx.lineWidth = 2.8; ctx.stroke();
  ctx.restore();
}

function drawLoveCard(ctx, card, x, y, width, height, highlighted) {
  ctx.save();
  if (highlighted) { ctx.shadowColor = 'rgba(255,235,145,0.78)'; ctx.shadowBlur = 18; }
  roundedRect(ctx, x, y, width, height, 8);
  if (!card || card.hidden) {
    const back = ctx.createLinearGradient(x, y, x + width, y + height); back.addColorStop(0, '#253c4a'); back.addColorStop(1, '#17252d');
    ctx.fillStyle = back; ctx.fill(); ctx.strokeStyle = highlighted ? '#ffe58c' : '#8fb4bd'; ctx.lineWidth = highlighted ? 3 : 1.5; ctx.stroke();
    roundedRect(ctx, x + 7, y + 7, width - 14, height - 14, 5); ctx.strokeStyle = 'rgba(229,106,166,0.58)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#f2b0d1'; ctx.font = `700 ${Math.max(17, Math.floor(width * 0.27))}px Arial, sans-serif`; ctx.textAlign = 'center'; ctx.fillText('YAN', x + width / 2, y + height / 2 + 6, width - 14);
    ctx.restore(); return;
  }
  const gradient = ctx.createLinearGradient(x, y, x, y + height); gradient.addColorStop(0, card.color); gradient.addColorStop(1, '#172126');
  ctx.fillStyle = gradient; ctx.fill(); ctx.strokeStyle = highlighted ? '#ffe58c' : 'rgba(255,255,255,0.72)'; ctx.lineWidth = highlighted ? 3 : 1.5; ctx.stroke();
  ctx.shadowBlur = 0; ctx.fillStyle = 'rgba(255,255,255,0.15)'; roundedRect(ctx, x + 6, y + 6, width - 12, 28, 5); ctx.fill();
  ctx.textAlign = 'center'; ctx.fillStyle = '#fffdf7'; ctx.font = `700 ${Math.max(13, Math.floor(width * 0.19))}px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`;
  ctx.fillText(card.name, x + width / 2, y + 26, width - 10);
  if (card.type === 'L') drawLoveFingerHeart(ctx, x + width / 2, y + height * 0.62, Math.min(width * 0.72, height * 0.48));
  else {
    ctx.font = `${Math.max(28, Math.floor(width * 0.48))}px "Segoe UI Emoji", "Noto Color Emoji", "Microsoft YaHei", sans-serif`;
    ctx.fillText(card.emoji || card.name, x + width / 2, y + height * 0.65, width - 8);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.78)'; ctx.font = `700 ${Math.max(11, Math.floor(width * 0.14))}px Arial, sans-serif`;
  ctx.fillText(card.type, x + width / 2, y + height - 10);
  ctx.restore();
}

function drawLoveSeat(ctx, player, x, y, width, accent) {
  ctx.save(); if (player && player.isTurn) { ctx.shadowColor = 'rgba(126,220,157,0.72)'; ctx.shadowBlur = 18; }
  roundedRect(ctx, x, y, width, 112, 8); ctx.fillStyle = 'rgba(9,17,20,0.93)'; ctx.fill();
  ctx.strokeStyle = player && player.isTurn ? '#7edc9d' : player && player.folded ? '#8a7479' : 'rgba(255,255,255,0.22)'; ctx.lineWidth = player && player.isTurn ? 3 : 1.5; ctx.stroke(); ctx.restore();
  if (!player) {
    ctx.fillStyle = '#8e9b99'; ctx.font = '700 19px "Microsoft YaHei", sans-serif'; ctx.fillText('等待玩家入座', x + 18, y + 37); return;
  }
  ctx.fillStyle = player.isTurn ? '#7edc9d' : '#f4f1e9'; ctx.font = '700 21px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
  ctx.fillText(player.name, x + 18, y + 32, width - 120);
  if (player.isStarter) { roundedRect(ctx, x + width - 70, y + 13, 50, 24, 12); ctx.fillStyle = 'rgba(126,220,157,0.17)'; ctx.fill(); ctx.fillStyle = '#7edc9d'; ctx.font = '700 12px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('先手', x + width - 45, y + 30); ctx.textAlign = 'left'; }
  ctx.fillStyle = '#f3c969'; ctx.font = '700 25px "Microsoft YaHei", sans-serif'; ctx.fillText(`${player.chips} 筹码`, x + 18, y + 66);
  ctx.fillStyle = '#acb7b4'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(`本阶段 ${player.streetBet}  ·  本轮 ${player.committed}  ·  胜轮 ${player.roundsWon}`, x + 18, y + 91, width - 30);
  if (player.declaration) {
    roundedRect(ctx, x + width - 134, y + 51, 114, 42, 7); ctx.fillStyle = 'rgba(229,106,166,0.18)'; ctx.fill(); ctx.strokeStyle = '#e56aa6'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#f4b7d5'; ctx.font = '700 16px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(player.declaration, x + width - 77, y + 69, 104);
    ctx.fillStyle = '#bbc7c3'; ctx.font = '11px "Microsoft YaHei", sans-serif'; ctx.fillText(player.publicAs ? `公共骗子=${player.publicAs}` : player.declarationLabel || '牌型宣告', x + width - 77, y + 86, 106); ctx.textAlign = 'left';
  } else if (player.revealLocked) {
    roundedRect(ctx, x + width - 114, y + 55, 94, 34, 17); ctx.fillStyle = 'rgba(126,220,157,0.18)'; ctx.fill(); ctx.strokeStyle = '#7edc9d'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#9ce8b5'; ctx.font = '700 14px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('已私下锁定', x + width - 67, y + 77); ctx.textAlign = 'left';
  }
  if (player.isGuest) { ctx.fillStyle = '#d8c17d'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText('游客 · 不结算档案', x + 145, y + 63); }
}

function drawLoveMenu(ctx, view) {
  const table = view.loveTable; drawSceneHeader(ctx, view, '#7edc9d');
  roundedRect(ctx, 54, 116, 1092, 708, 8); ctx.fillStyle = 'rgba(8,18,20,0.86)'; ctx.fill(); ctx.strokeStyle = 'rgba(126,220,157,0.35)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#f4f1e9'; ctx.font = '700 25px "Microsoft YaHei", sans-serif'; ctx.fillText('49张专属牌库', 82, 158);
  const cards = table.cards.length ? table.cards : [];
  cards.forEach((card, index) => {
    const x = 82 + index * 208; drawLoveCard(ctx, card, x, 188, 116, 166, false);
    ctx.fillStyle = '#f4f1e9'; ctx.font = '700 19px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`${card.count} 张`, x + 58, 381); ctx.textAlign = 'left';
  });
  ctx.fillStyle = '#7edc9d'; ctx.font = '700 21px "Microsoft YaHei", sans-serif'; ctx.fillText('一轮牌局', 82, 436);
  const steps = [
    ['01', '两张暗牌', '双方各持两张'], ['02', '公共牌', '全桌共享一张'], ['03', '第一轮下注', '跟注到金额一致'],
    ['04', '最终补牌', '手牌增至三张'], ['05', '公开与宣告', '各翻开一张'], ['06', '再下注摊牌', '胜者收走底池']
  ];
  steps.forEach((step, index) => {
    const x = 82 + (index % 3) * 350; const y = 464 + Math.floor(index / 3) * 92;
    roundedRect(ctx, x, y, 326, 72, 7); ctx.fillStyle = 'rgba(255,255,255,0.055)'; ctx.fill();
    ctx.fillStyle = index >= 4 ? '#e56aa6' : '#7edc9d'; ctx.font = '700 20px Arial'; ctx.fillText(step[0], x + 16, y + 29);
    ctx.fillStyle = '#f0eee7'; ctx.font = '700 17px "Microsoft YaHei", sans-serif'; ctx.fillText(step[1], x + 62, y + 27);
    ctx.fillStyle = '#aeb9b6'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText(step[2], x + 62, y + 51);
  });
  table.help.slice(0, 3).forEach((command, index) => {
    const x = 82 + index * 350; roundedRect(ctx, x, 674, 326, 45, 7); ctx.fillStyle = index === 0 ? 'rgba(126,220,157,0.18)' : 'rgba(229,106,166,0.12)'; ctx.fill();
    ctx.strokeStyle = index === 0 ? '#7edc9d' : 'rgba(229,106,166,0.55)'; ctx.lineWidth = 1; ctx.stroke(); ctx.fillStyle = '#f4f1e9'; ctx.font = '700 14px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(command, x + 163, 703, 306); ctx.textAlign = 'left';
  });
  ctx.fillStyle = '#b7c2bf'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(view.quote || '骗子牌能兑现合法宣告，也会在同牌型时反噬持有者', 600, 784, 1020); ctx.textAlign = 'left';
}

function drawLoveTable(ctx, view) {
  const table = view.loveTable;
  if (table.status === 'menu') { drawLoveMenu(ctx, view); return; }
  drawSceneHeader(ctx, view, '#7edc9d');
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.72)'; ctx.shadowBlur = 30; ctx.beginPath(); ctx.ellipse(600, 449, 496, 292, 0, 0, Math.PI * 2); ctx.fillStyle = 'rgba(24,73,58,0.96)'; ctx.fill(); ctx.restore();
  ctx.beginPath(); ctx.ellipse(600, 449, 496, 292, 0, 0, Math.PI * 2); ctx.strokeStyle = '#765139'; ctx.lineWidth = 20; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(600, 449, 468, 264, 0, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(126,220,157,0.28)'; ctx.lineWidth = 2; ctx.stroke();

  const top = table.players[1] || (table.players.length === 1 ? null : table.players[0]); const bottom = table.players[0] || null;
  drawLoveSeat(ctx, top, 74, 116, 315, '#7edc9d'); drawLoveSeat(ctx, bottom, 811, 657, 315, '#7edc9d');
  const topCards = top ? top.cards : []; const bottomCards = bottom ? bottom.cards : [];
  topCards.forEach((card, index) => drawLoveCard(ctx, card, 430 + index * 84, 114, 74, 106, top.revealedIndex === index));
  bottomCards.forEach((card, index) => drawLoveCard(ctx, card, 468 + index * 84, 653, 74, 106, bottom.revealedIndex === index));

  ctx.textAlign = 'center'; ctx.fillStyle = '#c7d1ce'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText('公共卡牌', 600, 278);
  if (table.common) drawLoveCard(ctx, table.common, 552, 296, 96, 138, true);
  else drawLoveCard(ctx, { hidden: true }, 552, 296, 96, 138, false);
  roundedRect(ctx, 456, 450, 288, 64, 8); ctx.fillStyle = 'rgba(7,17,19,0.82)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = '#f3c969'; ctx.font = '700 27px "Microsoft YaHei", sans-serif'; ctx.fillText(`底池 ${table.pot + table.carryPot}`, 600, 480);
  ctx.fillStyle = '#aebbb7'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText(`当前注 ${table.currentBet} · 第${table.shuffleCount + 1}副 ${table.cycleRound}/7轮 · 余牌 ${table.deckCount}`, 600, 501);

  roundedRect(ctx, 343, 532, 514, 50, 25); ctx.fillStyle = 'rgba(10,20,22,0.88)'; ctx.fill(); ctx.strokeStyle = '#7edc9d'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#f4f1e9'; ctx.font = '700 17px "Microsoft YaHei", sans-serif';
  const actionText = table.status === 'waiting' ? '等待另一位玩家 · 房主开始后发牌' : table.phase === 'reveal' ? '双方分别锁定公开牌与宣告 · 内容暂不展示' : table.phase === 'reveal_confirm' ? '双方均已锁定 · 回群确认后同时公开' : table.phase === 'round_result' ? '本轮牌面已展开 · 确认后发送“下一轮”' : table.status === 'finished' ? '整场已经结算' : `${table.currentName || '玩家'}行动 · ${table.phaseLabel}`;
  ctx.fillText(actionText, 600, 564, 480);

  if (table.result) {
    roundedRect(ctx, 345, 592, 510, 50, 7); ctx.fillStyle = table.result.tie ? 'rgba(255,255,255,0.10)' : 'rgba(229,106,166,0.17)'; ctx.fill();
    ctx.fillStyle = table.result.tie ? '#e3e8e5' : '#f3b6d4'; ctx.font = '700 18px "Microsoft YaHei", sans-serif';
    const resultText = table.result.tie ? `第${table.result.round}轮${table.result.allInShowdown ? '全押' : ''}平局 · ${table.result.pot}筹码带入后续` : `${table.result.winnerName}赢得第${table.result.round}轮${table.result.allInShowdown ? '全押摊牌' : ''} · 底池${table.result.pot}${table.result.penalty ? ` · 骗子罚${table.result.penalty}` : ''}`;
    ctx.fillText(resultText, 600, 624, 480);
  }
  if (table.status === 'finished' && table.ranking.length) {
    table.ranking.forEach((row, index) => {
      const x = 146 + index * 688; roundedRect(ctx, x, 779, 220, 58, 7); ctx.fillStyle = index === 0 && row.rank === 1 ? 'rgba(126,220,157,0.17)' : 'rgba(10,18,20,0.84)'; ctx.fill();
      ctx.fillStyle = index === 0 && row.rank === 1 ? '#7edc9d' : '#d6ddda'; ctx.font = '700 15px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'left'; ctx.fillText(`#${row.rank} ${row.name}`, x + 13, 801, 125);
      ctx.fillStyle = '#f3c969'; ctx.font = '700 17px "Microsoft YaHei", sans-serif'; ctx.fillText(`${row.chips}筹码 · ${row.roundsWon}胜轮`, x + 13, 826);
      ctx.textAlign = 'right'; ctx.fillStyle = row.guest ? '#d8c17d' : row.affectionDelta >= 0 ? '#7edc9d' : '#ef8d7f'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText(row.guest ? '游客' : `${row.affectionDelta >= 0 ? '+' : ''}${row.affectionDelta}好感`, x + 207, 802); ctx.textAlign = 'left';
    });
  } else {
    const help = table.help.slice(0, 2); help.forEach((command, index) => {
      const x = 100 + index * 550; roundedRect(ctx, x, 788, 500, 38, 7); ctx.fillStyle = 'rgba(8,17,19,0.82)'; ctx.fill(); ctx.fillStyle = index === 0 ? '#7edc9d' : '#f0b4d2'; ctx.font = '700 13px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(command, x + 250, 813, 470); ctx.textAlign = 'left';
    });
  }
  ctx.fillStyle = 'rgba(255,255,255,0.68)'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(view.quote || 'PvE玩家手牌常亮；PvP双方私聊锁定并在群内同时公开', 600, 874, 1080); ctx.textAlign = 'left';
}

function drawLandlordTable(ctx, view) {
  const table = view.landlordTable; drawSceneHeader(ctx, view, '#e4b85c');
  if (table.status === 'menu') {
    roundedRect(ctx, 54, 112, 1092, 716, 18); ctx.fillStyle = 'rgba(24,49,39,0.95)'; ctx.fill(); ctx.strokeStyle = '#9a713c'; ctx.lineWidth = 10; ctx.stroke();
    ctx.textAlign = 'center'; ctx.fillStyle = '#f3c969'; ctx.font = '700 34px "Microsoft YaHei", sans-serif'; ctx.fillText('选择一张牌桌入座', 600, 170);
    const cards = [
      { x: 88, y: 215, title: '三人经典桌', color: '#5fae91', lines: ['单副54张 · 地主拿3张底牌', 'PvE / PvP · 单局50币', '允许三带一与飞机单翅'] },
      { x: 430, y: 215, title: '四人双副桌', color: '#6d93c9', lines: ['双副108张 · 地主拿8张底牌', 'PvE / PvP · 单局50币', '允许A2345与23456顺子'] },
      { x: 772, y: 215, title: '12副牌锦标赛', color: '#c58b55', lines: ['15人 / 20人AI补位', '入场500 · 三档奖励', '完整发牌与牌力投点'] }
    ];
    cards.forEach((card) => {
      roundedRect(ctx, card.x, card.y, 300, 278, 14); ctx.fillStyle = 'rgba(7,18,16,0.82)'; ctx.fill(); ctx.strokeStyle = card.color; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = card.color; ctx.font = '700 25px "Microsoft YaHei", sans-serif'; ctx.fillText(card.title, card.x + 150, card.y + 50);
      ctx.fillStyle = '#e6ece8'; ctx.font = '16px "Microsoft YaHei", sans-serif'; card.lines.forEach((line, i) => ctx.fillText(line, card.x + 150, card.y + 105 + i * 38, 260));
      ctx.fillStyle = 'rgba(255,255,255,0.06)'; roundedRect(ctx, card.x + 28, card.y + 225, 244, 34, 17); ctx.fill();
    });
    roundedRect(ctx, 100, 540, 1000, 205, 14); ctx.fillStyle = 'rgba(7,18,16,0.78)'; ctx.fill();
    ctx.fillStyle = '#f3c969'; ctx.font = '700 21px "Microsoft YaHei", sans-serif'; ctx.fillText('多局竞技', 600, 579);
    ctx.fillStyle = '#d7dfdb'; ctx.font = '17px "Microsoft YaHei", sans-serif'; ctx.fillText('短时3局 · 中时6局 · 长时12局　｜　入场100　｜　最终优胜者获得双倍返还', 600, 618, 930);
    ctx.fillText('出牌可以连续输入：333、TTT9、34567；数字10与字母T均可识别。', 600, 658, 930);
    ctx.fillText('点击下方按钮选择人机、开房、时长或锦标赛。', 600, 698, 930);
    ctx.fillStyle = '#bfc9c6'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(view.quote || '', 600, 790, 1000); ctx.textAlign = 'left'; return;
  }
  roundedRect(ctx, 54, 112, 1092, 716, 10); ctx.fillStyle = 'rgba(33,58,45,0.94)'; ctx.fill(); ctx.strokeStyle = '#8b6a38'; ctx.lineWidth = 12; ctx.stroke();
  ctx.fillStyle = '#f3c969'; ctx.font = '700 24px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`第${table.round}局 · ${table.status === 'bidding' ? '叫地主' : table.status === 'landlordReveal' ? '明牌选择' : table.status === 'playing' ? '出牌中' : table.status === 'finished' ? '本局结算' : '等待入座'} · 倍率 ${table.multiplier}x`, 600, 154);
  if (table.revealCard || (table.bottom && table.bottom.length)) {
    roundedRect(ctx, 414, 174, 372, 76, 8); ctx.fillStyle = 'rgba(8,18,16,0.84)'; ctx.fill(); ctx.strokeStyle = '#d7b866'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#f0d28b'; ctx.font = '700 14px "Microsoft YaHei", sans-serif'; ctx.fillText(`亮牌：${table.revealPlayerName || '—'} · ${table.revealCard ? `${table.revealCard.rank}${table.revealCard.suit || ''}` : '—'}（首位叫地主）`, 600, 198);
    ctx.fillStyle = '#f7f3ea'; ctx.font = '700 17px Arial, sans-serif'; const bottomText = table.status === 'bidding' || table.status === 'waiting' ? '地主确定后公开' : ((table.bottom || []).map((card) => `${card.rank}${card.suit || ''}`).join(' ') || '—'); ctx.fillText(`底牌：${bottomText}`, 600, 227, 350);
  }
  const players = table.players || []; // 四人桌按座位逆时针排列：左上 → 左下 → 右下 → 右上。
  const positions = players.length === 4 ? [[95, 205], [95, 565], [775, 565], [775, 205]] : [[95, 205], [775, 205], [435, 565]];
  players.forEach((player, index) => {
    const [x, y] = positions[index] || [95, 205]; const w = 330; const h = 180;
    roundedRect(ctx, x, y, w, h, 10); ctx.fillStyle = player.isTurn ? 'rgba(243,201,105,0.22)' : 'rgba(6,19,17,0.72)'; ctx.fill(); ctx.strokeStyle = player.isTurn ? '#f3c969' : 'rgba(255,255,255,0.2)'; ctx.lineWidth = player.isTurn ? 3 : 1; ctx.stroke();
    ctx.fillStyle = '#f5f1e8'; ctx.font = '700 21px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'left'; ctx.fillText(`${player.name}`, x + 18, y + 34, w - 36);
    ctx.fillStyle = player.role === 'landlord' ? '#ef8d7f' : '#82d5d0'; ctx.font = '700 17px "Microsoft YaHei", sans-serif'; const openTag = table.openLandlord && player.role === 'landlord' ? ' · 明牌' : ''; ctx.fillText(`${player.role === 'landlord' ? '地主' : player.role === 'farmer' ? '农民' : '待定'}${openTag}`, x + 18, y + 62);
    ctx.fillStyle = '#cfd7d4'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.fillText(`剩余手牌：${player.handCount}`, x + 18, y + 91);
    if (player.hand && player.hand.length) { ctx.fillStyle = '#f7f3ea'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText(player.hand.map((card) => `${card.rank}${card.suit || ''}`).join(' '), x + 18, y + 128, w - 36); }
    else if (player.lastAction) { ctx.fillStyle = '#aebbb7'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(`上一行动：${player.lastAction}`, x + 18, y + 128, w - 36); }
  });
  roundedRect(ctx, 410, 315, 380, 150, 12); ctx.fillStyle = 'rgba(7,16,14,0.78)'; ctx.fill(); ctx.strokeStyle = '#e4b85c'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#cfd7d4'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(table.displayPlayerName ? `${table.displayPlayerName} 的上一手${table.displayPassed ? ' · 后续有人不出' : ''}` : '桌面牌', 600, 345);
  ctx.fillStyle = '#f7f3ea'; ctx.font = '700 28px Arial, sans-serif'; ctx.fillText((table.currentPlay || []).map((card) => `${card.rank}${card.suit || ''}`).join(' ') || '等待出牌', 600, 400, 340);
  ctx.fillStyle = '#f3c969'; ctx.font = '700 20px "Microsoft YaHei", sans-serif'; ctx.fillText(`当前轮到：${players[table.current] ? players[table.current].name : '—'}`, 600, 438);
  ctx.textAlign = 'left'; ctx.fillStyle = '#bfc9c6'; ctx.font = '15px "Microsoft YaHei", sans-serif'; (table.logs || []).slice(-4).forEach((log, i) => ctx.fillText(`· ${log}`, 90, 785 + i * 18, 1020));
  ctx.textAlign = 'center'; ctx.fillStyle = '#e4b85c'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(view.quote || '10可写T；按钮可将手牌指令填入聊天框后再发送。', 600, 872, 1080); ctx.textAlign = 'left';
}

function fishRarityColor(rarity) {
  return ['#bdc9c5', '#6fd3c6', '#a98ce6', '#f0bd4c'][Math.max(0, Math.min(3, rarity))];
}

function drawFishIcon(ctx, x, y, scale, color, facingLeft) {
  ctx.save(); ctx.translate(x, y); if (facingLeft) ctx.scale(-1, 1);
  ctx.beginPath(); ctx.ellipse(0, 0, 54 * scale, 27 * scale, 0, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
  ctx.beginPath(); ctx.moveTo(-48 * scale, 0); ctx.lineTo(-82 * scale, -30 * scale); ctx.lineTo(-78 * scale, 30 * scale); ctx.closePath();
  ctx.fillStyle = color; ctx.fill();
  ctx.beginPath(); ctx.moveTo(-4 * scale, -20 * scale); ctx.lineTo(15 * scale, -42 * scale); ctx.lineTo(28 * scale, -16 * scale); ctx.closePath();
  ctx.fillStyle = color; ctx.globalAlpha = 0.82; ctx.fill(); ctx.globalAlpha = 1;
  ctx.beginPath(); ctx.arc(30 * scale, -7 * scale, 4 * scale, 0, Math.PI * 2); ctx.fillStyle = '#10292c'; ctx.fill();
  ctx.beginPath(); ctx.arc(31 * scale, -8 * scale, 1.5 * scale, 0, Math.PI * 2); ctx.fillStyle = '#f5f1e8'; ctx.fill();
  ctx.strokeStyle = 'rgba(15,45,48,0.55)'; ctx.lineWidth = Math.max(1, 2 * scale); ctx.beginPath(); ctx.arc(48 * scale, 2 * scale, 11 * scale, Math.PI * 0.65, Math.PI * 1.35); ctx.stroke();
  ctx.restore();
}

function drawFishPortrait(ctx, sprites, fish, x, y, width, height, locked = false) {
  const info = fishAssetInfo(fish && fish.asset); const sprite = info ? sprites.get(info.asset) : null;
  if (!sprite) return false;
  const padding = Math.max(2, Math.min(width, height) * 0.05);
  const scale = Math.min((width - padding * 2) / sprite.width, (height - padding * 2) / sprite.height);
  const drawWidth = sprite.width * scale; const drawHeight = sprite.height * scale;
  const drawX = x + (width - drawWidth) / 2; const drawY = y + (height - drawHeight) / 2;
  ctx.save(); roundedRect(ctx, x, y, width, height, Math.min(12, height * 0.12)); ctx.clip();
  ctx.globalAlpha = locked ? 0.18 : 1;
  ctx.drawImage(sprite, drawX, drawY, drawWidth, drawHeight);
  ctx.globalAlpha = 1;
  if (locked) {
    ctx.fillStyle = 'rgba(190,211,205,0.40)'; ctx.font = `700 ${Math.max(22, Math.floor(height * 0.38))}px Georgia, serif`; ctx.textAlign = 'center';
    ctx.fillText('?', x + width / 2, y + height * 0.65); ctx.textAlign = 'left';
  }
  ctx.restore(); return true;
}

function drawFishingPerson(ctx, snapped) {
  ctx.save();
  ctx.fillStyle = 'rgba(13,29,31,0.96)';
  ctx.beginPath(); ctx.ellipse(125, 493, 98, 32, -0.08, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(150, 290, 25, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(125, 270); ctx.lineTo(183, 270); ctx.lineTo(169, 253); ctx.lineTo(139, 252); ctx.closePath(); ctx.fill();
  ctx.lineWidth = 24; ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(13,29,31,0.96)';
  ctx.beginPath(); ctx.moveTo(151, 320); ctx.lineTo(150, 417); ctx.lineTo(105, 474); ctx.stroke();
  ctx.lineWidth = 15; ctx.beginPath(); ctx.moveTo(154, 344); ctx.lineTo(224, 371); ctx.lineTo(278, 339); ctx.stroke();
  ctx.lineWidth = 11; ctx.beginPath(); ctx.moveTo(275, 338); ctx.quadraticCurveTo(420, 166, 590, 226); ctx.strokeStyle = '#402f24'; ctx.stroke();
  ctx.setLineDash(snapped ? [12, 11] : []); ctx.lineWidth = 2; ctx.strokeStyle = snapped ? '#ef8d7f' : 'rgba(228,240,234,0.86)';
  ctx.beginPath(); ctx.moveTo(590, 226); ctx.quadraticCurveTo(630, 284, snapped ? 620 : 650, snapped ? 320 : 382); ctx.stroke(); ctx.setLineDash([]);
  if (!snapped) {
    ctx.beginPath(); ctx.ellipse(650, 386, 12, 22, 0, 0, Math.PI * 2); ctx.fillStyle = '#f2f0e7'; ctx.fill();
    ctx.beginPath(); ctx.rect(638, 386, 24, 18); ctx.fillStyle = '#d34d54'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 2;
    for (let ring = 1; ring <= 3; ring++) { ctx.beginPath(); ctx.ellipse(650, 411, ring * 22, ring * 7, 0, 0, Math.PI * 2); ctx.stroke(); }
  }
  ctx.restore();
}

function drawRiskDial(ctx, risk, x, y) {
  const color = risk >= 50 ? '#ef8d7f' : risk >= 30 ? '#f0bd4c' : '#6fd3c6';
  ctx.lineCap = 'round'; ctx.lineWidth = 13; ctx.strokeStyle = 'rgba(255,255,255,0.13)';
  ctx.beginPath(); ctx.arc(x, y, 60, -Math.PI * 0.75, Math.PI * 0.75); ctx.stroke();
  ctx.strokeStyle = color; ctx.beginPath(); ctx.arc(x, y, 60, -Math.PI * 0.75, -Math.PI * 0.75 + Math.PI * 1.5 * risk / 100); ctx.stroke();
  ctx.lineCap = 'butt'; ctx.textAlign = 'center'; ctx.fillStyle = color; ctx.font = '700 29px "Microsoft YaHei", sans-serif'; ctx.fillText(`${Math.round(risk)}%`, x, y + 7);
  ctx.fillStyle = '#bdc9c5'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText('断线风险', x, y + 36); ctx.textAlign = 'left';
}

function drawFishingMenu(ctx, view, sprites) {
  const scene = view.fishingScene; drawSceneHeader(ctx, view, '#82d5d0');
  const colors = [
    { top: '#326e58', water: '#7fc7a2', label: '静水 · 新手' },
    { top: '#27677a', water: '#72bed0', label: '流水 · 进阶' },
    { top: '#244a73', water: '#6299cf', label: '深海 · 高风险' }
  ];
  scene.pondOptions.forEach((option, index) => {
    const x = 70 + index * 365; const y = 145; const width = 330; const height = 620; const palette = colors[index] || colors[0];
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 8;
    roundedRect(ctx, x, y, width, height, 18); ctx.fillStyle = 'rgba(10,24,26,0.90)'; ctx.fill(); ctx.restore();
    roundedRect(ctx, x, y, width, height, 18); ctx.strokeStyle = index === 2 ? '#f0bd4c' : '#82d5d0'; ctx.lineWidth = 2; ctx.stroke();
    roundedRect(ctx, x + 12, y + 12, width - 24, 155, 13); const gradient = ctx.createLinearGradient(x, y, x, y + 170);
    gradient.addColorStop(0, palette.top); gradient.addColorStop(1, palette.water); ctx.fillStyle = gradient; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 2;
    for (let wave = 0; wave < 4; wave++) { ctx.beginPath(); ctx.ellipse(x + 165, y + 118 + wave * 10, 90 - wave * 12, 13, 0, 0, Math.PI * 2); ctx.stroke(); }
    const heroFish = option.representatives[0];
    if (!drawFishPortrait(ctx, sprites, heroFish, x + 80, y + 30, 176, 105)) drawFishIcon(ctx, x + 168, y + 87, 0.72, index === 2 ? '#f3ce67' : '#d9f2ea', index % 2 === 1);
    ctx.fillStyle = '#f4f1e9'; ctx.font = '700 31px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(option.name, x + width / 2, y + 216);
    ctx.fillStyle = '#91d8cf'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.fillText(palette.label, x + width / 2, y + 246);
    ctx.fillStyle = '#d9bb63'; ctx.font = '700 27px "Microsoft YaHei", sans-serif'; ctx.fillText(`${Math.floor(option.cost)} 游戏币`, x + width / 2, y + 298);
    ctx.fillStyle = '#b9c7c3'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.fillText(`初始断线风险 ${Math.round(option.risk)}%`, x + width / 2, y + 334);
    roundedRect(ctx, x + 28, y + 365, width - 56, 116, 10); ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fill();
    (option.representatives.length ? option.representatives : option.fish.map((name, rarity) => ({ name, rarity, asset: '' }))).slice(0, 4).forEach((fish, fishIndex) => {
      const portraitX = x + 39 + fishIndex * 66; const portraitY = y + 377;
      if (!drawFishPortrait(ctx, sprites, fish, portraitX, portraitY, 56, 58)) drawFishIcon(ctx, portraitX + 28, portraitY + 27, 0.25, fishRarityColor(fish.rarity), fishIndex % 2 === 1);
      ctx.fillStyle = fishRarityColor(fish.rarity); ctx.font = '700 11px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(fish.name || '未知', portraitX + 28, y + 461, 61);
    });
    ctx.textAlign = 'center';
    ctx.fillStyle = '#82d5d0'; ctx.font = '700 15px "Microsoft YaHei", sans-serif'; ctx.fillText(`${Math.floor(option.speciesCount || 16)} 种鱼获 · 图鉴分区`, x + width / 2, y + 505);
    ctx.font = '700 17px "Microsoft YaHei", sans-serif'; ctx.fillText(`最高基础价值 ${Math.floor(option.maxValue)}`, x + width / 2, y + 530);
    roundedRect(ctx, x + 28, y + 550, width - 56, 45, 8); ctx.fillStyle = index === 2 ? '#8d6231' : '#195b59'; ctx.fill();
    ctx.fillStyle = '#f6f1df'; ctx.font = '700 15px "Microsoft YaHei", sans-serif'; ctx.fillText(`.yan 钓鱼 ${option.name}`, x + width / 2, y + 579);
    ctx.textAlign = 'left';
  });
  ctx.fillStyle = '#dbe6e2'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(view.quote || scene.event, 600, 840, 1080); ctx.textAlign = 'left';
}

function drawFishingDex(ctx, view, sprites) {
  const scene = view.fishingScene; drawSceneHeader(ctx, view, '#82d5d0');
  roundedRect(ctx, 62, 112, 1076, 75, 12); ctx.fillStyle = 'rgba(7,19,21,0.91)'; ctx.fill();
  const percentage = Math.round(scene.unlockedCount * 100 / Math.max(1, scene.totalSpecies));
  ctx.fillStyle = '#f4f1e9'; ctx.font = '700 22px "Microsoft YaHei", sans-serif'; ctx.fillText(`${scene.name || '玩家'} 的鱼类图鉴`, 88, 145, 300);
  ctx.fillStyle = '#82d5d0'; ctx.font = '700 18px "Microsoft YaHei", sans-serif'; ctx.fillText(`${scene.unlockedCount}/${scene.totalSpecies} · ${percentage}%`, 88, 173, 220);
  roundedRect(ctx, 340, 143, 490, 14, 7); ctx.fillStyle = 'rgba(255,255,255,0.13)'; ctx.fill();
  if (percentage > 0) { roundedRect(ctx, 340, 143, 490 * Math.min(1, percentage / 100), 14, 7); ctx.fillStyle = '#82d5d0'; ctx.fill(); }
  ctx.textAlign = 'right'; ctx.fillStyle = '#f0bd4c'; ctx.font = '700 17px "Microsoft YaHei", sans-serif'; ctx.fillText(`第 ${scene.page} / ${scene.totalPages} 页`, 1110, 156); ctx.textAlign = 'left';

  scene.dexEntries.forEach((fish, index) => {
    const column = index % 4; const row = Math.floor(index / 4); const x = 62 + column * 269; const y = 205 + row * 147;
    roundedRect(ctx, x, y, 250, 130, 10); ctx.fillStyle = fish.unlocked ? 'rgba(9,23,25,0.94)' : 'rgba(7,15,18,0.92)'; ctx.fill();
    ctx.strokeStyle = fish.unlocked ? fishRarityColor(fish.rarity) : 'rgba(255,255,255,0.12)'; ctx.lineWidth = fish.unlocked ? 2 : 1; ctx.stroke();
    if (!drawFishPortrait(ctx, sprites, fish, x + 10, y + 10, 100, 82, !fish.unlocked)) {
      drawFishIcon(ctx, x + 60, y + 50, 0.38, fish.unlocked ? fishRarityColor(fish.rarity) : '#33413f', index % 2 === 1);
      if (!fish.unlocked) { ctx.fillStyle = 'rgba(3,8,10,0.72)'; ctx.fillRect(x + 10, y + 10, 100, 82); }
    }
    ctx.fillStyle = fish.unlocked ? fishRarityColor(fish.rarity) : '#66716e'; ctx.font = '700 16px "Microsoft YaHei", sans-serif';
    ctx.fillText(fish.unlocked ? fish.name : '未知鱼种', x + 121, y + 31, 116);
    ctx.fillStyle = fish.unlocked ? '#c5d0cd' : '#626c69'; ctx.font = '13px "Microsoft YaHei", sans-serif';
    ctx.fillText(`${fish.pond || '未知水域'} · ${fish.rarityName || '未知'}`, x + 121, y + 55, 116);
    ctx.fillStyle = fish.unlocked ? '#f0bd4c' : '#56605d'; ctx.font = '700 12px "Microsoft YaHei", sans-serif';
    ctx.fillText(fish.unlocked ? `捕获 ${fish.count} 次` : '尚未安全收杆', x + 121, y + 79, 116);
    ctx.fillStyle = fish.unlocked ? '#b7c5c1' : '#56605d'; ctx.font = '11px "Microsoft YaHei", sans-serif';
    ctx.fillText(fish.unlocked ? `${fish.smallestSize.toFixed(2)}–${fish.largestSize.toFixed(2)}kg` : '轮廓未解锁', x + 121, y + 100, 116);
    ctx.fillStyle = 'rgba(255,255,255,0.34)'; ctx.font = '11px Arial, sans-serif'; ctx.fillText(fish.asset || '', x + 12, y + 119, 94);
  });
  const biggest = scene.biggestFish ? `${scene.biggestFish.name} ${scene.biggestFish.size.toFixed(2)}kg` : '尚无记录';
  const smallest = scene.smallestFish ? `${scene.smallestFish.name} ${scene.smallestFish.size.toFixed(2)}kg` : '尚无记录';
  roundedRect(ctx, 62, 805, 1076, 42, 10); ctx.fillStyle = 'rgba(7,19,21,0.91)'; ctx.fill();
  ctx.fillStyle = '#f0bd4c'; ctx.font = '700 14px "Microsoft YaHei", sans-serif'; ctx.fillText(`历史最大 · ${biggest}`, 86, 832, 365);
  ctx.fillStyle = '#82d5d0'; ctx.fillText(`历史最小 · ${smallest}`, 443, 832, 365);
  ctx.textAlign = 'right'; ctx.fillStyle = '#d5dfdc'; ctx.fillText(`.钓鱼 图鉴 ${scene.page < scene.totalPages ? scene.page + 1 : 1}`, 1110, 832, 275); ctx.textAlign = 'left';
  ctx.fillStyle = '#d7e1de'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(view.quote || '安全收入鱼篓并结算后，真实鱼影才会点亮。', 600, 874, 1080); ctx.textAlign = 'left';
}

function drawFishingScene(ctx, view, sprites) {
  const scene = view.fishingScene;
  if (scene.status === 'menu') { drawFishingMenu(ctx, view, sprites); return; }
  if (scene.status === 'dex') { drawFishingDex(ctx, view, sprites); return; }
  drawSceneHeader(ctx, view, '#82d5d0');
  const lost = scene.outcome === 'lost' || scene.status === 'lost'; const banked = scene.status === 'banked';
  const tint = scene.pond === '大海' ? 'rgba(19,49,86,0.24)' : scene.pond === '江水' ? 'rgba(16,83,91,0.20)' : 'rgba(37,91,65,0.18)';
  ctx.fillStyle = tint; ctx.fillRect(0, 105, 1200, 795);
  ctx.fillStyle = 'rgba(7,19,21,0.20)'; ctx.fillRect(0, 470, 1200, 430);
  ctx.strokeStyle = 'rgba(176,231,220,0.22)'; ctx.lineWidth = 2;
  for (let wave = 0; wave < 7; wave++) { ctx.beginPath(); ctx.ellipse(585 + (wave % 2) * 45, 420 + wave * 23, 320 - wave * 25, 20, 0, 0, Math.PI * 2); ctx.stroke(); }
  drawFishingPerson(ctx, lost);

  const latest = scene.haul.length ? scene.haul[scene.haul.length - 1] : null;
  if (latest && !lost) {
    const portraitX = 430; const portraitY = 310; const portraitWidth = 390; const portraitHeight = 190;
    if (!drawFishPortrait(ctx, sprites, latest, portraitX, portraitY, portraitWidth, portraitHeight)) {
      const scale = Math.max(0.65, Math.min(1.35, 0.62 + latest.size * 0.12)); drawFishIcon(ctx, 625, 402, scale, fishRarityColor(latest.rarity), false);
    }
    roundedRect(ctx, portraitX + 18, portraitY + 145, portraitWidth - 36, 34, 17); ctx.fillStyle = 'rgba(3,11,14,0.80)'; ctx.fill();
    ctx.fillStyle = fishRarityColor(latest.rarity); ctx.font = '700 18px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`${latest.rarityName || '普通'} · ${latest.name} · ${latest.size}kg`, 625, portraitY + 168, portraitWidth - 44); ctx.textAlign = 'left';
  } else if (lost) {
    ctx.fillStyle = '#ef8d7f'; ctx.font = '700 28px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('鱼线断裂', 620, 414);
    ctx.fillStyle = '#f4d2cb'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.fillText(`损失 ${scene.lostCount} 条鱼 · ${Math.floor(scene.lostValue)} 币估值`, 620, 447); ctx.textAlign = 'left';
  }

  roundedRect(ctx, 825, 132, 325, 405, 16); ctx.fillStyle = 'rgba(8,22,24,0.90)'; ctx.fill();
  ctx.strokeStyle = 'rgba(130,213,208,0.55)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#82d5d0'; ctx.font = '700 18px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.pond, 852, 169);
  ctx.fillStyle = '#d1dad7'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'right'; ctx.fillText(`入场 ${Math.floor(scene.cost)} 币`, 1122, 169); ctx.textAlign = 'left';
  drawRiskDial(ctx, scene.risk, 987, 259);
  ctx.fillStyle = '#b8c7c3'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText('判断进度', 855, 345);
  for (let step = 1; step <= scene.maxStage; step++) {
    const stepX = 873 + (step - 1) * 55; ctx.beginPath(); ctx.arc(stepX, 375, 13, 0, Math.PI * 2);
    ctx.fillStyle = step <= scene.stage ? '#82d5d0' : 'rgba(255,255,255,0.14)'; ctx.fill();
    ctx.fillStyle = step <= scene.stage ? '#123c3c' : '#9ba6a3'; ctx.font = '700 12px Arial'; ctx.textAlign = 'center'; ctx.fillText(String(step), stepX, 379); ctx.textAlign = 'left';
  }
  roundedRect(ctx, 850, 412, 275, 88, 10); ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fill();
  ctx.fillStyle = '#b8c7c3'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText(banked ? '最终到账' : '鱼篓估值', 870, 440);
  const shownValue = banked ? scene.reward : scene.value; ctx.fillStyle = lost ? '#ef8d7f' : '#f0bd4c'; ctx.font = '700 32px "Microsoft YaHei", sans-serif';
  ctx.fillText(`${Math.floor(shownValue)} 币`, 870, 479);

  roundedRect(ctx, 265, 525, 535, 88, 13); ctx.fillStyle = lost ? 'rgba(91,25,31,0.90)' : 'rgba(8,24,25,0.88)'; ctx.fill();
  ctx.strokeStyle = lost ? '#ef8d7f' : 'rgba(130,213,208,0.55)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = lost ? '#ffd6cf' : '#e8eeeb'; ctx.font = '17px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
  const eventRows = wrapLine(ctx, scene.event || '水面暂时没有动静。', 490).slice(0, 2); eventRows.forEach((row, index) => ctx.fillText(row, 532, 557 + index * 24, 490)); ctx.textAlign = 'left';
  if (scene.status === 'playing') {
    roundedRect(ctx, 824, 553, 154, 47, 8); ctx.fillStyle = '#8d6231'; ctx.fill(); roundedRect(ctx, 990, 553, 160, 47, 8); ctx.fillStyle = '#195b59'; ctx.fill();
    ctx.fillStyle = '#f5f1e8'; ctx.font = '700 15px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('继续博弈', 901, 583); ctx.fillText('收杆止盈', 1070, 583); ctx.textAlign = 'left';
  } else if (banked && !lost) {
    ctx.fillStyle = '#82d5d0'; ctx.font = '700 17px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`已安全收杆 · 好感 +${Math.floor(scene.affectionDelta)}`, 986, 579); ctx.textAlign = 'left';
  } else if (banked && lost) {
    ctx.fillStyle = '#ef8d7f'; ctx.font = '700 17px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`鱼获逃脱 · 好感 ${Math.floor(scene.affectionDelta)}`, 986, 579); ctx.textAlign = 'left';
  }

  roundedRect(ctx, 52, 635, 1096, 190, 16); ctx.fillStyle = 'rgba(7,19,21,0.88)'; ctx.fill();
  ctx.fillStyle = '#82d5d0'; ctx.font = '700 17px "Microsoft YaHei", sans-serif'; ctx.fillText('今日鱼篓', 76, 670);
  const cardWidth = 198; const gap = 16;
  for (let index = 0; index < 5; index++) {
    const fish = scene.haul[index]; const cardX = 72 + index * (cardWidth + gap); const cardY = 687;
    roundedRect(ctx, cardX, cardY, cardWidth, 111, 10); ctx.fillStyle = fish ? 'rgba(255,255,255,0.075)' : 'rgba(255,255,255,0.035)'; ctx.fill();
    ctx.strokeStyle = fish ? fishRarityColor(fish.rarity) : 'rgba(255,255,255,0.10)'; ctx.lineWidth = fish ? 2 : 1; ctx.stroke();
    if (fish) {
      if (!drawFishPortrait(ctx, sprites, fish, cardX + 10, cardY + 10, 72, 64)) drawFishIcon(ctx, cardX + 47, cardY + 41, 0.31, fishRarityColor(fish.rarity), index % 2 === 1);
      ctx.fillStyle = fishRarityColor(fish.rarity); ctx.font = '700 15px "Microsoft YaHei", sans-serif'; ctx.fillText(fish.name, cardX + 91, cardY + 31, 95);
      ctx.fillStyle = '#c4cfcc'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText(`${fish.rarityName} · ${fish.size}kg`, cardX + 91, cardY + 54, 95);
      ctx.fillStyle = '#f0bd4c'; ctx.font = '700 14px "Microsoft YaHei", sans-serif'; ctx.fillText(`${Math.floor(fish.value)}币`, cardX + 91, cardY + 80, 90);
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.19)'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(lost ? '已被卷走' : '空位', cardX + cardWidth / 2, cardY + 63); ctx.textAlign = 'left';
    }
  }
  ctx.fillStyle = '#d7e1de'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(view.quote || '每次继续都会提高稀有鱼机会，也会抬高断线风险', 600, 864, 1080); ctx.textAlign = 'left';
}

function fishingCardColor(card) {
  return card && card.color === 'black' ? '#20252b' : '#d3424b';
}

function drawFishingCardFace(ctx, card, x, y, width, height, showFace = true) {
  const c = card || { name: '', point: 0, color: 'red' };
  const red = c.color !== 'black';
  roundedRect(ctx, x, y, width, height, Math.min(10, width * 0.08));
  // 旧式福建牌的米白纸张与红/黑粗双框，避免服务器缺少 Emoji 字体导致牌面空框。
  ctx.fillStyle = '#f4edda'; ctx.fill();
  ctx.strokeStyle = red ? '#b51f2d' : '#20242a'; ctx.lineWidth = Math.max(2, width * 0.035); ctx.stroke();
  ctx.save(); roundedRect(ctx, x + 5, y + 5, width - 10, height - 10, Math.min(6, width * 0.05)); ctx.strokeStyle = red ? 'rgba(181,31,45,0.65)' : 'rgba(32,36,42,0.58)'; ctx.lineWidth = 1.2; ctx.stroke(); ctx.restore();
  ctx.save(); roundedRect(ctx, x + 4, y + 4, width - 8, height - 8, Math.min(7, width * 0.06)); ctx.clip();
  if (!showFace || c.hidden) {
    ctx.fillStyle = red ? 'rgba(211,66,75,0.16)' : 'rgba(32,37,43,0.14)'; ctx.fillRect(x, y, width, height);
    ctx.strokeStyle = red ? 'rgba(211,66,75,0.35)' : 'rgba(32,37,43,0.35)'; ctx.lineWidth = 2;
    for (let i = -height; i < width + height; i += 14) { ctx.beginPath(); ctx.moveTo(x + i, y); ctx.lineTo(x + i + height, y + height); ctx.stroke(); }
    ctx.fillStyle = red ? '#bd3946' : '#343b43'; ctx.font = `700 ${Math.max(20, Math.floor(height * 0.28))}px "Microsoft YaHei", sans-serif`; ctx.textAlign = 'center'; ctx.fillText('钓鱼牌', x + width / 2, y + height * 0.57, width - 10); ctx.textAlign = 'left';
  } else {
    const compact = height < 58 || width < 30;
    // 小手牌/得分牌采用按宽度约束的字号，避免中文主字压住点数或边框。
    if (!compact) { ctx.fillStyle = fishingCardColor(c); ctx.font = `700 ${Math.max(12, Math.floor(Math.min(width * 0.16, height * 0.18)))}px "Microsoft YaHei", sans-serif`; ctx.fillText(red ? '红' : '黑', x + 8, y + 20); }
    ctx.fillStyle = red ? '#a7192a' : '#252b32'; const mainSize = Math.max(11, Math.floor(Math.min(width * 0.72, height * (compact ? 0.43 : 0.44)))); ctx.font = `900 ${mainSize}px "Microsoft YaHei", sans-serif`; ctx.textAlign = 'center'; ctx.fillText(c.name || '？', x + width / 2, y + height * (compact ? 0.67 : 0.64), Math.max(8, width - 6));
    if (!compact || height >= 30) { ctx.fillStyle = '#67716e'; ctx.font = `700 ${Math.max(9, Math.floor(Math.min(width * 0.30, height * 0.14)))}px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`; ctx.fillText(c.point ? `${c.point}点` : '', x + width / 2, y + height - (compact ? 5 : 11), Math.max(8, width - 4)); }
    ctx.textAlign = 'left';
  }
  ctx.restore();
}

function drawFishingCardPlayer(ctx, player, x, y, width, height, isViewer) {
  // 玩家面板始终以左上角为文字锚点；中央牌池会使用居中对齐，不能把状态泄漏到这里。
  ctx.save(); ctx.textAlign = 'left';
  const active = Boolean(player && player.isTurn);
  roundedRect(ctx, x, y, width, height, 10); ctx.fillStyle = active ? 'rgba(240,189,76,0.18)' : 'rgba(7,19,21,0.86)'; ctx.fill();
  ctx.strokeStyle = active ? '#f0bd4c' : 'rgba(130,213,208,0.40)'; ctx.lineWidth = active ? 3 : 1.5; ctx.stroke();
  ctx.fillStyle = active ? '#f0bd4c' : '#e7eeea'; ctx.font = '700 17px "Microsoft YaHei", sans-serif'; ctx.fillText(`${player.name || '玩家'}${player.isBot ? ' · AI' : ''}${player.isGuest ? ' · 游客' : ''}`, x + 12, y + 25, width - 60);
  if (player.rank) { ctx.fillStyle = '#f0bd4c'; ctx.font = '700 12px Arial'; ctx.textAlign = 'right'; ctx.fillText(`#${player.rank}`, x + width - 12, y + 22); ctx.textAlign = 'left'; }
  ctx.fillStyle = '#c6d0cd'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText(`本局 ${Math.floor(player.roundScore || 0)} · 总分 ${Math.floor(player.score || 0)} · 吃 ${player.eatenCount || 0}`, x + 12, y + 47, width - 24);
  const hand = Array.isArray(player.hand) ? player.hand.slice(0, 8) : []; const cardW = Math.min(34, Math.max(24, (width - 26) / Math.max(1, Math.min(8, hand.length)) - 4));
  const cardH = width < 280 ? 54 : 62; const start = x + 12; hand.forEach((card, i) => drawFishingCardFace(ctx, card, start + i * (cardW + 3), y + 60, cardW, cardH, isViewer || !card.hidden));
  if (!hand.length) { ctx.fillStyle = '#71807b'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText(`手牌 ${player.handCount || 0} 张`, x + 14, y + 88); }
  const eaten = Array.isArray(player.eaten) ? player.eaten : [];
  if (eaten.length) {
    const compactScore = width < 280; const miniW = compactScore ? 24 : 22; const miniH = compactScore ? 20 : 29;
    const maxFullCards = Math.max(1, Math.floor((width - 26) / (miniW + 2)));
    // 优先逐张显示完整牌面；若全部得分牌放不下，只显示红牌（每张红牌必有对应黑牌）。
    let shown = eaten.slice(); let simplified = false;
    if (shown.length > maxFullCards) { const redCards = shown.filter((card) => card && card.color !== 'black'); if (redCards.length) { shown = redCards; simplified = true; } }
    // 窄面板固定五列两行；宽面板最多十列，确保20张牌也不会挤到行动文字。
    const maxCols = compactScore ? 5 : 10; const maxDisplay = compactScore ? 10 : Math.max(maxFullCards, 20); if (shown.length > maxDisplay) shown = shown.slice(0, maxDisplay);
    const scoreTitleY = y + (compactScore ? 106 : 116); ctx.fillStyle = '#f0bd4c'; ctx.font = '11px "Microsoft YaHei", sans-serif'; ctx.fillText(`得分区（${eaten.length}张${simplified ? ` · 显示红牌${shown.length}张` : ' · 完整牌面'}）`, x + 12, scoreTitleY, width - 24);
    const scoreY = y + (compactScore ? 110 : 121); shown.forEach((card, i) => { const col = i % maxCols; const row = Math.floor(i / maxCols); drawFishingCardFace(ctx, card, x + 12 + col * (miniW + 2), scoreY + row * (miniH + 2), miniW, miniH, true); });
    if (simplified && eaten.length > shown.length) { ctx.fillStyle = '#c6d0cd'; ctx.font = '10px "Microsoft YaHei", sans-serif'; ctx.fillText(`黑牌对应${Math.max(0, eaten.length - shown.length)}张`, x + width - 76, y + (compactScore ? 157 : 151), 64); }
  }
  ctx.fillStyle = '#9eafaa'; ctx.font = '11px "Microsoft YaHei", sans-serif'; ctx.fillText(player.lastAction || '等待行动', x + 12, y + height - 10, width - 24);
  ctx.restore();
}

function drawFishingCardMenu(ctx, view) {
  const table = view.fishingCardTable; drawSceneHeader(ctx, view, '#d3424b');
  roundedRect(ctx, 62, 116, 1076, 705, 14); ctx.fillStyle = 'rgba(22,23,28,0.91)'; ctx.fill(); ctx.strokeStyle = 'rgba(211,66,75,0.60)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.textAlign = 'center'; ctx.fillStyle = '#f2c56b'; ctx.font = '800 34px "Microsoft YaHei", sans-serif'; ctx.fillText('钓鱼牌 · 福建红黑牌', 600, 172);
  ctx.fillStyle = '#d3d9d5'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.fillText('56张牌 · 逆时针行动 · 香牌结算 · 同字异色吃牌', 600, 205);
  const modes = [['单局赛', '1局 · 入场100'], ['短时赛', '3局 · 累计得分'], ['中时赛', '6局 · 累计得分'], ['长时赛', '12局 · 累计得分']];
  modes.forEach((m, i) => { const x = 96 + (i % 2) * 510; const y = 247 + Math.floor(i / 2) * 108; roundedRect(ctx, x, y, 470, 82, 9); ctx.fillStyle = i === 0 ? 'rgba(211,66,75,0.17)' : 'rgba(255,255,255,0.055)'; ctx.fill(); ctx.strokeStyle = i === 0 ? '#d3424b' : 'rgba(255,255,255,0.15)'; ctx.lineWidth = 1; ctx.stroke(); ctx.textAlign = 'left'; ctx.fillStyle = '#f3c969'; ctx.font = '700 21px "Microsoft YaHei", sans-serif'; ctx.fillText(m[0], x + 26, y + 33, 180); ctx.fillStyle = '#d7dfdb'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText(m[1], x + 220, y + 33, 220); });
  const rules = ['每回合：出牌吃牌或弃牌 → 摸牌堆底抽一张', '手牌与公共牌必须同字不同色；红牌同点优先', '摸到“香”牌并完成结算后结束本局', '帅仕相/将士相200分 · 伡㐷炮/车马包100分 · 兵卒对100分'];
  roundedRect(ctx, 96, 484, 1008, 166, 9); ctx.fillStyle = 'rgba(255,255,255,0.045)'; ctx.fill(); ctx.textAlign = 'left'; ctx.fillStyle = '#82d5d0'; ctx.font = '700 18px "Microsoft YaHei", sans-serif'; ctx.fillText('快速规则', 122, 518, 150); ctx.fillStyle = '#d7dfdb'; ctx.font = '15px "Microsoft YaHei", sans-serif'; rules.forEach((line, i) => ctx.fillText(`· ${line}`, 122, 548 + i * 25, 930));
  ctx.fillStyle = '#f0bd4c'; ctx.font = '700 16px "Microsoft YaHei", sans-serif'; ctx.fillText((table.help && table.help[0]) || '.钓鱼牌 人机 / 开房 · 选择模式后开始', 600, 705, 980);
  ctx.fillStyle = '#b9c6c1'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(view.quote || '支持 PvE、PvP、PvPvE；多人余额不足可作为游客入场。', 600, 772, 980); ctx.textAlign = 'left';
}

function drawFishingCardTutorial(ctx, view) {
  drawSceneHeader(ctx, view, '#d3424b');
  roundedRect(ctx, 54, 112, 1092, 716, 14); ctx.fillStyle = 'rgba(16,24,24,0.94)'; ctx.fill(); ctx.strokeStyle = 'rgba(211,66,75,0.72)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.textAlign = 'center'; ctx.fillStyle = '#f2c56b'; ctx.font = '800 30px "Microsoft YaHei", sans-serif'; ctx.fillText('钓鱼牌 · 完整流程与操作教程', 600, 158);
  ctx.fillStyle = '#b9c6c1'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText('福建红黑56张象棋牌｜同字异色吃牌｜逆时针行动｜第二次翻牌必须手动摸牌', 600, 187, 1030); ctx.textAlign = 'left';
  const lines = Array.isArray(view.lines) ? view.lines.filter(Boolean) : [];
  const cards = [
    { title: '① 分牌仪式', color: '#d3424b', text: lines[1] || '56张洗混后分为10份五张牌堆与一份六张牌堆；抽牌决定分牌玩家。' },
    { title: '② 选堆与定头家', color: '#f0bd4c', text: lines[2] || '分牌玩家选择四堆组成摸牌堆，排列剩余六堆，亮出至少四张计算点数确定头家。' },
    { title: '③ 每回合第一步', color: '#82d5d0', text: lines[3] || '当前玩家从手牌选择一张：能与公共牌同字异色则吃牌，否则出牌/弃牌放入公共牌池。' },
    { title: '④ 每回合第二步', color: '#82d5d0', text: '发送“摸牌”才会进行第二次翻牌：从摸牌堆底抽一张，能配对就吃牌，否则放入公共牌池；随后逆时针轮到下一位。' },
    { title: '⑤ 计分与结束', color: '#f0bd4c', text: '摸到香牌后结算；帅仕相/将士相200分，车马炮/伡㐷炮100分，兵卒对100分，普通对子20分。' }
  ];
  cards.forEach((card, index) => {
    const col = index % 2; const row = Math.floor(index / 2); const x = 88 + col * 524; const y = 220 + row * 128; const w = 484;
    roundedRect(ctx, x, y, w, 108, 10); ctx.fillStyle = 'rgba(255,255,255,0.055)'; ctx.fill(); ctx.strokeStyle = `${card.color}88`; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = card.color; ctx.font = '700 17px "Microsoft YaHei", sans-serif'; ctx.fillText(card.title, x + 16, y + 27, w - 32);
    ctx.fillStyle = '#e3e9e5'; ctx.font = '14px "Microsoft YaHei", sans-serif'; wrapLine(ctx, card.text, w - 32).slice(0, 3).forEach((line, i) => ctx.fillText(line, x + 16, y + 53 + i * 19, w - 32));
  });
  const commandY = 620; roundedRect(ctx, 88, commandY, 1024, 132, 10); ctx.fillStyle = 'rgba(211,66,75,0.10)'; ctx.fill(); ctx.strokeStyle = 'rgba(211,66,75,0.48)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#d3424b'; ctx.font = '700 17px "Microsoft YaHei", sans-serif'; ctx.fillText('常用指令', 108, commandY + 29);
  ctx.fillStyle = '#f3f1e9'; ctx.font = '14px "Microsoft YaHei", sans-serif';
  ['.钓鱼牌 人机［短时/中时/长时］　·　.钓鱼牌 开房 → 加入 → 开始', '.钓鱼牌 吃牌 1　·　.钓鱼牌 弃牌 2　·　.钓鱼牌 摸牌（必须手动）　·　.钓鱼牌 手牌', '.钓鱼牌 抽牌（分牌阶段）　·　.钓鱼牌 分牌 1,3,5,7 1,2,3,4,5,6'].forEach((line, i) => ctx.fillText(line, 108, commandY + 56 + i * 21, 980));
  ctx.fillStyle = '#b9c6c1'; ctx.textAlign = 'center'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText(view.quote || 'PvE会自动完成分牌，但每一步都会记录在牌桌日志中。', 600, 793, 980); ctx.textAlign = 'left';
}

function drawFishingCardTable(ctx, view) {
  const table = view.fishingCardTable;
  if (table.status === 'menu' && table.mode === 'tutorial') { drawFishingCardTutorial(ctx, view); return; }
  if (table.status === 'menu') { drawFishingCardMenu(ctx, view); return; }
  drawSceneHeader(ctx, view, '#d3424b');
  // 深色牌桌，中央为公共牌区，四角为玩家面板。
  roundedRect(ctx, 48, 112, 1104, 714, 18); ctx.fillStyle = 'rgba(27,54,42,0.95)'; ctx.fill(); ctx.strokeStyle = '#704b32'; ctx.lineWidth = 14; ctx.stroke();
  roundedRect(ctx, 72, 136, 1056, 666, 14); ctx.fillStyle = 'rgba(23,76,58,0.90)'; ctx.fill(); ctx.strokeStyle = 'rgba(130,213,208,0.24)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#f2c56b'; ctx.font = '700 22px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`第${table.round || 1}/${table.maxRounds || 1}局 · ${table.phase || (table.status === 'finished' ? '结算' : '行动中')}`, 600, 170);
  ctx.fillStyle = '#c8d2ce'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(`摸牌堆 ${table.deckCount || table.drawPileCount || 0} 张 · 当前：${table.currentName || '—'}`, 600, 195);
  // 公共牌池
  roundedRect(ctx, 328, 242, 544, 270, 14); ctx.fillStyle = 'rgba(6,24,19,0.72)'; ctx.fill(); ctx.strokeStyle = 'rgba(240,189,76,0.55)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#b7cbc3'; ctx.font = '700 15px "Microsoft YaHei", sans-serif'; ctx.fillText('公共牌池', 600, 270);
  const board = (table.publicCards || table.board || []).slice(0, 16); const boardW = 48; const boardH = 82; const boardGap = 6; const boardPerRow = 8;
  board.forEach((card, i) => { const row = Math.floor(i / boardPerRow); const col = i % boardPerRow; const rowCount = Math.min(boardPerRow, board.length - row * boardPerRow); const total = rowCount * boardW + (rowCount - 1) * boardGap; const sx = 600 - total / 2; drawFishingCardFace(ctx, card, sx + col * (boardW + boardGap), 286 + row * 108, boardW, boardH, true); });
  if (!board.length) { ctx.fillStyle = '#789087'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText('等待发牌', 600, 380); }
  if (table.scent) { ctx.fillStyle = '#ef8d7f'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText(`香牌：${table.scent.name || '未知'}（${table.scent.color === 'black' ? '黑' : '红'}）`, 600, 492); }
  // 分牌仪式面板：小牌堆、亮抽牌、已选堆与头家均可见。
  if (table.status === 'dealing' && table.deal) {
    roundedRect(ctx, 150, 214, 900, 430, 12); ctx.fillStyle = 'rgba(8,18,14,0.94)'; ctx.fill(); ctx.strokeStyle = '#d3424b'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#f0bd4c'; ctx.font = '800 22px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('分牌仪式 · 先完成抽牌与选堆，再开始行动', 600, 250);
    const piles = table.deal.piles || []; const selected = table.deal.selected || [];
    piles.forEach((pile, i) => { const col = i % 5; const row = Math.floor(i / 5); const x = 190 + col * 165; const y = 274 + row * 128; roundedRect(ctx, x, y, 132, 92, 8); ctx.fillStyle = selected.indexOf(i) >= 0 ? 'rgba(211,66,75,0.35)' : 'rgba(255,255,255,0.08)'; ctx.fill(); ctx.strokeStyle = selected.indexOf(i) >= 0 ? '#ef8d7f' : 'rgba(255,255,255,0.20)'; ctx.lineWidth = 2; ctx.stroke(); const top = pile.cards && pile.cards[0]; if (top) drawFishingCardFace(ctx, top, x + 8, y + 8, 45, 72, true); ctx.fillStyle = '#e7eeea'; ctx.font = '700 15px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'left'; ctx.fillText(`第${i + 1}堆`, x + 60, y + 30); ctx.fillStyle = '#a9b8b2'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText(`${pile.count || 5}张${selected.indexOf(i) >= 0 ? ' · 已选' : ''}`, x + 60, y + 54); });
    ctx.fillStyle = '#c8d2ce'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; const draws = table.deal.dealerDraws || []; ctx.fillText(`抽牌：${draws.length ? draws.map((c) => `${c.name || c.text}(${c.point}点)`).join('、') : '等待抽牌'}　|　亮牌：${(table.deal.revealed || []).map((c) => c.name || c.text).join('、') || '等待亮牌'}`, 600, 560, 820); ctx.fillStyle = '#82d5d0'; ctx.fillText(`分牌玩家：${table.deal.distributor >= 0 && table.players[table.deal.distributor] ? table.players[table.deal.distributor].name : '待定'}　头家：${table.deal.head >= 0 && table.players[table.deal.head] ? table.players[table.deal.head].name : '待定'}`, 600, 588); ctx.fillStyle = '#f3c969'; ctx.fillText((table.deal.logs || []).slice(-1)[0] || '发送：.钓鱼牌 分牌 1,3,5,7 1,2,3,4,5,6', 600, 620, 820); ctx.textAlign = 'left';
  }
  const players = table.players || [];
  // 四人桌采用左右窄边栏，中央完整留给公共牌；底部留出独立日志栏，避免文字与牌面重叠。
  const positions = players.length >= 4 ? [[84, 202], [84, 566], [866, 566], [866, 202]] : [[92, 220], [784, 220], [438, 570]];
  // 分牌仪式时中央面板优先，参与者只显示在底部一行，避免覆盖牌堆信息。
  if (table.status === 'dealing') {
    ctx.fillStyle = '#c8d2ce'; ctx.font = '700 14px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`参与者：${players.map((p) => p.name || '玩家').join('　')}`, 600, 680, 900); ctx.textAlign = 'left';
  } else players.forEach((player, i) => drawFishingCardPlayer(ctx, player, positions[i][0], positions[i][1], players.length >= 4 ? 250 : 324, players.length >= 4 ? 166 : 170, i === 0));
  if (table.result || table.status === 'finished') {
    roundedRect(ctx, 300, 500, 600, 106, 10); ctx.fillStyle = 'rgba(8,18,14,0.94)'; ctx.fill(); ctx.strokeStyle = '#f0bd4c'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#f0bd4c'; ctx.font = '800 22px "Microsoft YaHei", sans-serif'; ctx.fillText(table.result ? `胜者：${table.result.winnerName || '—'}` : '本局结算', 600, 535);
    ctx.fillStyle = '#e8eeeb'; ctx.font = '15px "Microsoft YaHei", sans-serif'; const resultLine = table.result ? `${table.result.reason || ''} · ${Math.floor(table.result.score || 0)}分 · 奖励 ${Math.floor(table.result.reward || 0)}币` : '所有玩家的牌局已经结束'; ctx.fillText(resultLine, 600, 564, 540); if (table.result && table.result.affectionDelta != null) { ctx.fillStyle = table.result.affectionDelta >= 0 ? '#82d5d0' : '#ef8d7f'; ctx.fillText(`好感 ${table.result.affectionDelta >= 0 ? '+' : ''}${Math.floor(table.result.affectionDelta)}`, 600, 588); }
  }
  const recentLogs = (table.logs || []).slice(-3);
  roundedRect(ctx, 82, 748, 1036, recentLogs.length > 1 ? 62 : 38, 7); ctx.fillStyle = 'rgba(4,14,11,0.90)'; ctx.fill(); ctx.fillStyle = '#cbd5d1'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
  if (recentLogs.length) recentLogs.forEach((line, i) => ctx.fillText(line, 600, 766 + i * 15, 980)); else ctx.fillText(table.quote || '出牌 1 · 吃牌 2 · 弃牌 3 · 摸牌', 600, 770, 980);
  ctx.textAlign = 'left';
}

function categoryColor(category) {
  const colors = {
    '甜食': '#f2a6c3', '零食': '#f3c969', '饮品': '#82d5d0',
    '餐点': '#ef9f74', '生活用品': '#9bb7d4', '家具': '#b4d58d',
    '奢侈典藏': '#e5b382', '奇迹科技': '#7bc5f7'
  };
  return colors[category] || '#d7c49e';
}

function formatGiftCost(cost) {
  const c = Math.floor(cost || 0);
  if (c >= 10000) {
    if (c % 10000 === 0) return `${c / 10000}万`;
    return `${(c / 10000).toFixed(1).replace(/\.0$/, '')}万`;
  }
  return String(c);
}

function drawHeartIcon(ctx, x, y, size, color) {
  ctx.save(); ctx.translate(x, y); ctx.scale(size / 32, size / 32);
  ctx.beginPath(); ctx.moveTo(16, 28); ctx.bezierCurveTo(12, 23, 2, 17, 2, 9);
  ctx.bezierCurveTo(2, 1, 12, -2, 16, 5); ctx.bezierCurveTo(20, -2, 30, 1, 30, 9);
  ctx.bezierCurveTo(30, 17, 20, 23, 16, 28); ctx.closePath(); ctx.fillStyle = color; ctx.fill(); ctx.restore();
}

function drawCoinIcon(ctx, x, y, size) {
  ctx.beginPath(); ctx.arc(x, y, size / 2, 0, Math.PI * 2); ctx.fillStyle = '#f3c969'; ctx.fill();
  ctx.strokeStyle = '#fff0a8'; ctx.lineWidth = Math.max(2, size * 0.06); ctx.stroke();
  ctx.fillStyle = '#6b5320'; ctx.font = `700 ${Math.floor(size * 0.48)}px Georgia, serif`; ctx.textAlign = 'center';
  ctx.fillText('Y', x, y + size * 0.17); ctx.textAlign = 'left';
}

function drawGiftIcon(ctx, x, y, size, color) {
  const boxY = y + size * 0.30;
  roundedRect(ctx, x, boxY, size, size * 0.62, Math.max(4, size * 0.04)); ctx.fillStyle = color; ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.fillRect(x + size * 0.43, boxY, size * 0.14, size * 0.62);
  ctx.fillRect(x, boxY + size * 0.16, size, size * 0.12);
  ctx.beginPath(); ctx.ellipse(x + size * 0.38, y + size * 0.24, size * 0.17, size * 0.11, -0.5, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
  ctx.beginPath(); ctx.ellipse(x + size * 0.62, y + size * 0.24, size * 0.17, size * 0.11, 0.5, 0, Math.PI * 2); ctx.fill();
}

function drawRelationProgress(ctx, x, y, width, relation, affection, progress, color) {
  ctx.fillStyle = '#eef1ed'; ctx.font = '700 18px "Microsoft YaHei", sans-serif'; ctx.fillText(`关系 · ${relation || '初见'}`, x, y);
  ctx.textAlign = 'right'; ctx.fillStyle = color; ctx.fillText(`${Math.floor(affection).toLocaleString('en-US')} 好感`, x + width, y); ctx.textAlign = 'left';
  roundedRect(ctx, x, y + 16, width, 14, 7); ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fill();
  const fillWidth = width * Math.max(0, Math.min(1, progress));
  if (fillWidth > 0) { roundedRect(ctx, x, y + 16, fillWidth, 14, 7); ctx.fillStyle = color; ctx.fill(); }
}

function drawDailyScene(ctx, view) {
  const scene = view.dailyScene; const tierColors = { basic: '#f3c969', better: '#82d5d0', best: '#d9a7ff' }; const accent = tierColors[scene.tier] || tierColors.basic; const claimed = scene.status === 'claimed', pending = scene.status === 'menu';
  drawSceneHeader(ctx, view, accent);
  roundedRect(ctx, 72, 126, 340, 456, 8); ctx.fillStyle = 'rgba(12,18,20,0.91)'; ctx.fill();
  ctx.strokeStyle = 'rgba(243,201,105,0.58)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#b94f55'; ctx.fillRect(72, 126, 340, 82);
  ctx.fillStyle = '#fff4e4'; ctx.font = '700 26px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
  const parts = scene.date.split('-'); const monthText = parts.length === 3 ? `${parts[0]} / ${parts[1]}` : scene.date;
  ctx.fillText(monthText, 242, 178, 290);
  ctx.fillStyle = '#f7f3ea'; ctx.font = '700 126px Georgia, serif'; ctx.fillText(parts[2] || '--', 242, 354, 270);
  ctx.fillStyle = '#bfc9c6'; ctx.font = '18px "Microsoft YaHei", sans-serif'; ctx.fillText('DAILY CHECK-IN', 242, 400);
  roundedRect(ctx, 117, 444, 250, 64, 32); ctx.fillStyle = claimed ? 'rgba(130,213,208,0.17)' : 'rgba(255,255,255,0.08)'; ctx.fill();
  ctx.strokeStyle = claimed ? '#82d5d0' : '#aeb7b4'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = claimed ? '#82d5d0' : '#c7cfcc'; ctx.font = '700 22px "Microsoft YaHei", sans-serif';
  ctx.fillText(pending ? '今日补给待领取' : claimed ? '今日补给已到账' : '今天已经领取', 242, 484, 220); ctx.textAlign = 'left';

  roundedRect(ctx, 442, 126, 686, 456, 8); ctx.fillStyle = 'rgba(12,18,20,0.91)'; ctx.fill();
  ctx.fillStyle = '#f5f0e5'; ctx.font = '700 30px "Microsoft YaHei", sans-serif'; ctx.fillText(`${scene.name} 的今日补给`, 480, 179, 600);
  ctx.fillStyle = accent; ctx.font = '700 17px "Microsoft YaHei", sans-serif'; ctx.fillText(pending ? '签到后揭晓今日待遇 · 奖励按原插件规则结算' : `${scene.tierName} · ${claimed ? '签到奖励已经写入专属档案' : '奖励已经领取，本日不可重复获得'}`, 480, 210, 600);

  roundedRect(ctx, 480, 246, 282, 138, 7); ctx.fillStyle = 'rgba(243,201,105,0.10)'; ctx.fill();
  drawCoinIcon(ctx, 533, 315, 62); ctx.fillStyle = '#f3c969'; ctx.font = '700 40px "Microsoft YaHei", sans-serif'; ctx.fillText(pending ? '?' : `+${Math.floor(scene.coinsReward)}`, 584, 312, 145);
  ctx.fillStyle = '#d4d9d6'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.fillText('游戏币补给', 584, 343);
  roundedRect(ctx, 785, 246, 305, 138, 7); ctx.fillStyle = 'rgba(239,141,127,0.10)'; ctx.fill();
  drawHeartIcon(ctx, 824, 289, 56, '#ef8d7f'); ctx.fillStyle = '#ef8d7f'; ctx.font = '700 40px "Microsoft YaHei", sans-serif';
  ctx.fillText(pending ? '?' : `${scene.affectionReward >= 0 ? '+' : ''}${Math.floor(scene.affectionReward)}`, 886, 312, 155);
  ctx.fillStyle = '#d4d9d6'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.fillText('好感变化', 886, 343);
  ctx.fillStyle = '#bfc9c6'; ctx.font = '17px "Microsoft YaHei", sans-serif'; ctx.fillText('当前游戏币', 480, 438);
  ctx.fillStyle = '#f3c969'; ctx.font = '700 31px "Microsoft YaHei", sans-serif'; ctx.fillText(String(Math.floor(scene.coins).toLocaleString('en-US')), 480, 477, 245);
  ctx.fillStyle = '#bfc9c6'; ctx.font = '17px "Microsoft YaHei", sans-serif'; ctx.fillText('当前关系', 785, 438);
  ctx.fillStyle = '#82d5d0'; ctx.font = '700 31px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.relation || '初见', 785, 477, 245);

  roundedRect(ctx, 72, 610, 1056, 210, 8); ctx.fillStyle = 'rgba(12,18,20,0.91)'; ctx.fill();
  drawRelationProgress(ctx, 112, 663, 976, scene.relation, scene.affection, scene.relationProgress, '#ef8d7f');
  ctx.fillStyle = '#e4e8e5'; ctx.font = '18px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
  wrapLine(ctx, view.quote || (pending ? '点击领取今日签到补给，揭晓今日待遇。' : '明天再来领取新的日常补给。'), 900).slice(0, 3).forEach((row, index) => ctx.fillText(row, 600, 742 + index * 28, 900));
  ctx.textAlign = 'left';
}

function drawGiftMenu(ctx, view) {
  const scene = view.giftScene;
  const categoryOrder = ['甜食', '零食', '饮品', '餐点', '生活用品', '家具', '奢侈典藏', '奇迹科技'];
  const grouped = {};
  scene.gifts.forEach((gift) => { if (!grouped[gift.category]) grouped[gift.category] = []; grouped[gift.category].push(gift); });
  const categories = categoryOrder.filter((category) => grouped[category]).concat(Object.keys(grouped).filter((category) => categoryOrder.indexOf(category) < 0)).slice(0, 8);
  drawSceneHeader(ctx, view, '#ef8d7f');
  roundedRect(ctx, 80, 112, 1040, 54, 7); ctx.fillStyle = 'rgba(10,15,17,0.88)'; ctx.fill();
  ctx.fillStyle = '#f5f0e8'; ctx.font = '700 18px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.name, 104, 146, 250);
  ctx.fillStyle = '#f3c969'; ctx.fillText(`${Math.floor(scene.coins).toLocaleString('en-US')} 游戏币`, 390, 146, 250);
  ctx.fillStyle = '#ef8d7f'; ctx.fillText(`${Math.floor(scene.affection).toLocaleString('en-US')} 好感`, 690, 146, 230);
  ctx.textAlign = 'right'; ctx.fillStyle = '#82d5d0'; ctx.fillText(scene.relation || '初见', 1090, 146, 150); ctx.textAlign = 'left';

  const cols = categories.length > 6 ? 4 : 3;
  const cardW = cols === 4 ? 255 : 340;
  const cardH = 282;
  const gapX = cols === 4 ? 20 : 20;
  const startX = cols === 4 ? 60 : 80;

  categories.forEach((category, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    const x = startX + col * (cardW + gapX);
    const y = 184 + row * 304;
    const color = categoryColor(category);
    roundedRect(ctx, x, y, cardW, cardH, 8); ctx.fillStyle = 'rgba(10,15,17,0.91)'; ctx.fill();
    ctx.strokeStyle = `${color}99`; ctx.lineWidth = 1.5; ctx.stroke(); ctx.fillStyle = color; ctx.fillRect(x, y, cardW, 6);

    const iconR = cols === 4 ? 16 : 19;
    const iconX = x + (cols === 4 ? 26 : 34);
    const iconY = y + 38;
    ctx.beginPath(); ctx.arc(iconX, iconY, iconR, 0, Math.PI * 2); ctx.fillStyle = `${color}33`; ctx.fill();
    ctx.fillStyle = color; ctx.font = `700 ${cols === 4 ? 15 : 18}px "Microsoft YaHei", sans-serif`; ctx.textAlign = 'center'; ctx.fillText(category.slice(0, 1), iconX, iconY + (cols === 4 ? 5 : 7)); ctx.textAlign = 'left';
    ctx.fillStyle = color; ctx.font = `700 ${cols === 4 ? 18 : 22}px "Microsoft YaHei", sans-serif`; ctx.fillText(category, iconX + iconR + 10, y + (cols === 4 ? 44 : 46), cardW - iconR - 45);

    (grouped[category] || []).slice(0, 4).forEach((gift, giftIndex) => {
      const rowY = y + 72 + giftIndex * 48;
      const rowW = cardW - 28;
      roundedRect(ctx, x + 14, rowY, rowW, 39, 5); ctx.fillStyle = 'rgba(255,255,255,0.055)'; ctx.fill();
      ctx.fillStyle = '#edf0ec'; ctx.font = `600 ${cols === 4 ? 14 : 16}px "Microsoft YaHei", sans-serif`;
      ctx.fillText(gift.name, x + 24, rowY + 25, cols === 4 ? 92 : 120);

      const costText = `${formatGiftCost(gift.cost)}币`;
      const affText = `+${Math.floor(gift.affection) >= 10000 ? formatGiftCost(gift.affection) : Math.floor(gift.affection)}`;
      ctx.font = '13px "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#f3c969'; ctx.textAlign = 'right';
      ctx.fillText(costText, x + rowW - (cols === 4 ? 44 : 56), rowY + 25, cols === 4 ? 52 : 70);
      ctx.fillStyle = '#ef8d7f';
      ctx.fillText(affText, x + rowW + 4, rowY + 25, cols === 4 ? 42 : 54);
      ctx.textAlign = 'left';
    });
  });
  ctx.fillStyle = '#dbe1de'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(view.quote || '发送 .投喂 <礼物名> [数量]，从礼物架中挑一份心意。（支持批量赠送，如 .投喂 蛋糕 10）', 600, 838, 1040); ctx.textAlign = 'left';
}

function drawGiftResult(ctx, view) {
  const scene = view.giftScene; const insufficient = scene.mode === 'insufficient';
  const color = insufficient ? '#ef8d7f' : categoryColor(scene.category);
  const count = scene.count || 1;
  drawSceneHeader(ctx, view, color);
  roundedRect(ctx, 72, 126, 430, 608, 8); ctx.fillStyle = 'rgba(10,15,17,0.91)'; ctx.fill();
  ctx.strokeStyle = `${color}99`; ctx.lineWidth = 2; ctx.stroke();
  drawGiftIcon(ctx, 151, 201, 270, color);
  roundedRect(ctx, 153, 509, 268, 38, 19); ctx.fillStyle = `${color}22`; ctx.fill();
  ctx.fillStyle = color; ctx.font = '700 17px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(scene.category || '礼物', 287, 535, 230);
  ctx.fillStyle = '#f6f2e9'; ctx.font = `700 ${count > 1 ? 31 : 35}px "Microsoft YaHei", sans-serif`;
  const itemTitle = count > 1 ? `${scene.item} ×${count}` : (scene.item || '礼物');
  ctx.fillText(itemTitle, 287, 597, 360);
  ctx.fillStyle = insufficient ? '#ef8d7f' : '#82d5d0'; ctx.font = '700 20px "Microsoft YaHei", sans-serif';
  ctx.fillText(insufficient ? '游戏币不足 · 尚未送出' : (count > 1 ? `批量赠礼已送达（共${count}件）` : '礼物已送达'), 287, 648, 340); ctx.textAlign = 'left';

  roundedRect(ctx, 532, 126, 596, 608, 8); ctx.fillStyle = 'rgba(10,15,17,0.91)'; ctx.fill();
  ctx.fillStyle = '#f5f0e8'; ctx.font = '700 28px "Microsoft YaHei", sans-serif'; ctx.fillText(`${scene.name} 的赠礼记录`, 572, 181, 510);
  ctx.fillStyle = '#bfc9c6'; ctx.font = '16px "Microsoft YaHei", sans-serif';
  const subtitleText = insufficient
    ? '余额不足，本次不会扣费或增加好感'
    : (count > 1 ? `批量赠送成功（×${count}件），花费与好感已记入档案` : '花费与好感变化已经写入专属档案');
  ctx.fillText(subtitleText, 572, 213, 510);

  roundedRect(ctx, 572, 250, 238, 122, 7); ctx.fillStyle = 'rgba(243,201,105,0.10)'; ctx.fill();
  drawCoinIcon(ctx, 614, 311, 46); ctx.fillStyle = insufficient ? '#ef8d7f' : '#f3c969';
  const costNumber = Math.floor(scene.cost || 0);
  ctx.font = `700 ${costNumber >= 1000000 ? 24 : costNumber >= 100000 ? 28 : 32}px "Microsoft YaHei", sans-serif`;
  ctx.fillText(insufficient ? `需 ${costNumber.toLocaleString('en-US')}` : `-${costNumber.toLocaleString('en-US')}`, 654, 310, 145);
  ctx.fillStyle = '#cbd2cf'; ctx.font = '15px "Microsoft YaHei", sans-serif';
  ctx.fillText(count > 1 ? `游戏币 (单价${formatGiftCost(scene.singleCost || (costNumber / count))})` : '游戏币', 654, 341, 145);

  roundedRect(ctx, 832, 250, 256, 122, 7); ctx.fillStyle = 'rgba(239,141,127,0.10)'; ctx.fill();
  drawHeartIcon(ctx, 870, 289, 44, '#ef8d7f'); ctx.fillStyle = '#ef8d7f';
  const affNumber = Math.floor(scene.affectionGain || 0);
  ctx.font = `700 ${affNumber >= 100000 ? 27 : 32}px "Microsoft YaHei", sans-serif`;
  ctx.fillText(`+${affNumber.toLocaleString('en-US')}`, 922, 310, 150);
  ctx.fillStyle = '#cbd2cf'; ctx.font = '15px "Microsoft YaHei", sans-serif';
  ctx.fillText(insufficient ? '计划好感' : (count > 1 ? `好感增加 (单件+${scene.singleAffection || (affNumber / count)})` : '好感增加'), 922, 341, 150);

  ctx.fillStyle = '#bfc9c6'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.fillText('当前游戏币', 572, 425);
  ctx.fillStyle = '#f3c969'; ctx.font = '700 30px "Microsoft YaHei", sans-serif'; ctx.fillText(Math.floor(scene.coins || 0).toLocaleString('en-US'), 572, 465, 220);
  ctx.fillStyle = '#bfc9c6'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.fillText('当前关系', 832, 425);
  ctx.fillStyle = '#82d5d0'; ctx.font = '700 30px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.relation || '初见', 832, 465, 220);

  drawRelationProgress(ctx, 572, 535, 516, scene.relation, scene.affection, scene.relationProgress, color);
  ctx.fillStyle = '#e1e6e3'; ctx.font = '17px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
  wrapLine(ctx, view.quote || '', 490).slice(0, 3).forEach((row, index) => ctx.fillText(row, 830, 641 + index * 27, 490)); ctx.textAlign = 'left';
  ctx.fillStyle = '#cbd2cf'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('再次发送 .投喂 可返回礼物架，支持 .投喂 <礼物名> [数量] 批量赠送', 600, 838); ctx.textAlign = 'left';
}

function drawGiftScene(ctx, view) {
  if (view.giftScene.mode === 'menu') drawGiftMenu(ctx, view);
  else drawGiftResult(ctx, view);
}

function auctionMoney(value) {
  const number = Math.round(safeNumber(value));
  return `${number < 0 ? '-' : ''}${Math.abs(number).toLocaleString('en-US')}`;
}

function auctionRarityColor(rarity) {
  return ['#aeb8b5', '#82d5d0', '#75a7e8', '#d49aef', '#f3c969'][Math.max(0, Math.min(4, Math.floor(rarity)))] || '#aeb8b5';
}

function drawAuctionFooter(ctx, view) {
  if (!view.quote) return;
  roundedRect(ctx, 50, 812, 1100, 58, 6); ctx.fillStyle = 'rgba(7,10,11,0.88)'; ctx.fill();
  ctx.fillStyle = '#f0c84b'; ctx.font = '17px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
  wrapLine(ctx, view.quote, 1030).slice(0, 2).forEach((line, index) => ctx.fillText(line, 600, 837 + index * 21, 1030)); ctx.textAlign = 'left';
}

function drawAuctionAssistantSelection(ctx, view) {
  const scene = view.auctionScene; drawSceneHeader(ctx, view, '#f0c84b');
  const palette = ['#f3c969', '#82d5d0', '#9bb7d4', '#f2b5d4', '#b4d58d', '#ef8d7f', '#d4a7ff', '#73d8ff', '#ffb979', '#9ed18b', '#c2b7f2'];
  scene.assistants.forEach((assistant, index) => {
    const x = 42 + (index % 4) * 282; const y = 112 + Math.floor(index / 4) * 218; const color = assistant.color || palette[index % palette.length];
    roundedRect(ctx, x, y, 264, 198, 6); ctx.fillStyle = 'rgba(7,11,12,0.88)'; ctx.fill(); ctx.strokeStyle = `${color}70`; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.fillStyle = color; ctx.fillRect(x, y, 5, 198);
    ctx.fillStyle = '#f7f3ea'; ctx.font = '700 21px "Microsoft YaHei", sans-serif'; ctx.fillText(assistant.name, x + 20, y + 34, 116);
    ctx.fillStyle = color; ctx.font = '700 13px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'right'; ctx.fillText(assistant.skill, x + 246, y + 33, 110); ctx.textAlign = 'left';
    ctx.fillStyle = '#c8d0cd'; ctx.font = '14px "Microsoft YaHei", sans-serif';
    wrapLine(ctx, assistant.description, 224).slice(0, 3).forEach((line, row) => ctx.fillText(line, x + 20, y + 67 + row * 21, 224));
    ctx.fillStyle = `${color}22`; roundedRect(ctx, x + 18, y + 132, 228, 22, 4); ctx.fill();
    ctx.fillStyle = color; ctx.font = '600 11px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`${assistant.typeLabel || '商品情报'} · ${assistant.triggerLabel || '主动'}`, x + 132, y + 147, 212); ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; roundedRect(ctx, x + 18, y + 157, 228, 26, 4); ctx.fill();
    ctx.fillStyle = color; ctx.font = '600 12px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`.竞拍 助手 ${assistant.name}`, x + 132, y + 175, 212); ctx.textAlign = 'left';
  });
  drawAuctionFooter(ctx, view);
}

function drawAuctionAssistantCard(ctx, assistant, x, y, width, height) {
  roundedRect(ctx, x, y, width, height, 7); ctx.fillStyle = 'rgba(7,11,12,0.84)'; ctx.fill();
  ctx.strokeStyle = 'rgba(240,200,75,0.35)'; ctx.stroke(); ctx.fillStyle = '#f0c84b'; ctx.fillRect(x, y, 6, height);
  ctx.fillStyle = '#b9c3c0'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText('专属助手', x + 24, y + 31);
  ctx.fillStyle = '#f7f3ea'; ctx.font = '700 29px "Microsoft YaHei", sans-serif'; ctx.fillText(assistant ? assistant.name : '尚未选择', x + 24, y + 70, width - 48);
  if (assistant) {
    ctx.fillStyle = '#f0c84b'; ctx.font = '700 17px "Microsoft YaHei", sans-serif'; ctx.fillText(assistant.skill, x + 24, y + 102, width - 48);
    ctx.fillStyle = assistant.color || '#82d5d0'; ctx.font = '600 12px "Microsoft YaHei", sans-serif';
    ctx.fillText(`${assistant.typeLabel || '商品情报'} · ${assistant.triggerLabel || '主动'}`, x + 24, y + 128, width - 48);
    ctx.fillStyle = '#c8d0cd'; ctx.font = '14px "Microsoft YaHei", sans-serif';
    const maxLines = Math.max(1, Math.floor((height - 154) / 22));
    wrapLine(ctx, assistant.description, width - 48).slice(0, maxLines).forEach((line, index) => ctx.fillText(line, x + 24, y + 156 + index * 22, width - 48));
  }
}

function drawAuctionMenu(ctx, view) {
  const scene = view.auctionScene; drawSceneHeader(ctx, view, '#f0c84b');
  drawAuctionAssistantCard(ctx, scene.assistant, 48, 118, 300, 210);
  roundedRect(ctx, 48, 350, 300, 420, 6); ctx.fillStyle = 'rgba(6,10,11,0.82)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.stroke();
  ctx.fillStyle = '#f7f3ea'; ctx.font = '700 20px "Microsoft YaHei", sans-serif'; ctx.fillText('快速指令', 70, 386);
  const commands = ['.竞拍 助手 [名称]', '.竞拍 人机 [场地]', '.竞拍 开房 [场地]', '.竞拍 探索 A1', '.竞拍 出价 120000', '.竞拍 确认 / 撤回（多人）', '.竞拍 技能（随机）', '.竞拍 图鉴'];
  commands.forEach((command, index) => { ctx.fillStyle = index < 2 ? '#f0c84b' : '#d2d9d7'; ctx.font = `${index < 2 ? '700' : '400'} 14px "Microsoft YaHei", sans-serif`; ctx.fillText(command, 70, 430 + index * 41, 252); });
  ctx.fillStyle = '#82d5d0'; ctx.font = '700 14px "Microsoft YaHei", sans-serif'; ctx.fillText(`1 游戏币 = ${auctionMoney(scene.auctionRate)} 竞拍币`, 70, 750);
  roundedRect(ctx, 374, 118, 778, 652, 7); ctx.fillStyle = 'rgba(6,10,11,0.76)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.stroke();
  ctx.fillStyle = '#f0c84b'; ctx.font = '700 22px "Microsoft YaHei", sans-serif'; ctx.fillText('淘货场地', 400, 156);
  ctx.textAlign = 'right'; ctx.fillStyle = '#82d5d0'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText('无参数默认新手仓', 1126, 155); ctx.textAlign = 'left';
  scene.venues.forEach((venue, index) => {
    const x = 398 + (index % 2) * 370; const y = 180 + Math.floor(index / 2) * 132; const selected = venue.name === scene.selectedVenue;
    roundedRect(ctx, x, y, 346, 108, 6); ctx.fillStyle = selected ? 'rgba(240,200,75,0.16)' : 'rgba(255,255,255,0.065)'; ctx.fill();
    ctx.strokeStyle = selected ? '#f0c84b' : 'rgba(255,255,255,0.12)'; ctx.stroke();
    ctx.fillStyle = selected ? '#f0c84b' : '#f4f5ef'; ctx.font = '700 18px "Microsoft YaHei", sans-serif'; ctx.fillText(venue.name, x + 18, y + 31, 150);
    ctx.textAlign = 'right'; ctx.fillStyle = '#82d5d0'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText(`${venue.minItems}-${venue.maxItems}件`, x + 324, y + 29); ctx.textAlign = 'left';
    ctx.fillStyle = '#c3ccca'; ctx.font = '13px "Microsoft YaHei", sans-serif'; wrapLine(ctx, venue.tagline, 306).slice(0, 2).forEach((line, row) => ctx.fillText(line, x + 18, y + 61 + row * 20, 306));
  });
  drawAuctionFooter(ctx, view);
}

function drawAuctionPlayers(ctx, players, x, y, width) {
  const gap = 8; const columns = width >= 600 ? 4 : 2; const cardWidth = (width - gap * (columns - 1)) / columns; const cardHeight = 70;
  players.forEach((player, index) => {
    const px = x + (index % columns) * (cardWidth + gap); const py = y + Math.floor(index / columns) * (cardHeight + 7);
    roundedRect(ctx, px, py, cardWidth, cardHeight, 6); ctx.fillStyle = player.isViewer ? 'rgba(240,200,75,0.16)' : player.active ? 'rgba(9,14,15,0.82)' : 'rgba(9,14,15,0.54)'; ctx.fill();
    ctx.strokeStyle = player.isViewer ? '#f0c84b' : 'rgba(255,255,255,0.13)'; ctx.stroke();
    ctx.fillStyle = player.active ? '#f2f4ef' : '#8d9996'; ctx.font = '700 13px "Microsoft YaHei", sans-serif'; ctx.fillText(player.name, px + 10, py + 18, cardWidth - 72);
    ctx.textAlign = 'right'; ctx.fillStyle = player.rank > 0 ? '#f0c84b' : '#6f7b79'; ctx.font = '800 14px "Microsoft YaHei", sans-serif';
    ctx.fillText(player.rank > 0 ? `#${player.rank}` : '—', px + cardWidth - 9, py + 18, 56); ctx.textAlign = 'left';
    ctx.fillStyle = player.confirmed ? '#82d5d0' : player.active ? '#aeb8b5' : '#ef8d7f'; ctx.font = '10px "Microsoft YaHei", sans-serif';
    ctx.fillText(`${player.isBot ? 'Bot' : '真人'}${player.isGuest ? '·游客' : ''} · ${player.status}`, px + 10, py + 38, cardWidth - 90);
    if (player.isViewer && player.ownBid > 0) { ctx.fillStyle = '#f0c84b'; ctx.textAlign = 'right'; ctx.fillText(auctionMoney(player.ownBid), px + cardWidth - 9, py + 38, 76); ctx.textAlign = 'left'; }
    const history = Array.isArray(player.rankHistory) ? player.rankHistory.slice(0, 5) : []; while (history.length < 5) history.push(0);
    const slotGap = 3; const slotWidth = (cardWidth - 20 - slotGap * 4) / 5; const slotY = py + 47;
    history.forEach((rank, slotIndex) => {
      const sx = px + 10 + slotIndex * (slotWidth + slotGap); const current = player.rankRound > 0 && Math.min(4, player.rankRound - 1) === slotIndex;
      roundedRect(ctx, sx, slotY, slotWidth, 15, 3); ctx.fillStyle = rank > 0 ? current ? 'rgba(240,200,75,0.28)' : 'rgba(130,213,208,0.13)' : 'rgba(255,255,255,0.045)'; ctx.fill();
      ctx.strokeStyle = rank > 0 ? current ? '#f0c84b' : 'rgba(130,213,208,0.35)' : 'rgba(255,255,255,0.08)'; ctx.lineWidth = 0.8; ctx.stroke();
      ctx.fillStyle = rank > 0 ? current ? '#f0c84b' : '#b8d8d3' : '#687471'; ctx.font = '700 8px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(`${slotIndex + 1}:${rank || '-'}`, sx + slotWidth / 2, slotY + 11, slotWidth - 4); ctx.textAlign = 'left';
    });
  });
}

function drawAuctionWaiting(ctx, view) {
  const scene = view.auctionScene; drawSceneHeader(ctx, view, '#f0c84b');
  roundedRect(ctx, 54, 126, 390, 610, 7); ctx.fillStyle = 'rgba(6,10,11,0.74)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.stroke();
  ctx.fillStyle = '#f0c84b'; ctx.font = '700 24px "Microsoft YaHei", sans-serif'; ctx.fillText(`${scene.selectedVenue || '新手仓'} · 等待区`, 82, 172);
  ctx.fillStyle = '#c8d0cd'; ctx.font = '17px "Microsoft YaHei", sans-serif'; ctx.fillText('开始时自动补足至少 3 名 Bot', 82, 207);
  drawAuctionAssistantCard(ctx, scene.assistant, 82, 246, 334, 254);
  ctx.fillStyle = '#82d5d0'; ctx.font = '700 18px "Microsoft YaHei", sans-serif'; ctx.fillText('.竞拍 机器人 [数量]', 82, 553);
  ctx.fillText('.竞拍 开始', 82, 591);
  ctx.fillStyle = '#aeb8b5'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText('最多 5 名真人 + 至少 3 名 Bot', 82, 640);
  roundedRect(ctx, 470, 126, 676, 610, 7); ctx.fillStyle = 'rgba(6,10,11,0.78)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.stroke();
  ctx.fillStyle = '#f7f3ea'; ctx.font = '700 23px "Microsoft YaHei", sans-serif'; ctx.fillText(`当前席位 ${scene.players.length}/8`, 498, 170);
  drawAuctionPlayers(ctx, scene.players, 498, 198, 620);
  drawAuctionFooter(ctx, view);
}

function drawAuctionItemArt(ctx, item, x, y, width, height, color) {
  const cx = x + width / 2; const cy = y + height / 2 + 3; const size = Math.max(16, Math.min(48, Math.min(width, height) * 0.48));
  ctx.save(); ctx.translate(cx, cy); ctx.strokeStyle = color; ctx.fillStyle = `${color}28`; ctx.lineWidth = Math.max(1.5, size / 18); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  if (!item.visualKnown || item.visualType === 'unknown') {
    const w = size * 1.18; const h = size * 0.82; ctx.beginPath(); ctx.rect(-w / 2, -h / 2, w, h); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-w / 2, -h / 2); ctx.lineTo(0, -h * 0.12); ctx.lineTo(w / 2, -h / 2); ctx.moveTo(0, -h * 0.12); ctx.lineTo(0, h / 2); ctx.stroke();
    ctx.fillStyle = color; ctx.font = `700 ${Math.max(13, size * 0.43)}px "Microsoft YaHei", sans-serif`; ctx.textAlign = 'center'; ctx.fillText('?', 0, h * 0.28); ctx.textAlign = 'left'; ctx.restore(); return;
  }
  if (item.visualType === '家居') {
    ctx.beginPath(); ctx.rect(-size * 0.34, -size * 0.08, size * 0.68, size * 0.3); ctx.rect(-size * 0.29, -size * 0.42, size * 0.58, size * 0.34); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-size * 0.27, size * 0.22); ctx.lineTo(-size * 0.33, size * 0.48); ctx.moveTo(size * 0.27, size * 0.22); ctx.lineTo(size * 0.33, size * 0.48); ctx.stroke();
  } else if (item.visualType === '电器') {
    roundedRect(ctx, -size * 0.48, -size * 0.34, size * 0.96, size * 0.62, size * 0.08); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-size * 0.18, size * 0.29); ctx.lineTo(-size * 0.28, size * 0.48); ctx.lineTo(size * 0.28, size * 0.48); ctx.lineTo(size * 0.18, size * 0.29); ctx.stroke();
    ctx.beginPath(); ctx.arc(size * 0.31, -size * 0.18, size * 0.05, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
  } else if (item.visualType === '收藏品') {
    ctx.beginPath(); ctx.rect(-size * 0.43, -size * 0.43, size * 0.86, size * 0.86); ctx.fill(); ctx.stroke();
    ctx.beginPath(); for (let i = 0; i < 10; i++) { const radius = i % 2 ? size * 0.17 : size * 0.34; const angle = -Math.PI / 2 + i * Math.PI / 5; const px = Math.cos(angle) * radius; const py = Math.sin(angle) * radius; if (!i) ctx.moveTo(px, py); else ctx.lineTo(px, py); } ctx.closePath(); ctx.stroke();
  } else if (item.visualType === '奢侈品') {
    ctx.beginPath(); ctx.moveTo(0, -size * 0.48); ctx.lineTo(size * 0.42, -size * 0.08); ctx.lineTo(0, size * 0.48); ctx.lineTo(-size * 0.42, -size * 0.08); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-size * 0.42, -size * 0.08); ctx.lineTo(size * 0.42, -size * 0.08); ctx.moveTo(-size * 0.22, -size * 0.27); ctx.lineTo(0, size * 0.48); ctx.lineTo(size * 0.22, -size * 0.27); ctx.stroke();
  } else if (item.visualType === '工业设备') {
    ctx.beginPath(); ctx.arc(0, 0, size * 0.31, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, size * 0.12, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 8; i++) { const angle = i * Math.PI / 4; ctx.beginPath(); ctx.moveTo(Math.cos(angle) * size * 0.31, Math.sin(angle) * size * 0.31); ctx.lineTo(Math.cos(angle) * size * 0.5, Math.sin(angle) * size * 0.5); ctx.stroke(); }
  } else if (item.visualType === '交通工具') {
    ctx.beginPath(); ctx.moveTo(-size * 0.5, size * 0.1); ctx.lineTo(-size * 0.32, -size * 0.2); ctx.lineTo(size * 0.2, -size * 0.2); ctx.lineTo(size * 0.46, size * 0.04); ctx.lineTo(size * 0.5, size * 0.25); ctx.lineTo(-size * 0.5, size * 0.25); ctx.closePath(); ctx.fill(); ctx.stroke();
    [-size * 0.28, size * 0.3].forEach((wheelX) => { ctx.beginPath(); ctx.arc(wheelX, size * 0.28, size * 0.14, 0, Math.PI * 2); ctx.fillStyle = 'rgba(4,8,9,0.9)'; ctx.fill(); ctx.stroke(); });
  } else if (item.visualType === '废料') {
    ctx.beginPath(); ctx.moveTo(-size * 0.48, size * 0.35); ctx.lineTo(-size * 0.22, -size * 0.32); ctx.lineTo(0, size * 0.12); ctx.lineTo(size * 0.18, -size * 0.4); ctx.lineTo(size * 0.48, size * 0.35); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(-size * 0.2, size * 0.08, size * 0.1, 0, Math.PI * 2); ctx.arc(size * 0.23, size * 0.1, size * 0.12, 0, Math.PI * 2); ctx.stroke();
  } else {
    roundedRect(ctx, -size * 0.45, -size * 0.32, size * 0.9, size * 0.7, size * 0.08); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-size * 0.22, -size * 0.32); ctx.quadraticCurveTo(0, -size * 0.58, size * 0.22, -size * 0.32); ctx.moveTo(0, size * 0.02); ctx.lineTo(0, size * 0.2); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -size * 0.07, size * 0.06, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
  }
  ctx.restore();
}

function drawAuctionCargoGrid(ctx, scene, x, y, cell) {
  const columns = scene.container ? scene.container.gridWidth : 12; const rows = scene.container ? scene.container.gridHeight : 10;
  cell = Math.max(30, Math.min(cell || 46, Math.floor(570 / columns), Math.floor(470 / rows)));
  const width = columns * cell; const height = rows * cell;
  roundedRect(ctx, x - 26, y - 28, width + 34, height + 38, 5); ctx.fillStyle = 'rgba(3,7,8,0.94)'; ctx.fill(); ctx.strokeStyle = 'rgba(240,200,75,0.35)'; ctx.stroke();
  ctx.fillStyle = '#81908d'; ctx.font = '700 10px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
  for (let gx = 0; gx < columns; gx++) ctx.fillText(String.fromCharCode(65 + gx), x + gx * cell + cell / 2, y - 10);
  ctx.textAlign = 'right'; for (let gy = 0; gy < rows; gy++) ctx.fillText(String(gy + 1), x - 7, y + gy * cell + cell / 2 + 4); ctx.textAlign = 'left';

  const cellMap = {};
  (scene.cells || []).forEach((fogCell) => { cellMap[`${fogCell.x},${fogCell.y}`] = fogCell; });
  if (!(scene.cells || []).length) {
    (scene.items || []).forEach((item) => (item.shape || []).forEach((point) => {
      const gx = item.gridX + point[0]; const gy = item.gridY + point[1]; cellMap[`${gx},${gy}`] = { x: gx, y: gy, revealed: true, occupied: true, rarity: item.rarity, public: true };
    }));
  }
  for (let gy = 0; gy < rows; gy++) for (let gx = 0; gx < columns; gx++) {
    const fogCell = cellMap[`${gx},${gy}`] || { revealed: false }; const px = x + gx * cell; const py = y + gy * cell;
    if (fogCell.revealed) {
      const color = fogCell.occupied ? auctionRarityColor(fogCell.rarity) : '#405154';
      const gradient = ctx.createLinearGradient(px, py, px + cell, py + cell); gradient.addColorStop(0, `${color}b8`); gradient.addColorStop(1, `${color}55`);
      ctx.fillStyle = gradient; ctx.fillRect(px + 1, py + 1, cell - 2, cell - 2);
      if (!fogCell.occupied) { ctx.fillStyle = '#7e8d8a'; ctx.font = '10px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('空', px + cell / 2, py + cell / 2 + 4); ctx.textAlign = 'left'; }
      ctx.fillStyle = fogCell.public ? '#82d5d0' : fogCell.personal ? '#f0c84b' : '#aeb8b5'; ctx.fillRect(px + cell - 7, py + 2, 5, 5);
    } else {
      const shade = (gx + gy) % 2 ? '#12191b' : '#0d1416'; ctx.fillStyle = shade; ctx.fillRect(px + 1, py + 1, cell - 2, cell - 2);
      ctx.strokeStyle = 'rgba(118,134,136,0.12)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(px + 5, py + cell - 5); ctx.lineTo(px + cell - 5, py + 5); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.09)'; ctx.lineWidth = 1; ctx.strokeRect(px, py, cell, cell);
  }

  (scene.items || []).filter((item) => item.fullyRevealed || scene.mode === 'result' || item.visualKnown).forEach((item) => {
    const color = auctionRarityColor(item.rarity);
    const maxX = Math.max(...item.shape.map((point) => point[0])); const maxY = Math.max(...item.shape.map((point) => point[1]));
    const bx = x + item.gridX * cell; const by = y + item.gridY * cell; const bw = (maxX + 1) * cell; const bh = (maxY + 1) * cell;
    const inset = 3; const ix = bx + inset; const iy = by + inset; const iw = Math.max(8, bw - inset * 2); const ih = Math.max(8, bh - inset * 2);
    const gradient = ctx.createLinearGradient(ix, iy, ix + iw, iy + ih); gradient.addColorStop(0, `${color}d8`); gradient.addColorStop(1, `${color}72`);
    roundedRect(ctx, ix, iy, iw, ih, 5); ctx.fillStyle = gradient; ctx.fill(); ctx.strokeStyle = color; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.save(); roundedRect(ctx, ix, iy, iw, ih, 5); ctx.clip(); drawAuctionItemArt(ctx, item, ix, iy, iw, ih, color); ctx.restore();
    const labelWidth = Math.max(cell - 10, Math.min(iw - 4, 150)); roundedRect(ctx, ix + 2, iy + ih - 18, labelWidth, 16, 3); ctx.fillStyle = 'rgba(3,7,8,0.88)'; ctx.fill();
    ctx.fillStyle = '#f5f4ed'; ctx.font = '700 9px "Microsoft YaHei", sans-serif'; ctx.fillText(item.name, ix + 6, iy + ih - 7, labelWidth - 8);
  });
}

function drawAuctionAssistantReport(ctx, report, x, y, width, height) {
  if (!report) return;
  const toneColors = { positive: '#82d5d0', negative: '#ef8d7f', warning: '#f3c969', accent: '#9bb7d4', neutral: '#c8d0cd' };
  roundedRect(ctx, x, y, width, height, 5); ctx.fillStyle = 'rgba(255,255,255,0.055)'; ctx.fill();
  ctx.strokeStyle = 'rgba(130,213,208,0.25)'; ctx.stroke();
  ctx.fillStyle = '#82d5d0'; ctx.font = '700 11px "Microsoft YaHei", sans-serif';
  ctx.fillText(`${report.typeLabel || '助手报告'} · 第${report.round || 1}轮`, x + 10, y + 17, width - 20);
  const stats = Array.isArray(report.stats) ? report.stats.slice(0, 4) : [];
  if (stats.length) {
    const gap = 4; const statWidth = (width - 20 - gap * (stats.length - 1)) / stats.length;
    stats.forEach((stat, index) => {
      const sx = x + 10 + index * (statWidth + gap); roundedRect(ctx, sx, y + 25, statWidth, 31, 4);
      ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fill(); ctx.fillStyle = toneColors[stat.tone] || toneColors.neutral;
      ctx.font = '9px "Microsoft YaHei", sans-serif'; ctx.fillText(stat.label, sx + 5, y + 37, statWidth - 10);
      ctx.font = '700 12px "Microsoft YaHei", sans-serif'; ctx.fillText(String(stat.value), sx + 5, y + 51, statWidth - 10);
    });
  }
  if (report.valuation) {
    ctx.fillStyle = '#f3c969'; ctx.font = '700 11px "Microsoft YaHei", sans-serif';
    ctx.fillText(`${report.valuation.label} ${auctionMoney(report.valuation.low)}—${auctionMoney(report.valuation.high)} · ${report.valuation.confidence}`, x + 10, y + 76, width - 20);
    ctx.fillStyle = '#b9c3c0'; ctx.font = '10px "Microsoft YaHei", sans-serif'; ctx.fillText(report.summary, x + 10, y + 96, width - 20);
  } else {
    ctx.fillStyle = '#b9c3c0'; ctx.font = '10px "Microsoft YaHei", sans-serif';
    wrapLine(ctx, report.summary, width - 20).slice(0, 2).forEach((line, index) => ctx.fillText(line, x + 10, y + 77 + index * 18, width - 20));
  }
}

function drawAuctionBidding(ctx, view) {
  const scene = view.auctionScene; drawSceneHeader(ctx, view, '#f0c84b');
  const roundLabel = scene.round <= 4 ? `${[0, 200, 160, 130, 110][scene.round]}%成交线` : scene.round === 5 ? '最高价决胜' : '同价加赛';
  ctx.fillStyle = '#f0c84b'; ctx.font = '700 18px "Microsoft YaHei", sans-serif'; ctx.fillText(`${scene.selectedVenue} · 第${scene.round}轮 · ${roundLabel}`, 50, 126);
  ctx.textAlign = 'right'; ctx.fillStyle = '#aeb8b5'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.container ? scene.container.code : '', 670, 125); ctx.textAlign = 'left';
  drawAuctionCargoGrid(ctx, scene, 50, 158, 46);

  roundedRect(ctx, 700, 110, 450, 525, 7); ctx.fillStyle = 'rgba(5,9,10,0.86)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.stroke();
  ctx.fillStyle = '#f7f3ea'; ctx.font = '700 22px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.container ? scene.container.theme : '未知货柜', 726, 148, 390);
  ctx.fillStyle = '#b9c3c0'; ctx.font = '13px "Microsoft YaHei", sans-serif';
  const clueText = scene.container ? `${scene.container.clue} ${scene.container.silhouette}` : '';
  wrapLine(ctx, clueText, 390).slice(0, 3).forEach((line, row) => ctx.fillText(line, 726, 177 + row * 20, 390));
  const metrics = [
    ['我的价位', scene.playerBand || '尚未出价', '#f0c84b'], ['市场热度', scene.marketHeat || '冷清', '#82d5d0'],
    ['报价分布', scene.spread || '暂无', '#9bb7d4'], ['最低估价', `≥${auctionMoney(scene.minimumEstimate)}`, '#b4d58d']
  ];
  metrics.forEach((metric, index) => {
    const x = 726 + index * 98; roundedRect(ctx, x, 246, 91, 62, 5); ctx.fillStyle = 'rgba(255,255,255,0.065)'; ctx.fill();
    ctx.fillStyle = '#9fa9a7'; ctx.font = '10px "Microsoft YaHei", sans-serif'; ctx.fillText(metric[0], x + 8, 265);
    ctx.fillStyle = metric[2]; ctx.font = '700 13px "Microsoft YaHei", sans-serif'; ctx.fillText(metric[1], x + 8, 291, 76);
  });
  ctx.fillStyle = '#aeb8b5'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText('自己暗标 / 可用预算', 726, 342);
  ctx.fillStyle = '#f0c84b'; ctx.font = '700 20px "Microsoft YaHei", sans-serif'; ctx.fillText(`${auctionMoney(scene.ownBid)} / ${auctionMoney(scene.budget)}`, 726, 371, 390);
  ctx.fillStyle = '#82d5d0'; ctx.font = '13px "Microsoft YaHei", sans-serif';
  ctx.fillText(scene.autoConfirm ? '单机模式 · 出价即自动确认并结算本轮' : `多人已确认 ${scene.submittedCount}/${scene.activeCount} · 确认前可自由改价`, 726, 397, 390);
  ctx.fillStyle = '#f7f3ea'; ctx.font = '700 14px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.assistant ? `${scene.assistant.name} · ${scene.assistant.skill}` : '助手', 726, 425, 390);
  const passiveAssistant = scene.assistant && String(scene.assistant.triggerLabel || '').indexOf('开局被动') === 0;
  const skillText = scene.assistant && scene.assistant.used
    ? passiveAssistant ? '开局被动已自动生效' : '主动技能已使用'
    : `.竞拍 技能 · ${scene.assistant ? scene.assistant.typeLabel || '商品情报' : '商品情报'}`;
  ctx.fillStyle = scene.assistant && scene.assistant.used ? '#8f9997' : '#82d5d0'; ctx.font = '11px "Microsoft YaHei", sans-serif'; ctx.fillText(skillText, 726, 447, 180);
  ctx.fillStyle = scene.personalExploreUsed ? '#8f9997' : '#f0c84b'; ctx.fillText(scene.personalExploreUsed ? '本轮个人探索已使用' : '.竞拍 探索 A1 · 本轮可用', 912, 447, 194);
  if (scene.assistantReport) {
    drawAuctionAssistantReport(ctx, scene.assistantReport, 726, 460, 390, 112);
    ctx.fillStyle = '#82d5d0'; ctx.font = '10px "Microsoft YaHei", sans-serif';
    ctx.fillText(`${scene.publicIntel || '公共探照灯暂无新发现'} · 已探索${scene.exploredCount}/${scene.totalCells}格`, 726, 592, 390);
    ctx.fillStyle = '#aeb8b5'; ctx.fillText(`随身道具：${scene.tools.slice(0, 2).map((tool) => tool.name).join(' / ') || '无'}`, 726, 614, 390);
  } else {
    if (scene.publicIntel) { ctx.fillStyle = '#82d5d0'; ctx.font = '11px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.publicIntel, 726, 475, 390); }
    if (scene.intel) { ctx.fillStyle = '#f0c84b'; ctx.font = '11px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.intel, 726, 497, 390); }
    if (scene.items.length) { ctx.fillStyle = '#d8dfdc'; ctx.font = '11px "Microsoft YaHei", sans-serif'; ctx.fillText(`已识别：${scene.items.slice(0, 3).map((item) => item.name).join('、')}${scene.items.length > 3 ? '…' : ''}`, 726, 519, 390); }
    ctx.fillStyle = '#aeb8b5'; ctx.font = '11px "Microsoft YaHei", sans-serif'; ctx.fillText(`已探索 ${scene.exploredCount}/${scene.totalCells} 格 · 随身道具`, 726, 543);
    scene.tools.slice(0, 2).forEach((tool, index) => {
      const x = 726 + index * 196; roundedRect(ctx, x, 553, 184, 38, 4); ctx.fillStyle = 'rgba(255,255,255,0.065)'; ctx.fill();
      ctx.fillStyle = '#82d5d0'; ctx.font = '700 11px "Microsoft YaHei", sans-serif'; ctx.fillText(tool.name, x + 9, 568, 78);
      ctx.fillStyle = '#aeb8b5'; ctx.font = '9px "Microsoft YaHei", sans-serif'; ctx.fillText(tool.description, x + 9, 583, 164);
    });
  }

  ctx.fillStyle = '#f7f3ea'; ctx.font = '700 14px "Microsoft YaHei", sans-serif'; ctx.fillText('竞拍席位 · 仅显示操作状态', 50, 642);
  drawAuctionPlayers(ctx, scene.players, 50, 656, 1100);
  drawAuctionFooter(ctx, view);
}

function drawAuctionItemCard(ctx, item, x, y, width, height) {
  const color = item.rarity >= 0 ? auctionRarityColor(item.rarity) : '#7e898b'; roundedRect(ctx, x, y, width, height, 6); ctx.fillStyle = 'rgba(6,10,11,0.86)'; ctx.fill();
  ctx.strokeStyle = `${color}99`; ctx.stroke(); ctx.fillStyle = color; ctx.fillRect(x, y, 5, height);
  ctx.fillStyle = color; ctx.font = '700 13px "Microsoft YaHei", sans-serif'; ctx.fillText(item.rarityName || ['常见', '少见', '稀有', '珍奇', '传说'][item.rarity], x + 15, y + 22, 48);
  ctx.fillStyle = '#f3f5f0'; ctx.font = '700 16px "Microsoft YaHei", sans-serif'; ctx.fillText(item.name, x + 15, y + 47, width - 30);
  ctx.fillStyle = '#aeb8b5'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText(`${item.sizeLabel ? `${item.sizeLabel} · ` : ''}${item.category}${item.condition ? ` · ${item.condition}` : ''}${item.authenticity ? ` · ${item.authenticity}` : ''}`, x + 15, y + 69, width - 30);
  ctx.fillStyle = item.value > 0 ? '#82d5d0' : '#aeb8b5'; ctx.font = '700 15px "Microsoft YaHei", sans-serif'; ctx.fillText(item.value > 0 ? `${auctionMoney(item.value)} 竞拍币` : `累计 ${item.count}`, x + 15, y + height - 15, width - 30);
}

function drawAuctionResult(ctx, view) {
  const scene = view.auctionScene; drawSceneHeader(ctx, view, '#f0c84b');
  if (!scene.sold) {
    roundedRect(ctx, 180, 220, 840, 370, 8); ctx.fillStyle = 'rgba(5,9,10,0.84)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.stroke();
    ctx.fillStyle = '#ef8d7f'; ctx.font = '700 48px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('本箱流拍', 600, 334);
    ctx.fillStyle = '#c8d0cd'; ctx.font = '21px "Microsoft YaHei", sans-serif'; ctx.fillText('所有竞拍者均已放弃，锁定资金已经退回', 600, 392);
    ctx.fillStyle = '#82d5d0'; ctx.font = '18px "Microsoft YaHei", sans-serif'; ctx.fillText('再次发送 .竞拍 返回帮助界面', 600, 474); ctx.textAlign = 'left'; drawAuctionFooter(ctx, view); return;
  }
  const metrics = [
    { label: '成交暗标', value: scene.winningBid, color: '#f0c84b' },
    { label: '货品售价', value: scene.saleValue, color: '#82d5d0' },
    { label: '最终利润', value: scene.profit, color: scene.profit >= 0 ? '#82d5d0' : '#ef8d7f' }
  ];
  metrics.forEach((metric, index) => {
    const x = 54 + index * 364; roundedRect(ctx, x, 118, 342, 118, 7); ctx.fillStyle = 'rgba(5,9,10,0.84)'; ctx.fill(); ctx.strokeStyle = `${metric.color}88`; ctx.stroke();
    ctx.fillStyle = '#aeb8b5'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText(metric.label, x + 22, 151);
    ctx.fillStyle = metric.color; ctx.font = '700 31px "Microsoft YaHei", sans-serif'; ctx.fillText(`${metric.value >= 0 && index === 2 ? '+' : ''}${auctionMoney(metric.value)}`, x + 22, 196, 298);
  });
  roundedRect(ctx, 54, 254, 1092, 62, 6); ctx.fillStyle = 'rgba(5,9,10,0.82)'; ctx.fill();
  ctx.fillStyle = '#f7f3ea'; ctx.font = '700 20px "Microsoft YaHei", sans-serif'; ctx.fillText(`${scene.winnerName} 拍得本箱 · 共揭晓 ${scene.items.length} 件`, 76, 292, 420);
  ctx.fillStyle = scene.coinDelta >= 0 ? '#82d5d0' : '#ef8d7f'; ctx.font = '700 15px "Microsoft YaHei", sans-serif'; ctx.fillText(`游戏币 ${scene.coinDelta >= 0 ? '+' : ''}${auctionMoney(scene.coinDelta)}`, 564, 291, 220);
  ctx.fillStyle = scene.affectionDelta >= 0 ? '#f2b5d4' : '#ef8d7f'; ctx.fillText(`好感 ${scene.affectionDelta >= 0 ? '+' : ''}${scene.affectionDelta}`, 850, 291, 180);
  drawAuctionCargoGrid(ctx, scene, 58, 342, 42);
  roundedRect(ctx, 590, 334, 556, 444, 6); ctx.fillStyle = 'rgba(5,9,10,0.86)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.13)'; ctx.stroke();
  ctx.fillStyle = '#f0c84b'; ctx.font = '700 17px "Microsoft YaHei", sans-serif'; ctx.fillText('开箱清单', 614, 369);
  scene.items.slice(0, 13).forEach((item, index) => {
    const y = 402 + index * 27; const color = auctionRarityColor(item.rarity);
    ctx.fillStyle = color; ctx.font = '700 12px "Microsoft YaHei", sans-serif'; ctx.fillText(`#${item.slot} ${item.name}`, 614, y, 200);
    ctx.fillStyle = item.authenticity === '仿制品' ? '#ef8d7f' : '#b8c2bf'; ctx.font = '11px "Microsoft YaHei", sans-serif'; ctx.fillText(`${item.rarityName} · ${item.condition} · ${item.authenticity}`, 820, y, 178);
    ctx.textAlign = 'right'; ctx.fillStyle = '#82d5d0'; ctx.fillText(auctionMoney(item.value), 1122, y, 104); ctx.textAlign = 'left';
  });
  if (scene.items.length > 13) { ctx.fillStyle = '#aeb8b5'; ctx.font = '11px "Microsoft YaHei", sans-serif'; ctx.fillText(`另有 ${scene.items.length - 13} 件已在货格中标注`, 614, 758); }
  drawAuctionFooter(ctx, view);
}

function drawAuctionCollection(ctx, view) {
  const scene = view.auctionScene; drawSceneHeader(ctx, view, '#f0c84b');
  const stats = [
    ['最高竞拍价', scene.highestBid, '#f0c84b'], ['最高利润', scene.bestProfit, scene.bestProfit >= 0 ? '#82d5d0' : '#ef8d7f'],
    ['单箱最多货品', scene.mostItems, '#9bb7d4'], ['买箱次数', scene.containers, '#f2b5d4'],
    ['累计支出', scene.totalSpend, '#ef8d7f'], ['累计出售', scene.totalRevenue, '#82d5d0']
  ];
  stats.forEach((stat, index) => {
    const x = 54 + (index % 3) * 364; const y = 118 + Math.floor(index / 3) * 102;
    roundedRect(ctx, x, y, 342, 88, 6); ctx.fillStyle = 'rgba(5,9,10,0.84)'; ctx.fill(); ctx.fillStyle = stat[2]; ctx.fillRect(x, y, 5, 88);
    ctx.fillStyle = '#aeb8b5'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(stat[0], x + 20, y + 29);
    ctx.fillStyle = stat[2]; ctx.font = '700 25px "Microsoft YaHei", sans-serif'; ctx.fillText(`${stat[1] < 0 ? '-' : ''}${auctionMoney(Math.abs(stat[1]))}`, x + 20, y + 65, 300);
  });
  roundedRect(ctx, 54, 336, 1092, 76, 6); ctx.fillStyle = 'rgba(5,9,10,0.84)'; ctx.fill();
  ctx.fillStyle = '#f7f3ea'; ctx.font = '700 18px "Microsoft YaHei", sans-serif'; ctx.fillText(`货品图鉴 ${scene.dexUnlocked} / ${scene.dexTotal}`, 78, 365);
  ctx.textAlign = 'right'; ctx.fillStyle = '#f0c84b'; ctx.fillText(`${Math.round(scene.dexPercent)}%`, 1122, 365); ctx.textAlign = 'left';
  roundedRect(ctx, 78, 380, 1044, 12, 6); ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fill();
  if (scene.dexPercent > 0) { roundedRect(ctx, 78, 380, 1044 * scene.dexPercent / 100, 12, 6); ctx.fillStyle = '#f0c84b'; ctx.fill(); }
  ctx.fillStyle = '#82d5d0'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(`最高价货品：${scene.topItem}`, 78, 437, 1044);
  if (scene.venueStats.length) {
    const venueSummary = scene.venueStats.slice(0, 4).map((row) => `${row.name}${row.plays}场/${row.wins}箱`).join(' · ');
    ctx.fillStyle = '#c1cac7'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText(`场地记录：${venueSummary}`, 78, 467, 1044);
  }
  scene.sizeHints.slice(0, 6).forEach((hint, index) => {
    const x = 54 + index * 182; const color = ['#82d5d0', '#9bb7d4', '#b4d58d', '#f3c969', '#f2b5d4', '#ef8d7f'][index % 6];
    roundedRect(ctx, x, 480, 172, 58, 5); ctx.fillStyle = 'rgba(5,9,10,0.88)'; ctx.fill(); ctx.strokeStyle = `${color}66`; ctx.stroke();
    ctx.fillStyle = color; ctx.font = '800 14px "Microsoft YaHei", sans-serif'; ctx.fillText(`${hint.sizeLabel} · ${hint.count}种`, x + 11, 501, 150);
    ctx.fillStyle = '#aeb8b5'; ctx.font = '9px "Microsoft YaHei", sans-serif'; ctx.fillText(`可能：${hint.names.slice(0, 3).join(' / ')}`, x + 11, 523, 150);
  });
  if (!scene.items.length) { ctx.fillStyle = '#aeb8b5'; ctx.font = '18px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('尚未成交解锁货品；上方尺寸提示仍可用于判断', 600, 650); ctx.textAlign = 'left'; }
  scene.items.slice(0, 10).forEach((item, index) => {
    const cardWidth = 204; const x = 54 + (index % 5) * 218; const y = 552 + Math.floor(index / 5) * 116;
    drawAuctionItemCard(ctx, item, x, y, cardWidth, 104);
  });
  drawAuctionFooter(ctx, view);
}

function drawAuctionScene(ctx, view) {
  const mode = view.auctionScene.mode;
  if (mode === 'assistant') drawAuctionAssistantSelection(ctx, view);
  else if (mode === 'menu') drawAuctionMenu(ctx, view);
  else if (mode === 'waiting') drawAuctionWaiting(ctx, view);
  else if (mode === 'bidding') drawAuctionBidding(ctx, view);
  else if (mode === 'result') drawAuctionResult(ctx, view);
  else drawAuctionCollection(ctx, view);
}

function tombRarityColor(rarity) {
  if (rarity === '传世') return '#efc35c';
  if (rarity === '珍奇') return '#c795f5';
  if (rarity === '稀有') return '#67c8df';
  if (rarity === '诅咒') return '#ec7184';
  if (rarity === '机关') return '#e49c58';
  if (rarity === '残旧') return '#929b91';
  return '#c9b995';
}

function drawTombIcon(ctx, type, centerX, centerY, size, color) {
  const radius = size / 2; ctx.save(); ctx.translate(centerX, centerY); ctx.strokeStyle = color; ctx.fillStyle = `${color}30`; ctx.lineWidth = Math.max(2, size * 0.055); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  if (type === 'gem' || type === 'eye') {
    ctx.beginPath(); ctx.moveTo(0, -radius * 0.78); ctx.lineTo(radius * 0.7, -radius * 0.1); ctx.lineTo(radius * 0.38, radius * 0.72); ctx.lineTo(-radius * 0.38, radius * 0.72); ctx.lineTo(-radius * 0.7, -radius * 0.1); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-radius * 0.7, -radius * 0.1); ctx.lineTo(radius * 0.7, -radius * 0.1); ctx.moveTo(0, -radius * 0.78); ctx.lineTo(-radius * 0.38, radius * 0.72); ctx.moveTo(0, -radius * 0.78); ctx.lineTo(radius * 0.38, radius * 0.72); ctx.stroke();
  } else if (type === 'crown') {
    ctx.beginPath(); ctx.moveTo(-radius * 0.72, radius * 0.48); ctx.lineTo(-radius * 0.62, -radius * 0.48); ctx.lineTo(-radius * 0.18, -radius * 0.08); ctx.lineTo(0, -radius * 0.7); ctx.lineTo(radius * 0.22, -radius * 0.08); ctx.lineTo(radius * 0.68, -radius * 0.48); ctx.lineTo(radius * 0.72, radius * 0.48); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-radius * 0.7, radius * 0.18); ctx.lineTo(radius * 0.7, radius * 0.18); ctx.stroke();
  } else if (type === 'scarab') {
    ctx.beginPath(); ctx.ellipse(0, radius * 0.05, radius * 0.38, radius * 0.58, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, -radius * 0.52); ctx.lineTo(0, radius * 0.62); ctx.moveTo(-radius * 0.35, -radius * 0.26); ctx.lineTo(-radius * 0.72, -radius * 0.55); ctx.moveTo(radius * 0.35, -radius * 0.26); ctx.lineTo(radius * 0.72, -radius * 0.55); ctx.moveTo(-radius * 0.38, radius * 0.05); ctx.lineTo(-radius * 0.78, radius * 0.12); ctx.moveTo(radius * 0.38, radius * 0.05); ctx.lineTo(radius * 0.78, radius * 0.12); ctx.moveTo(-radius * 0.32, radius * 0.35); ctx.lineTo(-radius * 0.62, radius * 0.65); ctx.moveTo(radius * 0.32, radius * 0.35); ctx.lineTo(radius * 0.62, radius * 0.65); ctx.stroke();
  } else if (type === 'coffin') {
    ctx.beginPath(); ctx.moveTo(-radius * 0.42, -radius * 0.72); ctx.lineTo(radius * 0.42, -radius * 0.72); ctx.lineTo(radius * 0.65, -radius * 0.28); ctx.lineTo(radius * 0.45, radius * 0.72); ctx.lineTo(-radius * 0.45, radius * 0.72); ctx.lineTo(-radius * 0.65, -radius * 0.28); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.arc(0, -radius * 0.28, radius * 0.14, 0, Math.PI * 2); ctx.moveTo(0, -radius * 0.12); ctx.lineTo(0, radius * 0.45); ctx.stroke();
  } else if (type === 'scroll' || type === 'book' || type === 'tablet') {
    roundedRect(ctx, -radius * 0.62, -radius * 0.72, radius * 1.24, radius * 1.44, radius * 0.12); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-radius * 0.38, -radius * 0.3); ctx.lineTo(radius * 0.38, -radius * 0.3); ctx.moveTo(-radius * 0.38, 0); ctx.lineTo(radius * 0.3, 0); ctx.moveTo(-radius * 0.38, radius * 0.3); ctx.lineTo(radius * 0.38, radius * 0.3); ctx.stroke();
  } else if (type === 'jar' || type === 'lamp') {
    ctx.beginPath(); ctx.moveTo(-radius * 0.25, -radius * 0.72); ctx.lineTo(radius * 0.25, -radius * 0.72); ctx.lineTo(radius * 0.2, -radius * 0.38); ctx.bezierCurveTo(radius * 0.72, -radius * 0.12, radius * 0.62, radius * 0.62, 0, radius * 0.72); ctx.bezierCurveTo(-radius * 0.62, radius * 0.62, -radius * 0.72, -radius * 0.12, -radius * 0.2, -radius * 0.38); ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (type === 'ankh') {
    ctx.beginPath(); ctx.ellipse(0, -radius * 0.38, radius * 0.26, radius * 0.32, 0, 0, Math.PI * 2); ctx.moveTo(0, -radius * 0.05); ctx.lineTo(0, radius * 0.72); ctx.moveTo(-radius * 0.48, radius * 0.18); ctx.lineTo(radius * 0.48, radius * 0.18); ctx.stroke();
  } else if (type === 'compass') {
    ctx.beginPath(); ctx.arc(0, 0, radius * 0.66, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -radius * 0.86); ctx.lineTo(0, -radius * 0.62); ctx.moveTo(0, radius * 0.62); ctx.lineTo(0, radius * 0.86); ctx.moveTo(-radius * 0.86, 0); ctx.lineTo(-radius * 0.62, 0); ctx.moveTo(radius * 0.62, 0); ctx.lineTo(radius * 0.86, 0); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(radius * 0.34, -radius * 0.46); ctx.lineTo(radius * 0.08, radius * 0.08); ctx.lineTo(-radius * 0.34, radius * 0.46); ctx.lineTo(-radius * 0.08, -radius * 0.08); ctx.closePath(); ctx.fillStyle = color; ctx.fill(); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.arc(0, 0, radius * 0.68, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-radius * 0.35, 0); ctx.lineTo(radius * 0.35, 0); ctx.moveTo(0, -radius * 0.35); ctx.lineTo(0, radius * 0.35); ctx.stroke();
  }
  ctx.restore();
}

function drawTombTreasure(ctx, item, x, y, width, height) {
  const claimed = Boolean(item.claimedByName); ctx.save(); if (claimed) ctx.globalAlpha = 0.42;
  const color = tombRarityColor(item.rarity); roundedRect(ctx, x, y, width, height, 12); ctx.fillStyle = 'rgba(21,16,12,0.93)'; ctx.fill(); ctx.strokeStyle = `${color}bb`; ctx.lineWidth = 2; ctx.stroke();
  roundedRect(ctx, x + 12, y + 12, 35, 28, 8); ctx.fillStyle = color; ctx.fill(); ctx.fillStyle = '#241b12'; ctx.font = '800 16px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(String(item.slot), x + 29.5, y + 32); ctx.textAlign = 'left';
  ctx.fillStyle = color; ctx.font = '700 13px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'right'; ctx.fillText(item.rarity, x + width - 14, y + 31); ctx.textAlign = 'left';
  drawTombIcon(ctx, item.icon, x + width / 2, y + 82, 58, color);
  ctx.fillStyle = '#f4e9d2'; ctx.font = '700 16px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(item.name, x + width / 2, y + 130, width - 20); ctx.textAlign = 'left';
  if (item.effectText) {
    ctx.fillStyle = '#d7bd83'; ctx.font = '700 12px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
    wrapLine(ctx, item.effectText, width - 28).slice(0, 2).forEach((line, index) => ctx.fillText(line, x + width / 2, y + 160 + index * 18)); ctx.textAlign = 'left';
  }
  const stats = [['重', item.weight, '#caa173'], ['法', item.magic, '#9bbfea'], ['虫', item.scarabs, '#9bd176'], ['值', item.value, '#efc35c']];
  stats.forEach((stat, index) => { const cellWidth = (width - 20) / 4; const cellX = x + 10 + index * cellWidth; roundedRect(ctx, cellX + 2, y + height - 48, cellWidth - 4, 34, 7); ctx.fillStyle = `${stat[2]}18`; ctx.fill(); ctx.fillStyle = stat[2]; ctx.font = '700 13px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`${stat[0]}${stat[1] >= 0 && index === 2 && stat[1] > 0 ? '+' : ''}${stat[1]}`, cellX + cellWidth / 2, y + height - 25); }); ctx.textAlign = 'left';
  ctx.restore();
  if (claimed) {
    ctx.save(); roundedRect(ctx, x + 3, y + 3, width - 6, height - 6, 10); ctx.clip();
    const curtain = ctx.createLinearGradient(x, y, x + width, y); curtain.addColorStop(0, 'rgba(0,0,0,0.9)'); curtain.addColorStop(0.18, 'rgba(30,30,30,0.78)'); curtain.addColorStop(0.38, 'rgba(0,0,0,0.92)'); curtain.addColorStop(0.62, 'rgba(28,28,28,0.8)'); curtain.addColorStop(0.82, 'rgba(0,0,0,0.94)'); curtain.addColorStop(1, 'rgba(18,18,18,0.9)');
    const curtainHeight = height - 58;
    ctx.fillStyle = curtain; ctx.fillRect(x, y, width, curtainHeight);
    ctx.fillStyle = 'rgba(0,0,0,0.95)'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + width, y); ctx.lineTo(x + width, y + 34); ctx.quadraticCurveTo(x + width * 0.75, y + 50, x + width * 0.5, y + 32); ctx.quadraticCurveTo(x + width * 0.25, y + 50, x, y + 34); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(215,168,79,0.62)'; ctx.lineWidth = 1.5; ctx.strokeRect(x + 12, y + height / 2 - 40, width - 24, 80);
    ctx.fillStyle = '#d8c8aa'; ctx.font = '800 15px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`第${item.claimedOrder || 1}顺位已取走`, x + width / 2, y + height / 2 - 10, width - 30);
    ctx.fillStyle = '#efc35c'; ctx.font = '800 18px "Microsoft YaHei", sans-serif'; ctx.fillText(item.claimedByName, x + width / 2, y + height / 2 + 20, width - 30); ctx.textAlign = 'left'; ctx.restore();
    ctx.save();
    ctx.fillStyle = 'rgba(10,9,8,0.96)'; ctx.fillRect(x + 4, y + height - 58, width - 8, 54);
    ctx.strokeStyle = `${color}88`; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x + 8, y + height - 58); ctx.lineTo(x + width - 8, y + height - 58); ctx.stroke();
    stats.forEach((stat, index) => { const cellWidth = (width - 20) / 4; const cellX = x + 10 + index * cellWidth; roundedRect(ctx, cellX + 2, y + height - 48, cellWidth - 4, 34, 7); ctx.fillStyle = `${stat[2]}24`; ctx.fill(); ctx.fillStyle = stat[2]; ctx.font = '800 13px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`${stat[0]}${stat[1] >= 0 && index === 2 && stat[1] > 0 ? '+' : ''}${stat[1]}`, cellX + cellWidth / 2, y + height - 25); });
    ctx.textAlign = 'left'; ctx.restore();
  }
}

function drawTombPlayer(ctx, player, x, y, width, height) {
  const accent = player.isTurn ? '#efc35c' : player.status.includes('淘汰') ? '#df7180' : '#a98f61'; roundedRect(ctx, x, y, width, height, 10); ctx.fillStyle = 'rgba(14,13,12,0.9)'; ctx.fill(); ctx.strokeStyle = `${accent}99`; ctx.lineWidth = player.isTurn ? 3 : 1; ctx.stroke();
  ctx.fillStyle = accent; ctx.font = '700 18px "Microsoft YaHei", sans-serif'; ctx.fillText(player.name, x + 18, y + 30, width - 100);
  ctx.textAlign = 'right'; ctx.fillStyle = '#b9aea0'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText(`${player.isBot ? '摸金客' : player.isGuest ? '游客' : '玩家'} · ${player.status}`, x + width - 16, y + 29, width - 110); ctx.textAlign = 'left';
  const stats = [['重量', player.weight, '#caa173'], ['法力', player.magic, '#9bbfea'], ['圣甲虫', player.scarabs, '#9bd176'], ['价值', player.value, '#efc35c']];
  stats.forEach((stat, index) => { const cellWidth = (width - 30) / 4; const cellX = x + 15 + index * cellWidth; ctx.fillStyle = '#908779'; ctx.font = '11px "Microsoft YaHei", sans-serif'; ctx.fillText(stat[0], cellX, y + 55); ctx.fillStyle = stat[2]; ctx.font = '800 21px "Microsoft YaHei", sans-serif'; ctx.fillText(String(stat[1]), cellX, y + 80); });
  roundedRect(ctx, x + 15, y + 92, width - 30, 36, 7); ctx.fillStyle = 'rgba(255,255,255,0.055)'; ctx.fill();
  ctx.fillStyle = '#aaa294'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText(`累计带出 ${player.extractedValue} · 生还 ${player.survivals}墓${player.setBonus ? ` · 日月合璧+${player.setBonus}` : ''}`, x + 27, y + 115, width - 48);
}

function drawTombMenu(ctx, view) {
  const scene = view.tombScene; drawSceneHeader(ctx, view, '#d7a84f');
  roundedRect(ctx, 54, 126, 1092, 650, 18); ctx.fillStyle = 'rgba(20,14,10,0.86)'; ctx.fill(); ctx.strokeStyle = 'rgba(215,168,79,0.48)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#d7a84f'; ctx.font = '800 43px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(scene.mode === 'waiting' ? '摸金队集结中' : '三重诅咒之墓', 600, 210); ctx.textAlign = 'left';
  drawTombIcon(ctx, 'crown', 600, 322, 118, '#d7a84f');
  const rules = scene.mode === 'waiting' ? scene.players.map((player, index) => `${index + 1}号席 · ${player.name}`) : ['每墓 8 轮 · 每轮 5 宝 4 取', '重量第一淘汰 · 法力第一淘汰', '法力低于圣甲虫者淘汰', '常规价值回收 · 耐久累计排名'];
  rules.forEach((line, index) => { const x = 180 + (index % 2) * 470; const y = 438 + Math.floor(index / 2) * 84; roundedRect(ctx, x, y, 410, 58, 10); ctx.fillStyle = 'rgba(215,168,79,0.1)'; ctx.fill(); ctx.fillStyle = index < 2 ? '#f1d28c' : '#c9bdac'; ctx.font = '700 17px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(line, x + 205, y + 36, 382); }); ctx.textAlign = 'left';
  ctx.fillStyle = '#cbbda8'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(scene.lastAction, 600, 660, 940); ctx.fillStyle = '#82d5d0'; ctx.fillText(scene.help.join('   ·   '), 600, 716, 1020); ctx.textAlign = 'left';
}

function drawTombDraft(ctx, view) {
  const scene = view.tombScene; drawSceneHeader(ctx, view, '#d7a84f');
  roundedRect(ctx, 42, 110, 1116, 312, 14); ctx.fillStyle = 'rgba(18,13,10,0.88)'; ctx.fill(); ctx.strokeStyle = 'rgba(215,168,79,0.48)'; ctx.stroke();
  const cardCount = Math.min(5, scene.treasures.length || scene.poolSize || 5); const gap = 16; const cardWidth = cardCount === 4 ? 252 : 202; const totalWidth = cardCount * cardWidth + Math.max(0, cardCount - 1) * gap; const startX = (1200 - totalWidth) / 2;
  scene.treasures.forEach((item, index) => drawTombTreasure(ctx, item, startX + index * (cardWidth + gap), 128, cardWidth, 276));
  const order = scene.order.map((name, index) => `${index + 1}.${name}`).join('  →  '); ctx.fillStyle = '#d7a84f'; ctx.font = '700 15px "Microsoft YaHei", sans-serif'; ctx.fillText(`本轮候选${cardCount}件 · 顺位  ${order}${scene.swallowed ? `  ·  古墓吞噬：${scene.swallowed.name}` : ''}`, 62, 451, 900);
  ctx.textAlign = 'right'; ctx.fillStyle = scene.secondsRemaining > 0 ? '#82d5d0' : '#ef8d7f'; ctx.fillText(`${scene.currentName} · ${scene.secondsRemaining}秒`, 1138, 451, 280); ctx.textAlign = 'left';
  scene.players.forEach((player, index) => drawTombPlayer(ctx, player, 54 + (index % 2) * 554, 480 + Math.floor(index / 2) * 166, 536, 146));
  roundedRect(ctx, 54, 818, 1092, 46, 10); ctx.fillStyle = 'rgba(12,10,8,0.88)'; ctx.fill(); ctx.fillStyle = '#d9d0c1'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.lastAction, 76, 847, 720); ctx.textAlign = 'right'; ctx.fillStyle = '#82d5d0'; ctx.fillText('.古墓 拿 <序号>', 1124, 847); ctx.textAlign = 'left';
}

function drawTombSettlement(ctx, view) {
  const scene = view.tombScene; drawSceneHeader(ctx, view, '#d7a84f');
  ctx.fillStyle = '#d7a84f'; ctx.font = '800 26px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.mode === 'finished' ? '最终带出总榜' : `第${scene.gameNo}墓 · 三重诅咒`, 58, 137);
  if (scene.settlement) scene.settlement.stages.forEach((stage, index) => { const colors = ['#c6a06e', '#b890e4', '#93c66d']; const y = 162 + index * 92; roundedRect(ctx, 54, y, 1092, 72, 10); ctx.fillStyle = 'rgba(15,12,10,0.9)'; ctx.fill(); ctx.fillStyle = colors[index]; ctx.fillRect(54, y, 7, 72); ctx.fillStyle = colors[index]; ctx.font = '800 18px "Microsoft YaHei", sans-serif'; ctx.fillText(`${index + 1}  ${stage.name}`, 82, y + 29); ctx.fillStyle = '#c9c0b4'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(stage.detail, 82, y + 54, 1028); });
  if (scene.mode === 'finished' && scene.ranking.length) {
    scene.ranking.forEach((row, index) => { const y = 458 + index * 82; const color = index === 0 ? '#efc35c' : index === 1 ? '#aebfd0' : '#9c8468'; roundedRect(ctx, 54, y, 1092, 66, 10); ctx.fillStyle = 'rgba(16,13,11,0.9)'; ctx.fill(); ctx.fillStyle = color; ctx.font = '800 21px "Microsoft YaHei", sans-serif'; ctx.fillText(`#${row.rank}`, 76, y + 40); ctx.fillStyle = '#f3eadb'; ctx.fillText(row.name, 142, y + 40, 270); ctx.fillStyle = '#c8bdad'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText(`累计带出 ${row.value} · 生还 ${row.survivals}墓`, 430, y + 39, 380); ctx.textAlign = 'right'; ctx.fillStyle = row.reward ? '#82d5d0' : '#9b9388'; ctx.fillText(row.reward ? `+${row.reward}币  ${row.affectionDelta >= 0 ? '+' : ''}${row.affectionDelta}好感` : '无金币奖励', 1120, y + 39, 300); ctx.textAlign = 'left'; });
  } else {
    scene.players.forEach((player, index) => drawTombPlayer(ctx, player, 54 + (index % 2) * 554, 458 + Math.floor(index / 2) * 166, 536, 146));
  }
  roundedRect(ctx, 54, 812, 1092, 52, 10); ctx.fillStyle = 'rgba(12,10,8,0.9)'; ctx.fill(); ctx.fillStyle = '#d9d0c1'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.lastAction, 76, 844, 670); ctx.textAlign = 'right'; ctx.fillStyle = '#82d5d0'; ctx.fillText(scene.mode === 'between_games' ? '.古墓 下一墓' : '再次发送 .古墓 返回首页', 1122, 844); ctx.textAlign = 'left';
}

function drawTombScene(ctx, view) {
  const mode = view.tombScene.mode;
  if (mode === 'menu' || mode === 'waiting') drawTombMenu(ctx, view);
  else if (mode === 'playing') drawTombDraft(ctx, view);
  else drawTombSettlement(ctx, view);
}

function bountyTerrainColor(terrain) {
  return ({ P: '#8c9b6a', F: '#3f6b52', H: '#80664c', W: '#3f8294', G: '#9a8960' })[terrain] || '#596963';
}

function drawBountyMapMarker(ctx, tile, tx, ty, cell) {
  if (tile.enemyCount > 0) {
    const downed = Math.min(tile.enemyCount, Math.max(0, tile.downedEnemyCount || 0)); const standing = tile.enemyCount - downed; const baseX = tx + cell / 2; const cy = ty + cell / 2; const radius = Math.max(7, cell * (standing && downed ? 0.18 : 0.24)); ctx.save();
    if (standing > 0) { const cx = baseX - (downed ? radius * 0.72 : 0); ctx.fillStyle = 'rgba(52,10,13,0.9)'; ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#ff715f'; ctx.lineWidth = 3; ctx.stroke(); ctx.beginPath(); ctx.moveTo(cx - radius - 4, cy); ctx.lineTo(cx - radius + 1, cy); ctx.moveTo(cx + radius - 1, cy); ctx.lineTo(cx + radius + 4, cy); ctx.moveTo(cx, cy - radius - 4); ctx.lineTo(cx, cy - radius + 1); ctx.moveTo(cx, cy + radius - 1); ctx.lineTo(cx, cy + radius + 4); ctx.stroke(); ctx.fillStyle = '#ffd0c7'; ctx.font = '800 10px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(standing > 1 ? String(standing) : '敌', cx, cy + 4); }
    if (downed > 0) { const cx = baseX + (standing ? radius * 0.72 : 0); ctx.translate(cx, cy); ctx.rotate(Math.PI / 4); ctx.fillStyle = 'rgba(33,31,34,0.94)'; ctx.fillRect(-radius, -radius, radius * 2, radius * 2); ctx.strokeStyle = '#c5b5ba'; ctx.lineWidth = 3; ctx.strokeRect(-radius, -radius, radius * 2, radius * 2); ctx.rotate(-Math.PI / 4); ctx.fillStyle = '#f0e5e8'; ctx.font = '800 10px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(downed > 1 ? String(downed) : '倒', 0, 4); ctx.translate(-cx, -cy); }
    ctx.textAlign = 'left'; ctx.restore();
  }
  if (tile.marker === 'self') { ctx.fillStyle = '#55e3d0'; ctx.beginPath(); ctx.arc(tx + cell / 2, ty + cell / 2, Math.max(7, cell * 0.25), 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#e2fff4'; ctx.lineWidth = 2; ctx.stroke(); }
  else if (tile.marker === 'ally') { ctx.fillStyle = '#79b8ff'; ctx.beginPath(); ctx.arc(tx + cell / 2, ty + cell / 2, Math.max(6, cell * 0.2), 0, Math.PI * 2); ctx.fill(); }
}

function drawBountyMap(ctx, scene, x, y, size, privateView) {
  const width = Math.max(1, scene.width || 13); const height = Math.max(1, scene.height || 13); const cell = Math.floor(Math.min(size / width, size / height));
  const mapW = width * cell; const mapH = height * cell;
  roundedRect(ctx, x - 12, y - 12, mapW + 24, mapH + 24, 12); ctx.fillStyle = 'rgba(5,12,13,0.86)'; ctx.fill(); ctx.strokeStyle = 'rgba(214,177,91,0.65)'; ctx.lineWidth = 2; ctx.stroke();
  scene.cells.forEach((tile) => {
    const tx = x + tile.x * cell; const ty = y + tile.y * cell;
    ctx.fillStyle = bountyTerrainColor(tile.terrain); ctx.globalAlpha = 0.88; ctx.fillRect(tx, ty, cell - 1, cell - 1); ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(240,245,227,0.22)'; ctx.lineWidth = 1; ctx.strokeRect(tx, ty, cell, cell);
    if (tile.bossArea) { ctx.fillStyle = 'rgba(142,35,35,0.24)'; ctx.fillRect(tx + 1, ty + 1, cell - 2, cell - 2); }
    if (tile.exit) { ctx.strokeStyle = '#ffd66e'; ctx.lineWidth = 3; ctx.strokeRect(tx + 4, ty + 4, cell - 8, cell - 8); ctx.fillStyle = '#ffe7a1'; ctx.font = '700 13px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('撤', tx + cell / 2, ty + cell / 2 + 5); ctx.textAlign = 'left'; }
    if (tile.clue) { const cx = tx + cell / 2; const cy = ty + cell / 2; ctx.save(); ctx.translate(cx, cy); ctx.rotate(Math.PI / 4); ctx.fillStyle = 'rgba(25,20,12,0.88)'; ctx.fillRect(-11, -11, 22, 22); ctx.strokeStyle = '#ffd66e'; ctx.lineWidth = 3; ctx.strokeRect(-11, -11, 22, 22); ctx.restore(); ctx.fillStyle = '#ffe7a1'; ctx.font = '800 12px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('线', cx, cy + 4); ctx.textAlign = 'left'; }
    if (tile.landmark && tile.x % 3 === 0 && tile.y % 3 === 0) { ctx.fillStyle = 'rgba(255,240,185,0.78)'; ctx.font = '10px "Microsoft YaHei", sans-serif'; ctx.fillText(tile.landmark.slice(0, 3), tx + 3, ty + 13, cell - 6); }
    if (tile.known) { ctx.strokeStyle = 'rgba(255,225,127,0.82)'; ctx.lineWidth = 2; ctx.strokeRect(tx + 2, ty + 2, cell - 5, cell - 5); }
    if (tile.event) { const cx = tx + cell - 10; const cy = ty + 10; ctx.save(); ctx.translate(cx, cy); ctx.rotate(Math.PI / 4); ctx.fillStyle = tile.event === 'relic' ? '#c89cff' : tile.event === 'nest' || tile.event === 'bell' ? '#ef8d7f' : '#ffd66e'; ctx.fillRect(-8, -8, 16, 16); ctx.restore(); ctx.fillStyle = '#172022'; ctx.font = '800 10px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(tile.eventMarker || '?', cx, cy + 4, 13); ctx.textAlign = 'left'; }
    if (tile.monster) { const cx = tx + 11; const cy = ty + cell - 11; ctx.beginPath(); ctx.arc(cx, cy, 9, 0, Math.PI * 2); ctx.fillStyle = tile.monster === 'armored' ? '#b9b5a8' : tile.monster === 'waterdevil' ? '#67bed0' : tile.monster === 'hound' ? '#df7180' : '#c48e63'; ctx.fill(); ctx.strokeStyle = '#2b1715'; ctx.lineWidth = 2; ctx.stroke(); ctx.fillStyle = '#211715'; ctx.font = '800 10px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('怪', cx, cy + 4); ctx.textAlign = 'left'; }
  });
  const bossTiles = scene.cells.filter((tile) => tile.bossArea);
  if (bossTiles.length) {
    const minX = Math.min(...bossTiles.map((tile) => tile.x)); const maxX = Math.max(...bossTiles.map((tile) => tile.x)); const minY = Math.min(...bossTiles.map((tile) => tile.y)); const maxY = Math.max(...bossTiles.map((tile) => tile.y)); const bx = x + minX * cell; const by = y + minY * cell; const bw = (maxX - minX + 1) * cell; const bh = (maxY - minY + 1) * cell;
    ctx.save(); ctx.setLineDash([8, 5]); ctx.strokeStyle = '#ff715f'; ctx.lineWidth = 4; ctx.strokeRect(bx + 2, by + 2, bw - 4, bh - 4); ctx.setLineDash([]); roundedRect(ctx, bx + 7, by + 7, Math.min(108, bw - 14), 24, 5); ctx.fillStyle = 'rgba(57,12,13,0.9)'; ctx.fill(); ctx.fillStyle = '#ffb19f'; ctx.font = '800 12px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('BOSS活动范围', bx + 7 + Math.min(108, bw - 14) / 2, by + 24, Math.min(98, bw - 24)); ctx.textAlign = 'left'; ctx.restore();
  }
  scene.cells.forEach((tile) => { if (tile.marker || tile.enemyCount > 0) drawBountyMapMarker(ctx, tile, x + tile.x * cell, y + tile.y * cell, cell); });
  ctx.fillStyle = '#cddbd1'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; for (let col = 0; col < width; col++) ctx.fillText(String.fromCharCode(65 + col), x + col * cell + cell / 2, y - 17); ctx.textAlign = 'right'; for (let row = 0; row < height; row++) ctx.fillText(String(row + 1), x - 18, y + row * cell + cell / 2 + 4); ctx.textAlign = 'left';
  return { width: mapW, height: mapH };
}

function drawBountyPlayerCard(ctx, player, x, y, width, height) {
  const accent = player.bounty ? '#ffd66e' : player.status === '倒地' ? '#df7180' : player.status === '死亡' ? '#76746e' : player.teamId % 2 ? '#7fc7b7' : '#a9bfe4';
  roundedRect(ctx, x, y, width, height, 10); ctx.fillStyle = 'rgba(12,17,18,0.9)'; ctx.fill(); ctx.strokeStyle = `${accent}aa`; ctx.lineWidth = player.bounty ? 3 : 1.5; ctx.stroke();
  ctx.fillStyle = accent; ctx.font = '700 15px "Microsoft YaHei", sans-serif'; ctx.fillText(`${player.name}${player.isBot ? ' · Bot' : player.isGuest ? ' · 游客' : ''}`, x + 14, y + 23, width - 86); ctx.textAlign = 'right'; ctx.fillText(`Lv${player.level}`, x + width - 13, y + 23, 54); ctx.textAlign = 'left';
  ctx.fillStyle = '#d7e2dc'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText(`队${player.teamId || '-'} · ${player.status} · 技能点${Math.floor(player.skillPoints || 5)}`, x + 14, y + 43, width - 28);
  if (player.pos) ctx.fillText(`位置 ${player.pos} · HP ${Math.floor(player.hp)}/${Math.floor(player.maxHp)} · 耐力 ${Math.floor(player.stamina)}/3`, x + 14, y + 62, width - 28);
  if (player.weapon) { const loadout = player.weapons && player.weapons.length > 1 ? player.weapons.join(' / ') : player.weapon; ctx.fillText(`${loadout} · 弹${Math.floor(player.ammo)}/${Math.floor(player.reserve)} · 击倒${Math.floor(player.kills || 0)} · 线索${Math.floor(player.clues || 0)}`, x + 14, y + 81, width - 28); }
  const traitText = player.fieldTraits && player.fieldTraits.length ? player.fieldTraits.join('、') : player.fieldTraitCount ? `已获${player.fieldTraitCount}项（私人可见）` : '暂无'; ctx.fillStyle = player.fieldTraitCount ? '#caa7ff' : '#83918c'; ctx.fillText(`地图特质：${traitText}`, x + 14, y + 99, width - 28);
  if (height >= 130 && player.items && player.items.length) { ctx.fillStyle = '#d8b779'; ctx.font = '11px "Microsoft YaHei", sans-serif'; ctx.fillText(`装备：${player.items.join('、')}`, x + 14, y + 117, width - 28); }
}

function drawBountyMenuEntries(ctx, scene) {
  roundedRect(ctx, 54, 126, 1092, 650, 18); ctx.fillStyle = 'rgba(10,17,19,0.9)'; ctx.fill(); ctx.strokeStyle = 'rgba(200,149,73,0.65)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#e0b766'; ctx.font = '800 29px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(scene.menuTitle || '猎场资料', 600, 180); ctx.fillStyle = '#aebdb7'; ctx.font = '14px "Microsoft YaHei", sans-serif'; if (scene.menuTotal > 1) ctx.fillText(`第${scene.menuPage}/${scene.menuTotal}页`, 600, 206);
  const entries = scene.menuEntries || []; const columns = entries.length > 6 ? 2 : 1; const gap = 18; const cardWidth = columns === 2 ? 511 : 940; const rows = Math.max(1, Math.ceil(entries.length / columns)); const cardHeight = Math.min(104, Math.floor((478 - Math.max(0, rows - 1) * gap) / rows));
  entries.forEach((entry, index) => { const column = columns === 2 ? index % 2 : 0; const row = columns === 2 ? Math.floor(index / 2) : index; const x = columns === 2 ? 80 + column * (cardWidth + gap) : 130; const y = 226 + row * (cardHeight + gap); roundedRect(ctx, x, y, cardWidth, cardHeight, 10); ctx.fillStyle = entry.disabled ? 'rgba(70,70,70,0.35)' : entry.selected ? 'rgba(200,149,73,0.2)' : 'rgba(255,255,255,0.055)'; ctx.fill(); ctx.strokeStyle = entry.selected ? '#ffd66e' : entry.disabled ? '#6e7370' : 'rgba(255,255,255,0.16)'; ctx.lineWidth = entry.selected ? 2.5 : 1; ctx.stroke(); ctx.fillStyle = entry.disabled ? '#8b918e' : entry.selected ? '#ffd66e' : '#f2f5ef'; ctx.font = '700 17px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'left'; ctx.fillText(entry.title, x + 16, y + 25, cardWidth - 160); ctx.textAlign = 'right'; ctx.fillStyle = entry.selected ? '#ffd66e' : '#82d5d0'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText(entry.tag, x + cardWidth - 15, y + 24, 135); ctx.textAlign = 'left'; ctx.fillStyle = '#cfdbd5'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText(entry.detail, x + 16, y + 51, cardWidth - 32); if (cardHeight >= 82) { ctx.fillStyle = '#98aaa3'; ctx.font = '12px "Microsoft YaHei", sans-serif'; wrapLine(ctx, entry.extra, cardWidth - 32).slice(0, 2).forEach((line, lineIndex) => ctx.fillText(line, x + 16, y + 74 + lineIndex * 17, cardWidth - 32)); } });
  const contentBottom = entries.length ? 226 + (rows - 1) * (cardHeight + gap) + cardHeight : 306;
  const noticeTop = Math.min(704, contentBottom + 22);
  roundedRect(ctx, 126, noticeTop, 948, 48, 10); ctx.fillStyle = 'rgba(200,149,73,0.13)'; ctx.fill(); ctx.fillStyle = '#f1dfb8'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; const noticeRows = wrapLine(ctx, scene.menuNotice || '选择一项资料继续。', 900).slice(0, 2); noticeRows.forEach((line, index) => ctx.fillText(line, 600, noticeTop + 20 + index * 18, 900)); ctx.textAlign = 'left';
}

function drawBountyScene(ctx, view) {
  const scene = view.bountyScene; drawSceneHeader(ctx, view, '#c89549');
  if (scene.mode === 'menu') {
    if (scene.menuMode !== 'home' || scene.menuEntries.length) drawBountyMenuEntries(ctx, scene);
    else { roundedRect(ctx, 54, 126, 1092, 650, 18); ctx.fillStyle = 'rgba(10,17,19,0.88)'; ctx.fill(); ctx.strokeStyle = 'rgba(200,149,73,0.65)'; ctx.lineWidth = 2; ctx.stroke(); ctx.fillStyle = '#e0b766'; ctx.font = '800 42px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('赏金对决', 600, 205); ctx.fillStyle = '#d7e1da'; ctx.font = '18px "Microsoft YaHei", sans-serif'; ctx.fillText('13×13猎场 · 随机地图事件 · 独立怪物AI', 600, 245); ctx.textAlign = 'left'; const entries = ['初始5技能点、Lv1；等级=技能点-4', '地图遗物授予高级特质与技能点', '侦查发现异动，站在对应格搜索触发', '怪物在猎人行动后独立追踪与攻击', '枪声、冲刺、警铃会吸引附近怪物', '肉傀儡/水鬼/尖啸者/铁甲虫/血猎犬', '成功带出赏金再获得1技能点', '高级地图特质无法在仓库直接购买']; entries.forEach((line, index) => { roundedRect(ctx, 120 + (index % 2) * 480, 290 + Math.floor(index / 2) * 72, 440, 48, 10); ctx.fillStyle = 'rgba(200,149,73,0.13)'; ctx.fill(); ctx.fillStyle = '#e3d6ba'; ctx.font = '700 15px "Microsoft YaHei", sans-serif'; ctx.fillText(line, 140 + (index % 2) * 480, 320 + Math.floor(index / 2) * 72, 400); }); roundedRect(ctx, 126, 692, 948, 58, 10); ctx.fillStyle = 'rgba(200,149,73,0.13)'; ctx.fill(); ctx.fillStyle = '#f1dfb8'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; wrapLine(ctx, scene.menuNotice || '发送“.赏金 教程 1”查看完整玩法。', 900).slice(0, 2).forEach((line, index) => ctx.fillText(line, 600, 716 + index * 19, 900)); ctx.textAlign = 'left'; }
  } else {
    const map = drawBountyMap(ctx, scene, 62, 182, 560, scene.mode !== 'menu');
    ctx.fillStyle = '#e0b766'; ctx.font = '800 23px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.mapName, 680, 176, 460); ctx.fillStyle = '#cddbd1'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText(`第${scene.round}/${scene.maxRounds}回合 · ${scene.mode === 'waiting' ? '等待猎人' : scene.mode === 'playing' ? '行动同步中' : '对局已结束'}`, 680, 205, 460);
    if (scene.players.length === 1) drawBountyPlayerCard(ctx, scene.players[0], 680, 230, 470, 142);
    else scene.players.forEach((player, index) => drawBountyPlayerCard(ctx, player, 680 + (index % 2) * 245, 230 + Math.floor(index / 2) * 124, 230, 112));
    if (scene.mode === 'finished' && scene.players.length) { roundedRect(ctx, 680, 618, 470, 128, 10); ctx.fillStyle = 'rgba(200,149,73,0.12)'; ctx.fill(); ctx.fillStyle = '#ffd66e'; ctx.font = '700 16px "Microsoft YaHei", sans-serif'; ctx.fillText('终局结算', 700, 646); ctx.fillStyle = '#d7e1da'; ctx.font = '14px "Microsoft YaHei", sans-serif'; (scene.players || []).slice(0, 4).forEach((player, index) => ctx.fillText(`${index + 1}. ${player.name} · Lv${player.level} · ${player.status}${player.bounty ? ' · 赏金' : ''}`, 700, 674 + index * 18, 420)); }
    if (scene.mode === 'playing') { roundedRect(ctx, 680, 618, 470, 128, 10); ctx.fillStyle = 'rgba(200,149,73,0.12)'; ctx.fill(); ctx.fillStyle = '#ffd66e'; ctx.font = '700 16px "Microsoft YaHei", sans-serif'; ctx.fillText('战场情报', 700, 646); ctx.fillStyle = '#d7e1da'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(`${scene.bossArea.length ? 'Boss范围 已锁定' : `线索 ${scene.clues.join('、') || '未生成'}`} · 异动 ${scene.activeEventCount} · 怪物 ${scene.aliveMonsterCount}${scene.weather === 'fog' ? ' · 浓雾中' : ''}`, 700, 674, 425); ctx.fillText(scene.bossArea.length ? '红色虚线=BOSS活动范围；精确位置仍未知' : '金色“线”=公开线索；事件与怪物仍需侦查', 700, 698); ctx.fillText(scene.bossArea.length ? '进入范围继续侦查，确认巢穴所在格' : '抵达线索格 → 线索/搜索 → 揭示Boss范围', 700, 722); }
    roundedRect(ctx, 54, 778, 1092, 56, 10); ctx.fillStyle = 'rgba(7,12,13,0.9)'; ctx.fill(); ctx.fillStyle = '#cddbd1'; const recentLogs = scene.ownLogs.slice(-2);
    if (scene.ownActions.length) { ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText('我的行动已提交，等待本回合统一结算。', 72, 812, 680); }
    else if (recentLogs.length > 1) { ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText(`我的战报：${recentLogs[0]}`, 72, 800, 680); ctx.fillText(recentLogs[1], 136, 820, 616); }
    else { ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(recentLogs.length ? `我的战报：${recentLogs[0]}` : '我的行动：等待提交。', 72, 812, 680); }
    ctx.textAlign = 'right'; ctx.fillStyle = '#8fd7ca'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.help[0] || '.赏金 行动 移动C4|侦查', 1128, 812, 350); ctx.textAlign = 'left';
  }
  if (scene.mode !== 'menu') { ctx.fillStyle = '#d2ddd5'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(view.quote || '未知信息属于猎场的一部分。', 600, 860, 1060); ctx.textAlign = 'left'; }
}

function drawWorkScene(ctx, view) {
  const scene = view.workScene; drawSceneHeader(ctx, view, '#ef8d7f');
  roundedRect(ctx, 58, 200, 1084, 600, 18); ctx.fillStyle = 'rgba(12,20,22,0.88)'; ctx.fill(); ctx.strokeStyle = 'rgba(239,141,127,0.58)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#f7f1e6'; ctx.font = '700 26px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.mode === 'stats' ? '工坊统计' : scene.mode === 'summary' ? '本次工作结算' : scene.mode === 'menu' ? '选择一道题开始工作' : `${scene.typeName} · 第${scene.questionNo || (scene.puzzle ? 1 : 0)}题`, 92, 248);
  ctx.fillStyle = '#c7d1cd'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.fillText(`余额 ${scene.coins} / 发薪上限 ${scene.workLimit} · 200游戏币/小时`, 92, 278);
  const stats = scene.stats || {};
  if (scene.mode === 'summary') {
    const summary = scene.summary || {};
    const cards = [['领取题目', summary.issued || 0], ['完成题目', summary.completed || 0], ['答对', summary.solved || 0], ['未通过', summary.failed || 0], ['跳过', summary.skipped || 0], ['错误提交', summary.wrongAnswers || 0], ['毛报酬', summary.gross || 0], ['实际入账', summary.paid || 0], ['平均难度', Number(summary.averageDifficulty || 0).toFixed(1)]];
    cards.forEach((card, index) => { const x = 92 + (index % 3) * 325; const y = 330 + Math.floor(index / 3) * 125; roundedRect(ctx, x, y, 292, 92, 12); ctx.fillStyle = 'rgba(239,141,127,0.12)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,214,110,0.4)'; ctx.stroke(); ctx.fillStyle = '#a8b6b0'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(card[0], x + 18, y + 27); ctx.fillStyle = '#ffd66e'; ctx.font = '700 29px "Microsoft YaHei", sans-serif'; ctx.fillText(String(card[1]), x + 18, y + 65); });
    ctx.fillStyle = '#dbe4df'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.fillText(`本班用时 ${Math.floor((summary.elapsedMs || 0) / 1000)}秒 · 平均解题耗时 ${summary.averageSolveSeconds || 0}秒`, 92, 740);
  } else if (scene.mode === 'stats') {
    const cards = [['做题数量', stats.questions || 0], ['正确数量', stats.solved || 0], ['最长连对', stats.bestStreak || 0], ['单题最高毛报酬', stats.bestReward || 0], ['实际入账', stats.coinsEarned || 0], ['平均耗时', `${stats.averageSeconds || 0}秒`], ['计算器题数', stats.calculator || 0], ['计算器过关', stats.calculatorSolved || 0], ['专家最高报酬', stats.expertBestReward || 0]];
    cards.forEach((card, index) => { const x = 92 + (index % 3) * 325; const y = 330 + Math.floor(index / 3) * 125; roundedRect(ctx, x, y, 292, 92, 12); ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fill(); ctx.fillStyle = '#a8b6b0'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(card[0], x + 18, y + 27); ctx.fillStyle = '#ffd66e'; ctx.font = '700 29px "Microsoft YaHei", sans-serif'; ctx.fillText(String(card[1]), x + 18, y + 65); });
    ctx.fillStyle = '#dbe4df'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.fillText(`分类：24点 ${stats.math24 || 0}（小数${stats.decimal || 0} / 无解${stats.noSolution || 0}） · 计算器 ${stats.calculator || 0}（过关${stats.calculatorSolved || 0}） · 数独 ${stats.sudoku || 0} · 骑士与无赖 ${stats.knights || 0} · Creek ${stats.creek || 0}`, 92, 615, 1000); ctx.fillText(`专家数独：失败${stats.expertFailed || 0} · 揭示答案${stats.expertRevealed || 0} · 最高难度SE等效${Number(stats.expertBestDifficulty || 0).toFixed(2)}`, 92, 648, 1000);
  } else if (!scene.puzzle) {
    const hints = ['.打工 开始 24点', '.打工 开始 计算器', '.打工 开始 数独', '.打工 开始 Creek', '.打工 统计'];
    hints.forEach((hint, index) => { const x = 92 + (index % 2) * 500; const y = 350 + Math.floor(index / 2) * 72; roundedRect(ctx, x, y, 450, 45, 12); ctx.fillStyle = 'rgba(239,141,127,0.15)'; ctx.fill(); ctx.fillStyle = '#ffe2bb'; ctx.font = '700 17px "Microsoft YaHei", sans-serif'; ctx.fillText(hint, x + 20, y + 29); });
  } else {
      const puzzle = scene.puzzle; ctx.fillStyle = '#ffd66e'; ctx.font = '700 22px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.typeName, 92, 330);
      if (scene.lastResult) {
        roundedRect(ctx, 872, 296, 238, 230, 14); ctx.fillStyle = 'rgba(239,141,127,0.14)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,214,110,0.55)'; ctx.stroke();
        ctx.fillStyle = '#ffd66e'; ctx.font = '700 17px "Microsoft YaHei", sans-serif'; ctx.fillText('上一题结算', 892, 326);
        ctx.fillStyle = '#dce7e1'; ctx.font = '15px "Microsoft YaHei", sans-serif';
        ctx.fillText(`耗时 ${Math.floor((scene.lastResult.durationMs || 0) / 1000)}秒`, 892, 360);
         ctx.fillText(`获得 ${scene.lastResult.reward || 0} 币`, 892, 390);
         ctx.fillText(`难度 ${scene.lastResult.difficulty || '标准'}`, 892, 420);
         if (scene.lastResult.difficultyScore) ctx.fillText(`评分 ${Number(scene.lastResult.difficultyScore).toFixed(1)}`, 892, 438);
         ctx.fillText(scene.lastResult.formal ? '正式工资' : '热身记录', 892, scene.lastResult.difficultyScore ? 468 : 450);
      }
      let y = scene.type === 'sudoku' || scene.type === 'expertSudoku' || scene.type === 'creek' ? 390 : 374;
    if (scene.type === 'math24') { ctx.fillStyle = '#f4f1e8'; ctx.font = '700 34px "Microsoft YaHei", sans-serif'; ctx.fillText(`${(puzzle.numbers || []).join('   ')}   =   ${puzzle.target || 24}`, 110, y); y += 58; ctx.fillStyle = '#bdcbc5'; ctx.font = '17px "Microsoft YaHei", sans-serif'; ctx.fillText(puzzle.noSolution ? '可以提交：无解' : '答案：四个数字各用一次组成目标，可用 x / * / ×', 110, y); }
    else if (scene.type === 'sudoku' || scene.type === 'expertSudoku') {
      const grid = String(puzzle.puzzle || '').padEnd(81, '0'); const cell = 34; const left = 110; const top = y - 30;
      roundedRect(ctx, left - 12, top - 12, cell * 9 + 24, cell * 9 + 24, 10); ctx.fillStyle = 'rgba(240,245,241,0.06)'; ctx.fill();
      for (let row = 0; row < 9; row++) for (let col = 0; col < 9; col++) {
        const value = grid[row * 9 + col]; const x = left + col * cell; const yy = top + row * cell;
        const boxIndex = Math.floor(row / 3) + Math.floor(col / 3);
        ctx.fillStyle = boxIndex % 2 ? 'rgba(255,255,255,0.045)' : 'rgba(255,214,110,0.055)'; ctx.fillRect(x, yy, cell, cell);
        ctx.strokeStyle = 'rgba(220,232,225,0.2)'; ctx.lineWidth = 1; ctx.strokeRect(x, yy, cell, cell);
        if (value !== '0') { ctx.fillStyle = '#edf3ee'; ctx.font = '700 22px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(value, x + cell / 2, yy + 29); ctx.textAlign = 'left'; }
      }
      ctx.strokeStyle = 'rgba(255,214,110,0.92)'; ctx.lineWidth = 3;
      for (let boxRow = 0; boxRow < 3; boxRow++) for (let boxCol = 0; boxCol < 3; boxCol++) {
        ctx.strokeRect(left + boxCol * cell * 3, top + boxRow * cell * 3, cell * 3, cell * 3);
      }
       ctx.fillStyle = '#bdcbc5'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText(`${scene.type === 'expertSudoku' ? `专家题：Sudoku Coach校准 SE≈${Number(scene.difficultyScore || 8.1).toFixed(1)} · ${scene.difficultyTier || 'Beyond Hell (10)'}。` : '粗线分隔九宫格；'}空白格请填入1-9。可交完整81位，或只交${puzzle.blankCount || 0}个空格数字。`, 110, top + cell * 9 + 34); y = top + cell * 9 + 64;
    }
    else if (scene.type === 'knights') { ctx.fillStyle = '#f4f1e8'; ctx.font = '18px "Microsoft YaHei", sans-serif'; (puzzle.statements || []).forEach((line, index) => ctx.fillText(line, 112, y + index * 36)); y += (puzzle.statements || []).length * 36 + 20; ctx.fillStyle = '#ffd66e'; ctx.fillText('答案格式：1T2F3F（允许错误一次；首次错误提示双方人数）', 112, y); }
    else if (scene.type === 'calculator') {
      const boxX = 112; const boxY = y - 32; const boxW = 660; const boxH = 100;
      roundedRect(ctx, boxX, boxY, boxW, boxH, 14); ctx.fillStyle = 'rgba(17,31,34,0.96)'; ctx.fill(); ctx.strokeStyle = '#82d5d0'; ctx.lineWidth = 2; ctx.stroke();
      const portalInfo = puzzle.portal && puzzle.portal[0] ? ` · 传送门 ${puzzle.portal[0]}→${puzzle.portal[1]}` : '';
      const lockInfo = puzzle.lockPosition ? ` · 锁定第${puzzle.lockPosition}位` : '';
      ctx.fillStyle = '#8edbd2'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(`第${puzzle.level || '?'}关 · 剩余步数 ${puzzle.stepsLeft || 0}/${puzzle.stepLimit || 0}${portalInfo}${lockInfo}`, boxX + 22, boxY + 28);
      ctx.fillStyle = '#f4f1e8'; ctx.font = '700 38px Consolas, "Microsoft YaHei", sans-serif'; ctx.textAlign = 'right'; ctx.fillText(String(puzzle.value || '0'), boxX + boxW - 24, boxY + 72); ctx.textAlign = 'left';
      ctx.fillStyle = '#ffd66e'; ctx.font = '700 23px "Microsoft YaHei", sans-serif';
      const storedInfo = puzzle.stored != null ? ` (暂存:${puzzle.stored})` : '';
      ctx.fillText(`目标 ${puzzle.target || 0}${storedInfo}`, boxX + 24, boxY + 72);
      const buttons = puzzle.options || []; const buttonY = boxY + 132; const buttonW = 150; const buttonH = 58;
      buttons.forEach((option, index) => { const bx = 112 + (index % 4) * 168; const by = buttonY + Math.floor(index / 4) * 78; roundedRect(ctx, bx, by, buttonW, buttonH, 10); ctx.fillStyle = option.color || '#db7633'; ctx.fill(); ctx.fillStyle = '#fff7ed'; ctx.font = '700 18px "Microsoft YaHei", sans-serif'; ctx.fillText(`${option.index}. ${option.label}`, bx + 16, by + 35, buttonW - 26); });
      const history = puzzle.history || []; ctx.fillStyle = '#c9d5d1'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(history.length ? `操作记录：${history.map((item) => `${item.option}:${item.after}`).join('  ')}` : '操作记录：尚未按键', 112, buttonY + Math.ceil(buttons.length / 4) * 78 + 18, 980);
      ctx.fillStyle = '#bdcbc5'; ctx.fillText('指令：.打工 按 221122333（连续按键） · 带参按钮输入“按 编号 参数”（如“按 1 2”）', 112, buttonY + Math.ceil(buttons.length / 4) * 78 + 48, 980);
    }
    else {
      const cell = Math.min(44, Math.floor(850 / Math.max(1, puzzle.width)), Math.floor(315 / Math.max(1, puzzle.height))); const boardWidth = puzzle.width * cell; const boardHeight = puzzle.height * cell; const left = 600 - boardWidth / 2; const top = y - 25; const clues = puzzle.clues || [];
      ctx.fillStyle = '#b8c7c1'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText(`${puzzle.height} × ${puzzle.width} · ${puzzle.unique ? '唯一解已校验' : '内部顶点提示'}`, left, top - 18);
      for (let row = 0; row < puzzle.height; row++) for (let col = 0; col < puzzle.width; col++) { const x = left + col * cell; const yy = top + row * cell; ctx.fillStyle = (row + col) % 2 ? 'rgba(71,111,110,0.32)' : 'rgba(57,88,88,0.46)'; ctx.fillRect(x, yy, cell, cell); ctx.strokeStyle = 'rgba(173,218,203,0.38)'; ctx.lineWidth = 1; ctx.strokeRect(x, yy, cell, cell); }
      ctx.strokeStyle = 'rgba(255,214,110,0.9)'; ctx.lineWidth = 3; ctx.strokeRect(left, top, boardWidth, boardHeight);
      ctx.font = `700 ${Math.max(16, Math.min(20, Math.floor(cell * 0.48)))}px "Microsoft YaHei", sans-serif`; ctx.textAlign = 'center';
      for (let row = 1; row < puzzle.height; row++) for (let col = 1; col < puzzle.width; col++) { const x = left + col * cell; const yy = top + row * cell; const line = String(clues[row] || ''); const value = line[col]; ctx.beginPath(); ctx.fillStyle = 'rgba(242,247,238,0.96)'; ctx.arc(x, yy, Math.max(9, Math.min(11, cell * 0.24)), 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#273739'; if (value != null) ctx.fillText(value, x, yy + Math.max(6, cell * 0.17)); }
      ctx.textAlign = 'left'; ctx.fillStyle = '#bdcbc5'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText('圆点只显示内部顶点提示；金色长方形是题目边界。每格写1表示雷，写0表示空。', left, top + boardHeight + 28, Math.max(520, boardWidth)); y = top + boardHeight + 54;
    }
     roundedRect(ctx, 92, 735, 1016, 46, 12); ctx.fillStyle = 'rgba(255,255,255,0.07)'; ctx.fill(); ctx.fillStyle = '#e9eeeb'; ctx.font = '16px "Microsoft YaHei", sans-serif'; const actionHint = scene.type === 'calculator' ? '发送“.打工 按 <按钮序列>”操作' : '发送“.打工 答案 <答案>”提交'; const footer = scene.mode === 'solved' ? '本题已结算 · 发送“.打工 专家数独”挑战下一题' : scene.mode === 'revealed' ? '本题已结束 · 发送“.打工 专家数独”挑战下一题' : `${scene.formal ? '正式' : '热身'} · 难度 ${scene.difficultyLabel || '标准'} · 容错 ${scene.attemptsLeft ? '可用' : '已用尽'} · 已耗时 ${Math.floor(scene.elapsedMs / 1000)}秒 · ${actionHint}`; ctx.fillText(footer, 112, 765, 980);
  }
  ctx.fillStyle = '#cfd9d4'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(view.quote || '题目没有输家，只有下一道题。', 600, 850, 1050); ctx.textAlign = 'left';
}

function drawDemonScene(ctx, view) {
  const scene = view.demonScene; drawSceneHeader(ctx, view, '#d84f63');
  if (!scene || scene.mode === 'menu') {
    ctx.fillStyle = '#f4d6db'; ctx.font = '700 24px "Microsoft YaHei", sans-serif'; ctx.fillText('SpaceAdventure · 恶魔轮盘赌 V3.1', 92, 145);
    if (scene && scene.menuTab === 'wiki') {
      ctx.fillStyle = '#f0a5b0'; ctx.font = '700 18px "Microsoft YaHei", sans-serif'; ctx.fillText('道具', 92, 182); ctx.fillText('符文', 620, 182);
      (scene.items || []).forEach((item, i) => { const y = 208 + i * 39; ctx.fillStyle = '#f4d6db'; ctx.font = '700 15px "Microsoft YaHei", sans-serif'; ctx.fillText(item.name, 100, y); ctx.fillStyle = '#cbd7d1'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText(item.desc, 100, y + 17, 470); });
      (scene.runes || []).forEach((rune, i) => { const y = 216 + i * 58; ctx.fillStyle = '#f4d6db'; ctx.font = '700 15px "Microsoft YaHei", sans-serif'; ctx.fillText(rune.name, 628, y); ctx.fillStyle = '#cbd7d1'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText(rune.desc, 628, y + 20, 470); });
    } else {
      ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.fillStyle = '#d6e0dc'; let y = 186;
      (scene && scene.modes || []).forEach((m) => { ctx.fillStyle = '#f0a5b0'; ctx.fillText(`${m.name}  HP${Array.isArray(m.hp) ? m.hp.join('/') : m.hp}  x${Number(m.multiplier || 1).toFixed(2)}`, 100, y); ctx.fillStyle = '#d6e0dc'; ctx.fillText(m.desc, 315, y, 760); y += 43; });
    }
    ctx.fillStyle = '#c4cfca'; ctx.fillText('指令：.恶魔 人机 [模式] · .恶魔 开房 [模式] · .恶魔 模式 · .恶魔 百科', 100, 730); return;
  }
  ctx.fillStyle = '#f2c1c8'; ctx.font = '700 20px "Microsoft YaHei", sans-serif'; ctx.fillText(`模式：${scene.modeKey || '经典'}  ·  结算倍率 x${Number(scene.modeMultiplier || 1).toFixed(2)}  ·  第${scene.round || 0}轮`, 92, 138);
  ctx.fillStyle = '#dce4de'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.turn ? `当前行动：${scene.turn}` : '等待玩家操作', 92, 166);
  const players = scene.players || []; const cardW = 250; players.forEach((p, i) => { const x = 92 + (i % 2) * 766; const y = 200 + Math.floor(i / 2) * 190; roundedRect(ctx, x, y, cardW, 165, 10); ctx.fillStyle = 'rgba(10,16,18,0.88)'; ctx.fill(); ctx.strokeStyle = p.current ? '#f2c15f' : p.dead ? '#777d7a' : '#d84f63'; ctx.lineWidth = p.current ? 3 : 1.5; ctx.stroke(); ctx.fillStyle = p.dead ? '#8d9691' : '#f5eee9'; ctx.font = '700 18px "Microsoft YaHei", sans-serif'; ctx.fillText(`${p.index}. ${p.name}${p.current ? ' · 行动中' : ''}`, x + 16, y + 28, 218); ctx.fillStyle = p.hp > 0 ? '#df7d8b' : '#767c78'; ctx.fillRect(x + 16, y + 48, 210 * Math.max(0, Math.min(1, p.hp / p.maxHp)), 12); ctx.fillStyle = '#dce4de'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(`HP ${p.hp}/${p.maxHp}  ·  护身符 ${p.amulets}`, x + 16, y + 82); const publicItems = Array.isArray(p.items) ? p.items : []; const itemRows = publicItems.length ? [publicItems.slice(0, 6).join('、'), publicItems.slice(6, 12).join('、')] : ['无道具']; ctx.fillStyle = '#e9c7ce'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText(`道具：${itemRows[0]}`, x + 16, y + 106, 218); if (itemRows[1]) ctx.fillText(itemRows[1], x + 16, y + 124, 218); ctx.fillStyle = '#aebcb5'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText(`伤害 ${p.damage} · 击杀 ${p.kills}`, x + 16, y + 148); });
  roundedRect(ctx, 372, 200, 456, 150, 10); ctx.fillStyle = 'rgba(8,13,15,0.88)'; ctx.fill(); ctx.strokeStyle = '#d84f63'; ctx.stroke(); ctx.fillStyle = '#f2c1c8'; ctx.font = '700 18px "Microsoft YaHei", sans-serif'; ctx.fillText('弹仓', 394, 230); ctx.fillStyle = '#dce4de'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.fillText(`剩余 ${scene.shellCount || 0} 发 · 实弹 ${scene.shellLive || 0} · 空弹 ${scene.shellBlank || 0}`, 394, 264); ctx.fillStyle = '#9eaaa4'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText('弹仓已打乱，仅显示数量，不展示牌序。', 394, 298, 410); if (scene.glassActive && scene.glassResult) { ctx.fillStyle = '#ffd166'; ctx.font = '700 14px "Microsoft YaHei", sans-serif'; ctx.fillText(`放大镜情报：下一发为${scene.glassResult}`, 394, 324, 410); }
  const actionLogs = (scene.logs || []).slice(-24); ctx.fillStyle = '#bdcbc5'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(scene.logTitle || '最近记录', 92, 580); actionLogs.forEach((line, i) => { const column = Math.floor(i / 12); const row = i % 12; ctx.fillStyle = i === actionLogs.length - 1 ? '#f0a5b0' : '#c3cfca'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText(line, 92 + column * 520, 604 + row * 16, 490); });
  ctx.fillStyle = '#d6e0dc'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillText('开枪 自己/对手/序号 · 使用 <道具> [目标] · 购买 <道具> · 盘面 · 认输', 92, 806, 1020);
}

function drawAlchemyCard(ctx, card, x, y, w, h, art) {
  const colors = { SPIRIT: '#b895f5', WATER: '#55bce8', FIRE: '#ef765f', EARTH: '#c99a65', AIR: '#9ed7c5', CONSERVATION: '#f2d06b', DARKSACRIFICE: '#9f83c9', SNATCH: '#e8a85c', ORACLE: '#f5da79', TIMEMACHINE: '#72d4c0' };
  const names = { SPIRIT: '灵魂', WATER: '水', FIRE: '火', EARTH: '土', AIR: '气', CONSERVATION: '守恒', DARKSACRIFICE: '黑暗祭祀', SNATCH: '物质吸取', ORACLE: '神谕配方', TIMEMACHINE: '时间机器' };
  const color = colors[card.attr] || '#b895f5'; roundedRect(ctx, x, y, w, h, 7); ctx.fillStyle = 'rgba(12,15,24,0.95)'; ctx.fill(); ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
  if (art) { ctx.save(); roundedRect(ctx, x + 3, y + 3, w - 6, h - 6, 5); ctx.clip(); ctx.drawImage(art, x + 3, y + 3, w - 6, h - 6); ctx.restore(); }
  ctx.fillStyle = color; ctx.font = `700 ${Math.max(14, Math.floor(h * 0.3))}px "Microsoft YaHei", sans-serif`; ctx.textAlign = 'center'; if (!art) ctx.fillText(names[card.attr] || card.attr, x + w / 2, y + h * 0.58, w - 6); ctx.textAlign = 'left';
}

function drawAlchemyTable(ctx, view, alchemyArt) {
  const table = view.alchemyTable || {}; drawSceneHeader(ctx, view, '#b895f5');
  if (table.status === 'menu') {
    roundedRect(ctx, 78, 170, 1044, 570, 16); ctx.fillStyle = 'rgba(20,16,35,0.82)'; ctx.fill(); ctx.strokeStyle = '#b895f5'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#f5eaff'; ctx.font = '800 34px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('魔幻牌炼金术师', 600, 238); ctx.fillStyle = '#dfd2e9'; ctx.font = '17px "Microsoft YaHei", sans-serif'; ctx.fillText('80张牌 · 7张手牌 · 12轮炼金竞赛', 600, 274); ctx.textAlign = 'left';
    (view.lines || []).forEach((line, i) => { ctx.fillStyle = i === 2 ? '#f2d06b' : '#e7e0eb'; ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.fillText(line, 130, 340 + i * 52, 940); });
    return;
  }
  ctx.fillStyle = '#f0e6ff'; ctx.font = '700 22px "Microsoft YaHei", sans-serif'; ctx.fillText(`第${table.round}/${table.maxRounds}轮 · 当前：${table.current || '—'}`, 70, 126);
  ctx.fillStyle = '#cbbdde'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(`牌堆 ${table.deckCount} · 弃牌 ${table.discardCount}`, 930, 126);
  const players = table.players || []; players.forEach((p, i) => {
    const x = 60 + (i % 2) * 560; const y = 166 + Math.floor(i / 2) * 188; const cardHeight = 180;
    roundedRect(ctx, x, y, 520, cardHeight, 10); ctx.fillStyle = 'rgba(15,13,24,0.88)'; ctx.fill(); ctx.strokeStyle = p.isTurn ? '#f2d06b' : 'rgba(184,149,245,0.45)'; ctx.lineWidth = p.isTurn ? 3 : 1.5; ctx.stroke();
    ctx.fillStyle = p.isTurn ? '#f2d06b' : '#f0e6ff'; ctx.font = '700 18px "Microsoft YaHei", sans-serif'; ctx.fillText(`${p.name}${p.isBot ? ' · AI' : ''}${p.isTurn ? ' · 行动中' : ''}`, x + 16, y + 27);
    ctx.fillStyle = '#d8cbe5'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(`得分 ${p.score} · 手牌 ${p.handCount} · 炼金池 ${p.poolCount}`, x + 16, y + 52);
    // 手牌固定在左侧双行区域，避免物质吸取抽牌后挤出玩家框；逻辑层已按属性顺序整理。
    const hand = p.hand || []; const handAreaW = 292; const handAreaH = 106;
    if (hand.length) {
      // 两行是常态；极端多张手牌时压缩为最多三行，保证永不越出玩家框。
      const rows = hand.length <= 12 ? 2 : 3; const perRow = Math.ceil(hand.length / rows); const gapX = 4; const gapY = 4; const cardW = Math.max(24, Math.min(44, Math.floor((handAreaW - (perRow - 1) * gapX) / perRow))); const cardH = Math.max(27, Math.min(48, Math.floor((handAreaH - (rows - 1) * gapY) / rows)));
      hand.forEach((card, cardIndex) => { const row = Math.floor(cardIndex / perRow); const col = cardIndex % perRow; const rowCount = Math.min(perRow, hand.length - row * perRow); const rowWidth = rowCount * cardW + (rowCount - 1) * gapX; const startX = x + 16 + Math.max(0, (handAreaW - rowWidth) / 2); drawAlchemyCard(ctx, card, startX + col * (cardW + gapX), y + 62 + row * (cardH + gapY), cardW, cardH, alchemyArt && alchemyArt[card.attr]); });
    } else { ctx.fillStyle = '#847695'; ctx.font = '13px "Microsoft YaHei", sans-serif'; ctx.fillText('手牌对其他玩家隐藏', x + 16, y + 98); }
    // 独立右侧区域显示本轮已出，不再覆盖手牌。
    const played = p.played || []; const groups = Array.isArray(p.playedGroups) && p.playedGroups.length ? p.playedGroups : (played.length ? [played] : []);
    ctx.fillStyle = '#f2d06b'; ctx.font = '700 12px "Microsoft YaHei", sans-serif'; ctx.fillText('本轮已出', x + 326, y + 73);
    if (groups.length) {
      const visibleGroups = groups.length > 2 ? [groups[0], groups.slice(1).reduce((all, group) => all.concat(group || []), [])] : groups;
      visibleGroups.slice(0, 2).forEach((group, groupIndex) => {
        const labelY = y + 82 + groupIndex * 31; const cardsY = labelY + 3; const rawCards = Array.isArray(group) ? group : [];
        const cardEntries = groupIndex === 0 ? rawCards.slice(0, 16).map((card) => ({ card, count: 1 })) : Object.keys(rawCards.reduce((counts, card) => { if (card && card.attr) { if (!counts[card.attr]) counts[card.attr] = { card, count: 0 }; counts[card.attr].count += 1; } return counts; }, {})).map((attr) => rawCards.reduce((counts, card) => { if (card && card.attr) { if (!counts[card.attr]) counts[card.attr] = { card, count: 0 }; counts[card.attr].count += 1; } return counts; }, {})[attr]);
        const groupLabel = groupIndex === 0 ? '第1次' : (groups.length > 2 ? `第2次+后续${Math.max(1, (p.playedGroupCount || groups.length) - 2)}次` : '第2次');
        ctx.fillStyle = '#cbbdde'; ctx.font = '10px "Microsoft YaHei", sans-serif'; ctx.fillText(groupLabel, x + 318, labelY);
        const availableW = 196; const gap = 2; const cardW = cardEntries.length ? Math.max(16, Math.min(36, Math.floor((availableW - (cardEntries.length - 1) * gap) / cardEntries.length))) : 20; const cardH = 27;
        cardEntries.forEach((entry, j) => { const cardX = x + 318 + j * (cardW + gap); drawAlchemyCard(ctx, entry.card, cardX, cardsY, cardW, cardH, alchemyArt && alchemyArt[entry.card.attr]); if (entry.count > 1) { ctx.fillStyle = 'rgba(8,8,12,0.9)'; ctx.fillRect(cardX + Math.max(0, cardW - 18), cardsY + 13, 18, 14); ctx.fillStyle = '#ffffff'; ctx.font = '700 9px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`x${entry.count}`, cardX + cardW - 9, cardsY + 23, 18); ctx.textAlign = 'left'; } });
        if (!cardEntries.length) { ctx.fillStyle = '#847695'; ctx.font = '11px "Microsoft YaHei", sans-serif'; ctx.fillText('暂无', x + 360, cardsY + 22); }
      });
    } else { ctx.fillStyle = '#847695'; ctx.font = '12px "Microsoft YaHei", sans-serif'; ctx.fillText('暂无', x + 326, y + 98); }
    ctx.fillStyle = '#bdaecd'; ctx.font = '11px "Microsoft YaHei", sans-serif'; ctx.fillText(p.lastAction || '等待行动', x + 16, y + 172, 480);
  });
  if (table.status === 'finished' && table.ranking && table.ranking.length) {
    roundedRect(ctx, 60, 545, 1080, 195, 12); ctx.fillStyle = 'rgba(20,16,35,0.92)'; ctx.fill(); ctx.strokeStyle = '#f2d06b'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#f2d06b'; ctx.font = '800 28px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('炼金竞赛 · 最终排名', 600, 584);
    table.ranking.forEach((row, index) => { const x = 96 + index * 260; ctx.fillStyle = index === 0 ? '#ffd86b' : '#eadff2'; ctx.font = '800 22px "Microsoft YaHei", sans-serif'; ctx.fillText(`#${row.rank} ${row.name}`, x + 110, 630); ctx.fillStyle = '#ffffff'; ctx.font = '700 25px "Microsoft YaHei", sans-serif'; ctx.fillText(`${row.score} 分`, x + 110, 666); ctx.fillStyle = row.coinReward > 0 ? '#82d5c0' : '#bd9fab'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(`${row.coinReward >= 0 ? '+' : ''}${row.coinReward} 币  ${row.affectionDelta >= 0 ? '+' : ''}${row.affectionDelta} 好感`, x + 110, 695); });
    ctx.textAlign = 'left';
  } else {
    const notice = table.poolClearNotice || '';
    if (notice) { roundedRect(ctx, 60, 538, 1080, 30, 7); ctx.fillStyle = 'rgba(105,73,145,0.78)'; ctx.fill(); ctx.strokeStyle = '#f2d06b'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.fillStyle = '#fff1b8'; ctx.font = '700 13px "Microsoft YaHei", sans-serif'; ctx.fillText(notice, 82, 558, 1040); }
    const logY = notice ? 576 : 560;
    roundedRect(ctx, 60, logY, 1080, 105, 8); ctx.fillStyle = 'rgba(20,16,35,0.85)'; ctx.fill(); ctx.fillStyle = '#e4d9ee'; ctx.font = '13px "Microsoft YaHei", sans-serif'; (table.logs || []).slice(-6).forEach((line, i) => ctx.fillText(line, 82, logY + 25 + i * 17, 1040));
    const quoteY = notice ? 706 : 690;
    roundedRect(ctx, 60, quoteY, 1080, 52, 8); ctx.fillStyle = 'rgba(184,149,245,0.12)'; ctx.fill(); ctx.fillStyle = '#f2d06b'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.fillText(view.quote || '选牌 1,3 · 选牌 Ax3 · 选牌 FFF · 使用神谕配方(O) · 结束。', 82, quoteY + 32, 1040);
  }
}

function drawCthulhudleScene(ctx, view) {
  const scene = view.cthulhudleScene || {};
  const width = 1200;
  const height = 900;

  // Background overlay (Dark Cthulhu Eldritch Tint)
  ctx.fillStyle = 'rgba(7, 14, 12, 0.92)';
  ctx.fillRect(0, 0, width, height);

  // Decorative Eldritch border
  roundedRect(ctx, 30, 24, 1140, 852, 16);
  ctx.strokeStyle = 'rgba(46, 204, 140, 0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Header Title
  ctx.fillStyle = '#2de296';
  ctx.font = '800 30px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('克一把 · 克苏鲁神话猜猜乐', 60, 68);

  // Subtitle / Mode
  const modeTag = scene.mode === 'multi' ? '【多人接力模式】' : '【单人推导模式】';
  ctx.fillStyle = '#a2b7b0';
  ctx.font = '600 15px "Microsoft YaHei", sans-serif';
  ctx.fillText(`${modeTag} 寻找系统隐藏的旧日神话实体 · 最多 8 次猜测`, 60, 96);

  // 8 Attempts Indicator Circles
  const maxGuesses = scene.maxGuesses || 8;
  const currentGuesses = Array.isArray(scene.guesses) ? scene.guesses : [];
  const guessCount = currentGuesses.length;
  const isFinished = scene.status === 'finished';
  const isWin = scene.isWin;

  const dotStartX = 720;
  const dotY = 70;
  const dotGap = 22;
  for (let i = 0; i < maxGuesses; i++) {
    const cx = dotStartX + i * dotGap;
    ctx.beginPath();
    ctx.arc(cx, dotY, 7, 0, Math.PI * 2);
    if (i < guessCount) {
      if (i === guessCount - 1 && isWin) {
        ctx.fillStyle = '#2de296';
      } else {
        ctx.fillStyle = '#e59b24';
      }
      ctx.fill();
    } else {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  // Legend at top right (Vector dots to avoid emoji tofu boxes)
  const legItems = [
    { label: '正确', color: '#2de296' },
    { label: '接近', color: '#f59e0b' },
    { label: '差异', color: '#9ca3af' },
    { label: '↑↓ 数值方向', color: '#e5e7eb', isText: true }
  ];
  let legX = 810;
  legItems.forEach((item) => {
    if (item.isText) {
      ctx.fillStyle = item.color;
      ctx.font = '700 13px "Microsoft YaHei", sans-serif';
      ctx.fillText(item.label, legX, 98);
      legX += 90;
    } else {
      ctx.beginPath();
      ctx.arc(legX + 6, 94, 5, 0, Math.PI * 2);
      ctx.fillStyle = item.color;
      ctx.fill();
      ctx.fillStyle = '#d1d5db';
      ctx.font = '600 13px "Microsoft YaHei", sans-serif';
      ctx.fillText(item.label, legX + 16, 98);
      legX += 62;
    }
  });

  // Table Structure
  const tableX = 50;
  const tableY = 126;
  const tableW = 1100;
  const colDefs = [
    { key: 'name', label: '中文名称', width: 220 },
    { key: 'category', label: '种类', width: 190 },
    { key: 'siz', label: '7版体型', width: 170 },
    { key: 'db', label: 'DB加值', width: 160 },
    { key: 'sc', label: '理智损失', width: 200 },
    { key: 'mov', label: '移动', width: 160 }
  ];

  // Header Row
  roundedRect(ctx, tableX, tableY, tableW, 40, 8);
  ctx.fillStyle = 'rgba(16, 28, 25, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(46, 204, 140, 0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  let curX = tableX;
  colDefs.forEach((col) => {
    ctx.fillStyle = '#bce6d7';
    ctx.font = '700 15px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(col.label, curX + col.width / 2, tableY + 26);
    curX += col.width;
  });
  ctx.textAlign = 'left';

  // Render Guess Rows (up to 8 rows)
  const rowH = 48;
  const rowGap = 8;
  const startRowY = tableY + 48;

  for (let r = 0; r < maxGuesses; r++) {
    const rowY = startRowY + r * (rowH + rowGap);
    const guessRow = currentGuesses[r];

    if (!guessRow) {
      // Empty slot placeholder
      roundedRect(ctx, tableX, rowY, tableW, rowH, 6);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.font = '600 14px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`第 ${r + 1} 次猜测`, tableX + tableW / 2, rowY + 29);
      ctx.textAlign = 'left';
      continue;
    }

    let cellX = tableX;
    colDefs.forEach((col) => {
      const cellData = guessRow[col.key] || { text: '-', match: 'gray', arrow: 'none' };
      const cellW = col.width;

      // Color mapping
      let fillCol = 'rgba(75, 70, 82, 0.85)';
      let borderCol = 'rgba(255, 255, 255, 0.18)';
      if (cellData.match === 'green') {
        fillCol = 'rgba(28, 140, 77, 0.9)';
        borderCol = '#2de296';
      } else if (cellData.match === 'yellow') {
        fillCol = 'rgba(196, 114, 10, 0.9)';
        borderCol = '#f59e0b';
      }

      roundedRect(ctx, cellX + 3, rowY, cellW - 6, rowH, 6);
      ctx.fillStyle = fillCol;
      ctx.fill();
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Text with arrow
      let text = String(cellData.text || '').trim();
      if (cellData.arrow === 'up') text += ' ↑';
      else if (cellData.arrow === 'down') text += ' ↓';

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 14px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(text, cellX + cellW / 2, rowY + 30, cellW - 14);
      cellX += cellW;
    });
    ctx.textAlign = 'left';
  }

  // Bottom Banner / Action Panel
  const bannerY = startRowY + maxGuesses * (rowH + rowGap) + 12;
  const bannerH = 110;
  roundedRect(ctx, tableX, bannerY, tableW, bannerH, 10);

  if (isFinished) {
    if (isWin) {
      ctx.fillStyle = 'rgba(20, 80, 48, 0.85)';
      ctx.fill();
      ctx.strokeStyle = '#2de296';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#2de296';
      ctx.font = '800 22px "Microsoft YaHei", sans-serif';
      ctx.fillText(`【挑战成功】恭喜猜对！目标实体就是【${scene.targetName || ''}】！`, tableX + 24, bannerY + 38);

      ctx.fillStyle = '#e4f5ee';
      ctx.font = '15px "Microsoft YaHei", sans-serif';
      const remaining = maxGuesses - guessCount;
      const coins = scene.rewardCoins != null ? scene.rewardCoins : remaining * 10;
      ctx.fillText(`获得奖励：+${coins} 游戏币（10 × ${remaining}次） · 好感度 +5！  发送“.克一把”开启新局`, tableX + 24, bannerY + 76);
    } else {
      ctx.fillStyle = 'rgba(75, 20, 24, 0.85)';
      ctx.fill();
      ctx.strokeStyle = '#f87171';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#ff8888';
      ctx.font = '800 22px "Microsoft YaHei", sans-serif';
      ctx.fillText(`【挑战失败】8次猜测耗尽！正确答案是：【${scene.targetName || ''}】（${scene.targetCategory || ''}）`, tableX + 24, bannerY + 38);

      ctx.fillStyle = '#fce7e7';
      ctx.font = '15px "Microsoft YaHei", sans-serif';
      ctx.fillText(`扣除 100 游戏币惩罚 · 好感度 -10。 不要气馁，发送“.克一把”开启新局重新挑战！`, tableX + 24, bannerY + 76);
    }
  } else {
    ctx.fillStyle = 'rgba(12, 22, 20, 0.85)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(46, 204, 140, 0.3)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const remaining = maxGuesses - guessCount;
    if (scene.pendingChoices && scene.pendingChoices.length > 0) {
      if (scene.pendingChoices.length === 1) {
        ctx.fillStyle = '#f59e0b';
        ctx.font = '700 18px "Microsoft YaHei", sans-serif';
        ctx.fillText(`🤔 匹配建议：你是不是想猜【${scene.pendingChoices[0]}】？（不扣除猜测次数）`, tableX + 24, bannerY + 38, tableW - 48);

        ctx.fillStyle = '#bce6d7';
        ctx.font = '14px "Microsoft YaHei", sans-serif';
        ctx.fillText(`回复“.克一把 是”或点击下方按钮确认，或直接输入其它生物名。`, tableX + 24, bannerY + 76);
      } else {
        ctx.fillStyle = '#f59e0b';
        ctx.font = '700 18px "Microsoft YaHei", sans-serif';
        const choicesSummary = scene.pendingChoices.slice(0, 4).map((c, i) => `${i + 1}.${c}`).join('  ');
        ctx.fillText(`🔍 检索到多个候选：${choicesSummary}${scene.pendingChoices.length > 4 ? ' 等' : ''}（不扣除次数）`, tableX + 24, bannerY + 38, tableW - 48);

        ctx.fillStyle = '#bce6d7';
        ctx.font = '14px "Microsoft YaHei", sans-serif';
        ctx.fillText(`请回复序号（如“.克一把 1”）或点击按钮选择目标生物，亦可直接输入全名。`, tableX + 24, bannerY + 76);
      }
    } else {
      ctx.fillStyle = '#f3f7f5';
      ctx.font = '700 18px "Microsoft YaHei", sans-serif';
      ctx.fillText(`剩余 ${remaining} 次猜测机会  ${scene.lastAction ? '· ' + scene.lastAction : ''}`, tableX + 24, bannerY + 38, tableW - 48);

      ctx.fillStyle = '#83bba8';
      ctx.font = '14px "Microsoft YaHei", sans-serif';
      ctx.fillText(`发送“.克一把 猜 <生物名称>”继续推导  |  发送“.克一把 放弃”认输揭晓答案`, tableX + 24, bannerY + 76);
    }
  }

  // Footer branding
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.font = '14px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('骰娘好感度 · 小游戏合集 · 克一把', 1140, 874);
  ctx.textAlign = 'left';
}

function drawStoreScene(ctx, view) {
  const scene = view.storeScene || {};
  const user = scene.user || {};
  const models = Array.isArray(scene.models) ? scene.models : [];
  const promptItem = scene.promptItem || {};
  const instructions = Array.isArray(scene.instructions) ? scene.instructions : [];
  const baseWidth = 1200;
  const baseHeight = 900;
  const accent = '#f3c969';

  // 1. Dark atmospheric backdrop overlay
  ctx.fillStyle = 'rgba(10, 15, 20, 0.92)';
  ctx.fillRect(0, 0, baseWidth, baseHeight);

  // Radial illumination top
  const radialTop = ctx.createRadialGradient(600, 0, 50, 600, 0, 500);
  radialTop.addColorStop(0, 'rgba(243, 201, 105, 0.16)');
  radialTop.addColorStop(1, 'rgba(243, 201, 105, 0)');
  ctx.fillStyle = radialTop;
  ctx.fillRect(0, 0, baseWidth, 500);

  // Radial illumination bottom right
  const radialBottom = ctx.createRadialGradient(1000, 800, 50, 1000, 800, 450);
  radialBottom.addColorStop(0, 'rgba(45, 212, 191, 0.10)');
  radialBottom.addColorStop(1, 'rgba(45, 212, 191, 0)');
  ctx.fillStyle = radialBottom;
  ctx.fillRect(0, 400, baseWidth, 500);

  // 2. Outer boundary frames
  roundedRect(ctx, 36, 24, 1128, 852, 16);
  ctx.strokeStyle = 'rgba(243, 201, 105, 0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();

  roundedRect(ctx, 42, 30, 1116, 840, 12);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // 3. Header Section (Y: 42 .. 124)
  ctx.save();
  ctx.fillStyle = accent;
  ctx.fillRect(58, 48, 6, 54);

  // Shop Badge Pill
  roundedRect(ctx, 76, 50, 64, 24, 5);
  ctx.fillStyle = 'rgba(243, 201, 105, 0.22)';
  ctx.fill();
  ctx.strokeStyle = '#f3c969';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#f3c969';
  ctx.font = '700 12px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('MALL', 108, 67);
  ctx.textAlign = 'left';

  ctx.fillStyle = '#fff4dc';
  ctx.font = '800 28px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
  ctx.fillText('骰娘好感商城 · LogAI 联动专区', 150, 72, 450);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 14px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
  ctx.fillText('大模型智能分析 · 额外提示词配额 · 骰娘好感实时加持', 76, 97, 520);
  ctx.restore();

  // User Assets HUD Capsule (X: 610, Y: 42, W: 532, H: 66)
  roundedRect(ctx, 610, 42, 532, 66, 12);
  ctx.fillStyle = 'rgba(20, 29, 38, 0.90)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(243, 201, 105, 0.40)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // HUD: Player Nickname & Relation Tag
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 17px "Microsoft YaHei", sans-serif';
  ctx.fillText(user.name || '玩家', 626, 68, 120);

  roundedRect(ctx, 626, 76, 68, 22, 6);
  ctx.fillStyle = 'rgba(244, 114, 182, 0.18)';
  ctx.fill();
  ctx.strokeStyle = '#f472b6';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#f472b6';
  ctx.font = '700 12px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(user.relationName || '普通', 660, 92);
  ctx.textAlign = 'left';

  // HUD: Coins
  drawCoinIcon(ctx, 778, 75, 32);
  ctx.fillStyle = '#f3c969';
  ctx.font = '700 20px "Microsoft YaHei", sans-serif';
  ctx.fillText(Number(user.coins || 0).toLocaleString(), 800, 77, 120);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 12px "Microsoft YaHei", sans-serif';
  ctx.fillText('游戏币', 800, 93);

  // HUD: Affection
  drawHeartIcon(ctx, 946, 62, 26, '#fb7185');
  ctx.fillStyle = '#fb7185';
  ctx.font = '700 20px "Microsoft YaHei", sans-serif';
  ctx.fillText(String(user.affection || 0), 980, 77, 120);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 12px "Microsoft YaHei", sans-serif';
  ctx.fillText('当前好感', 980, 93);

  // Horizontal separator line
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(58, 124);
  ctx.lineTo(1142, 124);
  ctx.stroke();

  // 4. Main Body: Left Models Showcase (W: 736) & Right Featured Prompt (W: 332)
  const leftX = 58;
  const leftY = 138;
  const leftW = 736;
  const leftH = 572;

  // Left Section Header
  roundedRect(ctx, leftX, leftY, leftW, 36, 6);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.fill();
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 16px "Microsoft YaHei", sans-serif';
  const page = scene.page || view.storePage || 1;
  const totalPages = scene.totalPages || view.storeTotalPages || 1;
  const totalModels = scene.totalModels != null ? scene.totalModels : models.length;
  const pageTag = totalPages > 1 ? ` (第 ${page}/${totalPages} 页 · 共 ${totalModels} 款)` : (totalModels > 0 ? ` (共 ${totalModels} 款)` : '');
  ctx.fillText(`◆ 大模型调用专区${pageTag}`, leftX + 14, leftY + 24);

  // Right pill badge on left section header
  roundedRect(ctx, leftX + leftW - 138, leftY + 6, 126, 24, 6);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.15)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#38bdf8';
  ctx.font = '600 12px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('按次选购 · 附带代号', leftX + leftW - 75, leftY + 22);
  ctx.textAlign = 'left';

  // Grid of models
  const gridY = leftY + 48;
  const gridW = leftW;
  const pageSize = 6;
  const startIndex = (page - 1) * pageSize;
  const displayModels = models.length > 6 ? models.slice(startIndex, startIndex + pageSize) : models;

  if (displayModels.length === 0) {
    roundedRect(ctx, leftX, gridY, gridW, 160, 10);
    ctx.fillStyle = 'rgba(20, 26, 32, 0.6)';
    ctx.fill();
    ctx.fillStyle = '#94a3b8';
    ctx.font = '16px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('暂无在售大模型，可联系骰主通过 .yan 模型 添加', leftX + gridW / 2, gridY + 85);
    ctx.textAlign = 'left';
  } else {
    const cols = 2;
    const colGap = 16;
    const cardW = Math.floor((gridW - colGap) / 2);
    const rows = Math.min(3, Math.ceil(displayModels.length / cols));
    const cardH = rows <= 2 ? 160 : 110;
    const rowGap = rows <= 2 ? 18 : 12;

    displayModels.forEach((m, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      const cx = leftX + c * (cardW + colGap);
      const cy = gridY + r * (cardH + rowGap);
      const isOwned = (m.owned || 0) > 0;

      // Card Background
      roundedRect(ctx, cx, cy, cardW, cardH, 10);
      ctx.fillStyle = isOwned ? 'rgba(22, 34, 42, 0.94)' : 'rgba(18, 24, 30, 0.88)';
      ctx.fill();
      ctx.strokeStyle = isOwned ? 'rgba(45, 212, 191, 0.55)' : 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = isOwned ? 1.5 : 1;
      ctx.stroke();

      // Model Name
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 18px "Microsoft YaHei", sans-serif';
      const cardIdx = m.index != null ? m.index : (startIndex + idx + 1);
      const modelTitle = `${cardIdx}. ${m.modelName}`;
      ctx.fillText(modelTitle, cx + 16, cy + 32, cardW - 130);

      // Code Pill Badge
      const codeText = `[${m.code}]`;
      const badgeW = Math.max(76, ctx.measureText(codeText).width + 16);
      roundedRect(ctx, cx + cardW - badgeW - 14, cy + 14, badgeW, 24, 6);
      ctx.fillStyle = isOwned ? 'rgba(45, 212, 191, 0.2)' : 'rgba(56, 189, 248, 0.15)';
      ctx.fill();
      ctx.strokeStyle = isOwned ? '#2dd4bf' : '#38bdf8';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = isOwned ? '#2dd4bf' : '#38bdf8';
      ctx.font = '700 12px "Consolas", "Courier New", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(codeText, cx + cardW - 14 - badgeW / 2, cy + 30);
      ctx.textAlign = 'left';

      // Price & Affection
      const midY = rows <= 2 ? cy + 68 : cy + 58;
      drawCoinIcon(ctx, cx + 24, midY, 20);
      ctx.fillStyle = '#f3c969';
      ctx.font = '700 16px "Microsoft YaHei", sans-serif';
      ctx.fillText(`${m.price} 币/次`, cx + 40, midY + 5, 100);

      drawHeartIcon(ctx, cx + 158, midY - 10, 20, '#fb7185');
      ctx.fillStyle = '#fb7185';
      ctx.font = '700 15px "Microsoft YaHei", sans-serif';
      ctx.fillText(`+${m.affection} 好感`, cx + 184, midY + 5, 100);

      // Bottom: Ownership & buy guide
      if (rows <= 2) {
        roundedRect(ctx, cx + 14, cy + 96, cardW - 28, 48, 8);
        ctx.fillStyle = isOwned ? 'rgba(45, 212, 191, 0.12)' : 'rgba(255, 255, 255, 0.04)';
        ctx.fill();
        ctx.strokeStyle = isOwned ? 'rgba(45, 212, 191, 0.3)' : 'rgba(255, 255, 255, 0.08)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = isOwned ? '#2dd4bf' : '#94a3b8';
        ctx.font = isOwned ? '700 15px "Microsoft YaHei", sans-serif' : '500 14px "Microsoft YaHei", sans-serif';
        ctx.fillText(isOwned ? `★ 已持有: ${m.owned} 次` : '○ 暂未持有', cx + 26, cy + 125);

        ctx.fillStyle = '#cbd5e1';
        ctx.font = '13px "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`.yan 购买 ${m.code}`, cx + cardW - 26, cy + 125);
        ctx.textAlign = 'left';
      } else {
        ctx.fillStyle = isOwned ? '#2dd4bf' : '#94a3b8';
        ctx.font = '700 14px "Microsoft YaHei", sans-serif';
        ctx.fillText(isOwned ? `★ 已持: ${m.owned} 次` : '○ 未持有', cx + 16, cy + 92);

        ctx.fillStyle = '#64748b';
        ctx.font = '12px "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`.yan 购买 ${m.code}`, cx + cardW - 16, cy + 92);
        ctx.textAlign = 'left';
      }
    });

    if (totalPages > 1) {
      const navY = leftY + leftH - 46;
      roundedRect(ctx, leftX, navY, leftW, 40, 8);
      ctx.fillStyle = 'rgba(20, 26, 32, 0.72)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(243, 201, 105, 0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#f3c969';
      ctx.font = '700 13px "Microsoft YaHei", sans-serif';
      ctx.fillText(`第 ${page} / ${totalPages} 页  ·  共 ${totalModels} 款大模型在售`, leftX + 16, navY + 25);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '12px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'right';
      const navCmds = [];
      if (page > 1) navCmds.push(`.yan 商店 ${page - 1}`);
      if (page < totalPages) navCmds.push(`.yan 商店 ${page + 1}`);
      ctx.fillText(`翻页指令: ${navCmds.join(' 或 ')}`, leftX + leftW - 16, navY + 25);
      ctx.textAlign = 'left';
    } else if (displayModels.length <= 4) {
      const hintY = gridY + 2 * (cardH + rowGap) + 10;
      if (hintY + 44 <= leftY + leftH) {
        roundedRect(ctx, leftX, hintY, leftW, 44, 8);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#94a3b8';
        ctx.font = '13px "Microsoft YaHei", sans-serif';
        ctx.fillText('※ 支持自由扩展：骰主可发送 .yan 模型 添加 <代号> <模型名> <单价> <好感> 上架更多大模型', leftX + 16, hintY + 27);
      }
    }
  }

  // --- Right Section: Featured Prompt Quota Card (W: 332, H: 572) ---
  const rightX = 810;
  const rightY = 138;
  const rightW = 332;
  const rightH = 572;

  roundedRect(ctx, rightX, rightY, rightW, rightH, 14);
  const promptGradient = ctx.createLinearGradient(rightX, rightY, rightX, rightY + rightH);
  promptGradient.addColorStop(0, 'rgba(30, 24, 48, 0.94)');
  promptGradient.addColorStop(1, 'rgba(18, 22, 34, 0.94)');
  ctx.fillStyle = promptGradient;
  ctx.fill();
  ctx.strokeStyle = 'rgba(217, 167, 255, 0.55)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Top Special Banner
  roundedRect(ctx, rightX + 16, rightY + 16, rightW - 32, 34, 6);
  ctx.fillStyle = 'rgba(168, 85, 247, 0.22)';
  ctx.fill();
  ctx.strokeStyle = '#c084fc';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#e9d5ff';
  ctx.font = '700 14px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('★ 独家特权 · LogAI 突破每日限制', rightX + rightW / 2, rightY + 38);
  ctx.textAlign = 'left';

  // Title & Code Tag
  ctx.fillStyle = '#fde047';
  ctx.font = '800 22px "Microsoft YaHei", sans-serif';
  ctx.fillText(promptItem.name || '额外编写配置提示词', rightX + 20, rightY + 84, rightW - 40);

  roundedRect(ctx, rightX + 20, rightY + 98, 108, 24, 6);
  ctx.fillStyle = 'rgba(253, 224, 71, 0.18)';
  ctx.fill();
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#fde047';
  ctx.font = '700 13px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('[代号: 提示词]', rightX + 74, rightY + 115);
  ctx.textAlign = 'left';

  // Description Card
  roundedRect(ctx, rightX + 16, rightY + 136, rightW - 32, 134, 8);
  ctx.fillStyle = 'rgba(10, 14, 22, 0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '14px "Microsoft YaHei", sans-serif';
  const descLines = [
    '【特权说明】',
    'LogAI 每日默认仅限创建 1 个自定义',
    '提示词配置。购买本商品可在当日',
    '额外编写更多配置，超出后自动扣除！'
  ];
  descLines.forEach((line, lIdx) => {
    ctx.fillText(line, rightX + 28, rightY + 164 + lIdx * 25, rightW - 56);
  });

  // Price & Affection Panel
  roundedRect(ctx, rightX + 16, rightY + 284, rightW - 32, 86, 8);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.fill();

  drawCoinIcon(ctx, rightX + 38, rightY + 316, 26);
  ctx.fillStyle = '#f3c969';
  ctx.font = '700 18px "Microsoft YaHei", sans-serif';
  ctx.fillText(`${promptItem.price} 游戏币 / 次`, rightX + 58, rightY + 322);

  drawHeartIcon(ctx, rightX + 26, rightY + 338, 24, '#fb7185');
  ctx.fillStyle = '#fb7185';
  ctx.font = '700 16px "Microsoft YaHei", sans-serif';
  ctx.fillText(`+${promptItem.affection} 好感加持 / 次`, rightX + 58, rightY + 356);

  // Big Current Inventory Status (Dual font: Georgia for number, YaHei for Chinese unit)
  const isPromptOwned = (promptItem.owned || 0) > 0;
  roundedRect(ctx, rightX + 16, rightY + 384, rightW - 32, 100, 10);
  ctx.fillStyle = isPromptOwned ? 'rgba(56, 189, 248, 0.16)' : 'rgba(255, 255, 255, 0.04)';
  ctx.fill();
  ctx.strokeStyle = isPromptOwned ? 'rgba(56, 189, 248, 0.45)' : 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 13px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('当前拥有额外配额', rightX + rightW / 2, rightY + 412);

  const countStr = String(promptItem.owned || 0);
  ctx.font = '800 40px Georgia, serif';
  const numWidth = ctx.measureText(countStr).width;
  ctx.font = '700 20px "Microsoft YaHei", sans-serif';
  const unitWidth = ctx.measureText(' 次').width;
  const totalCountWidth = numWidth + unitWidth;
  const startNumX = rightX + (rightW - totalCountWidth) / 2;

  ctx.textAlign = 'left';
  ctx.font = '800 40px Georgia, serif';
  ctx.fillStyle = isPromptOwned ? '#38bdf8' : '#e2e8f0';
  ctx.fillText(countStr, startNumX, rightY + 458);

  ctx.font = '700 20px "Microsoft YaHei", sans-serif';
  ctx.fillStyle = isPromptOwned ? '#93c5fd' : '#94a3b8';
  ctx.fillText(' 次', startNumX + numWidth, rightY + 458);

  // Action Button Guide
  roundedRect(ctx, rightX + 16, rightY + 498, rightW - 32, 48, 8);
  ctx.fillStyle = 'rgba(243, 201, 105, 0.18)';
  ctx.fill();
  ctx.strokeStyle = '#f3c969';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  const btnText = '.yan 购买 提示词 [数量]';
  ctx.font = '700 15px "Microsoft YaHei", sans-serif';
  const textWidth = ctx.measureText(btnText).width;
  const iconSpacing = 12;
  const btnTotalW = 9 + iconSpacing + textWidth;
  const btnStartX = rightX + (rightW - btnTotalW) / 2;
  const btnCenterY = rightY + 522;

  ctx.beginPath();
  ctx.moveTo(btnStartX, btnCenterY - 6);
  ctx.lineTo(btnStartX + 9, btnCenterY);
  ctx.lineTo(btnStartX, btnCenterY + 6);
  ctx.closePath();
  ctx.fillStyle = '#fef08a';
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#fef08a';
  ctx.fillText(btnText, btnStartX + 9 + iconSpacing, rightY + 528);

  // 5. Bottom Instructions Bar (Y: 726 .. 852, H: 126)
  const botX = 58;
  const botY = 726;
  const botW = 1084;
  const botH = 126;

  roundedRect(ctx, botX, botY, botW, botH, 12);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(243, 201, 105, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#f3c969';
  ctx.font = '700 17px "Microsoft YaHei", sans-serif';
  ctx.fillText('◆ 选购与使用指南', botX + 20, botY + 30);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '500 14px "Microsoft YaHei", sans-serif';
  const insLines = instructions.length ? instructions : [
    '• 选购指令: 发送 .yan 购买 <代号|提示词> [数量]  (亦支持快捷指令 .购买，如: .yan 购买 deepseek 3)',
    '• 智能调用: 在 LogAI 战报分析或角色扮演时附带代号即可自动切换 (如: .logai deepseek <链接>)',
    '• 好感加持: 每次购买大模型或提示词均可实时获得骰娘好感加持，好感越高关系越亲密！'
  ];
  insLines.slice(0, 3).forEach((line, lIdx) => {
    ctx.fillText(line, botX + 24, botY + 58 + lIdx * 24, botW - 48);
  });

  // Footer branding
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.font = '14px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('骰娘好感度 · 小游戏合集 · 商城专区', 1140, 874);
  ctx.textAlign = 'left';
}

// -------------------- 农场·牧场·楼市模拟经营场景绘制系统 --------------------
const CROPS_DEF = [
  { id: 'wheat', name: '小麦', seedPrice: 15, growMinutes: 15, baseYield: 4, productName: '优质小麦', baseProductPrice: 6 },
  { id: 'radish', name: '白萝卜', seedPrice: 25, growMinutes: 20, baseYield: 3, productName: '脆嫩白萝卜', baseProductPrice: 13 },
  { id: 'carrot', name: '胡萝卜', seedPrice: 35, growMinutes: 30, baseYield: 4, productName: '甜心胡萝卜', baseProductPrice: 14 },
  { id: 'cabbage', name: '大白菜', seedPrice: 50, growMinutes: 45, baseYield: 3, productName: '青翠大白菜', baseProductPrice: 26 },
  { id: 'corn', name: '玉米', seedPrice: 70, growMinutes: 60, baseYield: 4, productName: '金黄甜玉米', baseProductPrice: 28 },
  { id: 'tomato', name: '番茄', seedPrice: 90, growMinutes: 75, baseYield: 5, productName: '沙瓤红番茄', baseProductPrice: 29 },
  { id: 'potato', name: '土豆', seedPrice: 120, growMinutes: 90, baseYield: 6, productName: '沙面大土豆', baseProductPrice: 32 },
  { id: 'eggplant', name: '茄子', seedPrice: 150, growMinutes: 120, baseYield: 4, productName: '紫光长茄', baseProductPrice: 60 },
  { id: 'strawberry', name: '草莓', seedPrice: 180, growMinutes: 150, baseYield: 5, productName: '红颜草莓', baseProductPrice: 58 },
  { id: 'watermelon', name: '西瓜', seedPrice: 220, growMinutes: 180, baseYield: 3, productName: '麒麟大西瓜', baseProductPrice: 118 },
  { id: 'chili', name: '辣椒', seedPrice: 250, growMinutes: 210, baseYield: 6, productName: '朝天火辣椒', baseProductPrice: 66 },
  { id: 'pumpkin', name: '南瓜', seedPrice: 280, growMinutes: 240, baseYield: 4, productName: '金丝蜜南瓜', baseProductPrice: 110 },
  { id: 'grape', name: '葡萄', seedPrice: 320, growMinutes: 270, baseYield: 5, productName: '巨峰黑葡萄', baseProductPrice: 102 },
  { id: 'apple', name: '苹果', seedPrice: 350, growMinutes: 300, baseYield: 4, productName: '红富士苹果', baseProductPrice: 140 },
  { id: 'peach', name: '水蜜桃', seedPrice: 380, growMinutes: 360, baseYield: 4, productName: '甜汁水蜜桃', baseProductPrice: 155 },
  { id: 'blueberry', name: '蓝莓', seedPrice: 410, growMinutes: 420, baseYield: 6, productName: '高地有机蓝莓', baseProductPrice: 110 },
  { id: 'melon', name: '哈密瓜', seedPrice: 440, growMinutes: 480, baseYield: 3, productName: '西域哈密瓜', baseProductPrice: 235 },
  { id: 'cherry', name: '车厘子', seedPrice: 470, growMinutes: 540, baseYield: 5, productName: '顶级车厘子', baseProductPrice: 152 },
  { id: 'durian', name: '榴莲', seedPrice: 490, growMinutes: 600, baseYield: 3, productName: '猫山王榴莲', baseProductPrice: 265 },
  { id: 'ginseng', name: '人参果', seedPrice: 500, growMinutes: 720, baseYield: 2, productName: '万寿人参果', baseProductPrice: 410 }
];

const ANIMALS_DEF = [
  { id: 'chicken', name: '芦花鸡', cubPrice: 30, growMinutes: 30, baseYield: 4, productName: '优质土鸡蛋', baseProductPrice: 12 },
  { id: 'duck', name: '白羽鸭', cubPrice: 50, growMinutes: 45, baseYield: 4, productName: '红心咸鸭蛋', baseProductPrice: 20 },
  { id: 'goose', name: '大白鹅', cubPrice: 80, growMinutes: 60, baseYield: 3, productName: '极品天然鹅绒', baseProductPrice: 44 },
  { id: 'rabbit', name: '长毛兔', cubPrice: 120, growMinutes: 90, baseYield: 4, productName: '雪白安哥拉兔毛', baseProductPrice: 48 },
  { id: 'goat', name: '奶山羊', cubPrice: 180, growMinutes: 120, baseYield: 5, productName: '浓香鲜羊奶', baseProductPrice: 58 },
  { id: 'dairy_cow', name: '荷斯坦奶牛', cubPrice: 260, growMinutes: 180, baseYield: 5, productName: '纯正高钙鲜牛奶', baseProductPrice: 85 },
  { id: 'pig', name: '杜洛克黑猪', cubPrice: 340, growMinutes: 240, baseYield: 4, productName: '特级黑猪五花', baseProductPrice: 135 },
  { id: 'sheep', name: '美丽诺绵羊', cubPrice: 420, growMinutes: 300, baseYield: 5, productName: '澳洲细羊毛', baseProductPrice: 135 },
  { id: 'beef_cattle', name: '安格斯肉牛', cubPrice: 500, growMinutes: 360, baseYield: 4, productName: '雪花牛排肉', baseProductPrice: 200 },
  { id: 'deer', name: '梅花鹿', cubPrice: 580, growMinutes: 420, baseYield: 3, productName: '珍品滋补鹿茸', baseProductPrice: 310 },
  { id: 'alpaca', name: '羊驼', cubPrice: 650, growMinutes: 480, baseYield: 4, productName: '秘鲁软黄金羊驼毛', baseProductPrice: 260 },
  { id: 'ostrich', name: '鸵鸟', cubPrice: 720, growMinutes: 540, baseYield: 3, productName: '巨大天然鸵鸟蛋', baseProductPrice: 390 },
  { id: 'horse', name: '汗血宝马', cubPrice: 780, growMinutes: 600, baseYield: 2, productName: '纯血骏马马蹄铁', baseProductPrice: 630 },
  { id: 'yak', name: '高原牦牛', cubPrice: 840, growMinutes: 720, baseYield: 4, productName: '高原纯正牦牛奶酪', baseProductPrice: 340 },
  { id: 'bee', name: '蜜蜂蜂后', cubPrice: 880, growMinutes: 840, baseYield: 5, productName: '天然百花纯蜂王浆', baseProductPrice: 290 },
  { id: 'musk_deer', name: '麝香鹿', cubPrice: 920, growMinutes: 960, baseYield: 2, productName: '极品天然麝香', baseProductPrice: 760 },
  { id: 'camel', name: '双峰骆驼', cubPrice: 950, growMinutes: 1080, baseYield: 4, productName: '丝路珍贵驼奶粉', baseProductPrice: 400 },
  { id: 'truffle_pig', name: '黑松露猎猪', cubPrice: 970, growMinutes: 1200, baseYield: 3, productName: '野生黑松露菌', baseProductPrice: 560 },
  { id: 'snow_fox', name: '极地雪狐', cubPrice: 990, growMinutes: 1320, baseYield: 3, productName: '极地雪狐冰晶绒', baseProductPrice: 580 },
  { id: 'dream_canary', name: '梦境金丝雀', cubPrice: 1000, growMinutes: 1440, baseYield: 2, productName: '晨曦梦幻金羽', baseProductPrice: 890 }
];

const BUILDINGS_DEF = [
  { id: 'apt', name: '单身公寓', basePrice: 600, baseRentPerHour: 5, upgradeCost: 216, upgradeRentPerHour: 3, maxStars: 5 },
  { id: 'shop', name: '便利超市', basePrice: 1200, baseRentPerHour: 10, upgradeCost: 432, upgradeRentPerHour: 6, maxStars: 5 },
  { id: 'office', name: '商务写字楼', basePrice: 2400, baseRentPerHour: 20, upgradeCost: 864, upgradeRentPerHour: 12, maxStars: 5 },
  { id: 'villa', name: '度假别墅', basePrice: 4800, baseRentPerHour: 40, upgradeCost: 1728, upgradeRentPerHour: 24, maxStars: 5 },
  { id: 'finance', name: '金融中心', basePrice: 9600, baseRentPerHour: 80, upgradeCost: 3456, upgradeRentPerHour: 48, maxStars: 5 },
  { id: 'landmark', name: '赛博穹顶地标', basePrice: 18000, baseRentPerHour: 150, upgradeCost: 6480, upgradeRentPerHour: 90, maxStars: 5 }
];

const SECURITY_DEF = [
  { level: 1, name: '巡逻老保安', hireCost: 60, charges: 10, catchRate: 0.15, fineMult: 0.20 },
  { level: 2, name: '恶霸猎犬', hireCost: 150, charges: 10, catchRate: 0.20, fineMult: 0.30 },
  { level: 3, name: '特卫高压电网', hireCost: 320, charges: 10, catchRate: 0.26, fineMult: 0.40 },
  { level: 4, name: '专业武装安保团', hireCost: 600, charges: 10, catchRate: 0.32, fineMult: 0.50 },
  { level: 5, name: '重装战术防御机甲', hireCost: 1000, charges: 10, catchRate: 0.40, fineMult: 0.60 },
  { level: 6, name: '纳米自律防卫蜂群', hireCost: 1600, charges: 10, catchRate: 0.48, fineMult: 0.75 },
  { level: 7, name: '天基轨道防御矩阵', hireCost: 2400, charges: 10, catchRate: 0.58, fineMult: 0.90 },
  { level: 8, name: '因果律禁闭防御结界', hireCost: 3500, charges: 10, catchRate: 0.70, fineMult: 1.10 }
];

const CROP_ICONS = {
  wheat: '🌾', radish: '🥕', carrot: '🥕', cabbage: '🥬', corn: '🌽',
  tomato: '🍅', potato: '🥔', eggplant: '🍆', strawberry: '🍓', watermelon: '🍉',
  chili: '🌶️', pumpkin: '🎃', grape: '🍇', apple: '🍎', peach: '🍑',
  blueberry: '🫐', melon: '🍈', cherry: '🍒', durian: '🍈', ginseng: '✨'
};

const ANIMAL_ICONS = {
  chicken: '🐔', duck: '🦆', goose: '🪿', rabbit: '🐰', goat: '🐐',
  dairy_cow: '🐄', pig: '🐖', sheep: '🐑', beef_cattle: '🐂', deer: '🦌',
  alpaca: '🦙', ostrich: '🦤', horse: '🐎', yak: '🐃', bee: '🐝',
  musk_deer: '🦌', camel: '🐪', truffle_pig: '🐗', snow_fox: '🦊', dream_canary: '🦜'
};

const BUILDING_ICONS = {
  apt: '🏠', shop: '🏪', office: '🏢', villa: '🏡', finance: '🏦', landmark: '🏛️'
};

function drawEstateSceneHeader(ctx, view, accent) {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.textAlign = 'left';
  roundedRect(ctx, 36, 24, 1128, 72, 8);
  ctx.fillStyle = 'rgba(9, 13, 14, 0.86)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.fillRect(58, 43, 6, 34);
  ctx.fillStyle = '#f7f3ea';
  ctx.font = '700 31px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(view.title, 82, 64, 650);
  ctx.fillStyle = '#c8d0cd';
  ctx.font = '17px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(view.subtitle, 82, 86, 760);

  const weather = view.weather || (view.marketScene && view.marketScene.weather) || (view.estateHubScene && view.estateHubScene.weather) || (view.rentalScene && view.rentalScene.weather);
  ctx.textAlign = 'right';
  if (weather) {
    ctx.fillStyle = '#ecc94b';
    ctx.font = '700 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`${weather.icon || '🌤️'} ${weather.name || ''} · ${weather.shortCountdown || ''}`, 1136, 54);
    ctx.fillStyle = accent;
    ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('ESTATE SIMULATION', 1136, 75);
  } else {
    ctx.fillStyle = accent;
    ctx.font = '700 17px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('ESTATE SIMULATION', 1136, 67);
  }
  ctx.textAlign = 'left';
  ctx.restore();
}

// 1. Estate Hub Scene
function drawEstateHubScene(ctx, view) {
  const scene = view.estateHubScene || {};
  drawEstateSceneHeader(ctx, view, '#9f7aea');

  // Top News Bar
  roundedRect(ctx, 48, 106, 1104, 76, 8);
  ctx.fillStyle = 'rgba(20, 16, 30, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(159, 122, 234, 0.45)';
  ctx.stroke();

  ctx.fillStyle = '#f7f3ea';
  ctx.font = '700 17px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`📈 实时物价指数: ${scene.estateIndex || 1.0}x   |   大盘刷新倒计时: ${scene.countdown || '30:00'}   |   现金: ${scene.coins || 0} 游戏币`, 68, 134);

  const newsText = (scene.breakingNews && scene.breakingNews.length > 0)
    ? scene.breakingNews.join('   |   ')
    : '当前半小时大盘走势平稳，暂无重大突发消息。输入 .市场 可查看各品类行情。';
  ctx.fillStyle = '#ecc94b';
  ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`🔥【商交所快讯】${newsText}`, 68, 162, 1060);

  // Middle 3 Cards (Farm, Ranch, Estate)
  const cardW = 354;
  const cardH = 340;
  const startY = 196;

  // Farm Card
  roundedRect(ctx, 48, startY, cardW, cardH, 8);
  ctx.fillStyle = 'rgba(18, 32, 22, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(72, 187, 120, 0.5)';
  ctx.stroke();

  ctx.fillStyle = '#48bb78';
  ctx.fillRect(48, startY, cardW, 5);
  ctx.fillStyle = '#68d391';
  ctx.font = '700 22px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('🌾 生态农场', 72, startY + 38);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`开垦规模: ${scene.farmPlots || 3}/20 块土地`, 72, startY + 76);
  ctx.fillText(`成熟作物: ${scene.matureCrops || 0} 块等待收获`, 72, startY + 110);
  ctx.fillStyle = scene.matureCrops > 0 ? '#ffd700' : '#a0aec0';
  ctx.fillText(scene.matureCrops > 0 ? '✨ 有已成熟作物，请尽快收获防偷！' : '🌱 农田正常生长中', 72, startY + 144);
  ctx.fillStyle = '#cbd5e0';
  ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('• 20种农作物种子（15~500币）', 72, startY + 220);
  ctx.fillText('• 收益周期短，支持一键播种', 72, startY + 248);
  ctx.fillText('• 随时前往商交所高位出售', 72, startY + 276);
  ctx.fillStyle = '#68d391';
  ctx.fillText('快捷指令: .农场  |  .农场 收获', 72, startY + 312);

  // Ranch Card
  roundedRect(ctx, 423, startY, cardW, cardH, 8);
  ctx.fillStyle = 'rgba(36, 26, 18, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(237, 137, 54, 0.5)';
  ctx.stroke();

  ctx.fillStyle = '#ed8936';
  ctx.fillRect(423, startY, cardW, 5);
  ctx.fillStyle = '#f6ad55';
  ctx.font = '700 22px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('🐑 阳光牧场', 447, startY + 38);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`扩建规模: ${scene.ranchPens || 3}/20 块兽栏`, 447, startY + 76);
  ctx.fillText(`成熟副产物: ${scene.matureAnimals || 0} 圈待收取`, 447, startY + 110);
  ctx.fillStyle = scene.matureAnimals > 0 ? '#ffd700' : '#a0aec0';
  ctx.fillText(scene.matureAnimals > 0 ? '🥛 畜牧副产物成熟，请及时收取！' : '🐾 幼崽健康育肥中', 447, startY + 144);
  ctx.fillStyle = '#cbd5e0';
  ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('• 20种畜牧幼崽（30~1000币）', 447, startY + 220);
  ctx.fillText('• 单产价值高，波动抗风险强', 447, startY + 248);
  ctx.fillText('• 利好消息下可达数倍溢价', 447, startY + 276);
  ctx.fillStyle = '#f6ad55';
  ctx.fillText('快捷指令: .牧场  |  .牧场 收获', 447, startY + 312);

  // Estate Card
  roundedRect(ctx, 798, startY, cardW, cardH, 8);
  ctx.fillStyle = 'rgba(32, 28, 16, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(236, 201, 75, 0.5)';
  ctx.stroke();

  ctx.fillStyle = '#ecc94b';
  ctx.fillRect(798, startY, cardW, 5);
  ctx.fillStyle = '#f6e05e';
  ctx.font = '700 22px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('🏢 黄金商业楼市', 822, startY + 38);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`已购地皮: ${scene.estatePlots || 1}/20 块`, 822, startY + 76);
  ctx.fillText(`总时租产出: +${scene.hourlyRent || 0} 币/小时`, 822, startY + 110);
  ctx.fillStyle = '#ffd700';
  ctx.fillText(`💵 累积待领租金: ${scene.accruedRent || 0} 游戏币`, 822, startY + 144);
  ctx.fillStyle = '#cbd5e0';
  ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('• 5天收租回本，3天升级增量回本', 822, startY + 220);
  ctx.fillText('• 大盘暴涨时拆迁套现暴赚', 822, startY + 248);
  ctx.fillText('• 租金暴露有被盗风险，勤收取', 822, startY + 276);
  ctx.fillStyle = '#f6e05e';
  ctx.fillText('快捷指令: .楼市  |  .楼市 收租', 822, startY + 312);

  // Bottom 3 Cards (Security, Warehouse, Recent Logs)
  const bY = 552;
  const bH = 300;

  // Security Box
  roundedRect(ctx, 48, bY, cardW, bH, 8);
  ctx.fillStyle = 'rgba(32, 16, 18, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 62, 62, 0.5)';
  ctx.stroke();

  ctx.fillStyle = '#e53e3e';
  ctx.fillRect(48, bY, cardW, 5);
  ctx.fillStyle = '#fc8181';
  ctx.font = '700 20px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('🛡️ 庄园安保系统', 72, bY + 36);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`当前安保: ${scene.securityName || '暂无安保'}`, 72, bY + 74);
  ctx.fillText(`剩余防守次数: ${scene.securityCharges || 0}/10 次`, 72, bY + 106);
  ctx.fillStyle = '#cbd5e0';
  ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('• 8级安保，最高70%抓捕+1.1x罚金', 72, bY + 146);
  ctx.fillText('• 最高罚金为目标市价的110%', 72, bY + 172);
  ctx.fillText('• 罚款全额归庄园主所有', 72, bY + 198);
  ctx.fillStyle = '#fc8181';
  ctx.fillText('雇佣指令: .安保 雇佣 <1~8>', 72, bY + 240);

  // Warehouse Box
  roundedRect(ctx, 423, bY, cardW, bH, 8);
  ctx.fillStyle = 'rgba(16, 28, 32, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 178, 172, 0.5)';
  ctx.stroke();

  ctx.fillStyle = '#38b2ac';
  ctx.fillRect(423, bY, cardW, 5);
  ctx.fillStyle = '#4fd1c5';
  ctx.font = '700 20px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('📦 庄园仓库资产', 447, bY + 36);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`库存总件数: ${scene.warehouseCount || 0} 件`, 447, bY + 74);
  ctx.fillText(`大盘清仓估值: ~${scene.warehouseValue || 0} 游戏币`, 447, bY + 106);
  ctx.fillStyle = '#cbd5e0';
  ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('• 收获农产与畜牧品自动入库', 447, bY + 146);
  ctx.fillText('• 存放在仓库中的物品绝对安全', 447, bY + 172);
  ctx.fillText('• 30分钟大盘波动高位抛售', 447, bY + 198);
  ctx.fillStyle = '#4fd1c5';
  ctx.fillText('清仓指令: .市场 一键出售', 447, bY + 240);

  // Recent Logs Box
  roundedRect(ctx, 798, bY, cardW, bH, 8);
  ctx.fillStyle = 'rgba(24, 26, 30, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(160, 174, 192, 0.4)';
  ctx.stroke();

  ctx.fillStyle = '#a0aec0';
  ctx.fillRect(798, bY, cardW, 5);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 20px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('📜 庄园动态速览', 822, bY + 36);

  const logs = scene.recentLogs || [];
  if (logs.length === 0) {
    ctx.fillStyle = '#718096';
    ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('暂无任何偷窃或防守战报', 822, bY + 90);
  } else {
    logs.slice(0, 3).forEach((log, idx) => {
      ctx.fillStyle = '#cbd5e0';
      ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      const lines = log.length > 25 ? [log.slice(0, 25), log.slice(25, 50)] : [log];
      lines.forEach((l, li) => {
        ctx.fillText(l, 822, bY + 76 + idx * 56 + li * 18, 300);
      });
    });
  }
  ctx.fillStyle = '#a0aec0';
  ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('完整战报: .庄园 动态', 822, bY + 240);

  // Footer branding
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('骰娘好感度 · 庄园商业帝国 · 输入 .庄园 教程 查看完全攻略', 1140, 876);
  ctx.textAlign = 'left';
}

// 2. Farm Scene
function drawFarmScene(ctx, view) {
  const scene = view.farmScene || {};
  drawEstateSceneHeader(ctx, view, '#48bb78');

  // Top stats bar
  roundedRect(ctx, 48, 106, 1104, 46, 8);
  ctx.fillStyle = 'rgba(15, 23, 18, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(72, 187, 120, 0.4)';
  ctx.stroke();

  ctx.fillStyle = '#f7f3ea';
  ctx.font = '700 18px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`🌾 庄园主: ${scene.name || '玩家'}   已开垦耕地: ${scene.unlockedPlots || 3}/20 块   成熟待收: ${scene.matureCount || 0} 块`, 68, 135);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#f3c969';
  ctx.fillText(`💰 现金: ${scene.coins || 0} 游戏币`, 1132, 135);
  ctx.textAlign = 'left';

  // 4 rows x 5 cols grid
  const plots = scene.plots || [];
  const startX = 48;
  const startY = 162;
  const cardW = 210;
  const cardH = 160;
  const gapX = 13.5;
  const gapY = 12;

  for (let i = 0; i < 20; i++) {
    const col = i % 5;
    const row = Math.floor(i / 5);
    const x = startX + col * (cardW + gapX);
    const y = startY + row * (cardH + gapY);
    const pl = plots[i] || { id: i + 1, status: 'locked', label: '🔒 未开垦' };

    roundedRect(ctx, x, y, cardW, cardH, 8);
    if (pl.status === 'locked') {
      ctx.fillStyle = 'rgba(18, 22, 20, 0.75)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
      ctx.font = '700 28px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🔒', x + cardW / 2, y + 65);
      ctx.font = '15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`地块 #${pl.id} 未开垦`, x + cardW / 2, y + 96);
      if (pl.cost) {
        ctx.fillStyle = '#f3c969';
        ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(`开垦费: ${pl.cost} 币`, x + cardW / 2, y + 124);
      }
      ctx.textAlign = 'left';
    } else if (pl.status === 'empty') {
      ctx.fillStyle = 'rgba(30, 42, 28, 0.88)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(72, 187, 120, 0.3)';
      ctx.stroke();

      ctx.fillStyle = '#48bb78';
      ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`#${pl.id}`, x + 12, y + 24);

      ctx.fillStyle = '#a0aec0';
      ctx.font = '700 24px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🌱', x + cardW / 2, y + 72);
      ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#c6f6d5';
      ctx.fillText('肥沃耕地', x + cardW / 2, y + 102);
      ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#a0aec0';
      ctx.fillText('空闲中 · 可播种', x + cardW / 2, y + 128);
      ctx.textAlign = 'left';
    } else if (pl.status === 'mature') {
      ctx.fillStyle = 'rgba(38, 55, 20, 0.95)';
      ctx.fill();
      ctx.strokeStyle = '#f3c969';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.lineWidth = 1;

      ctx.fillStyle = '#ffd700';
      ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`#${pl.id}`, x + 12, y + 24);
      ctx.textAlign = 'right';
      ctx.fillText('✨ 已成熟', x + cardW - 12, y + 24);
      ctx.textAlign = 'left';

      ctx.fillStyle = '#fff';
      ctx.font = '700 19px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(pl.cropName || '作物', x + cardW / 2, y + 68);

      ctx.fillStyle = '#ffd700';
      ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`待收获: ${pl.remaining}/${pl.yield} 份`, x + cardW / 2, y + 98);

      if (pl.stolen > 0) {
        ctx.fillStyle = '#e53e3e';
        ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(`被偷: ${pl.stolen} (保底50%)`, x + cardW / 2, y + 124);
      } else {
        ctx.fillStyle = '#68d391';
        ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText('完好无损 · 尽快入库', x + cardW / 2, y + 124);
      }
      ctx.textAlign = 'left';
    } else if (pl.status === 'growing') {
      ctx.fillStyle = 'rgba(22, 45, 30, 0.92)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(72, 187, 120, 0.6)';
      ctx.stroke();

      ctx.fillStyle = '#68d391';
      ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`#${pl.id}`, x + 12, y + 24);
      ctx.textAlign = 'right';
      ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText('🌱 生长中', x + cardW - 12, y + 24);
      ctx.textAlign = 'left';

      ctx.fillStyle = '#e2e8f0';
      ctx.font = '700 18px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(pl.cropName || '作物', x + cardW / 2, y + 66);

      ctx.fillStyle = '#81e6d9';
      ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`倒计时: ${pl.countdown}`, x + cardW / 2, y + 94);

      // Progress bar
      const barW = 160;
      const barH = 8;
      const barX = x + (cardW - barW) / 2;
      const barY = y + 114;
      roundedRect(ctx, barX, barY, barW, barH, 4);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.fill();
      const pW = Math.max(4, Math.floor(barW * (pl.progress || 0.1)));
      roundedRect(ctx, barX, barY, pW, barH, 4);
      ctx.fillStyle = '#48bb78';
      ctx.fill();
      ctx.textAlign = 'left';
    }
  }

  // Footer branding
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('骰娘好感度 · 生态农场 · 输入 .农场 收获 一键收获全部成熟作物', 1140, 876);
  ctx.textAlign = 'left';
}

// 3. Ranch Scene
function drawRanchScene(ctx, view) {
  const scene = view.ranchScene || {};
  drawEstateSceneHeader(ctx, view, '#ed8936');

  // Top stats bar
  roundedRect(ctx, 48, 106, 1104, 46, 8);
  ctx.fillStyle = 'rgba(28, 20, 14, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(237, 137, 54, 0.4)';
  ctx.stroke();

  ctx.fillStyle = '#f7f3ea';
  ctx.font = '700 18px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`🐑 庄园主: ${scene.name || '玩家'}   已扩建兽栏: ${scene.unlockedPens || 3}/20 圈   成熟副产物: ${scene.matureCount || 0} 圈`, 68, 135);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#f3c969';
  ctx.fillText(`💰 现金: ${scene.coins || 0} 游戏币`, 1132, 135);
  ctx.textAlign = 'left';

  const pens = scene.pens || [];
  const startX = 48;
  const startY = 162;
  const cardW = 210;
  const cardH = 160;
  const gapX = 13.5;
  const gapY = 12;

  for (let i = 0; i < 20; i++) {
    const col = i % 5;
    const row = Math.floor(i / 5);
    const x = startX + col * (cardW + gapX);
    const y = startY + row * (cardH + gapY);
    const pn = pens[i] || { id: i + 1, status: 'locked', label: '🔒 未扩建' };

    roundedRect(ctx, x, y, cardW, cardH, 8);
    if (pn.status === 'locked') {
      ctx.fillStyle = 'rgba(24, 18, 16, 0.75)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
      ctx.font = '700 28px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🔒', x + cardW / 2, y + 65);
      ctx.font = '15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`兽栏 #${pn.id} 未扩建`, x + cardW / 2, y + 96);
      if (pn.cost) {
        ctx.fillStyle = '#f3c969';
        ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(`扩建费: ${pn.cost} 币`, x + cardW / 2, y + 124);
      }
      ctx.textAlign = 'left';
    } else if (pn.status === 'empty') {
      ctx.fillStyle = 'rgba(42, 30, 22, 0.88)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(237, 137, 54, 0.3)';
      ctx.stroke();

      ctx.fillStyle = '#ed8936';
      ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`#${pn.id}`, x + 12, y + 24);

      ctx.fillStyle = '#a0aec0';
      ctx.font = '700 24px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🐾', x + cardW / 2, y + 72);
      ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#feebc8';
      ctx.fillText('阳光兽栏', x + cardW / 2, y + 102);
      ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#a0aec0';
      ctx.fillText('空闲中 · 可养殖幼崽', x + cardW / 2, y + 128);
      ctx.textAlign = 'left';
    } else if (pn.status === 'mature') {
      ctx.fillStyle = 'rgba(55, 36, 18, 0.95)';
      ctx.fill();
      ctx.strokeStyle = '#f6ad55';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.lineWidth = 1;

      ctx.fillStyle = '#ffd700';
      ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`#${pn.id}`, x + 12, y + 24);
      ctx.textAlign = 'right';
      ctx.fillText('🥛 可收取', x + cardW - 12, y + 24);
      ctx.textAlign = 'left';

      ctx.fillStyle = '#fff';
      ctx.font = '700 18px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(pn.animalName || '动物', x + cardW / 2, y + 64);

      ctx.fillStyle = '#f6ad55';
      ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`产出: ${pn.productName || '副产物'}`, x + cardW / 2, y + 92);

      ctx.fillStyle = '#ffd700';
      ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`待收: ${pn.remaining}/${pn.yield} 份`, x + cardW / 2, y + 118);
      if (pn.stolen > 0) {
        ctx.fillStyle = '#e53e3e';
        ctx.fillText(` (被偷${pn.stolen})`, x + cardW / 2 + 50, y + 118);
      }
      ctx.textAlign = 'left';
    } else if (pn.status === 'growing') {
      ctx.fillStyle = 'rgba(38, 26, 20, 0.92)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(237, 137, 54, 0.6)';
      ctx.stroke();

      ctx.fillStyle = '#f6ad55';
      ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`#${pn.id}`, x + 12, y + 24);
      ctx.textAlign = 'right';
      ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText('🐾 育肥中', x + cardW - 12, y + 24);
      ctx.textAlign = 'left';

      ctx.fillStyle = '#e2e8f0';
      ctx.font = '700 18px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(pn.animalName || '动物', x + cardW / 2, y + 66);

      ctx.fillStyle = '#fbd38d';
      ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`倒计时: ${pn.countdown}`, x + cardW / 2, y + 94);

      const barW = 160;
      const barH = 8;
      const barX = x + (cardW - barW) / 2;
      const barY = y + 114;
      roundedRect(ctx, barX, barY, barW, barH, 4);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.fill();
      const pW = Math.max(4, Math.floor(barW * (pn.progress || 0.1)));
      roundedRect(ctx, barX, barY, pW, barH, 4);
      ctx.fillStyle = '#ed8936';
      ctx.fill();
      ctx.textAlign = 'left';
    }
  }

  // Footer branding
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('骰娘好感度 · 阳光牧场 · 输入 .牧场 收获 一键收取全部副产物', 1140, 876);
  ctx.textAlign = 'left';
}

// 4. Estate Scene
function drawEstateScene(ctx, view) {
  const scene = view.estateScene || {};
  drawEstateSceneHeader(ctx, view, '#ecc94b');

  // Top stats bar
  roundedRect(ctx, 48, 106, 1104, 46, 8);
  ctx.fillStyle = 'rgba(26, 22, 14, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(236, 201, 75, 0.4)';
  ctx.stroke();

  ctx.fillStyle = '#f7f3ea';
  ctx.font = '700 17px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`🏢 名下地皮: ${scene.unlockedPlots || 1}/20 块   总时租: +${scene.totalHourlyRent || 0}/h   待领租金: ${scene.totalAccruedRent || 0} 币   拆迁总估值: ~${scene.totalDemoValue || 0} 币`, 68, 135);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#f3c969';
  ctx.fillText(`指数: ${scene.estateIndex || 1.0}x | 现金: ${scene.coins || 0} 币`, 1132, 135);
  ctx.textAlign = 'left';

  const plots = scene.plots || [];
  const startX = 48;
  const startY = 162;
  const cardW = 210;
  const cardH = 160;
  const gapX = 13.5;
  const gapY = 12;

  for (let i = 0; i < 20; i++) {
    const col = i % 5;
    const row = Math.floor(i / 5);
    const x = startX + col * (cardW + gapX);
    const y = startY + row * (cardH + gapY);
    const ep = plots[i] || { id: i + 1, status: 'locked', label: '🔒 未购置' };

    roundedRect(ctx, x, y, cardW, cardH, 8);
    if (ep.status === 'locked') {
      ctx.fillStyle = 'rgba(22, 20, 16, 0.75)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
      ctx.font = '700 28px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🔒', x + cardW / 2, y + 65);
      ctx.font = '15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`地块 #${ep.id} 未购置`, x + cardW / 2, y + 96);
      if (ep.cost) {
        ctx.fillStyle = '#f3c969';
        ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(`购地费: ${ep.cost} 币`, x + cardW / 2, y + 124);
      }
      ctx.textAlign = 'left';
    } else if (ep.status === 'empty') {
      ctx.fillStyle = 'rgba(36, 32, 20, 0.88)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(236, 201, 75, 0.3)';
      ctx.stroke();

      ctx.fillStyle = '#ecc94b';
      ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`#${ep.id}`, x + 12, y + 24);

      ctx.fillStyle = '#a0aec0';
      ctx.font = '700 24px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🗺️', x + cardW / 2, y + 72);
      ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#fefcbf';
      ctx.fillText('商业地皮', x + cardW / 2, y + 102);
      ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#a0aec0';
      ctx.fillText('空闲待建 · 可开发', x + cardW / 2, y + 128);
      ctx.textAlign = 'left';
    } else if (ep.status === 'built') {
      ctx.fillStyle = 'rgba(38, 32, 16, 0.95)';
      ctx.fill();
      ctx.strokeStyle = '#ecc94b';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.lineWidth = 1;

      ctx.fillStyle = '#ecc94b';
      ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`#${ep.id}`, x + 12, y + 22);

      const starStr = '⭐'.repeat(ep.stars) || '0星';
      ctx.textAlign = 'right';
      ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(starStr, x + cardW - 12, y + 22);
      ctx.textAlign = 'left';

      ctx.fillStyle = '#f7fafc';
      ctx.font = '700 17px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(ep.buildingName || '商业房产', x + cardW / 2, y + 58);

      ctx.fillStyle = '#68d391';
      ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`时租: +${ep.hourlyRent} 币/h`, x + cardW / 2, y + 84);

      ctx.fillStyle = '#f6e05e';
      ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`待领租金: ${ep.accruedRent} 币`, x + cardW / 2, y + 108);

      ctx.fillStyle = '#cbd5e0';
      ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`拆迁估: ~${ep.demoCompensation} 币`, x + cardW / 2, y + 132);
      ctx.textAlign = 'left';
    }
  }

  // Footer branding
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('骰娘好感度 · 商业楼市 · 5天收租回本，3天升级回本，输入 .楼市 拆迁 <地号> 暴赚补偿款', 1140, 876);
  ctx.textAlign = 'left';
}

// 4.1 Estate Collect Receipt Scene
function drawEstateCollectScene(ctx, view) {
  const scene = view.estateCollectScene || {};
  const accent = '#ecc94b';
  const money = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const text = (value, x, y, size, color, width, bold = false) => {
    ctx.font = `${bold ? '700 ' : ''}${size}px "Segoe UI Emoji", "Microsoft YaHei", sans-serif`;
    ctx.fillStyle = color;
    if (width) ctx.fillText(String(value), x, y, width);
    else ctx.fillText(String(value), x, y);
  };
  const panel = (x, y, w, h, color, radius = 8) => {
    roundedRect(ctx, x, y, w, h, radius);
    ctx.fillStyle = color;
    ctx.fill();
  };

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // 1. Dark obsidian background with champagne gold diagonal grid lines
  const gradient = ctx.createLinearGradient(0, 0, 1200, 900);
  gradient.addColorStop(0, '#16191f');
  gradient.addColorStop(0.5, '#13161c');
  gradient.addColorStop(1, '#0e1014');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 1200, 900);

  ctx.strokeStyle = 'rgba(236, 201, 75, 0.04)';
  ctx.lineWidth = 1;
  for (let x = -900; x < 1200; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 900, 900);
    ctx.stroke();
  }

  // 2. Scene Header
  drawEstateSceneHeader(ctx, view, accent);

  // 3. Top 4 KPI Cards (x = 36 to 1164, total width 1128, 4 cards: width 267, gap 20, y = 112, height = 126)
  const cardW = 267;
  const cardH = 126;
  const cardY = 112;
  const gap = 20;
  const startX = 36;

  // Card 1: 本次实收到账
  const x1 = startX;
  panel(x1, cardY, cardW, cardH, scene.totalCollected > 0 ? 'rgba(40, 34, 18, 0.92)' : 'rgba(24, 26, 32, 0.88)', 10);
  roundedRect(ctx, x1, cardY, cardW, cardH, 10);
  ctx.strokeStyle = scene.totalCollected > 0 ? 'rgba(236, 201, 75, 0.55)' : 'rgba(255, 255, 255, 0.12)';
  ctx.stroke();
  panel(x1, cardY, cardW, 4, scene.totalCollected > 0 ? accent : '#718096', 4);

  text('💰 本次实收到账', x1 + 16, cardY + 30, 14, scene.totalCollected > 0 ? '#ecc94b' : '#a0aec0');
  if (scene.totalCollected > 0) {
    text(`+${money(scene.totalCollected)}`, x1 + 16, cardY + 76, 32, '#f6e05e', cardW - 32, true);
    text('游戏币已到账', x1 + 16, cardY + 104, 13, '#c8d0cd');
  } else {
    text('0 币 (累积中)', x1 + 16, cardY + 74, 25, '#a0aec0', cardW - 32, true);
    text('每满1币即可收取', x1 + 16, cardY + 104, 13, '#718096');
  }
  ctx.textAlign = 'right';
  text(`余额: ${money(scene.coins)}币`, x1 + cardW - 16, cardY + 104, 13, '#f3c969');
  ctx.textAlign = 'left';

  // Card 2: 参与清算房产
  const x2 = startX + cardW + gap;
  panel(x2, cardY, cardW, cardH, 'rgba(24, 26, 32, 0.88)', 10);
  roundedRect(ctx, x2, cardY, cardW, cardH, 10);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.stroke();
  panel(x2, cardY, cardW, 4, '#63b3ed', 4);

  text('🏢 参与清算房产', x2 + 16, cardY + 30, 14, '#90cdf4');
  const items = scene.items || [];
  const collectedCount = scene.collectedPlotsCount || 0;
  text(`${collectedCount} / ${items.length} 处`, x2 + 16, cardY + 74, 30, '#f7f3ea', cardW - 32, true);
  text(`名下地皮: ${items.length}/${scene.totalPlots || 20} 块`, x2 + 16, cardY + 104, 13, '#a0aec0');
  ctx.textAlign = 'right';
  text(collectedCount === items.length && items.length > 0 ? '✨ 全面产出' : '持续累积', x2 + cardW - 16, cardY + 104, 13, '#90cdf4');
  ctx.textAlign = 'left';

  // Card 3: 名下总时租
  const x3 = startX + (cardW + gap) * 2;
  panel(x3, cardY, cardW, cardH, 'rgba(24, 26, 32, 0.88)', 10);
  roundedRect(ctx, x3, cardY, cardW, cardH, 10);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.stroke();
  panel(x3, cardY, cardW, 4, '#68d391', 4);

  text('📈 名下总时租产出', x3 + 16, cardY + 30, 14, '#9ae6b4');
  text(`+${money(scene.totalHourlyRent || 0)}/h`, x3 + 16, cardY + 74, 30, '#68d391', cardW - 32, true);
  text(`日进预估: ~${money((scene.totalHourlyRent || 0) * 24)} 币/天`, x3 + 16, cardY + 104, 13, '#cbd5e0');
  ctx.textAlign = 'right';
  text('按分累积', x3 + cardW - 16, cardY + 104, 13, '#68d391');
  ctx.textAlign = 'left';

  // Card 4: 大盘指数与拆迁估值
  const x4 = startX + (cardW + gap) * 3;
  panel(x4, cardY, cardW, cardH, 'rgba(24, 26, 32, 0.88)', 10);
  roundedRect(ctx, x4, cardY, cardW, cardH, 10);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.stroke();
  panel(x4, cardY, cardW, 4, '#f6ad55', 4);

  text('🏛️ 大盘与拆迁估值', x4 + 16, cardY + 30, 14, '#fbd38d');
  text(`~${money(scene.totalDemoValue || 0)} 币`, x4 + 16, cardY + 74, 28, '#f3c969', cardW - 32, true);
  text(`实时楼市指数: ${scene.estateIndex || 1.0}x`, x4 + 16, cardY + 104, 13, '#cbd5e0');
  ctx.textAlign = 'right';
  text('拆迁可套现', x4 + cardW - 16, cardY + 104, 13, '#f6ad55');
  ctx.textAlign = 'left';

  // 4. Property Settlement Table (Container: y = 254 to 846, height = 592)
  const tblX = 36;
  const tblY = 254;
  const tblW = 1128;
  const tblH = 592;
  panel(tblX, tblY, tblW, tblH, 'rgba(16, 20, 27, 0.94)', 12);
  roundedRect(ctx, tblX, tblY, tblW, tblH, 12);
  ctx.strokeStyle = 'rgba(236, 201, 75, 0.28)';
  ctx.stroke();

  // Table Title & Stats Bar
  text('房产收益结算明细', tblX + 22, tblY + 30, 18, '#edf3e9', 300, true);
  ctx.textAlign = 'right';
  text(scene.totalCollected > 0 ? '✨ 租金收益已自动存入个人现金钱包' : '⏰ 各房产租金正在持续累积，未满整数币将保留继续挂机', tblX + tblW - 22, tblY + 30, 13, '#a0aec0', 680);
  ctx.textAlign = 'left';

  // Table Header (y = tblY + 44, h = 34)
  const headY = tblY + 44;
  panel(tblX + 16, headY, tblW - 32, 34, 'rgba(32, 38, 52, 0.85)', 6);
  const cols = [
    { label: '地号 / 房产名称', x: tblX + 32, w: 240, align: 'left' },
    { label: '品质星级', x: tblX + 290, w: 120, align: 'left' },
    { label: '时租效益', x: tblX + 430, w: 130, align: 'left' },
    { label: '挂机时长', x: tblX + 580, w: 130, align: 'left' },
    { label: '毛收益 / 偷盗损失', x: tblX + 730, w: 200, align: 'left' },
    { label: '本次到账 / 状态', x: tblX + tblW - 36, w: 150, align: 'right' }
  ];
  cols.forEach(c => {
    ctx.textAlign = c.align;
    text(c.label, c.x, headY + 22, 13, '#a0aec0', c.w, true);
  });
  ctx.textAlign = 'left';

  // Table Rows (start at tblY + 84)
  const rowStartY = tblY + 84;
  const rowH = 43;
  const rowGap = 5;
  const maxRows = 10;
  const displayItems = items.slice(0, maxRows);

  if (items.length === 0) {
    // Empty state
    panel(tblX + 32, rowStartY + 60, tblW - 64, 240, 'rgba(25, 30, 40, 0.65)', 10);
    ctx.textAlign = 'center';
    text('🏢', tblX + tblW / 2, rowStartY + 140, 48, '#a0aec0');
    text('名下暂无已落成的商业房产', tblX + tblW / 2, rowStartY + 185, 20, '#e2e8f0', 500, true);
    text('发送指令  .楼市 建造 <地号> <建筑>  开发商业地产，或发送  .楼市 建筑  查阅图鉴！', tblX + tblW / 2, rowStartY + 225, 15, '#ecc94b', 700);
    ctx.textAlign = 'left';
  } else {
    displayItems.forEach((it, index) => {
      const ry = rowStartY + index * (rowH + rowGap);
      const isAlt = index % 2 === 1;
      panel(tblX + 16, ry, tblW - 32, rowH, isAlt ? 'rgba(26, 32, 44, 0.75)' : 'rgba(20, 25, 35, 0.75)', 6);

      // Col 1: 地号 / 房产名称
      panel(tblX + 28, ry + 10, 36, 22, 'rgba(236, 201, 75, 0.15)', 4);
      ctx.textAlign = 'center';
      text(`#${it.id}`, tblX + 46, ry + 26, 12, '#ecc94b', 32, true);
      ctx.textAlign = 'left';
      text(it.name, tblX + 74, ry + 27, 16, '#edf3e9', 190, true);

      // Col 2: 品质星级
      const starStr = '⭐'.repeat(it.stars) || '0星';
      text(starStr, tblX + 290, ry + 27, 13, it.stars > 0 ? '#f6e05e' : '#a0aec0', 120);

      // Col 3: 时租效益
      text(`+${it.hourlyRent} 币/h`, tblX + 430, ry + 27, 14, '#68d391', 130, true);

      // Col 4: 挂机时长
      text(it.hoursText || '0分钟', tblX + 580, ry + 27, 14, '#cbd5e0', 130);

      // Col 5: 毛收益 / 偷盗损失
      if (it.stolen > 0) {
        text(`毛额 ${it.gross} | `, tblX + 730, ry + 27, 13, '#a0aec0', 80);
        text(`被盗 -${it.stolen}`, tblX + 810, ry + 27, 13, '#fc8181', 110, true);
      } else {
        text(`毛收益: ${it.gross} 币 (无失窃)`, tblX + 730, ry + 27, 13, '#a0aec0', 190);
      }

      // Col 6: 本次到账 / 状态
      ctx.textAlign = 'right';
      if (it.collected) {
        text(`+${money(it.net)} 币`, tblX + tblW - 36, ry + 27, 16, '#f6e05e', 140, true);
      } else {
        text('累积中', tblX + tblW - 36, ry + 27, 14, '#718096', 140);
      }
      ctx.textAlign = 'left';
    });

    if (items.length > maxRows) {
      const moreY = rowStartY + maxRows * (rowH + rowGap);
      panel(tblX + 16, moreY, tblW - 32, 28, 'rgba(236, 201, 75, 0.08)', 4);
      ctx.textAlign = 'center';
      text(`...及其他 ${items.length - maxRows} 处房产（已全部自动化清算入账）`, tblX + tblW / 2, moreY + 19, 13, '#ecc94b');
      ctx.textAlign = 'left';
    }
  }

  // Bottom Notice & Tip inside table container (y = tblY + 546)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.beginPath();
  ctx.moveTo(tblX + 20, tblY + 542);
  ctx.lineTo(tblX + tblW - 20, tblY + 542);
  ctx.stroke();

  text('💡 贴士：商业时租按分钟实时累积，每满 1 币即可提取；累积过久有被他人顺手偷租的风险，建议经常收取！', tblX + 24, tblY + 568, 13, '#a0aec0', 950);
  ctx.textAlign = 'right';
  text('快捷操作: .楼市 升级 1-5 | .楼市 建筑', tblX + tblW - 24, tblY + 568, 13, '#ecc94b', 300);
  ctx.textAlign = 'left';

  // 5. Footer Branding (y = 874)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('🏢 商业楼市帝国 · 5天收租回本，3天升级回本，大盘利好时拆迁套现暴赚', 36, 874);
  ctx.textAlign = 'right';
  ctx.fillText('骰娘好感度 · 黄金商业地产清算系统', 1164, 874);
  ctx.textAlign = 'left';

  ctx.restore();
}

// 5. Market Scene
function drawMarketScene(ctx, view) {
  const scene = view.marketScene || {};
  drawEstateSceneHeader(ctx, view, '#4299e1');

  // Top Countdown & News Bar
  roundedRect(ctx, 48, 106, 1104, 76, 8);
  ctx.fillStyle = 'rgba(16, 24, 38, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(66, 153, 225, 0.45)';
  ctx.stroke();

  ctx.fillStyle = '#f7f3ea';
  ctx.font = '700 17px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  const estateTrend = (typeof scene.prevEstateIndex === 'number' && typeof scene.estateIndex === 'number')
    ? (scene.estateIndex > scene.prevEstateIndex ? ' 📈' : (scene.estateIndex < scene.prevEstateIndex ? ' 📉' : ''))
    : '';
  const wInfo = scene.weather ? `   |   ${scene.weather.icon} ${scene.weather.name} (${scene.weather.shortCountdown})` : '';
  ctx.fillText(`⏰ 刷新倒计时: ${scene.countdown || '30:00'}   |   🏢 楼市指数: ${scene.estateIndex || 1.0}x${estateTrend}   |   现金: ${scene.coins || 0} 币${wInfo}`, 68, 134);

  const newsText = (scene.breakingNews && scene.breakingNews.length > 0)
    ? scene.breakingNews.join('   |   ')
    : '当前大盘行情温和波动，未见重大调控或恶劣灾害，适合按兵不动或择机建仓。';
  ctx.fillStyle = '#ecc94b';
  ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  // 新闻栏不再使用 fillText(maxWidth) 强行横向压缩；按自然字宽分成最多两行。
  const newsRows = wrapLine(ctx, `🔥【重磅快讯】${newsText}`, 800).slice(0, 2);
  newsRows.forEach((row, index) => ctx.fillText(row, 68, 158 + index * 16));
  ctx.fillStyle = '#90cdf4';
  ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`市场情绪：${scene.marketSentiment || '平稳交易 · 等待消息'}`, 900, 162);

  // 2 Tables (Left: Crops, Right: Animals)
  const tableW = 540;
  const tableH = 620;
  const tY = 196;

  const isMist = !!scene.isMist || (scene.weather && scene.weather.id === 'mist');
  if (isMist) {
    // 迷雾天气视觉：伸手不见五指，大雾遮蔽行情看板
    roundedRect(ctx, 48, tY, 1104, tableH, 10);
    ctx.fillStyle = 'rgba(16, 22, 28, 0.94)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(160, 174, 192, 0.4)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.lineWidth = 1;

    for (let fi = 0; fi < 5; fi++) {
      roundedRect(ctx, 48 + fi * 20, tY + 40 + fi * 105, 1104 - fi * 40, 75, 8);
      ctx.fillStyle = `rgba(226, 232, 240, ${0.03 + fi * 0.015})`;
      ctx.fill();
    }

    const cardW = 720, cardH = 260;
    const cX = 48 + (1104 - cardW) / 2;
    const cY = tY + (tableH - cardH) / 2;
    roundedRect(ctx, cX, cY, cardW, cardH, 12);
    ctx.fillStyle = 'rgba(10, 15, 20, 0.94)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(203, 213, 224, 0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.lineWidth = 1;

    ctx.textAlign = 'center';
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 32px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('🌁 迷雾锁市 · 伸手不见五指', cX + cardW / 2, cY + 70);

    ctx.fillStyle = '#a0aec0';
    ctx.font = '16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('浓重大雾彻底笼罩了万象商交所的全部行情看板', cX + cardW / 2, cY + 115);
    ctx.fillText('所有作物的具体价格、涨跌走向与看板数据均已湮灭于浓雾之中……', cX + cardW / 2, cY + 145);

    roundedRect(ctx, cX + 60, cY + 175, cardW - 120, 48, 6);
    ctx.fillStyle = 'rgba(236, 201, 75, 0.12)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(236, 201, 75, 0.4)';
    ctx.stroke();

    ctx.fillStyle = '#ecc94b';
    ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('💡【重要提示】顶部突发快讯仍可正常接收，请耐心等待雾气散去', cX + cardW / 2, cY + 205);
    ctx.textAlign = 'left';
  } else {
    const isFog = !!scene.isFog || (scene.weather && scene.weather.id === 'fog');
    const suspendedSet = new Set(scene.suspendedNames || (scene.weather && scene.weather.suspendedNames) || []);

    // Crops Board
    roundedRect(ctx, 48, tY, tableW, tableH, 8);
    ctx.fillStyle = 'rgba(14, 26, 22, 0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(72, 187, 120, 0.45)';
    ctx.stroke();

    ctx.fillStyle = '#48bb78';
    ctx.fillRect(48, tY, tableW, 5);
    ctx.fillStyle = '#68d391';
    ctx.font = '700 19px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('🌱 农场作物实时行情表（现价/上期涨跌）', 68, tY + 36);

    const CROP_COLS = [
      { key: 'name', text: '作物名称', x: 68 },
      { key: 'cost', text: '种子成本', x: 175 },
      { key: 'cycle', text: '成长周期', x: 265 },
      { key: 'price', text: '产物现价', x: 355 },
      { key: 'trend', text: '行情涨跌', x: 455 }
    ];

    ctx.fillStyle = '#a0aec0';
    ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    CROP_COLS.forEach((col) => {
      ctx.fillText(col.text, col.x, tY + 68);
    });

    const cropPrices = scene.cropPrices || {};
    const prevCropPrices = scene.prevCropPrices || {};
    CROPS_DEF.forEach((c, idx) => {
      const rY = tY + 94 + idx * 25;
      const cur = cropPrices[c.id] || c.baseProductPrice;
      const prev = prevCropPrices[c.id] || c.baseProductPrice;
      const pct = prev > 0 ? Math.round((cur / prev - 1) * 100) : 0;
      const isSuspended = suspendedSet.has(c.productName) || suspendedSet.has(c.name) || suspendedSet.has(c.id);

      if (idx % 2 === 1) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.02)';
        ctx.fillRect(56, rY - 17, tableW - 16, 23);
      }
      ctx.fillStyle = isSuspended ? '#a0aec0' : '#f7fafc';
      ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(c.name + (isSuspended ? ' [停市]' : ''), CROP_COLS[0].x, rY);

      ctx.fillStyle = '#cbd5e0';
      ctx.fillText(isFog ? '🌫️ 遮蔽' : `${c.seedPrice} 币`, CROP_COLS[1].x, rY);
      ctx.fillText(`${c.growMinutes} 分`, CROP_COLS[2].x, rY);

      if (isSuspended) {
        ctx.fillStyle = '#718096';
        ctx.fillText(isFog ? '??? 币' : `${cur} 币`, CROP_COLS[3].x, rY);
        ctx.fillStyle = '#fc8181';
        ctx.fillText('🚫 停市', CROP_COLS[4].x, rY);
      } else if (isFog) {
        ctx.fillStyle = '#a0aec0';
        ctx.fillText('??? 币', CROP_COLS[3].x, rY);
        if (pct > 0) {
          ctx.fillStyle = '#fc8181';
          ctx.fillText('📈 上涨', CROP_COLS[4].x, rY);
        } else if (pct < 0) {
          ctx.fillStyle = '#68d391';
          ctx.fillText('📉 下跌', CROP_COLS[4].x, rY);
        } else {
          ctx.fillStyle = '#a0aec0';
          ctx.fillText('持平 --', CROP_COLS[4].x, rY);
        }
      } else {
        ctx.fillStyle = '#ffd700';
        ctx.fillText(`${cur} 币`, CROP_COLS[3].x, rY);
        if (pct > 0) {
          ctx.fillStyle = '#fc8181';
          ctx.fillText(`+${pct}% 📈`, CROP_COLS[4].x, rY);
        } else if (pct < 0) {
          ctx.fillStyle = '#68d391';
          ctx.fillText(`${pct}% 📉`, CROP_COLS[4].x, rY);
        } else {
          ctx.fillStyle = '#a0aec0';
          ctx.fillText('持平 --', CROP_COLS[4].x, rY);
        }
      }
    });

    // Animals Board
    roundedRect(ctx, 612, tY, tableW, tableH, 8);
    ctx.fillStyle = 'rgba(28, 22, 16, 0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(237, 137, 54, 0.45)';
    ctx.stroke();

    ctx.fillStyle = '#ed8936';
    ctx.fillRect(612, tY, tableW, 5);
    ctx.fillStyle = '#f6ad55';
    ctx.font = '700 19px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('🐣 阳光牧场副产品实时行情表', 632, tY + 36);

    const ANIMAL_COLS = [
      { key: 'name', text: '动物品类', x: 632 },
      { key: 'cost', text: '幼崽成本', x: 739 },
      { key: 'cycle', text: '成长周期', x: 829 },
      { key: 'price', text: '产物现价', x: 919 },
      { key: 'trend', text: '行情涨跌', x: 1019 }
    ];

    ctx.fillStyle = '#a0aec0';
    ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ANIMAL_COLS.forEach((col) => {
      ctx.fillText(col.text, col.x, tY + 68);
    });

    const animalPrices = scene.animalPrices || {};
    const prevAnimalPrices = scene.prevAnimalPrices || {};
    ANIMALS_DEF.forEach((a, idx) => {
      const rY = tY + 94 + idx * 25;
      const cur = animalPrices[a.id] || a.baseProductPrice;
      const prev = prevAnimalPrices[a.id] || a.baseProductPrice;
      const pct = prev > 0 ? Math.round((cur / prev - 1) * 100) : 0;
      const isSuspended = suspendedSet.has(a.productName) || suspendedSet.has(a.name) || suspendedSet.has(a.id);

      if (idx % 2 === 1) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.02)';
        ctx.fillRect(620, rY - 17, tableW - 16, 23);
      }
      ctx.fillStyle = isSuspended ? '#a0aec0' : '#f7fafc';
      ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(a.name + (isSuspended ? ' [停市]' : ''), ANIMAL_COLS[0].x, rY);

      ctx.fillStyle = '#cbd5e0';
      ctx.fillText(isFog ? '🌫️ 遮蔽' : `${a.cubPrice} 币`, ANIMAL_COLS[1].x, rY);
      ctx.fillText(`${a.growMinutes} 分`, ANIMAL_COLS[2].x, rY);

      if (isSuspended) {
        ctx.fillStyle = '#718096';
        ctx.fillText(isFog ? '??? 币' : `${cur} 币`, ANIMAL_COLS[3].x, rY);
        ctx.fillStyle = '#fc8181';
        ctx.fillText('🚫 停市', ANIMAL_COLS[4].x, rY);
      } else if (isFog) {
        ctx.fillStyle = '#a0aec0';
        ctx.fillText('??? 币', ANIMAL_COLS[3].x, rY);
        if (pct > 0) {
          ctx.fillStyle = '#fc8181';
          ctx.fillText('📈 上涨', ANIMAL_COLS[4].x, rY);
        } else if (pct < 0) {
          ctx.fillStyle = '#68d391';
          ctx.fillText('📉 下跌', ANIMAL_COLS[4].x, rY);
        } else {
          ctx.fillStyle = '#a0aec0';
          ctx.fillText('持平 --', ANIMAL_COLS[4].x, rY);
        }
      } else {
        ctx.fillStyle = '#ffd700';
        ctx.fillText(`${cur} 币`, ANIMAL_COLS[3].x, rY);
        if (pct > 0) {
          ctx.fillStyle = '#fc8181';
          ctx.fillText(`+${pct}% 📈`, ANIMAL_COLS[4].x, rY);
        } else if (pct < 0) {
          ctx.fillStyle = '#68d391';
          ctx.fillText(`${pct}% 📉`, ANIMAL_COLS[4].x, rY);
        } else {
          ctx.fillStyle = '#a0aec0';
          ctx.fillText('持平 --', ANIMAL_COLS[4].x, rY);
        }
      }
    });
  }

  // Footer branding
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`仓库现存 ${scene.warehouseCount || 0} 件，清仓估值 ~${scene.warehouseValue || 0} 币（🌱自产保底高于市价） · 指令: .仓库 | .市场 买入/出售/一键出售`, 1140, 876);
  ctx.textAlign = 'left';
}

// Equipment illustrations use vector primitives so Linux does not need emoji fonts.
function drawRentalDevice(ctx, id, x, y, color) {
  ctx.save(); ctx.translate(x, y); ctx.lineWidth = 2.5; ctx.lineCap = 'round';
  const line = (points) => { ctx.beginPath(); points.forEach((p,i) => i ? ctx.lineTo(...p) : ctx.moveTo(...p)); ctx.stroke(); };
  const box = (x,y,w,h,r=5) => { roundedRect(ctx,x,y,w,h,r); ctx.fill(); ctx.stroke(); };
  const circle = (x,y,r) => { ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.stroke(); };
  ctx.strokeStyle = color; ctx.fillStyle = '#183c43';
  if (['cooler','fridge'].includes(id)) {
    box(-22,-34,44,65); line([[-22,-10],[22,-10]]); line([[13,1],[13,15]]);
    if(id==='cooler') { circle(-2,10,13); for(let i=0;i<4;i++){ctx.save();ctx.translate(-2,10);ctx.rotate(i*Math.PI/2);line([[0,0],[7,-5],[9,2]]);ctx.restore();} }
    else { for(let i=0;i<3;i++){ctx.save();ctx.translate(-3,9);ctx.rotate(i*Math.PI/3);line([[-10,0],[10,0]]);ctx.restore();} }
    line([[-15,32],[-15,36]]);line([[15,32],[15,36]]);
  } else if (['fertilizer','nutrient','feed','rebate'].includes(id)) {
    const bag = id==='fertilizer'||id==='feed';
    if(bag) {box(-24,-27,48,57,10);line([[-18,-21],[18,-21]]);}
    else { box(-9,-35,18,12,3);line([[-8,-23],[-8,-12],[-25,21],[-21,30],[21,30],[25,21],[8,-12],[8,-23]]);line([[-18,13],[18,13]]); }
    if(id==='rebate'){circle(0,10,10);line([[-3,4],[4,10],[-3,16]]);}
    else if(id==='feed'){line([[-12,7],[-6,-3],[9,0],[15,12],[2,19],[-12,7]]);}
    else {line([[0,22],[0,-1]]);line([[0,10],[-11,0],[-11,10],[0,15],[11,6],[11,-3],[0,6]]);}
  } else if (['permit','bulk'].includes(id)) {
    box(-24,-31,48,62,4); line([[-14,-19],[14,-19]]);line([[-14,-9],[7,-9]]);line([[-14,1],[14,1]]);
    circle(5,18,9);line([[1,18],[4,21],[10,14]]);
    if(id==='bulk')line([[-31,-22],[-31,36],[16,36]]);
  } else if (id==='chip') {
    box(-21,-21,42,42);box(-12,-12,24,24,2);
    for(let i=-15;i<=15;i+=10){line([[i,-29],[i,-21]]);line([[i,21],[i,29]]);line([[-29,i],[-21,i]]);line([[21,i],[29,i]]);}
  } else if(id==='robot') {
    box(-27,-18,54,40,9);line([[0,-18],[0,-29]]);circle(0,-33,3);
    circle(-12,-2,4);circle(12,-2,4);line([[-12,12],[12,12]]);
    circle(-17,29,7);circle(17,29,7);line([[-27,0],[-36,8],[-36,20]]);line([[27,0],[36,8],[36,20]]);
  } else if(['cloak','escape'].includes(id)) {
    line([[0,-34],[-16,-18],[-30,29],[0,19],[30,29],[16,-18],[0,-34]]);
    circle(0,-12,9);line([[-8,12],[0,4],[8,12]]);
    if(id==='escape'){circle(0,1,37);line([[27,-29],[36,-29],[36,-20]]);}
  } else if(['radar','oracle'].includes(id)) {
    circle(0,0,30);circle(0,0,18);circle(0,0,5);line([[0,0],[23,-21]]);
    line([[-35,0],[35,0]]);line([[0,-35],[0,35]]);
    ctx.fillStyle=color;ctx.beginPath();ctx.arc(-14,17,3,0,Math.PI*2);ctx.fill();
    if(id==='oracle'){line([[-23,36],[23,36]]);line([[0,30],[0,36]]);}
  } else if(id==='twins') {
    circle(-15,0,16);circle(15,0,16);line([[-15,-28],[-15,-18]]);line([[-25,-24],[-20,-19]]);
    line([[7,-14],[4,-29],[15,-20],[26,-29],[23,-14]]);line([[-9,24],[9,24],[3,30]]);
  } else if(id==='rent') {
    box(-26,-20,24,51,2);box(2,-33,24,64,2);
    for(let j=0;j<3;j++)for(let i=0;i<2;i++){line([[-20+i*10,-10+j*12],[-17+i*10,-10+j*12]]);line([[8+i*10,-22+j*12],[11+i*10,-22+j*12]]);}
  } else if(id==='climate') {
    ctx.beginPath();ctx.arc(0,12,31,Math.PI,Math.PI*2);ctx.stroke();line([[-31,12],[31,12]]);line([[-36,19],[36,19]]);
    circle(0,-32,7);line([[0,12],[0,-16]]);line([[-15,12],[-10,-10]]);line([[15,12],[10,-10]]);
  } else if(id==='gloves') {
    line([[-25,31],[-25,4],[-15,-11],[-15,-28],[-6,-28],[-6,-10],[-15,7],[-15,31]]);
    line([[25,31],[25,4],[15,-11],[15,-28],[6,-28],[6,-10],[15,7],[15,31]]);
    line([[-15,-28],[-24,-35],[-31,-28]]);line([[15,-28],[24,-35],[31,-28]]);
  }
  ctx.restore();
}

function drawRentalScene(ctx, view) {
  const s = view.rentalScene, colors = { '保鲜':'#83dffa','交易':'#edc37b','安防':'#f39581','农牧':'#9ae5b1','博弈':'#c9a2f5','潜行':'#9daff5','情报':'#7ce3d8','楼市':'#edc37b' };
  const bg = ctx.createLinearGradient(0,0,1200,900);bg.addColorStop(0,'#102e36');bg.addColorStop(1,'#07161f');ctx.fillStyle=bg;ctx.fillRect(0,0,1200,900);
  ctx.strokeStyle='#1b3a43';ctx.lineWidth=1;
  for(let x=0;x<1200;x+=40){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,900);ctx.stroke();}
  for(let y=0;y<900;y+=40){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(1200,y);ctx.stroke();}
  const text=(str,x,y,size=18,color='#dceceb',bold=false)=>{ctx.font=`${bold?'700':'400'} ${size}px "Segoe UI Emoji", "Microsoft YaHei", sans-serif`;ctx.fillStyle=color;ctx.textAlign='left';ctx.textBaseline='alphabetic';ctx.fillText(String(str),x,y);};
  const wrap=(str,x,y,width,size=18,color='#b7cecf',maxLines=3)=>{
    ctx.font=`400 ${size}px "Segoe UI Emoji", "Microsoft YaHei", sans-serif`;let lines=[],line='';
    for(const char of String(str||'')){if(char==='\n'||ctx.measureText(line+char).width>width){lines.push(line);line=char==='\n'?'':char;}else line+=char;}
    if(line)lines.push(line);lines.slice(0,maxLines).forEach((l,i)=>text(i===maxLines-1&&lines.length>maxLines?l.slice(0,-1)+'…':l,x,y+i*(size+7),size,color));
  };
  const panel=(x,y,w,h,fill='#102831',stroke='#30505b')=>{roundedRect(ctx,x,y,w,h,16);ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=stroke;ctx.lineWidth=1;ctx.stroke();};
  text('ESTATE  /  EQUIPMENT ATELIER',40,35,13,'#76b9bd',true);
  if (s.weather) {
    text(`${s.weather.icon || '🌤️'} ${s.weather.name || ''} · ${s.weather.shortCountdown || ''}${s.isRainDoubled ? ' · 🌧️租金翻倍中' : ''}`, 260, 35, 13, s.isRainDoubled ? '#f39581' : '#94b7bb', true);
  }
  const title={inventory:'我的设备库',help:'设备使用指南',radar:'全域财富雷达',forecast:'下一期行情情报'}[s.mode]||'庄园设备租赁';
  text(title,40,88,38,'#eff6ee',true);
  wrap(`${s.name} · ${s.mode==='inventory'?'独立存储，随取随用':'专业设备，为每一步经营加码'}`,42,118,690,16,'#94b7bb',1);
  panel(886,34,274,94,'#1e383a','#58736b');text('可用游戏币',910,63,14,'#aed1bd');text(Number(s.balance||0).toLocaleString('en-US'),910,102,30,'#f2d19a',true);
  if (s.isRainDoubled) {
    panel(40,144,1120,67,'#2b1a14','#a85032');
  } else {
    panel(40,144,1120,67,'#193b41','#386369');
  }
  wrap(s.notice || '01 租用设备    →    02 立即启用 / 进入专属库存    →    03 指定目标消耗    →    04 按条件触发',60,172,1080,17,s.isRainDoubled ? '#ffd2b8' : '#cbebe5',2);
  if(['shop','inventory'].includes(s.mode)) {
    const items=(s.items||[]).slice(0,6);
    items.forEach((d,i)=>{
      const x=40+(i%3)*382, y=232+Math.floor(i/3)*257, c=colors[d.category]||'#91d9d3';
      panel(x,y,356,240,'#102831',d.active?'#699d83':'#30505b');
      const glow=ctx.createRadialGradient(x+303,y+54,0,x+303,y+54,58);glow.addColorStop(0,'#294952');glow.addColorStop(1,'#102831');ctx.fillStyle=glow;ctx.fillRect(x+247,y+7,103,100);
      drawRentalDevice(ctx,d.id,x+302,y+55,c);
      text(String(d.number).padStart(2,'0')+'  /  '+d.category,x+18,y+27,13,c,true);
      wrap(d.name,x+18,y+57,226,20,'#eff4ed',2);
      text(`${d.cost} 币`,x+18,y+113,25,c,true);text(d.duration,x+118,y+111,13,'#adc8cc');
      wrap(d.desc,x+18,y+143,320,16,'#b7cecf',3);
      ctx.fillStyle='#23444a';ctx.fillRect(x+18,y+207,320,1);
      text(d.active?'● 生效中':`库存 ×${d.stock||0}`,x+18,y+229,13,d.active?'#9ae5b1':'#90abb1');
      ctx.textAlign='right';ctx.font='400 12px "Microsoft YaHei", sans-serif';ctx.fillStyle='#a9c9ca';ctx.fillText(d.active?d.status.replace('生效中 · ',''):s.mode==='shop'?`.设备 租用 ${d.number}`:`.设备 使用 ${d.number}`,x+337,y+229);ctx.textAlign='left';
    });
    if(!items.length){panel(40,232,1120,497);drawRentalDevice(ctx,'robot',600,385,'#83dffa');text('设备库暂时为空',479,473,28,'#e9f2e9',true);text('发送 .设备 查看可租用设备；租用后持续型设备会立即启用。',308,523,19);}
  } else {
    const reports=s.reports||[];
    if(s.mode==='radar') {
      reports.slice(0,6).forEach((r,i)=>{const x=40+i%2*570,y=232+Math.floor(i/2)*172;panel(x,y,550,154);text('目标 '+((s.page-1)*6+i+1),x+18,y+28,13,'#7ce3d8',true);wrap(r,x+18,y+57,510,17,'#d5e6df',3);});
      if(!reports.length)text('当前没有可供侦察的其他庄园。',70,285,24);
    } else if(s.mode==='forecast') {
      panel(40,232,1120,154);wrap(reports[0],60,263,1080,18,'#edcc8e',4);
      reports.slice(1,9).forEach((r,i)=>{const x=40+i%2*570,y=402+Math.floor(i/2)*83;panel(x,y,550,69);text(r,x+20,y+43,21,'#cbeae1',true);});
    } else {
      panel(40,232,1120,510);reports.slice(0,10).forEach((r,i)=>wrap(`${i+1}. ${r}`,65,261+i*47,1070,17,'#d4e6dd',2));
    }
  }
  panel(40,762,1120,101,'#0b212b');
  text(`第 ${s.page||1} / ${s.pages||1} 页`,61,790,16,'#f1cd92',true);
  text(`累计租用 ${s.spent||0} 币   ·   使用 ${s.uses||0} 次   ·   培养舱返还 ${s.rebates||0} 币`,252,790,15,'#a9c5c7');
  text('.设备 租用 编号 [数量]    .设备 使用 编号 [目标]    .设备库 [页码]',61,821,18,'#e0eae2');
  text('商店翻页：.设备 2 / .设备 3    ·    详细用法：.设备 教程    ·    庄园动态可查看自动触发记录',61,847,14,'#8fafb6');
  ctx.textAlign='right';ctx.font='12px sans-serif';ctx.fillStyle='#648d98';ctx.fillText('AIR  /  MANOR LAB',1159,888);ctx.textAlign='left';
}

// 6. Security Scene
function drawSecurityScene(ctx, view) {
  const scene = view.securityScene || {};
  drawEstateSceneHeader(ctx, view, '#e53e3e');
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f7f3ea'; ctx.font = '700 19px "Microsoft YaHei", sans-serif';
  ctx.fillText('当前防线：' + (scene.currentName || '暂无安保'), 62, 132, 740);
  ctx.textAlign = 'right'; ctx.fillStyle = '#f3c969';
  ctx.fillText('余额 ' + (scene.coins || 0) + ' 币', 1138, 132);
  ctx.textAlign = 'left'; ctx.font = '15px "Microsoft YaHei", sans-serif'; ctx.fillStyle = '#b7c7dc';
  ctx.fillText('剩余防护 ' + (scene.charges || 0) + '/10 次 · 每次遭遇偷窃消耗1次，无论成败', 62, 163);
  const colors = ['#8bafba', '#8bbba1', '#77b7d9', '#a594dd', '#ddb778', '#6cd8d2', '#99a7ff', '#f1a4d5'];
  (scene.tiers || SECURITY_DEF).slice(0, 8).forEach((t, i) => {
    const x = 48 + (i % 4) * 280, y = 192 + Math.floor(i / 4) * 254, w = 264;
    const color = colors[i], active = scene.level === t.level;
    roundedRect(ctx, x, y, w, 238, 14); ctx.fillStyle = active ? '#302137' : 'rgba(20,25,36,0.94)'; ctx.fill();
    ctx.strokeStyle = active ? color : '#3a4252'; ctx.lineWidth = active ? 3 : 1; ctx.stroke(); ctx.lineWidth = 1;
    ctx.textAlign = 'left'; ctx.fillStyle = color; ctx.font = '800 22px "Microsoft YaHei", sans-serif';
    ctx.fillText('Lv.' + t.level, x + 18, y + 32);
    ctx.textAlign = 'right'; ctx.font = '13px "Microsoft YaHei", sans-serif';
    ctx.fillText(active ? '已部署' : '10次合同', x + w - 18, y + 30);
    ctx.textAlign = 'center'; ctx.fillStyle = '#f4f3f8'; ctx.font = '700 18px "Microsoft YaHei", sans-serif';
    ctx.fillText(t.name, x + w / 2, y + 65, w - 28);
    ctx.fillStyle = '#f3c969'; ctx.font = '700 21px "Microsoft YaHei", sans-serif';
    ctx.fillText((scene.tiers ? t.hireCost : [80, 180, 380, 720, 1200, 1900, 2900, 4200][i]) + ' 游戏币', x + w / 2, y + 101);
    ctx.textAlign = 'left'; ctx.fillStyle = '#cbd5e0'; ctx.font = '15px "Microsoft YaHei", sans-serif';
    ctx.fillText('抓捕率 ' + Math.round(t.catchRate * 100) + '%', x + 18, y + 132);
    roundedRect(ctx, x + 18, y + 144, w - 36, 8, 4); ctx.fillStyle = '#394354'; ctx.fill();
    roundedRect(ctx, x + 18, y + 144, (w - 36) * t.catchRate, 8, 4); ctx.fillStyle = color; ctx.fill();
    ctx.fillStyle = '#d9dfeb'; ctx.font = '14px "Microsoft YaHei", sans-serif';
    ctx.fillText('罚金 ' + Math.round(t.fineMult * 100) + '% · 保留产物+罚金 ' + (1 + t.fineMult).toFixed(2) + 'x', x + 18, y + 179);
    ctx.textAlign = 'center'; ctx.fillStyle = color; ctx.font = '700 15px "Microsoft YaHei", sans-serif';
    ctx.fillText('.安保 雇佣 ' + t.level, x + w / 2, y + 216);
  });
  ctx.textAlign = 'left';
  roundedRect(ctx, 48, 712, 1104, 134, 12); ctx.fillStyle = 'rgba(20,25,36,0.94)'; ctx.fill();
  ctx.font = '16px "Microsoft YaHei", sans-serif'; ctx.fillStyle = '#f3c969';
  ctx.fillText(view.quote || '签订防护合同，守住你的庄园收益。', 68, 742, 1064);
  ctx.fillStyle = '#c4cedd'; ctx.font = '14px "Microsoft YaHei", sans-serif';
  ctx.fillText('抓捕覆盖农田、牧场和租金；罚金按本次目标市价计算，最低30币，最多扣除小偷当前余额。', 68, 773);
  ctx.fillText('罚金全额归庄园主；产物保留与罚金比例仅为参考，不是固定收益或期望收益。', 68, 799);
  ctx.fillText('重新雇佣重置10次防护；.安保 自定义 可保存专属守卫与文案，全等级通用。', 68, 825);
  ctx.textAlign = 'right'; ctx.fillStyle = '#a0aec0'; ctx.fillText('庄园安保指挥部 · .安保 雇佣 <1~8>', 1138, 877); ctx.textAlign = 'left';
}

// 7. Seed Store Scene (All 20 Seeds in 4 rows x 5 cols)
function drawSeedStoreScene(ctx, view) {
  const scene = view.seedStoreScene || {};
  drawEstateSceneHeader(ctx, view, '#48bb78');

  // Top Stats Bar
  roundedRect(ctx, 48, 106, 1104, 46, 8);
  ctx.fillStyle = 'rgba(15, 23, 18, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(72, 187, 120, 0.4)';
  ctx.stroke();

  ctx.fillStyle = '#f7f3ea';
  ctx.font = '700 17px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`🌱 农场种子选购大厅 (全20种)   |   现金: ${scene.coins || 0} 游戏币   |   半小时大盘刷新倒计时: ${scene.countdown || '30:00'}`, 68, 135);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#f3c969';
  ctx.fillText(`播种指令: .农场 播种 <地号> <作物名>`, 1132, 135);
  ctx.textAlign = 'left';

  // 4 rows x 5 cols grid = 20 cards
  const startX = 48;
  const startY = 162;
  const cardW = 210;
  const cardH = 160;
  const gapX = 13.5;
  const gapY = 12;

  const cropPrices = scene.cropPrices || {};
  CROPS_DEF.forEach((c, i) => {
    const col = i % 5;
    const row = Math.floor(i / 5);
    const x = startX + col * (cardW + gapX);
    const y = startY + row * (cardH + gapY);
    const curPrice = cropPrices[c.id] || c.baseProductPrice;
    const icon = CROP_ICONS[c.id] || '🌱';
    const pct = Math.round((curPrice / c.baseProductPrice - 1) * 100);

    roundedRect(ctx, x, y, cardW, cardH, 8);
    ctx.fillStyle = 'rgba(20, 34, 24, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(72, 187, 120, 0.45)';
    ctx.stroke();

    // Top indicator
    ctx.fillStyle = '#48bb78';
    ctx.fillRect(x, y, cardW, 4);

    // Number & Grow time
    ctx.fillStyle = '#68d391';
    ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`#${i + 1}`, x + 10, y + 22);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#cbd5e0';
    ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`⏱️ ${c.growMinutes}分钟`, x + cardW - 10, y + 22);
    ctx.textAlign = 'left';

    // Title
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f7fafc';
    ctx.font = '700 18px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`${icon} ${c.name}`, x + cardW / 2, y + 54);

    // Price
    const ratio = curPrice / c.baseProductPrice;
    const curSeedPrice = Math.max(1, Math.round(c.seedPrice * ratio));
    ctx.fillStyle = '#f3c969';
    ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`种子售价: ${curSeedPrice} 币`, x + cardW / 2, y + 80);

    // Yield
    ctx.fillStyle = '#c6f6d5';
    ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`产出: ${c.baseYield}份 ${c.productName}`, x + cardW / 2, y + 106);

    // Current Price with Trend
    ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    const trendText = pct > 0 ? `+${pct}% 📈` : pct < 0 ? `${pct}% 📉` : `持平`;
    const trendColor = pct > 0 ? '#fc8181' : pct < 0 ? '#68d391' : '#a0aec0';
    ctx.fillStyle = '#ffd700';
    ctx.fillText(`现价: ${curPrice}币 `, x + cardW / 2 - 24, y + 130);
    ctx.fillStyle = trendColor;
    ctx.fillText(`(${trendText})`, x + cardW / 2 + 36, y + 130);

    // Button outline shortcut
    roundedRect(ctx, x + 14, y + 140, cardW - 28, 16, 3);
    ctx.fillStyle = 'rgba(72, 187, 120, 0.15)';
    ctx.fill();
    ctx.fillStyle = '#68d391';
    ctx.font = '10px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`快速播种: .农场 播种 1 ${c.name}`, x + cardW / 2, y + 152);

    ctx.textAlign = 'left';
  });

  // Footer branding
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('骰娘好感度 · 生态农场种子中心 · 支持一键播种：.农场 播种 一键 <作物名>', 1140, 876);
  ctx.textAlign = 'left';
}

// 8. Cub Store Scene (All 20 Animals in 4 rows x 5 cols)
function drawCubStoreScene(ctx, view) {
  const scene = view.cubStoreScene || {};
  drawEstateSceneHeader(ctx, view, '#ed8936');

  // Top Stats Bar
  roundedRect(ctx, 48, 106, 1104, 46, 8);
  ctx.fillStyle = 'rgba(28, 20, 14, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(237, 137, 54, 0.4)';
  ctx.stroke();

  ctx.fillStyle = '#f7f3ea';
  ctx.font = '700 17px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`🐣 阳光牧场幼崽繁育中心 (全20种)   |   现金: ${scene.coins || 0} 游戏币   |   半小时大盘刷新倒计时: ${scene.countdown || '30:00'}`, 68, 135);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#f3c969';
  ctx.fillText(`养殖指令: .牧场 养殖 <圈号> <动物名>`, 1132, 135);
  ctx.textAlign = 'left';

  const startX = 48;
  const startY = 162;
  const cardW = 210;
  const cardH = 160;
  const gapX = 13.5;
  const gapY = 12;

  const animalPrices = scene.animalPrices || {};
  ANIMALS_DEF.forEach((a, i) => {
    const col = i % 5;
    const row = Math.floor(i / 5);
    const x = startX + col * (cardW + gapX);
    const y = startY + row * (cardH + gapY);
    const curPrice = animalPrices[a.id] || a.baseProductPrice;
    const icon = ANIMAL_ICONS[a.id] || '🐾';
    const pct = Math.round((curPrice / a.baseProductPrice - 1) * 100);

    roundedRect(ctx, x, y, cardW, cardH, 8);
    ctx.fillStyle = 'rgba(38, 26, 18, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(237, 137, 54, 0.45)';
    ctx.stroke();

    ctx.fillStyle = '#ed8936';
    ctx.fillRect(x, y, cardW, 4);

    // Number & Grow time
    ctx.fillStyle = '#f6ad55';
    ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`#${i + 1}`, x + 10, y + 22);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#cbd5e0';
    ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`⏱️ ${a.growMinutes}分钟`, x + cardW - 10, y + 22);
    ctx.textAlign = 'left';

    // Title
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f7fafc';
    ctx.font = '700 18px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`${icon} ${a.name}`, x + cardW / 2, y + 54);

    // Price
    const ratio = curPrice / a.baseProductPrice;
    const curCubPrice = Math.max(1, Math.round(a.cubPrice * ratio));
    ctx.fillStyle = '#f3c969';
    ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`幼崽售价: ${curCubPrice} 币`, x + cardW / 2, y + 80);

    // Yield
    ctx.fillStyle = '#feebc8';
    ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`产出: ${a.baseYield}份 ${a.productName.slice(0, 7)}`, x + cardW / 2, y + 106);

    // Current Price with Trend
    ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    const trendText = pct > 0 ? `+${pct}% 📈` : pct < 0 ? `${pct}% 📉` : `持平`;
    const trendColor = pct > 0 ? '#fc8181' : pct < 0 ? '#68d391' : '#a0aec0';
    ctx.fillStyle = '#ffd700';
    ctx.fillText(`现价: ${curPrice}币 `, x + cardW / 2 - 24, y + 130);
    ctx.fillStyle = trendColor;
    ctx.fillText(`(${trendText})`, x + cardW / 2 + 36, y + 130);

    // Quick tip
    roundedRect(ctx, x + 14, y + 140, cardW - 28, 16, 3);
    ctx.fillStyle = 'rgba(237, 137, 54, 0.15)';
    ctx.fill();
    ctx.fillStyle = '#f6ad55';
    ctx.font = '10px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`快速养殖: .牧场 养殖 1 ${a.name.slice(0, 4)}`, x + cardW / 2, y + 152);

    ctx.textAlign = 'left';
  });

  // Footer branding
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('骰娘好感度 · 阳光牧场幼崽中心 · 支持一键养殖：.牧场 养殖 一键 <动物名>', 1140, 876);
  ctx.textAlign = 'left';
}

// 9. Building Store Scene (All 6 Commercial Buildings Showcase)
function drawBuildingStoreScene(ctx, view) {
  const scene = view.buildingStoreScene || {};
  drawEstateSceneHeader(ctx, view, '#ecc94b');

  // Top Notice Bar
  roundedRect(ctx, 48, 106, 1104, 52, 8);
  ctx.fillStyle = 'rgba(26, 22, 14, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(236, 201, 75, 0.45)';
  ctx.stroke();

  ctx.fillStyle = '#f7f3ea';
  ctx.font = '700 17px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`🏢 商业地产全系精算图鉴   |   现金: ${scene.coins || 0} 游戏币   |   楼市大盘拆迁指数: ${scene.estateIndex || 1.0}x`, 68, 133);

  ctx.fillStyle = '#ecc94b';
  ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('💡【商业地产开发指南】建造造价随楼市大盘实时浮动；拆迁补偿按大盘公允估值结算并享1.5倍成本收益上限保护！', 68, 150);

  // 2 rows x 3 cols = 6 Deluxe Cards
  const startX = 48;
  const startY = 170;
  const cardW = 354;
  const cardH = 265;
  const gapX = 21;
  const gapY = 16;

  BUILDINGS_DEF.forEach((b, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = startX + col * (cardW + gapX);
    const y = startY + row * (cardH + gapY);
    const icon = BUILDING_ICONS[b.id] || '🏢';

    roundedRect(ctx, x, y, cardW, cardH, 10);
    ctx.fillStyle = 'rgba(32, 28, 16, 0.94)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(236, 201, 75, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.lineWidth = 1;

    ctx.fillStyle = '#ecc94b';
    ctx.fillRect(x, y, cardW, 5);

    // Number & Building Name
    ctx.fillStyle = '#f6e05e';
    ctx.font = '700 22px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`${icon} ${b.name}`, x + 20, y + 36);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#cbd5e0';
    ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`代号: ${b.id}`, x + cardW - 20, y + 34);
    ctx.textAlign = 'left';

    // Base cost & Rent
    roundedRect(ctx, x + 16, y + 50, cardW - 32, 60, 6);
    ctx.fillStyle = 'rgba(236, 201, 75, 0.1)';
    ctx.fill();

    const estateIdx = typeof scene.estateIndex === 'number' ? scene.estateIndex : 1.0;
    const curPrice = Math.max(10, Math.round(b.basePrice * estateIdx));
    ctx.fillStyle = '#f3c969';
    ctx.font = '700 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`💰 实时建造造价: ${curPrice} 游戏币 (${estateIdx}x)`, x + 26, y + 74);
    ctx.fillStyle = '#68d391';
    ctx.fillText(`💵 基础收租时效: +${b.baseRentPerHour} 币/h`, x + 26, y + 98);

    // Upgrade cost & Rent
    roundedRect(ctx, x + 16, y + 118, cardW - 32, 60, 6);
    ctx.fillStyle = 'rgba(72, 187, 120, 0.08)';
    ctx.fill();

    ctx.fillStyle = '#ecc94b';
    ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`⭐ 升星造价: ${b.upgradeCost} 币/星 (上限5星)`, x + 26, y + 142);
    ctx.fillStyle = '#48bb78';
    ctx.fillText(`📈 升星增幅: +${b.upgradeRentPerHour} 币/h`, x + 26, y + 164);

    // 5-star max
    const maxRent = b.baseRentPerHour + b.upgradeRentPerHour * 5;
    ctx.fillStyle = '#ffd700';
    ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`🏆 5星顶级时租: +${maxRent} 币/h  |  拆迁最高享1.5x成本保护`, x + 20, y + 202);

    // Quick Command Button
    roundedRect(ctx, x + 16, y + 218, cardW - 32, 34, 6);
    ctx.fillStyle = 'rgba(236, 201, 75, 0.2)';
    ctx.fill();
    ctx.strokeStyle = '#ecc94b';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`建造指令: .楼市 建造 <地号> ${b.name.slice(0, 4)}`, x + cardW / 2, y + 240);
    ctx.textAlign = 'left';
  });

  // Bottom Notice & Action Guidance (H: 120)
  const bY = 726;
  roundedRect(ctx, 48, bY, 1104, 136, 8);
  ctx.fillStyle = 'rgba(20, 18, 14, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(236, 201, 75, 0.35)';
  ctx.stroke();

  ctx.fillStyle = '#f6e05e';
  ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('🏢【商业楼市开发与投资全流程指引】', 68, bY + 28);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('1. 购置地皮：输入“.楼市 购地”解锁新地皮（最高上限20块），拥有空闲商业地皮方可进行地产规划开发；', 68, bY + 54);
  ctx.fillText('2. 建造地产：输入“.楼市 建造 <地号> <建筑名/代号>”（例如: .楼市 建造 1 单身公寓），建造完成后即刻开始按小时产生丰厚租金；', 68, bY + 76);
  ctx.fillText('3. 升级与拆迁：输入“.楼市 升级 <地号>”可升星提高时租产出；遇到大盘拆迁利好消息，输入“.楼市 拆迁 <地号>”可按当前物价倍率变现巨款！', 68, bY + 98);
  ctx.fillText('4. 租金防盗：累积租金超 100 币容易引来小偷觊觎，请常发送“.楼市 收租”入袋为安，或雇佣 8 级安保反噬重罚小偷！', 68, bY + 120);

  // Footer branding
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('骰娘好感度 · 商业楼市图鉴 · 发送 .楼市 查看我的名下地皮', 1140, 876);
  ctx.textAlign = 'left';
}

// 10. Steal Radar Scene (Target Intelligence Card)
function drawStealRadarScene(ctx, view) {
  const scene = view.stealRadarScene || {};
  drawEstateSceneHeader(ctx, view, '#e53e3e');

  // Top Status Bar
  roundedRect(ctx, 48, 106, 1104, 66, 8);
  ctx.fillStyle = 'rgba(28, 16, 20, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 62, 62, 0.45)';
  ctx.stroke();

  ctx.fillStyle = '#f7f3ea';
  ctx.font = '700 17px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`🕵️ 侦查员: ${scene.thiefName || '神偷'}   |   现金储备: ${scene.thiefCoins || 0} 游戏币   |   ⏱️ 刷新倒计时: ${scene.countdown || '30:00'}`, 68, 132);

  ctx.fillStyle = '#a0aec0';
  ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`🎯 已锁定 ${scene.targets ? scene.targets.length : 0} 个活跃庄园（至多随机6所·每30分钟刷新） · 支持名字与序号（1~6）直偷与锁定！`, 68, 156);

  const targets = scene.targets || [];
  if (targets.length === 0) {
    // Empty state
    roundedRect(ctx, 48, 184, 1104, 665, 8);
    ctx.fillStyle = 'rgba(20, 16, 20, 0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(229, 62, 62, 0.25)';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#fc8181';
    ctx.font = '700 24px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('🔍 全服雷达扫描完毕：暂无正在种植、养殖或累积租金的活跃庄园！', 600, 480);
    ctx.fillStyle = '#a0aec0';
    ctx.font = '16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('当前各位庄园主可能已将产物收获入库，或者尚未开垦耕作。稍后再来踩点侦查吧！', 600, 520);
    ctx.textAlign = 'left';
  } else {
    // 2 columns x 3 rows grid
    const cols = 2;
    const cardW = 542;
    const cardH = 208;
    const startX = 48;
    const startY = 184;
    const gapX = 20;
    const gapY = 16;

    targets.slice(0, 6).forEach((t, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = startX + col * (cardW + gapX);
      const y = startY + row * (cardH + gapY);

      roundedRect(ctx, x, y, cardW, cardH, 8);
      ctx.fillStyle = t.hasGuard ? 'rgba(32, 18, 22, 0.92)' : 'rgba(22, 20, 26, 0.92)';
      ctx.fill();
      ctx.strokeStyle = t.farmStealable > 0 || t.ranchStealable > 0 || t.rentStealable > 0
        ? 'rgba(237, 137, 54, 0.6)'
        : 'rgba(255, 255, 255, 0.12)';
      ctx.stroke();

      // Top color bar
      ctx.fillStyle = t.farmStealable > 0 || t.ranchStealable > 0 || t.rentStealable > 0 ? '#ed8936' : '#718096';
      ctx.fillRect(x, y, cardW, 4);

      // Target Name with index
      ctx.fillStyle = '#fff';
      ctx.font = '700 18px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`【${i + 1}】🏡 ${t.name || '庄园主'}`, x + 16, y + 28);

      // Security Badge on top-right
      ctx.textAlign = 'right';
      if (t.hasGuard) {
        ctx.fillStyle = '#fc8181';
        ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(`🛡️ ${/^Lv\.?\s*\d+/i.test(t.securityName || '') ? t.securityName : `Lv.${t.securityLevel} ${t.securityName}`} (${t.securityCharges}次)`, x + cardW - 16, y + 28);
      } else {
        ctx.fillStyle = '#a0aec0';
        ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText('🚨 门禁虚设 (无安保)', x + cardW - 16, y + 28);
      }
      ctx.textAlign = 'left';

      // Divider
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.beginPath();
      ctx.moveTo(x + 16, y + 42);
      ctx.lineTo(x + cardW - 16, y + 42);
      ctx.stroke();

      // Row 1: Farm status
      const farmStatusColor = t.farmStealable > 0 ? '#68d391' : (t.farmMature > 0 ? '#ecc94b' : '#a0aec0');
      ctx.fillStyle = farmStatusColor;
      ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      const farmText = t.farmCrops ? `🌾 农田: ${t.farmMature}/${t.farmTotal}成熟 [${t.farmCrops}]` : `🌾 农田: ${t.farmTotal}地 (${t.farmGrowing}生长/${t.farmMature}成熟)`;
      ctx.fillText(farmText, x + 16, y + 68, cardW - 120);
      ctx.textAlign = 'right';
      ctx.fillStyle = t.farmStealable > 0 ? '#48bb78' : '#718096';
      ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(t.farmStealable > 0 ? `可偷 ${t.farmStealable} 块` : (t.farmMature > 0 ? '不可偷/已偷过' : '未成熟'), x + cardW - 16, y + 68);
      ctx.textAlign = 'left';

      // Row 2: Ranch status
      const ranchStatusColor = t.ranchStealable > 0 ? '#f6ad55' : (t.ranchMature > 0 ? '#ecc94b' : '#a0aec0');
      ctx.fillStyle = ranchStatusColor;
      ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      const ranchText = t.ranchProducts ? `🐑 牧场: ${t.ranchMature}/${t.ranchTotal}产出 [${t.ranchProducts}]` : `🐑 牧场: ${t.ranchTotal}圈 (${t.ranchGrowing}养殖/${t.ranchMature}成熟)`;
      ctx.fillText(ranchText, x + 16, y + 104, cardW - 120);
      ctx.textAlign = 'right';
      ctx.fillStyle = t.ranchStealable > 0 ? '#ed8936' : '#718096';
      ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(t.ranchStealable > 0 ? `可偷 ${t.ranchStealable} 圈` : (t.ranchMature > 0 ? '不可偷/已偷过' : '未成熟'), x + cardW - 16, y + 104);
      ctx.textAlign = 'left';

      // Row 3: Rent status
      const rentStatusColor = t.rentStealable > 0 ? '#63b3ed' : '#a0aec0';
      ctx.fillStyle = rentStatusColor;
      ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      const rentText = `🏢 楼市: 累积待领 ${t.accruedRent || 0} 币 (${t.estatePlots || 0}地块)`;
      ctx.fillText(rentText, x + 16, y + 140, cardW - 130);
      ctx.textAlign = 'right';
      ctx.fillStyle = t.rentStealable > 0 ? '#4299e1' : '#fc8181';
      ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      const rentBadge = t.rentCooldown ? `冷却中 (${t.rentCooldownText})` : (t.rentStealable > 0 ? `可偷 ~${t.rentStealable}币` : '暂无可偷');
      ctx.fillText(rentBadge, x + cardW - 16, y + 140);
      ctx.textAlign = 'left';

      // Row 4: Quick Action Command
      roundedRect(ctx, x + 12, y + 162, cardW - 24, 34, 6);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
      ctx.fill();

      ctx.fillStyle = '#e2e8f0';
      ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`👉 搜刮: .偷菜 ${i + 1} 或 ${t.name}  |  锁定: .偷菜 锁定 ${t.name}`, x + 20, y + 184, cardW - 40);
    });
  }

  // Bottom Notice
  ctx.textAlign = 'right';
  ctx.fillStyle = '#a0aec0';
  ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('💡 支持按名字设定目标（.偷菜 锁定 <名字/1~6>），输入“.偷菜 目标”一键搜刮；每半小时自动随机刷新至多6所庄园！', 1140, 878);
  ctx.textAlign = 'left';
}

// 10. Warehouse Scene
function drawMarketReceiptScene(ctx, view) {
  const s = view.marketReceiptScene;
  const accent = s.buy ? '#9bc9ff' : '#80e0b3';
  const money = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const text = (value, x, y, size, color, width, bold = false) => {
    ctx.font = `${bold ? '700 ' : ''}${size}px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`;
    ctx.fillStyle = color; ctx.fillText(String(value), x, y, width);
  };
  const panel = (x, y, w, h, color, radius = 16) => {
    roundedRect(ctx, x, y, w, h, radius); ctx.fillStyle = color; ctx.fill();
  };
  ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  const gradient = ctx.createLinearGradient(0, 0, 1200, 900);
  gradient.addColorStop(0, '#112b28'); gradient.addColorStop(1, '#0b1420');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 1200, 900);
  ctx.strokeStyle = 'rgba(128,224,179,.06)'; ctx.lineWidth = 1;
  for (let x = -900; x < 1200; x += 64) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 900, 900); ctx.stroke(); }
  panel(40, 32, 1120, 832, '#172823', 24);
  panel(64, 56, 6, 78, accent, 3);
  text('庄园商交所 / TRANSACTION RECEIPT', 88, 78, 13, '#89a79c', 750);
  text(s.buy ? '进货完成' : '出售成功', 86, 120, 34, '#f1f6ef', 650, true);
  ctx.textAlign = 'right';
  text(`${s.name || '庄园主'} · 第 ${s.page || 1} / ${s.pages || 1} 页`, 1120, 88, 16, '#aec4b9', 390);
  text('已入账  /  交易完成', 1120, 119, 14, accent, 320);
  ctx.textAlign = 'left';
  panel(68, 150, 1064, 150, '#203c32');
  text(s.buy ? '本次支出' : '净到账（已扣手续费）', 94, 180, 16, '#b7d4c5', 300);
  text(`${s.buy ? '−' : '+'}${money(s.total)}`, 90, 247, 54, s.buy ? '#c6e1ff' : accent, 440, true);
  text('游戏币 · 全单合计', 94, 278, 14, '#8daf9e', 400);
  ctx.strokeStyle = '#385647'; ctx.beginPath(); ctx.moveTo(566, 174); ctx.lineTo(566, 278); ctx.stroke();
  text(s.buy ? '本次购入' : `手续费 ${(s.feeRate * 100 || 0).toFixed(0)}% · ${money(s.fee || 0)} 币`, 600, 187, 15, '#afc8ba', 250);
  text(s.buy ? `${money(s.count)} 件` : `毛额 ${money(s.grossTotal || s.total)}`, 600, 233, 30,
    s.buy || s.profit >= 0 ? accent : '#ffaaa0', 260, true);
  text('钱包余额', 898, 187, 15, '#afc8ba', 210);
  text(money(s.balance), 898, 233, 30, '#f2dc9a', 208, true);
  text('交易明细', 88, 337, 20, '#eff4ed', 250, true);
  ctx.textAlign = 'right'; text(s.buy ? '按实际成交价入库' : '折旧已计入收入 · 手续费按好感档位计算', 1110, 337, 13, '#91aa9c', 630); ctx.textAlign = 'left';
  panel(68, 354, 1064, 36, '#263c31', 7);
  const xs = [90, 420, 550, 708, 890, 1108];
  ['商品 / 来源', '数量', s.buy ? '成交单价' : '折后均价', '成本合计', s.buy ? '支出' : '收入', s.buy ? '状态' : '盈亏'].forEach((label, i) => {
    ctx.textAlign = i === 5 ? 'right' : 'left'; text(label, xs[i], 378, 13, '#aec4b5', 175);
  });
  (s.items || []).slice(0, 10).forEach((item, index) => {
    const y = 393 + index * 37;
    panel(68, y, 1064, 35, index % 2 ? '#1c3028' : '#1a2c26', 4);
    ctx.textAlign = 'left';
    text(item.name, xs[0], y + 23, 16, '#edf3e9', 195, true);
    text(item.source || '', 290, y + 23, 12, '#8eb9a4', 115);
    text(`×${money(item.count)}`, xs[1], y + 23, 15, '#c2d4c6', 105);
    text(money(item.unitPrice), xs[2], y + 23, 15, '#c2d4c6', 140);
    text(money(item.cost), xs[3], y + 23, 15, '#c2d4c6', 155);
    text(money(item.amount), xs[4], y + 23, 16, '#efdaa4', 140, true);
    ctx.textAlign = 'right';
    text(s.buy ? '已入库' : `${item.profit >= 0 ? '+' : ''}${money(item.profit)}`, xs[5], y + 23, 15,
      s.buy || item.profit >= 0 ? accent : '#ffa79e', 165);
  });
  ctx.textAlign = 'left';
  text(s.buy ? '成本按本次成交价记录，后续行情变化不会改写成本。' : '出售金额已扣除陈化折价；盈亏 = 本次收入 − 对应库存成本。', 88, 795, 14, '#a0b6a8', 1000);
  ctx.strokeStyle = '#375045'; ctx.setLineDash([4, 6]); ctx.beginPath(); ctx.moveTo(88, 814); ctx.lineTo(1110, 814); ctx.stroke(); ctx.setLineDash([]);
  text('查看库存  .仓库', 88, 842, 14, accent, 310);
  ctx.textAlign = 'right'; text('批量交易  .市场 出售 土豆10玉米5', 1110, 842, 14, '#b7c9ba', 680);
  ctx.restore();
}

function drawWarehouseScene(ctx, view) {
  const scene = view.warehouseScene || {};
  drawEstateSceneHeader(ctx, view, '#38a169');

  // Top summary banner
  roundedRect(ctx, 48, 106, 1104, 76, 8);
  ctx.fillStyle = 'rgba(16, 28, 22, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 161, 105, 0.45)';
  ctx.stroke();

  ctx.fillStyle = '#f7f3ea';
  ctx.font = '700 17px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`📦 仓库总存量: ${scene.warehouseCount || 0} 件   |   💰 实时清仓估值: ${scene.warehouseValue || 0} 游戏币   |   现金: ${scene.coins || 0} 游戏币`, 68, 134);

  ctx.fillStyle = '#68d391';
  ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`自产估值: ${scene.selfTotalValue || 0} 币   |   外部库存: ${scene.specTotalValue || 0} 币   |   每批存满2h折价10%（最高80%）   |   行情: ${scene.countdown || '30:00'}`, 68, 162);

  // Main Container
  const containerW = 1104;
  const containerH = 620;
  const cY = 196;

  roundedRect(ctx, 48, cY, containerW, containerH, 8);
  ctx.fillStyle = 'rgba(14, 22, 18, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(72, 187, 120, 0.35)';
  ctx.stroke();

  ctx.fillStyle = '#38a169';
  ctx.fillRect(48, cY, containerW, 5);

  const items = scene.items || [];
  if (items.length === 0) {
    // Empty state display
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.font = '700 64px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('📦', 600, cY + 160);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 24px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('当前庄园仓库空空如也', 600, cY + 220);

    ctx.fillStyle = '#a0aec0';
    ctx.font = '15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('您尚未储存任何农产品或畜牧副产物，快去生产或搜刮囤积吧！', 600, cY + 258);

    roundedRect(ctx, 240, cY + 300, 720, 180, 8);
    ctx.fillStyle = 'rgba(20, 36, 28, 0.8)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 161, 105, 0.3)';
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ecc94b';
    ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('💡【存货入库途径】', 270, cY + 336);

    ctx.fillStyle = '#cbd5e0';
    ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('1. 农场种植：发送“.农场 播种 一键 小麦”，待成熟后发送“.农场 收获”；', 270, cY + 372);
    ctx.fillText('2. 牧场养殖：发送“.牧场 养殖 一键 土鸡”，待成熟后发送“.牧场 收获”；', 270, cY + 404);
    ctx.fillText('3. 庄园搜刮：发送“.偷菜”侦查全服雷达，输入“.偷菜 <名字/1~6>”一键顺走他人产物；', 270, cY + 436);
    ctx.fillText('4. 工业生产：建造工业流水线与物流终端机，矿物与工业成品直运入库！', 270, cY + 468);
  } else if (items.some((it) => it.sourceLabel)) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#68d391';
    ctx.font = '700 18px "Microsoft YaHei", sans-serif';
    ctx.fillText(`来源分账 · 第 ${scene.page || 1}/${scene.totalPages || 1} 页`, 68, cY + 34);
    const cols = [68, 240, 345, 402, 507, 595, 700, 845, 985];
    const widths = [162, 95, 47, 95, 78, 95, 135, 130, 142];
    const headers = ['物产', '来源', '数量', '实际成本/件', '大盘价', '折后均价', '存放 / 折旧', '变现收入', '预计总盈亏'];
    ctx.font = '700 13px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#a0aec0';
    headers.forEach((text, i) => ctx.fillText(text, cols[i], cY + 66, widths[i]));
    items.slice(0, 18).forEach((it, index) => {
      const y = cY + 96 + index * 27;
      ctx.fillStyle = index % 2 ? 'rgba(255,255,255,.04)' : 'rgba(0,0,0,.10)';
      ctx.fillRect(58, y - 19, 1084, 26);
      const values = [it.name, it.sourceLabel, String(it.count), String(it.costPrice), String(it.price), String(it.salePrice), it.depText, String(it.total), `${it.totalProfit >= 0 ? '+' : ''}${it.totalProfit}`];
      ctx.font = '13px "Microsoft YaHei", sans-serif';
      values.forEach((value, i) => {
        ctx.fillStyle = i === 1 ? (it.source === 'self' ? '#68d391' : '#f6ad55') : i === 8 ? (it.totalProfit >= 0 ? '#68d391' : '#fc8181') : i === 7 ? '#ecc94b' : '#e2e8f0';
        ctx.fillText(value || '', cols[i], y, widths[i]);
      });
    });
    ctx.font = '13px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#a0aec0';
    ctx.fillText('同来源按实际入库成本加权；折旧逐批计算，均价仅用于展示，成交收入按批次合计。', 68, cY + 589, 1060);
  } else {
    // Legacy input remains supported for the other plugin versions.
    ctx.fillStyle = '#68d391';
    ctx.font = '700 18px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('📋 存货物产明细与变现估值表（每存满2小时折价10%）', 68, cY + 34);

    const COLS = [
      { key: 'idx', text: '序号', x: 68 },
      { key: 'name', text: '物产类别与名称', x: 108 },
      { key: 'count', text: '总存量', x: 248 },
      { key: 'cost', text: '账面成本', x: 325 },
      { key: 'price', text: '大盘现价', x: 410 },
      { key: 'profit', text: '单位盈亏', x: 495 },
      { key: 'dep', text: '存放 / 折价', x: 620 },
      { key: 'breakdown', text: '自产 / 外部存量', x: 745 },
      { key: 'total', text: '变现总估值', x: 915 }
    ];

    ctx.fillStyle = '#a0aec0';
    ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    COLS.forEach((c) => {
      ctx.fillText(c.text, c.x, cY + 66);
    });

    const maxDisplay = 18;
    const displayList = items.slice(0, maxDisplay);

    displayList.forEach((it, idx) => {
      const rY = cY + 92 + idx * 28;
      if (idx % 2 === 1) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
        ctx.fillRect(56, rY - 18, containerW - 16, 26);
      }

      // 序号
      ctx.fillStyle = '#a0aec0';
      ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(String(idx + 1).padStart(2, '0'), COLS[0].x, rY);

      // 物产名称与图标
      ctx.fillStyle = '#f7fafc';
      ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${it.icon || '📦'} ${it.name}`, COLS[1].x, rY);

      // 总存量
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${it.count} 件`, COLS[2].x, rY);

      // 单件成本 (动态成本)
      const costVal = typeof it.costPrice === 'number' ? it.costPrice : 0;
      ctx.fillStyle = costVal > 0 ? '#cbd5e0' : '#718096';
      ctx.fillText(costVal > 0 ? `@${costVal} 币` : '0 币', COLS[3].x, rY);

      // 实时大盘价
      ctx.fillStyle = '#cbd5e0';
      ctx.fillText(`${it.price} 币`, COLS[4].x, rY);

      // 单位盈亏
      const profitVal = typeof it.profitPerUnit === 'number' ? it.profitPerUnit : (it.price - costVal);
      const profitPct = typeof it.profitPct === 'number' ? it.profitPct : (costVal > 0 ? Math.round((profitVal / costVal) * 100) : 0);
      if (profitVal > 0) {
        ctx.fillStyle = '#68d391';
        ctx.fillText(`+${profitVal} (+${profitPct}%)`, COLS[5].x, rY);
      } else if (profitVal < 0) {
        ctx.fillStyle = '#fc8181';
        ctx.fillText(`${profitVal} (${profitPct}%)`, COLS[5].x, rY);
      } else {
        ctx.fillStyle = '#a0aec0';
        ctx.fillText(`0 币 (0%)`, COLS[5].x, rY);
      }

      // 存放 / 折价
      const timeStr = it.depTimeText || (it.storedHours ? `${it.storedHours}h` : '0分');
      if (it.depRate > 0) {
        ctx.fillStyle = '#fc8181';
        ctx.fillText(`⏳${timeStr} (-${Math.round(it.depRate * 100)}%)`, COLS[6].x, rY);
      } else {
        ctx.fillStyle = '#68d391';
        ctx.fillText(`✨${timeStr} (保鲜)`, COLS[6].x, rY);
      }

      // 自产/外部存量
      if (it.selfCount > 0 && it.specCount > 0) {
        ctx.fillStyle = '#68d391';
        ctx.fillText(`🌱${it.selfCount}`, COLS[7].x, rY);
        const w1 = ctx.measureText(`🌱${it.selfCount}`).width;
        ctx.fillStyle = '#a0aec0';
        ctx.fillText(' / ', COLS[7].x + w1, rY);
        const w2 = ctx.measureText(' / ').width;
        ctx.fillStyle = '#ed8936';
        ctx.fillText(`🛒${it.specCount}`, COLS[7].x + w1 + w2, rY);
      } else if (it.selfCount > 0) {
        ctx.fillStyle = '#68d391';
        ctx.fillText(`🌱自产 ${it.selfCount} 件`, COLS[7].x, rY);
      } else {
        ctx.fillStyle = '#ed8936';
        ctx.fillText(`🛒外部 ${it.specCount} 件`, COLS[7].x, rY);
      }

      // 变现总估值
      ctx.fillStyle = '#ffd700';
      ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${it.total} 游戏币`, COLS[8].x, rY);
    });

    if (items.length > maxDisplay) {
      ctx.fillStyle = '#a0aec0';
      ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`... 其余 ${items.length - maxDisplay} 种物产未完全展开，清仓时将一并结算 ...`, 600, cY + 596);
      ctx.textAlign = 'left';
    }
  }

  // Footer branding & quick actions
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`翻页: .仓库 ${scene.page < scene.totalPages ? scene.page + 1 : 1}  |  批量: .市场 买入 小麦 10，土豆 5  |  仅卖购入: .市场 出售 市场 小麦 5`, 1140, 854, 1090);
  ctx.fillText('批量出售同样支持逗号分隔；.市场 清仓 自产 / 市场；省略来源则按原有保护库存优先出售。', 1140, 878, 1090);
  ctx.textAlign = 'left';
}

function drawHelpScene(ctx, view) {
  const scene = view.helpScene || {};
  const userName = scene.userName || '冒险家';
  const coins = typeof scene.coins === 'number' ? scene.coins : 0;
  const affection = typeof scene.affection === 'number' ? scene.affection : 0;
  const categories = Array.isArray(scene.categories) && scene.categories.length > 0
    ? scene.categories
    : defaultHelpCategories();

  // 1. Dark Luxurious Base & Ambient Lighting
  ctx.save();
  ctx.fillStyle = '#0a0e16';
  ctx.fillRect(0, 0, 1200, 900);

  // Subtle radial gold glow (top-left)
  const g1 = ctx.createRadialGradient(240, 160, 20, 240, 160, 420);
  g1.addColorStop(0, 'rgba(236, 201, 75, 0.10)');
  g1.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, 800, 500);

  // Subtle radial emerald glow (bottom-right)
  const g2 = ctx.createRadialGradient(980, 720, 30, 980, 720, 440);
  g2.addColorStop(0, 'rgba(45, 226, 150, 0.08)');
  g2.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g2;
  ctx.fillRect(500, 400, 700, 500);

  // 2. Header Container (y = 20 to 98)
  roundedRect(ctx, 36, 20, 1128, 78, 10);
  ctx.fillStyle = 'rgba(16, 22, 32, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(236, 201, 75, 0.4)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Left golden accent bar
  roundedRect(ctx, 52, 34, 5, 50, 2.5);
  ctx.fillStyle = '#ecc94b';
  ctx.fill();

  // Tag Badge: FULL SYSTEM MATRIX
  roundedRect(ctx, 70, 30, 212, 20, 10);
  ctx.fillStyle = 'rgba(236, 201, 75, 0.16)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(236, 201, 75, 0.4)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#f6e05e';
  ctx.font = '700 11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('✨ 全系统矩阵 · 20+ 热门游戏', 82, 44);

  // Main Header Title
  ctx.fillStyle = '#f7f3ea';
  ctx.font = '700 25px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('🎮 骰娘好感度 · 小游戏合集导航', 70, 72);

  // Subtitle
  ctx.fillStyle = '#a0aec0';
  ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('全功能速查指引 · 模拟经营 · 经典棋牌 · 休闲博彩 · 探险解谜 · 互动养成', 70, 90);

  // Right-side User Status Capsule
  roundedRect(ctx, 770, 36, 374, 46, 23);
  ctx.fillStyle = 'rgba(26, 32, 44, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(236, 201, 75, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  let curX = 788;
  ctx.fillStyle = '#a0aec0';
  ctx.fillText('👤', curX, 65);
  curX += 22;
  ctx.fillStyle = '#f7fafc';
  const displayUname = userName.length > 7 ? userName.slice(0, 6) + '…' : userName;
  ctx.fillText(displayUname, curX, 65);
  curX += ctx.measureText(displayUname).width + 12;

  ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.fillText('|', curX, 65);
  curX += 12;

  ctx.fillStyle = '#ecc94b';
  ctx.fillText('💰', curX, 65);
  curX += 22;
  ctx.fillStyle = '#ffd700';
  const displayCoins = `${coins}`;
  ctx.fillText(displayCoins, curX, 65);
  curX += ctx.measureText(displayCoins).width + 12;

  ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.fillText('|', curX, 65);
  curX += 12;

  ctx.fillStyle = '#ed64a6';
  ctx.fillText('💖', curX, 65);
  curX += 22;
  ctx.fillStyle = '#f687b3';
  ctx.fillText(`${affection}`, curX, 65);

  // 3. Subheader Banner (y = 108 to 150)
  roundedRect(ctx, 36, 108, 1128, 42, 8);
  ctx.fillStyle = 'rgba(236, 201, 75, 0.08)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(236, 201, 75, 0.28)';
  ctx.stroke();

  ctx.fillStyle = '#f6e05e';
  ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('💡【快捷入口】', 54, 134);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  const bannerTip = scene.tip || '所有游戏均支持「.入口」直接发起，亦可使用「.yan 入口」；查阅详细玩法请输入「.帮助 游戏名」或对应教程！';
  ctx.fillText(bannerTip, 156, 134, 988);

  // 4. 6 Deluxe Category Cards (2 rows x 3 cols)
  const cardW = 357;
  const cardH = 332;
  const gapX = 28.5;
  const gapY = 14;
  const startX = 36;
  const startY = 160;

  categories.slice(0, 6).forEach((cat, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const cardX = startX + col * (cardW + gapX);
    const cardY = startY + row * (cardH + gapY);
    const catColor = cat.color || '#ecc94b';

    // Outer card container
    roundedRect(ctx, cardX, cardY, cardW, cardH, 10);
    ctx.fillStyle = 'rgba(18, 24, 35, 0.94)';
    ctx.fill();
    ctx.strokeStyle = hexToRgba(catColor, 0.35);
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Top color bar
    roundedRect(ctx, cardX, cardY, cardW, 4, 2);
    ctx.fillStyle = catColor;
    ctx.fill();

    // Category Header Strip inside card
    roundedRect(ctx, cardX + 12, cardY + 12, cardW - 24, 38, 6);
    ctx.fillStyle = hexToRgba(catColor, 0.12);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(catColor, 0.25);
    ctx.stroke();

    // Icon + Category Title
    ctx.font = '700 17px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = catColor;
    ctx.fillText(`${cat.icon || '🎮'} ${cat.title}`, cardX + 22, cardY + 37);

    // Subtitle on right
    if (cat.subtitle) {
      ctx.textAlign = 'right';
      ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#a0aec0';
      ctx.fillText(cat.subtitle, cardX + cardW - 22, cardY + 37, 150);
      ctx.textAlign = 'left';
    }

    // Category items (up to 6)
    const items = Array.isArray(cat.items) ? cat.items.slice(0, 6) : [];
    const itemH = 39;
    const itemGap = 5;
    const itemsStartY = cardY + 58;

    items.forEach((item, j) => {
      const itY = itemsStartY + j * (itemH + itemGap);

      // Item pill background
      roundedRect(ctx, cardX + 12, itY, cardW - 24, itemH, 6);
      ctx.fillStyle = j % 2 === 0 ? 'rgba(255, 255, 255, 0.035)' : 'rgba(255, 255, 255, 0.015)';
      ctx.fill();

      // Command Badge Pill
      ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      const cmdText = item.cmd || '';
      const textMetrics = ctx.measureText(cmdText);
      const badgeW = Math.min(130, Math.max(50, textMetrics.width + 14));

      roundedRect(ctx, cardX + 18, itY + 7, badgeW, 25, 4);
      ctx.fillStyle = hexToRgba(catColor, 0.18);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(catColor, 0.45);
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#f7fafc';
      ctx.fillText(cmdText, cardX + 25, itY + 24, badgeW - 14);

      // Description text
      const descX = cardX + 22 + badgeW + 8;
      const maxDescW = cardW - (descX - cardX) - 16;
      ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#cbd5e0';
      ctx.fillText(item.desc || '', descX, itY + 24, maxDescW);
    });
  });

  // 5. Footer Container (y = 850 to 888)
  roundedRect(ctx, 36, 850, 1128, 38, 8);
  ctx.fillStyle = 'rgba(14, 18, 26, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillStyle = '#a0aec0';
  ctx.fillText('💡 所有对局与养成数据均与玩家统一档案同步 · 支持全服排行榜与成就进阶 · 官方Bot点选快捷按钮即刻畅玩', 54, 874);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#ecc94b';
  ctx.font = '700 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('🎲 骰娘好感度 · 小游戏合集导航 v2.5', 1144, 874);
  ctx.textAlign = 'left';

  ctx.restore();
}

// -------------------- 工业与自动化流水线场景绘制系统 --------------------
const INDUSTRY_ITEMS = [
  // Tier 1: 生矿与基础化工
  { id: 'iron_ore', name: '铁矿石', tier: 1, basePrice: 3, icon: '⛏️', desc: '原生铁矿石，高炉冶炼的基础原料' },
  { id: 'copper_ore', name: '铜矿石', tier: 1, basePrice: 3, icon: '🪨', desc: '富含纯铜的伴生矿石，电气工业基石' },
  { id: 'coal', name: '原煤', tier: 1, basePrice: 3, icon: '⬛', desc: '高能炭黑燃料，支撑火力发电与钢材冶炼' },
  { id: 'crude_oil', name: '原油', tier: 1, basePrice: 4, icon: '🛢️', desc: '地下黑色黄金，现代高分子化学的源泉' },
  { id: 'quartz', name: '石英砂', tier: 1, basePrice: 4, icon: '💎', desc: '高纯二氧化硅，光学与半导体产业原料' },
  { id: 'titanium_ore', name: '钛矿石', tier: 1, basePrice: 6, icon: '💠', desc: '深层航天重金属矿物，高强度合金必备' },
  { id: 'uranium_ore', name: '铀矿石', tier: 1, basePrice: 10, icon: '☢️', desc: '带有微弱绿光的放射性重核矿，核裂变燃料' },

  // Tier 2: 初级加工品与板材 (50%~64% 加工增值)
  { id: 'iron_plate', name: '铁板', tier: 2, basePrice: 9, icon: '🔩', desc: '经冶炼初轧成型的工业钢板' },
  { id: 'copper_plate', name: '铜板', tier: 2, basePrice: 9, icon: '🪙', desc: '高导电电解铜板，精密导线主材' },
  { id: 'steel_ingot', name: '钢锭', tier: 2, basePrice: 33, icon: '🧱', desc: '原煤与铁板渗碳精炼的高强度合金钢' },
  { id: 'plastic', name: '塑料板', tier: 2, basePrice: 9, icon: '🧪', desc: '原油裂解产物，绝缘外壳与轻质基底' },
  { id: 'glass', name: '高纯玻璃', tier: 2, basePrice: 12, icon: '🪞', desc: '石英晶化制成的超白透光特种玻璃' },
  { id: 'titanium_alloy', name: '钛合金板', tier: 2, basePrice: 70, icon: '🛡️', desc: '耐极端高低温与强腐蚀的航空级钛钢' },
  { id: 'enriched_uranium', name: '浓缩铀-235', tier: 2, basePrice: 47, icon: '🔋', desc: '通过离心富集的核燃料同位素' },

  // Tier 3: 中级电子与精密构件 (55%~64% 加工增值)
  { id: 'iron_gear', name: '铁齿轮', tier: 3, basePrice: 28, icon: '⚙️', desc: '高精度动力传动模组' },
  { id: 'copper_wire', name: '铜导线', tier: 3, basePrice: 7, icon: '🧶', desc: '低阻抗信号与高压输电回路' },
  { id: 'green_circuit', name: '电路板[绿卡]', tier: 3, basePrice: 47, icon: '🟩', desc: '标准逻辑印刷电路板，工业自动化的起点' },
  { id: 'engine_unit', name: '内燃引擎', tier: 3, basePrice: 141, icon: '🏎️', desc: '高扭矩四冲程工业动力总成' },
  { id: 'solar_cell', name: '光伏硅片', tier: 3, basePrice: 43, icon: '🎛️', desc: '石英还原制造的光电转换晶片' },
  { id: 'battery', name: '化学蓄电池', tier: 3, basePrice: 43, icon: '🪫', desc: '酸锂储能电芯，提供平稳直流电源' },
  { id: 'concrete', name: '特种混凝土', tier: 3, basePrice: 9, icon: '🏗️', desc: '石英与矿渣复合加固的重工业地基材' },

  // Tier 4: 高级控制与自动化 (63%~66% 加工增值)
  { id: 'red_circuit', name: '高级处理单元[红卡]', tier: 4, basePrice: 231, icon: '🟥', desc: '多核并行指令微处理器，负责复杂计算' },
  { id: 'electric_engine', name: '电驱动机', tier: 4, basePrice: 411, icon: '⚡', desc: '无刷永磁高功率伺服电机' },
  { id: 'construction_robot', name: '工程无人机', tier: 4, basePrice: 888, icon: '🚁', desc: '自动铺设建筑与快速抢修的自律飞行体' },
  { id: 'logistic_robot', name: '物流搬运机', tier: 4, basePrice: 1175, icon: '🛸', desc: '全自动点对点物料空中转运终端' },
  { id: 'uranium_fuel_cell', name: '铀燃料棒', tier: 4, basePrice: 132, icon: '🧪', desc: '高能量密度的安全核反应堆燃料总成' },
  { id: 'fiber_optic', name: '超光速光纤', tier: 4, basePrice: 27, icon: '🌐', desc: '全反射光量子通信缆线' },

  // Tier 5: 终极工业奇迹 (深空科技与终极巨构，终极构件达六万游戏币级，70% 加工增值)
  { id: 'blue_circuit', name: '处理芯片[蓝卡]', tier: 5, basePrice: 1136, icon: '🟦', desc: '光刻纳米级量子门阵列电路' },
  { id: 'quantum_cpu', name: '超弦量子计算机', tier: 5, basePrice: 4284, icon: '🔮', desc: '突破经典物理极限的行星级算力枢纽' },
  { id: 'fusion_reactor_core', name: '聚变反应堆核心', tier: 5, basePrice: 8208, icon: '☀️', desc: '人工微型太阳托卡马克装置的核心约束腔' },
  { id: 'antimatter_capsule', name: '反物质封印胶囊', tier: 5, basePrice: 28839, icon: '🌌', desc: '潘宁阱强磁场封印的纯净正电子与反质子' },
  { id: 'dyson_sphere_component', name: '戴森球构件', tier: 5, basePrice: 60365, icon: '🪐', desc: '包裹恒星汲取无限能源的超宏观巨构组件' }
];

const INDUSTRY_RECIPES = [
  // 熔炼炉配方 (smelter)
  { id: 'iron_plate', name: '铁板', machine: 'smelter', inputs: { iron_ore: 2 }, output: 'iron_plate', count: 1, duration: 20 },
  { id: 'copper_plate', name: '铜板', machine: 'smelter', inputs: { copper_ore: 2 }, output: 'copper_plate', count: 1, duration: 20 },
  { id: 'steel_ingot', name: '钢锭', machine: 'smelter', inputs: { iron_plate: 2, coal: 1 }, output: 'steel_ingot', count: 1, duration: 30 },
  { id: 'plastic', name: '塑料板', machine: 'smelter', inputs: { crude_oil: 2, coal: 1 }, output: 'plastic', count: 2, duration: 30 },
  { id: 'glass', name: '高纯玻璃', machine: 'smelter', inputs: { quartz: 2 }, output: 'glass', count: 1, duration: 20 },
  { id: 'titanium_alloy', name: '钛合金板', machine: 'smelter', inputs: { titanium_ore: 2, steel_ingot: 1 }, output: 'titanium_alloy', count: 1, duration: 40 },
  { id: 'enriched_uranium', name: '浓缩铀-235', machine: 'smelter', inputs: { uranium_ore: 3 }, output: 'enriched_uranium', count: 1, duration: 50 },

  // 组装机配方 (assembler)
  { id: 'iron_gear', name: '铁齿轮', machine: 'assembler', inputs: { iron_plate: 2 }, output: 'iron_gear', count: 1, duration: 20 },
  { id: 'copper_wire', name: '铜导线', machine: 'assembler', inputs: { copper_plate: 1 }, output: 'copper_wire', count: 2, duration: 15 },
  { id: 'green_circuit', name: '电路板[绿卡]', machine: 'assembler', inputs: { iron_plate: 1, copper_wire: 3 }, output: 'green_circuit', count: 1, duration: 30 },
  { id: 'engine_unit', name: '内燃引擎', machine: 'assembler', inputs: { steel_ingot: 1, iron_gear: 2 }, output: 'engine_unit', count: 1, duration: 60 },
  { id: 'solar_cell', name: '光伏硅片', machine: 'assembler', inputs: { quartz: 1, copper_wire: 2, plastic: 1 }, output: 'solar_cell', count: 1, duration: 45 },
  { id: 'battery', name: '化学蓄电池', machine: 'assembler', inputs: { copper_plate: 1, iron_plate: 1, plastic: 1 }, output: 'battery', count: 1, duration: 45 },
  { id: 'concrete', name: '特种混凝土', machine: 'assembler', inputs: { iron_ore: 1, quartz: 2 }, output: 'concrete', count: 2, duration: 30 },
  { id: 'red_circuit', name: '高级处理单元[红卡]', machine: 'assembler', inputs: { green_circuit: 2, plastic: 2, copper_wire: 4 }, output: 'red_circuit', count: 1, duration: 60 },
  { id: 'electric_engine', name: '电驱动机', machine: 'assembler', inputs: { engine_unit: 1, green_circuit: 2, copper_wire: 2 }, output: 'electric_engine', count: 1, duration: 90 },
  { id: 'construction_robot', name: '工程无人机', machine: 'assembler', inputs: { electric_engine: 1, green_circuit: 2, steel_ingot: 1 }, output: 'construction_robot', count: 1, duration: 120 },
  { id: 'logistic_robot', name: '物流搬运机', machine: 'assembler', inputs: { electric_engine: 1, red_circuit: 1, titanium_alloy: 1 }, output: 'logistic_robot', count: 1, duration: 150 },
  { id: 'uranium_fuel_cell', name: '铀燃料棒', machine: 'assembler', inputs: { enriched_uranium: 1, steel_ingot: 1 }, output: 'uranium_fuel_cell', count: 1, duration: 120 },
  { id: 'fiber_optic', name: '超光速光纤', machine: 'assembler', inputs: { glass: 2, plastic: 1 }, output: 'fiber_optic', count: 2, duration: 60 },
  { id: 'blue_circuit', name: '处理芯片[蓝卡]', machine: 'assembler', inputs: { red_circuit: 2, green_circuit: 4, plastic: 2 }, output: 'blue_circuit', count: 1, duration: 180 },
  { id: 'quantum_cpu', name: '超弦量子计算机', machine: 'assembler', inputs: { blue_circuit: 2, fiber_optic: 4, titanium_alloy: 2 }, output: 'quantum_cpu', count: 1, duration: 300 },
  { id: 'fusion_reactor_core', name: '聚变反应堆核心', machine: 'assembler', inputs: { quantum_cpu: 1, uranium_fuel_cell: 2, titanium_alloy: 4 }, output: 'fusion_reactor_core', count: 1, duration: 600 },
  { id: 'antimatter_capsule', name: '反物质封印胶囊', machine: 'assembler', inputs: { fusion_reactor_core: 1, quantum_cpu: 2, enriched_uranium: 4 }, output: 'antimatter_capsule', count: 1, duration: 900 },
  { id: 'dyson_sphere_component', name: '戴森球构件', machine: 'assembler', inputs: { antimatter_capsule: 1, solar_cell: 10, titanium_alloy: 8, blue_circuit: 5 }, output: 'dyson_sphere_component', count: 1, duration: 1800 }
];

function colToLetters(col) {
  if (col <= 26) return String.fromCharCode(64 + col);
  const first = String.fromCharCode(64 + Math.floor((col - 1) / 26));
  const second = String.fromCharCode(65 + ((col - 1) % 26));
  return first + second;
}

function findIndustryItem(q) {
  if (!q || typeof q !== 'string') return null;
  const key = q.trim().toLowerCase();
  let found = INDUSTRY_ITEMS.find((it) => it.id.toLowerCase() === key || it.name.toLowerCase() === key);
  if (found) return found;
  found = INDUSTRY_ITEMS.find((it) => it.name.toLowerCase().includes(key) || key.includes(it.name.toLowerCase()));
  if (found) return found;
  return INDUSTRY_ITEMS.find((it) => it.id.toLowerCase().includes(key));
}

function findIndustryRecipe(q) {
  if (!q || typeof q !== 'string') return null;
  const key = q.trim().toLowerCase();
  let found = INDUSTRY_RECIPES.find((r) => r.id.toLowerCase() === key || r.name.toLowerCase() === key);
  if (found) return found;
  found = INDUSTRY_RECIPES.find((r) => r.name.toLowerCase().includes(key) || key.includes(r.name.toLowerCase()));
  return found || null;
}

function drawIndustryHeader(ctx, view, accent = '#e57e25') {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.textAlign = 'left';
  roundedRect(ctx, 36, 24, 1528, 76, 8);
  ctx.fillStyle = 'rgba(14, 18, 22, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 126, 37, 0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.fillRect(58, 43, 6, 38);

  ctx.fillStyle = '#f7f3ea';
  ctx.font = '700 32px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(view.title || '🏭 异星工业复合体 · 自动化生产矩阵', 82, 65, 950);

  ctx.fillStyle = '#c8d0cd';
  ctx.font = '16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(view.subtitle || '自动化流水线与深空制造', 82, 88, 950);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#f3c969';
  ctx.font = '700 20px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  const displayCoins = view.coins || (view.industryScene && view.industryScene.coins) || (view.industryMarketScene && view.industryMarketScene.coins) || 0;
  ctx.fillText(`💰 现金: ${displayCoins} 游戏币`, 1530, 68);

  ctx.restore();
}

function drawIndustryScene(ctx, view) {
  const scene = view.industryScene || {};
  drawIndustryHeader(ctx, view, '#e57e25');

  // Left/Center: Factory Grid Canvas (X = 36, Y = 116, W = 1130, H = 1054)
  const gridBoxX = 36, gridBoxY = 116, gridBoxW = 1130, gridBoxH = 1054;
  roundedRect(ctx, gridBoxX, gridBoxY, gridBoxW, gridBoxH, 10);
  ctx.fillStyle = 'rgba(15, 19, 24, 0.94)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 126, 37, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Subheader banner in factory grid
  roundedRect(ctx, gridBoxX + 12, gridBoxY + 12, gridBoxW - 24, 38, 6);
  ctx.fillStyle = 'rgba(229, 126, 37, 0.12)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 126, 37, 0.3)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#e57e25';
  ctx.font = '700 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('📐【自动化流水线阵列 · 工业地块实景】', gridBoxX + 24, gridBoxY + 36);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#cbd5e0';
  ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`已解锁: ${scene.unlockedTiles || 100}/900 格 (${scene.unlockedCols || 10}×${scene.unlockedRows || 10})`, gridBoxX + gridBoxW - 24, gridBoxY + 36);
  ctx.textAlign = 'left';

  // Grid Rendering
  const cols = Math.min(30, Math.max(10, scene.unlockedCols || 10));
  const rows = Math.min(30, Math.max(10, scene.unlockedRows || 10));
  const tileStartX = gridBoxX + 20;
  const tileStartY = gridBoxY + 60;
  const availW = gridBoxW - 40;
  const availH = gridBoxH - 80;
  const tileW = Math.floor(availW / cols);
  const tileH = Math.floor(availH / rows);
  const isDenseGrid = cols > 20 || rows > 20;

  let unlockedMap = scene.unlockedMap || {};
  if (!unlockedMap || Object.keys(unlockedMap).length === 0) {
    unlockedMap = {};
    const defaultCols = Math.min(30, Math.max(10, scene.unlockedCols || 10));
    const defaultRows = Math.min(30, Math.max(10, scene.unlockedRows || 10));
    for (let x = 1; x <= defaultCols; x++) {
      for (let y = 1; y <= defaultRows; y++) {
        unlockedMap[`${x},${y}`] = true;
      }
    }
  }
  const machines = scene.machines || {};
  const veins = scene.veins || [];
  const veinMap = {};
  veins.forEach((v) => { veinMap[v.coord || `${v.x},${v.y}`] = v; });

  const machineDefMap = {
    miner: { name: '矿机', icon: '⛏️', color: '#ecc94b', bg: 'rgba(236, 201, 75, 0.22)' },
    conveyor: { name: '皮带', icon: '', color: '#a0aec0', bg: 'rgba(74, 85, 104, 0.45)' },
    filter_conveyor: { name: '筛选', icon: '⎇', color: '#ed8936', bg: 'rgba(237, 137, 54, 0.3)' },
    inverse_filter_conveyor: { name: '反筛', icon: '⧡', color: '#dd6b20', bg: 'rgba(221, 107, 32, 0.3)' },
    router: { name: '路由', icon: '🔀', color: '#38b2ac', bg: 'rgba(56, 178, 172, 0.25)' },
    crossing: { name: '交叉', icon: '➕', color: '#9f7aea', bg: 'rgba(159, 122, 234, 0.25)' },
    smelter: { name: '熔炉', icon: '🔥', color: '#e53e3e', bg: 'rgba(229, 62, 62, 0.25)' },
    assembler: { name: '组装', icon: '⚙️', color: '#3182ce', bg: 'rgba(49, 130, 206, 0.25)' },
    warehouse: { name: '仓库', icon: '📦', color: '#319795', bg: 'rgba(49, 151, 149, 0.25)' },
    exporter: { name: '终端', icon: '🛸', color: '#805ad5', bg: 'rgba(128, 90, 213, 0.28)' },
    generator: { name: '电站', icon: '⚡', color: '#d69e2e', bg: 'rgba(214, 158, 46, 0.25)' },
    solar_panel: { name: '光伏', icon: '☀️', color: '#4299e1', bg: 'rgba(66, 153, 225, 0.25)' }
  };

  const veinColorMap = {
    iron_ore: { name: '铁矿', color: '#a0aec0', border: '#cbd5e0' },
    copper_ore: { name: '铜矿', color: '#ed8936', border: '#f6ad55' },
    coal: { name: '原煤', color: '#4a5568', border: '#718096' },
    crude_oil: { name: '原油', color: '#2d3748', border: '#4a5568' },
    quartz: { name: '石英', color: '#81e6d9', border: '#b2f5ea' },
    titanium_ore: { name: '钛矿', color: '#63b3ed', border: '#90cdf4' },
    uranium_ore: { name: '铀矿', color: '#48bb78', border: '#68d391' }
  };

  // Pass 1: Grid Tiles and Veins
  for (let r = 1; r <= rows; r++) {
    for (let c = 1; c <= cols; c++) {
      const x = tileStartX + (c - 1) * tileW;
      const y = tileStartY + (r - 1) * tileH;
      const coordKey = `${c},${r}`;
      const isUnlocked = Boolean(unlockedMap[coordKey]) || Boolean(machines[coordKey]) || (c <= 10 && r <= 10);
      const coordLabel = `${colToLetters(c)}${r}`;

      roundedRect(ctx, x + 1, y + 1, tileW - 2, tileH - 2, isDenseGrid ? 2 : 4);

      if (!isUnlocked) {
        ctx.fillStyle = 'rgba(12, 15, 18, 0.85)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
        ctx.font = isDenseGrid ? '8px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '10px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🔒', x + tileW / 2, y + tileH / 2 + (isDenseGrid ? 2 : 3));
        ctx.textAlign = 'left';
        continue;
      }

      ctx.fillStyle = 'rgba(24, 30, 38, 0.9)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.font = isDenseGrid ? '700 7.5px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 9px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(coordLabel, x + (isDenseGrid ? 2 : 3), y + (isDenseGrid ? 8 : 10));

      const vein = veinMap[coordKey];
      if (vein) {
        const vDef = veinColorMap[vein.type] || { name: '矿脉', color: '#e2e8f0', border: '#edf2f7' };
        ctx.save();
        ctx.beginPath();
        ctx.arc(x + tileW / 2, y + tileH / 2, Math.min(tileW, tileH) * 0.32, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(vDef.color, 0.25);
        ctx.fill();
        ctx.strokeStyle = hexToRgba(vDef.border, 0.6);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = vDef.color;
        ctx.font = isDenseGrid ? '700 7.5px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 9px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(vDef.name, x + tileW / 2, y + tileH - (isDenseGrid ? 2 : 4));
        ctx.textAlign = 'left';
      }
    }
  }

  // Pass 2: Machines Layer (Unified 1x1 & 2x2 Centered Rendering)
  for (let r = 1; r <= rows; r++) {
    for (let c = 1; c <= cols; c++) {
      const coordKey = `${c},${r}`;
      if (!unlockedMap[coordKey] && !machines[coordKey] && !(c <= 10 && r <= 10)) continue;
      const m = machines[coordKey];
      if (!m || m.isPart) continue;

      const x = tileStartX + (c - 1) * tileW;
      const y = tileStartY + (r - 1) * tileH;
      const is2x2 = Boolean(m.size === '2x2' || m.type === 'exporter' || m.type === 'adv_assembler' || m.w === 2 || (m.type === 'warehouse' && m.capacity > 1000));
      const mDef = machineDefMap[m.type] || { name: m.type, icon: '⚙️', color: '#e2e8f0', bg: 'rgba(255, 255, 255, 0.15)' };
      const boxW = is2x2 ? (tileW * 2 - (isDenseGrid ? 4 : 6)) : (tileW - (isDenseGrid ? 4 : 6));
      const boxH = is2x2 ? (tileH * 2 - (isDenseGrid ? 4 : 6)) : (tileH - (isDenseGrid ? 4 : 6));
      const centerX = is2x2 ? (x + tileW) : (x + tileW / 2);
      const centerY = is2x2 ? (y + tileH) : (y + tileH / 2);

      roundedRect(ctx, x + (isDenseGrid ? 2 : 3), y + (isDenseGrid ? 2 : 3), boxW, boxH, isDenseGrid ? (is2x2 ? 4 : 2) : (is2x2 ? 6 : 4));
      ctx.fillStyle = mDef.bg;
      ctx.fill();
      ctx.strokeStyle = mDef.color;
      ctx.lineWidth = is2x2 ? 2 : 1.5;
      ctx.stroke();

      ctx.textAlign = 'center';
      if (m.type === 'conveyor' || m.type === 'filter_conveyor' || m.type === 'inverse_filter_conveyor') {
        const dirSymbols = { '^': '▲', 'v': '▼', '<': '◄', '>': '►' };
        const arrow = dirSymbols[m.dir] || '►';
        ctx.fillStyle = (m.type === 'inverse_filter_conveyor' || m.filterMode === 'inverse') ? '#dd6b20' : (m.type === 'filter_conveyor' || m.filter ? '#ed8936' : '#f6e05e');
        ctx.font = isDenseGrid ? '700 11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(arrow, centerX, centerY + (isDenseGrid ? 2 : 3));

        if (m.type === 'filter_conveyor' || m.type === 'inverse_filter_conveyor' || m.filter) {
          const isInv = (m.type === 'inverse_filter_conveyor' || m.filterMode === 'inverse');
          const targetDest = m.filterTarget || (isInv ? 'side' : 'front');
          let badge = isInv ? '⧡反' : '⎇筛';
          if (m.filter) {
            const fItem = findIndustryItem(m.filter) || { name: m.filter };
            badge = `${fItem.name.slice(0, 2)}➔${targetDest === 'front' ? '前' : '侧'}`;
          }
          const badgeH = isDenseGrid ? 9 : 12;
          roundedRect(ctx, x + 2, y + 2, tileW - 4, badgeH, 2);
          ctx.fillStyle = isInv ? 'rgba(221, 107, 32, 0.92)' : 'rgba(237, 137, 54, 0.92)';
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = isDenseGrid ? '700 6.5px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 7.5px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
          ctx.fillText(badge, centerX, y + (isDenseGrid ? 8 : 11));

          const frontDir = m.dir || '>';
          const perpDirs = (frontDir === '>' || frontDir === '<') ? ['v', '^'] : ['>', '<'];
          const sDir = m.sideDir || perpDirs[0];
          const sArrow = dirSymbols[sDir] || '▼';
          let saX = centerX, saY = centerY;
          const sOffset = isDenseGrid ? 8 : 12;
          if (sDir === 'v') saY += sOffset;
          else if (sDir === '^') saY -= (isDenseGrid ? 6 : 8);
          else if (sDir === '>') saX += sOffset;
          else if (sDir === '<') saX -= sOffset;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
          ctx.font = isDenseGrid ? '700 8px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 10px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
          ctx.fillText(sArrow, saX, saY);
        }

        const bufCnt = Object.values(m.buffer || {}).reduce((s, c) => s + c, 0);
        if (bufCnt > 0) {
          ctx.fillStyle = '#68d391';
          ctx.font = isDenseGrid ? '700 7.5px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 9px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
          ctx.fillText(`+${bufCnt}`, centerX, y + tileH - (isDenseGrid ? 2 : 4));
        }
      } else {
        const dirSymbols = { '^': '▲', 'v': '▼', '<': '◄', '>': '►' };
        const mDir = m.dir || '>';
        const outArrow = dirSymbols[mDir] || '►';

        if (['smelter', 'assembler', 'adv_assembler', 'warehouse', 'generator', 'miner', 'exporter'].includes(m.type)) {
          let pipX = centerX, pipY = centerY;
          const pipPad = isDenseGrid ? (is2x2 ? 6 : 4) : (is2x2 ? 8 : 6);
          if (mDir === '>') pipX = x + (is2x2 ? tileW * 2 : tileW) - pipPad;
          else if (mDir === '<') pipX = x + pipPad;
          else if (mDir === '^') pipY = y + pipPad;
          else if (mDir === 'v') pipY = y + (is2x2 ? tileH * 2 : tileH) - pipPad;

          ctx.save();
          ctx.fillStyle = '#48bb78';
          ctx.font = isDenseGrid ? (is2x2 ? '700 10px' : '700 8px') + ' "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : (is2x2 ? '700 13px' : '700 10px') + ' "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
          ctx.fillText(outArrow, pipX, pipY);
          ctx.restore();
        }

        ctx.fillStyle = '#ffffff';
        ctx.font = isDenseGrid ? (is2x2 ? '18px' : '11px') + ' "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : (is2x2 ? '24px' : '14px') + ' "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(mDef.icon, centerX, centerY - (isDenseGrid ? (is2x2 ? 4 : 1) : (is2x2 ? 6 : 2)));

        ctx.fillStyle = mDef.color;
        ctx.font = isDenseGrid ? (is2x2 ? '700 8px' : '700 7px') + ' "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : (is2x2 ? '700 11px' : '700 9px') + ' "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        let label = mDef.name;
        if (m.type === 'exporter') label = '[2x2]终端';
        else if (m.type === 'adv_assembler' || (m.type === 'assembler' && is2x2)) label = '[2x2]组装';
        else if (m.type === 'warehouse' && is2x2) label = '[2x2]巨构仓';
        if (m.recipe) {
          const rItem = findIndustryRecipe(m.recipe);
          if (rItem) label = rItem.name.slice(0, 3);
        }
        if (['smelter', 'assembler', 'adv_assembler', 'warehouse', 'generator'].includes(m.type)) {
          label = `${label}${outArrow}`;
        }
        ctx.fillText(label, centerX, is2x2 ? (centerY + (isDenseGrid ? 9 : 13)) : (y + tileH - (isDenseGrid ? 3 : 5)));

        // 生产与输出缓冲区存量指示
        const outBufCnt = Object.values(m.outBuffer || {}).reduce((s, c) => s + c, 0);
        const inBufCnt = Object.values(m.buffer || {}).reduce((s, c) => s + c, 0);
        const bRight = x + (is2x2 ? tileW * 2 : tileW) - (isDenseGrid ? 8 : 12);
        if (outBufCnt > 0) {
          ctx.fillStyle = '#68d391';
          ctx.font = isDenseGrid ? '700 7px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 8px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
          ctx.fillText(`▲${outBufCnt}`, bRight, y + (isDenseGrid ? 7 : 9));
        } else if (inBufCnt > 0) {
          ctx.fillStyle = '#63b3ed';
          ctx.font = isDenseGrid ? '700 7px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 8px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
          ctx.fillText(`▼${inBufCnt}`, x + (isDenseGrid ? 8 : 12), y + (isDenseGrid ? 7 : 9));
        }
      }
      ctx.textAlign = 'left';
    }
  }

  // Right Side HUD Console
  const hudX = 1184, hudY = 116, hudW = 380, hudH = 1054;
  roundedRect(ctx, hudX, hudY, hudW, hudH, 10);
  ctx.fillStyle = 'rgba(15, 19, 24, 0.94)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 126, 37, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  let curCardY = hudY + 16;
  const cardPad = 14;
  const innerCardW = hudW - 28;

  // 1. Power Network Card
  const powerW = scene.powerGen || 0;
  const powerNeed = scene.powerCons || 0;
  const powerRatio = powerNeed > 0 ? Math.min(1.0, powerW / powerNeed) : 1.0;
  const powerPct = Math.round(powerRatio * 100);

  roundedRect(ctx, hudX + cardPad, curCardY, innerCardW, 160, 8);
  ctx.fillStyle = 'rgba(25, 32, 42, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(236, 201, 75, 0.3)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#ecc94b';
  ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('⚡ 工业电网核心监控', hudX + cardPad + 14, curCardY + 28);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`总发电量: ${powerW} W   |   总耗电量: ${powerNeed} W`, hudX + cardPad + 14, curCardY + 54);

  roundedRect(ctx, hudX + cardPad + 14, curCardY + 68, innerCardW - 28, 16, 4);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
  ctx.fill();

  const barFillW = Math.max(4, Math.floor((innerCardW - 28) * powerRatio));
  roundedRect(ctx, hudX + cardPad + 14, curCardY + 68, barFillW, 16, 4);
  ctx.fillStyle = powerRatio >= 1.0 ? '#48bb78' : (powerRatio >= 0.5 ? '#ecc94b' : '#e53e3e');
  ctx.fill();

  ctx.fillStyle = powerRatio >= 1.0 ? '#68d391' : '#f6e05e';
  ctx.font = '700 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`电网负载满足率: ${powerPct}% (${powerRatio >= 1.0 ? '满负荷极速运转' : '低电压降速运转'})`, hudX + cardPad + 14, curCardY + 104);

  ctx.fillStyle = '#a0aec0';
  ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('💡 火力发电机需消耗原煤(+80W)，太阳能电板零消耗(+40W)', hudX + cardPad + 14, curCardY + 128);

  curCardY += 174;

  // 2. Production, Consumption & Logistics Output Card
  roundedRect(ctx, hudX + cardPad, curCardY, innerCardW, 218, 8);
  ctx.fillStyle = 'rgba(25, 32, 42, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(128, 90, 213, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#b794f4';
  ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('⚙️ 设备生产·消耗·输出综合监视', hudX + cardPad + 14, curCardY + 28);

  ctx.fillStyle = '#f3c969';
  ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  const exportedItems = scene.stats && scene.stats.totalExportedItems ? scene.stats.totalExportedItems : (scene.stats && scene.stats.totalExportedCoins ? scene.stats.totalExportedCoins : 0);
  ctx.fillText(`🛸 终端输出入库: ${exportedItems} 件   |   📦 庄园主仓自动受料`, hudX + cardPad + 14, curCardY + 52);

  // Left Column: 生产产出 (Produced)
  ctx.fillStyle = '#68d391';
  ctx.font = '700 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('🟢 主要生产产出:', hudX + cardPad + 14, curCardY + 76);

  const topProduced = Object.entries((scene.stats && scene.stats.totalProduced) || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);

  if (topProduced.length > 0) {
    topProduced.forEach((entry, i) => {
      const it = findIndustryItem(entry[0]) || { name: entry[0], icon: '📦' };
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${it.icon} ${it.name}: ${entry[1]} 件`, hudX + cardPad + 14, curCardY + 98 + i * 20);
    });
  } else {
    ctx.fillStyle = '#718096';
    ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('暂无产出记录', hudX + cardPad + 14, curCardY + 98);
  }

  // Right Column: 原料消耗 (Consumed)
  ctx.fillStyle = '#fc8181';
  ctx.font = '700 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('🔴 主要原料消耗:', hudX + cardPad + 185, curCardY + 76);

  const topConsumed = Object.entries((scene.stats && scene.stats.totalConsumed) || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);

  if (topConsumed.length > 0) {
    topConsumed.forEach((entry, i) => {
      const it = findIndustryItem(entry[0]) || { name: entry[0], icon: '🔥' };
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${it.icon} ${it.name}: ${entry[1]} 件`, hudX + cardPad + 185, curCardY + 98 + i * 20);
    });
  } else {
    ctx.fillStyle = '#718096';
    ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('暂无原料消耗', hudX + cardPad + 185, curCardY + 98);
  }

  // Bottom Tip & Separator
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.fillRect(hudX + cardPad + 14, curCardY + 162, innerCardW - 28, 1);

  ctx.fillStyle = '#a0aec0';
  ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('💡 物流终端机直运庄园主仓库，可在【.仓库】查验或大盘变现', hudX + cardPad + 14, curCardY + 182);
  ctx.fillText('🔀 筛选传送带支持前/侧分流，反向筛选器排除杂质保障纯度', hudX + cardPad + 14, curCardY + 202);

  curCardY += 232;

  // 3. Storage Cache Card
  roundedRect(ctx, hudX + cardPad, curCardY, innerCardW, 190, 8);
  ctx.fillStyle = 'rgba(25, 32, 42, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(72, 187, 120, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#68d391';
  ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('📦 庄园仓储 · 工业物资储备', hudX + cardPad + 14, curCardY + 28);

  const storageItems = Object.entries(scene.storage || {}).filter(e => e[1] > 0);
  if (storageItems.length > 0) {
    storageItems.slice(0, 6).forEach((entry, i) => {
      const it = findIndustryItem(entry[0]) || { name: entry[0], icon: '📦' };
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${it.icon} ${it.name}: ${entry[1]}`, hudX + cardPad + 14 + (i % 2) * 170, curCardY + 56 + Math.floor(i / 2) * 24);
    });
    if (storageItems.length > 6) {
      ctx.fillStyle = '#a0aec0';
      ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`...以及其他 ${storageItems.length - 6} 种物料（输入【.仓库】查看全部库存）`, hudX + cardPad + 14, curCardY + 138);
    }
  } else {
    ctx.fillStyle = '#718096';
    ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('庄园仓库暂无工业库存，可由采矿机与物流终端产出。', hudX + cardPad + 14, curCardY + 58);
  }

  ctx.fillStyle = '#ecc94b';
  ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('💡 产物已统一收纳于庄园仓库，可在【.仓库】查验或在大盘变现', hudX + cardPad + 14, curCardY + 168);

  curCardY += 204;

  // 4. Land & Expansion Card
  roundedRect(ctx, hudX + cardPad, curCardY, innerCardW, 140, 8);
  ctx.fillStyle = 'rgba(25, 32, 42, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(66, 153, 225, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#63b3ed';
  ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('📐 工业地皮与规模扩建', hudX + cardPad + 14, curCardY + 28);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`当前地皮: ${scene.unlockedTiles || 100} / 900 格 (${Math.round(((scene.unlockedTiles || 100) / 900) * 100)}%)`, hudX + cardPad + 14, curCardY + 54);
  ctx.fillText(`单格扩建价格: ${scene.nextPrice || 100} 币`, hudX + cardPad + 14, curCardY + 76);
  ctx.fillText(`5×5 批量扩建价格: ${scene.batchCost || 2500} 币 (一次25格)`, hudX + cardPad + 14, curCardY + 98);

  ctx.fillStyle = '#a0aec0';
  ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('💡 扩建指令: .工业 扩建 B11 | .工业 扩建 5x5', hudX + cardPad + 14, curCardY + 122);

  curCardY += 154;

  // 5. Quick Terminal Commands
  roundedRect(ctx, hudX + cardPad, curCardY, innerCardW, Math.max(80, hudH - (curCardY - hudY) - 16), 8);
  ctx.fillStyle = 'rgba(25, 32, 42, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 126, 37, 0.3)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#ed8936';
  ctx.font = '700 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('🕹️ 常用工业控制指令', hudX + cardPad + 14, curCardY + 26);

  const tips = [
    '· 建造: .工业 建造 挖矿机 A1 R',
    '· 传送: .工业 铺设 传送带 A1 A5 R',
    '· 筛选: .工业 筛选 A3 铁矿 侧 (前/侧分流)',
    '· 反筛: .工业 反向筛选 A3 煤炭 侧 (杂质排除)',
    '· 拆除: .工业 拆除 A1 或 框选拆除 A1 C3',
    '· 配方: .工业 配方 B1 铁板 | 升级: .工业 升级 A1',
    '· 市场: .工业 市场 (大宗期货/2x反投机)'
  ];
  tips.forEach((t, i) => {
    ctx.fillStyle = '#cbd5e0';
    ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(t, hudX + cardPad + 14, curCardY + 48 + i * 20);
  });
}

function drawIndustryMarketScene(ctx, view) {
  const scene = view.industryMarketScene || {};
  drawIndustryHeader(ctx, view, '#e57e25');

  // Top Index & Warning Notice Bar
  roundedRect(ctx, 36, 116, 1528, 84, 8);
  ctx.fillStyle = 'rgba(16, 22, 30, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 126, 37, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#f7f3ea';
  ctx.font = '700 17px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  const trendSign = (scene.indexDiff || 0) >= 0 ? '+' : '';
  const trendIcon = (scene.indexDiff || 0) >= 0 ? '📈' : '📉';
  ctx.fillText(`⏰ 交易周期: #${scene.epoch || 1}   |   倒计时: ${scene.countdown || '30:00'}   |   🏢 重工业综合指数: ${scene.indexMult || 1.0}x (${trendSign}${scene.indexDiff || 0}%)${trendIcon}   |   现金: ${scene.coins || 0} 币`, 58, 144);

  ctx.fillStyle = '#f6ad55';
  ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('🚫【反投机倒把机制】为保护自主制造业，大宗商品购入价格强制为当前基准市价 200%（2倍）！直接买进转卖将立即损失 50% 本金。', 58, 178);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#90cdf4';
  ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('指令：.工业 市场 买入 <物品> <数量> | .工业 市场 卖出 <物品> <数量>', 1540, 178);
  ctx.textAlign = 'left';

  // 5 Tier Commodity Columns
  const colW = 296;
  const colH = 950;
  const gap = 12;
  const startX = 36;
  const startY = 216;

  const tierConfigs = [
    { tier: 1, title: 'Tier 1 生矿化工', icon: '⛏️', color: '#a0aec0', bg: 'rgba(160, 174, 192, 0.12)' },
    { tier: 2, title: 'Tier 2 基础板材', icon: '🔩', color: '#ed8936', bg: 'rgba(237, 137, 54, 0.12)' },
    { tier: 3, title: 'Tier 3 精密构件', icon: '⚙️', color: '#48bb78', bg: 'rgba(72, 187, 120, 0.12)' },
    { tier: 4, title: 'Tier 4 控制机体', icon: '🤖', color: '#e53e3e', bg: 'rgba(229, 62, 62, 0.12)' },
    { tier: 5, title: 'Tier 5 终极巨构', icon: '🪐', color: '#9f7aea', bg: 'rgba(159, 122, 234, 0.12)' }
  ];

  const items = scene.items || [];
  const storage = scene.storage || {};

  tierConfigs.forEach((tConfig, idx) => {
    const cX = startX + idx * (colW + gap);
    roundedRect(ctx, cX, startY, colW, colH, 8);
    ctx.fillStyle = 'rgba(16, 20, 26, 0.9)';
    ctx.fill();
    ctx.strokeStyle = tConfig.color;
    ctx.lineWidth = 1;
    ctx.stroke();

    roundedRect(ctx, cX + 8, startY + 8, colW - 16, 38, 6);
    ctx.fillStyle = tConfig.bg;
    ctx.fill();
    ctx.strokeStyle = tConfig.color;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = tConfig.color;
    ctx.font = '700 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`${tConfig.icon} ${tConfig.title}`, cX + 16, startY + 32);

    const tierItems = items.filter(it => it.tier === tConfig.tier);
    const rowH = 118;
    const rowStartY = startY + 54;

    tierItems.forEach((it, rIdx) => {
      const rY = rowStartY + rIdx * (rowH + 6);
      roundedRect(ctx, cX + 8, rY, colW - 16, rowH, 6);
      ctx.fillStyle = 'rgba(24, 30, 40, 0.75)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${it.icon || '📦'} ${it.name}`, cX + 16, rY + 24);

      const stock = storage[it.id] || 0;
      ctx.textAlign = 'right';
      ctx.fillStyle = stock > 0 ? '#68d391' : '#718096';
      ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`库存: ${stock}`, cX + colW - 18, rY + 24);
      ctx.textAlign = 'left';

      ctx.fillStyle = '#e2e8f0';
      ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`市价: ${it.price} 币`, cX + 16, rY + 50);

      ctx.textAlign = 'right';
      ctx.fillStyle = it.isUp ? '#48bb78' : '#e53e3e';
      ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${it.trendStr || '+0%'} ${it.isUp ? '▲' : '▼'}`, cX + colW - 18, rY + 50);
      ctx.textAlign = 'left';

      roundedRect(ctx, cX + 14, rY + 62, colW - 28, 24, 4);
      ctx.fillStyle = 'rgba(237, 137, 54, 0.18)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(237, 137, 54, 0.4)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#f6ad55';
      ctx.font = '700 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`购入: ${it.buyPrice} 币 (200%反投机)`, cX + 20, rY + 79);

      ctx.fillStyle = '#a0aec0';
      ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(it.desc || '', cX + 16, rY + 104, colW - 32);
    });
  });
}

function drawIndustryTutorialScene(ctx, view) {
  drawIndustryHeader(ctx, view, '#4299e1');

  // Top banner: Core Summary
  const topY = 116;
  roundedRect(ctx, 36, topY, 1528, 48, 8);
  ctx.fillStyle = 'rgba(18, 24, 32, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(66, 153, 225, 0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#63b3ed';
  ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('💡 工业核心循环：开采矿脉 -> 传送带物流网络 -> 高炉冶炼与精密组装 -> 物流终端入库 -> 交易所变现与戴森球巨构！', 56, topY + 30);

  // 4 Quadrants: 2 columns x 2 rows
  const qW = 752;
  const qH = 444;
  const gap = 24;

  const sections = [
    {
      title: '⛏️ 园区开拓与地块坐标 (Expansion & Coordinates)',
      color: '#4299e1',
      bg: 'rgba(66, 153, 225, 0.12)',
      badge: '第一阶段 · 基石',
      items: [
        { label: '园区规模与规格', desc: '初始 10×10（100格），最大可扩建至 30×30（900格）。地下蕴藏铁、铜、原煤、石油等丰富矿脉。' },
        { label: '工业坐标系统', desc: '采用 [列号A~AD][行号1~30] 棋盘坐标定位（如 A1、B12、Z20、AD30）。' },
        { label: '单格开拓指令', desc: '【.工业 扩建 <坐标>】如【.工业 扩建 B11】，按当前阶梯地价单独解锁该格。' },
        { label: '5×5 批量开拓', desc: '【.工业 扩建 5x5】（或【.工业 扩建 批量】），一键顺次开拓 25 格，省时省心！' },
        { label: '阶梯递增地价', desc: '基础地价 100 币/格。每累计扩建满 25 格，后续地块单价递增 15%（100 -> 115 -> 132...）。' }
      ]
    },
    {
      title: '🏗️ 设施建造与物流朝向 (Machinery & Logistics)',
      color: '#ed8936',
      bg: 'rgba(237, 137, 54, 0.12)',
      badge: '第二阶段 · 流水线',
      items: [
        { label: '设施建造指令', desc: '【.工业 建造 <建筑> <坐标> [朝向]】如【.工业 建造 挖矿机 A1 R】。' },
        { label: '全向朝向支持', desc: '支持 上下左右、UDLR、^v<> 及 东南西北，朝向严格决定机器吐出产物的出口方向。' },
        { label: '直线批量铺设', desc: '【.工业 铺设 传送带 A1 A5 R】可在水平或垂直直线上批量铺设传送带（仅20币/格）。' },
        { label: '物流终端出货', desc: '【.工业 建造 物流终端机 D1】产线终点设备，自动将输送到达的工业成品打包汇入庄园总仓库！' },
        { label: '100% 全额回收', desc: '【.工业 拆除 <坐标>】100% 全额退还建筑金币，机器内部缓冲物料无损转移至庄园总仓库。' }
      ]
    },
    {
      title: '📋 蓝图共享与专利分成 (Blueprints & Royalties)',
      color: '#9f7aea',
      bg: 'rgba(159, 122, 234, 0.12)',
      badge: '第三阶段 · 工业图纸',
      items: [
        { label: '框选保存蓝图', desc: '【.工业 蓝图 保存 <名称> <左上> <右下>】如【.工业 蓝图 保存 铁板冶炼线 A1 C3】。' },
        { label: '生成分享代码', desc: '【.工业 蓝图 导出 <名称>】生成轻量 Base64 蓝图代码【BP:xxxx】，支持跨群粘贴分享。' },
        { label: '一键导入蓝图', desc: '【.工业 蓝图 导入 <代码>】直接解析并安全收纳至个人蓝图库，查验设备与尺寸。' },
        { label: '快速施工部署', desc: '【.工业 蓝图 部署 <名称> <起点>】自动核验地皮与建造成本，一键平铺整条流水线！' },
        { label: '💰 10%专利分成', desc: '其他工友每次部署你的蓝图，系统自动向原创作者发放 10% 专利金币（单次100~5000币）！' }
      ]
    },
    {
      title: '📊 大宗期货交易所与防投机 (Market & Economy)',
      color: '#48bb78',
      bg: 'rgba(72, 187, 120, 0.12)',
      badge: '第四阶段 · 财富收割',
      items: [
        { label: '期货大盘看板', desc: '【.工业 市场】查看 32 种大宗商品 5 大梯队行情看板，每 30 分钟轮动一期，指数波动 ±38%。' },
        { label: '自主产出套现', desc: '【.工业 市场 卖出 <物品> <数量>】按当前市价变现。工业品作为耐用无机物在仓库中永久零陈化！' },
        { label: '🚫 200%反投机', desc: '大宗市场采购原料单价强制为当前市价的 200%（2倍）！买入即亏损 50% 本金，严禁投机倒把。' },
        { label: '高附加值加工', desc: '各级工序享有 50%~75% 丰厚毛利，从 3 币矿石层层装配至 60,365 币戴森球构件，利润超万倍！' },
        { label: '仓储全面统一', desc: '所有产物均汇入庄园总仓库，输入【.仓库】可一并查看农牧工全部物资，双向查验互通。' }
      ]
    }
  ];

  sections.forEach((sec, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const sX = 36 + col * (qW + gap);
    const sY = 176 + row * (qH + gap);

    roundedRect(ctx, sX, sY, qW, qH, 10);
    ctx.fillStyle = 'rgba(15, 20, 26, 0.92)';
    ctx.fill();
    ctx.strokeStyle = sec.color;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Section Header Bar
    roundedRect(ctx, sX + 12, sY + 12, qW - 24, 44, 6);
    ctx.fillStyle = sec.bg;
    ctx.fill();
    ctx.strokeStyle = sec.color;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = sec.color;
    ctx.font = '700 17px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(sec.title, sX + 24, sY + 40);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(sec.badge, sX + qW - 24, sY + 39);
    ctx.textAlign = 'left';

    // Items List
    const startItemY = sY + 68;
    const itemH = 70;
    sec.items.forEach((item, iIdx) => {
      const itY = startItemY + iIdx * itemH;
      roundedRect(ctx, sX + 12, itY, qW - 24, 62, 6);
      ctx.fillStyle = 'rgba(24, 30, 40, 0.7)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = sec.color;
      ctx.fillRect(sX + 20, itY + 16, 4, 30);

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(item.label, sX + 32, itY + 28);

      ctx.fillStyle = '#cbd5e0';
      ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(item.desc, sX + 32, itY + 50, qW - 56);
    });
  });

  // Bottom Command Quick bar
  const bY = 1120;
  roundedRect(ctx, 36, bY, 1528, 56, 8);
  ctx.fillStyle = 'rgba(18, 24, 32, 0.95)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 126, 37, 0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#f6ad55';
  ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('📋 常用工业控制指令速查：', 56, bY + 34);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('.工业（工厂矩阵总览） | .工业 建筑库（8大设施） | .工业 配方库（25种配方） | .工业 市场（大宗期货） | .仓库（统一仓储）', 240, bY + 34);
}

function drawIndustryRecipesScene(ctx, view) {
  drawIndustryHeader(ctx, view, '#ecc94b');

  // Top Statistics Bar (Y = 116, H = 46)
  const topY = 116;
  roundedRect(ctx, 36, topY, 1528, 46, 8);
  ctx.fillStyle = 'rgba(18, 24, 32, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(236, 201, 75, 0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#f6e05e';
  ctx.font = '700 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('📜 工业配方库概览：共收录 25 大精密配方 | 🔥 熔炼炉配方: 7 项 | ⚙️ 组装机配方: 18 项 | 加工利润率全面锁定在 50%~75% 优质区间', 56, topY + 29);

  // Left Column: Smelter Recipes (X: 36, Y: 174, W: 460, H: 934)
  const smelterW = 460;
  roundedRect(ctx, 36, 174, smelterW, 934, 10);
  ctx.fillStyle = 'rgba(16, 20, 26, 0.94)';
  ctx.fill();
  ctx.strokeStyle = '#e53e3e';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Smelter Header
  roundedRect(ctx, 48, 186, smelterW - 24, 42, 6);
  ctx.fillStyle = 'rgba(229, 62, 62, 0.15)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 62, 62, 0.5)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#fc8181';
  ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('🔥 熔炼炉（smelter）· 基础冶金配方 (7项)', 64, 213);

  const smelterRecipes = INDUSTRY_RECIPES.filter(r => r.machine === 'smelter');
  const sRowH = 116;
  const sStartY = 238;

  smelterRecipes.forEach((r, idx) => {
    const itY = sStartY + idx * (sRowH + 6);
    const outItem = findIndustryItem(r.output) || { name: r.name, basePrice: 0, icon: '📦', tier: 2 };
    
    roundedRect(ctx, 48, itY, smelterW - 24, sRowH, 6);
    ctx.fillStyle = 'rgba(25, 30, 40, 0.75)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Icon + Name
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`${outItem.icon || '🔩'} ${outItem.name} ×${r.count}`, 60, itY + 26);

    // Duration badge
    roundedRect(ctx, smelterW - 55, itY + 10, 68, 22, 4);
    ctx.fillStyle = 'rgba(229, 62, 62, 0.2)';
    ctx.fill();
    ctx.fillStyle = '#feb2b2';
    ctx.font = '700 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`⏱️ ${r.duration}s`, smelterW - 21, itY + 26);
    ctx.textAlign = 'left';

    // Inputs formula
    const inStr = Object.keys(r.inputs).map(k => `${(findIndustryItem(k) || { name: k }).name}×${r.inputs[k]}`).join(' + ');
    ctx.fillStyle = '#cbd5e0';
    ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`原料: ${inStr}`, 60, itY + 54, smelterW - 48);

    // Base price & markup
    let cost = 0;
    for (const [k, v] of Object.entries(r.inputs)) cost += (findIndustryItem(k) || { basePrice: 0 }).basePrice * v;
    const unitCost = cost / r.count;
    const markup = unitCost > 0 ? ((outItem.basePrice - unitCost) / unitCost * 100).toFixed(1) : '0';

    ctx.fillStyle = '#f6ad55';
    ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`基准市价: ${outItem.basePrice} 币`, 60, itY + 80);

    roundedRect(ctx, 220, itY + 66, 120, 22, 4);
    ctx.fillStyle = 'rgba(72, 187, 120, 0.15)';
    ctx.fill();
    ctx.fillStyle = '#68d391';
    ctx.font = '700 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`毛利: +${markup}%`, 280, itY + 82);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#a0aec0';
    ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`配方指令: .工业 配方 <坐标> ${r.name}`, 60, itY + 104);
  });

  // Right Column: Assembler Recipes (X: 512, Y: 174, W: 1052, H: 934)
  const asmX = 512;
  const asmW = 1052;
  roundedRect(ctx, asmX, 174, asmW, 934, 10);
  ctx.fillStyle = 'rgba(16, 20, 26, 0.94)';
  ctx.fill();
  ctx.strokeStyle = '#4299e1';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Assembler Header
  roundedRect(ctx, asmX + 12, 186, asmW - 24, 42, 6);
  ctx.fillStyle = 'rgba(66, 153, 225, 0.15)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(66, 153, 225, 0.5)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#63b3ed';
  ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('⚙️ 组装机（assembler）· 精密机械、电子中枢与深空巨构配方 (18项)', asmX + 24, 213);

  const assemblerRecipes = INDUSTRY_RECIPES.filter(r => r.machine === 'assembler');
  const aColW = 330;
  const aRowH = 136;
  const aGapX = 14;
  const aGapY = 8;
  const aStartY = 238;

  assemblerRecipes.forEach((r, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const rX = asmX + 16 + col * (aColW + aGapX);
    const rY = aStartY + row * (aRowH + aGapY);
    const outItem = findIndustryItem(r.output) || { name: r.name, basePrice: 0, icon: '⚙️', tier: 3 };

    roundedRect(ctx, rX, rY, aColW, aRowH, 6);
    ctx.fillStyle = 'rgba(25, 30, 40, 0.75)';
    ctx.fill();
    ctx.strokeStyle = outItem.tier === 5 ? 'rgba(159, 122, 234, 0.4)' : (outItem.tier === 4 ? 'rgba(237, 137, 54, 0.3)' : 'rgba(72, 187, 120, 0.3)');
    ctx.lineWidth = 1;
    ctx.stroke();

    // Top: Icon + Name
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`${outItem.icon || '⚙️'} ${outItem.name}`, rX + 10, rY + 22);

    // Tier Badge + Duration
    const durStr = r.duration >= 60 ? `${Math.round(r.duration / 60)}分` : `${r.duration}s`;
    roundedRect(ctx, rX + aColW - 74, rY + 8, 66, 20, 4);
    ctx.fillStyle = outItem.tier === 5 ? 'rgba(159, 122, 234, 0.25)' : (outItem.tier === 4 ? 'rgba(237, 137, 54, 0.25)' : 'rgba(72, 187, 120, 0.25)');
    ctx.fill();
    ctx.fillStyle = outItem.tier === 5 ? '#d6bcfa' : (outItem.tier === 4 ? '#fbd38d' : '#9ae6b4');
    ctx.font = '700 11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`T${outItem.tier} · ${durStr}`, rX + aColW - 41, rY + 23);
    ctx.textAlign = 'left';

    // Inputs Formula (allow 2 lines if needed)
    const inStr = Object.keys(r.inputs).map(k => `${(findIndustryItem(k) || { name: k, icon: '' }).name}×${r.inputs[k]}`).join(' + ');
    ctx.fillStyle = '#cbd5e0';
    ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    const lines = wrapLine(ctx, `配比: ${inStr} -> 产出×${r.count}`, aColW - 20);
    ctx.fillText(lines[0] || '', rX + 10, rY + 46, aColW - 20);
    if (lines[1]) ctx.fillText(lines[1], rX + 10, rY + 64, aColW - 20);

    // Price & markup
    let cost = 0;
    for (const [k, v] of Object.entries(r.inputs)) cost += (findIndustryItem(k) || { basePrice: 0 }).basePrice * v;
    const unitCost = cost / r.count;
    const markup = unitCost > 0 ? ((outItem.basePrice - unitCost) / unitCost * 100).toFixed(1) : '0';

    const pY = rY + (lines[1] ? 88 : 74);
    ctx.fillStyle = '#f6ad55';
    ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`市价: ${outItem.basePrice.toLocaleString()} 币`, rX + 10, pY);

    roundedRect(ctx, rX + 155, pY - 14, 110, 20, 4);
    ctx.fillStyle = 'rgba(72, 187, 120, 0.15)';
    ctx.fill();
    ctx.fillStyle = '#68d391';
    ctx.font = '700 11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`毛利: +${markup}%`, rX + 210, pY);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#718096';
    ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`.工业 配方 <坐标> ${r.name}`, rX + 10, rY + aRowH - 10);
  });

  // Bottom Quick Bar
  const bY = 1120;
  roundedRect(ctx, 36, bY, 1528, 56, 8);
  ctx.fillStyle = 'rgba(18, 24, 32, 0.95)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(236, 201, 75, 0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#f6e05e';
  ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('⚙️ 配方绑定与生产规则：', 56, bY + 34);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('指令【.工业 配方 <坐标> <配方名>】（如 .工业 配方 B2 铁板） | 原料由传送带向熔炉/组装机输入，产物自动向建筑朝向输出', 225, bY + 34);
}

function drawIndustryMachinesScene(ctx, view) {
  drawIndustryHeader(ctx, view, '#38b2ac');

  // Top Statistics Bar (Y = 116, H = 46)
  const topY = 116;
  roundedRect(ctx, 36, topY, 1528, 46, 8);
  ctx.fillStyle = 'rgba(18, 24, 32, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 178, 172, 0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#81e6d9';
  ctx.font = '700 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('🏗️ 工业建筑与设施库：涵盖采矿、输送、智能分流、立体交叉、熔炼、组装(1x1/2x2)、缓冲中继与电网 10 大自动化核心设施 | 拆除 100% 全额退款无损归仓', 56, topY + 29);

  // 10 Machines in 5 columns x 2 rows (X: 36, Y: 174, W: 1528, H: 920)
  const mW = 292;
  const mH = 445;
  const gapX = 16;
  const gapY = 20;

  const machineDetails = [
    {
      type: 'miner',
      icon: '⛏️',
      name: '挖矿机',
      tag: '资源采集',
      tagBg: 'rgba(237, 137, 54, 0.2)',
      tagColor: '#fbd38d',
      cost: '500 币',
      power: -15,
      aliases: ['矿机', '采矿机', '挖矿', '钻机'],
      features: [
        '自动勘探深层矿床，每 1 分钟开采 1 单位原矿。',
        '必须放置在探明矿脉格（铁/铜/煤/油/石英/钛/铀）上。',
        '产物直接向设定朝向吐出，直连传送带或下游设施。',
        '单机每小时产值严格锁定在约 200 游戏币左右基准。'
      ],
      cmd: '.工业 建造 挖矿机 A1 R'
    },
    {
      type: 'conveyor',
      icon: '⏩',
      name: '传送带',
      tag: '物流传输',
      tagBg: 'rgba(66, 153, 225, 0.2)',
      tagColor: '#90cdf4',
      cost: '20 币',
      power: -1,
      aliases: ['履带', '管道', '传输带', '传送'],
      features: [
        '高速定向低阻物流通道，四向定向（^ v < >）。',
        '支持直线批量铺设，连接矿机、高炉、组装机与终端。',
        '造价极其低廉（20币/格），肆意搭建复杂立体管网。',
        '无容量损耗，保障物料持续平稳输送至装配设备。'
      ],
      cmd: '.工业 铺设 传送带 A1 A5 R'
    },
    {
      type: 'router',
      icon: '🔀',
      name: '路由器',
      tag: '智能分流',
      tagBg: 'rgba(56, 178, 172, 0.2)',
      tagColor: '#81e6d9',
      cost: '50 币',
      power: -2,
      aliases: ['路由', '分配器', '分流器', '智能分流'],
      features: [
        '多路智能物流枢纽，支持单进多出或多进多出。',
        '轮流 (Round-robin) 向有效输出口均衡分流物料。',
        '轻松搭建 1 分 2、1 分 3 供料线，保障下游满负荷。',
        '低功耗（-2W）单格布局，极大简化产线分叉管网。'
      ],
      cmd: '.工业 建造 路由器 B2 R'
    },
    {
      type: 'crossing',
      icon: '➕',
      name: '交叉器',
      tag: '立体交叉',
      tagBg: 'rgba(159, 122, 234, 0.2)',
      tagColor: '#d6bcfa',
      cost: '40 币',
      power: -1,
      aliases: ['交叉', '十字交叉', '立体交叉', '立交'],
      features: [
        '双向垂直立体交叉通道，解决密集管线打架痛点。',
        '横向物料直通横向，纵向物料直通纵向，互不串料。',
        '允许两条异种物料传送带正交穿过同一格零拥堵。',
        '超低造价（40币），复杂立体工业基建必备利器。'
      ],
      cmd: '.工业 建造 交叉器 C2'
    },
    {
      type: 'smelter',
      icon: '🔥',
      name: '熔炼炉',
      tag: '高温冶炼',
      tagBg: 'rgba(229, 62, 62, 0.2)',
      tagColor: '#feb2b2',
      cost: '800 币',
      power: -30,
      aliases: ['熔炉', '冶炼炉', '高炉', '电炉'],
      features: [
        '高温熔融冶炼初级金属、合金、塑料板与浓缩铀。',
        '支持铁板、铜板、钢锭、塑料、玻璃、钛合金与铀。',
        '必须由传送带直接输入原料，不再凭空调用仓库！',
        '加工享有 50%~64% 丰厚增值毛利，摆脱低价卖矿。'
      ],
      cmd: '.工业 建造 熔炼炉 B1 R'
    },
    {
      type: 'assembler',
      icon: '⚙️',
      name: '组装机',
      tag: '精密装配',
      tagBg: 'rgba(159, 122, 234, 0.2)',
      tagColor: '#d6bcfa',
      cost: '1500/3500',
      power: '-45/-90',
      aliases: ['制造机', '装配机', '大型组装机', '重型组装机'],
      features: [
        '自律制造台，支持 1x1 标准与 2x2 重装双倍速形态。',
        '必须有传送带输入原料方可运转，拒绝凭空索取！',
        '2x2 占地 4 格，外围 8 侧皆可进料，享 2.0x 极速加工。',
        '18种高级构件配方，戴森球构件价值高达 60,365 币！'
      ],
      cmd: '.工业 建造 组装机 2x2 C1 R'
    },
    {
      type: 'warehouse',
      icon: '📦',
      name: '工业仓库',
      tag: '物料中继',
      tagBg: 'rgba(236, 201, 75, 0.2)',
      tagColor: '#faf089',
      cost: '1200 / 2800 币',
      power: 0,
      aliases: ['工厂仓库', '货仓', '原料库', '临时仓库', '大仓库'],
      features: [
        '调峰缓冲库，支持 1x1 标准(1000格) 与 2x2 巨构(5000格) 双形态。',
        '2x2 巨构享超大容量与 4 倍吞吐并发，外围 8 侧皆可高吞吐进出料。',
        '支持【.工业 过滤】全端口与定向分拣，防止下游停机混料与堵塞。',
        '拆除时内部所有暂存半成品 100% 安全收拢至庄园主仓。'
      ],
      cmd: '.工业 建造 仓库 2x2 D1 R'
    },
    {
      type: 'exporter',
      icon: '🛸',
      name: '物流终端机',
      tag: '全厂唯一',
      tagBg: 'rgba(72, 187, 120, 0.2)',
      tagColor: '#9ae6b4',
      cost: '2000 币',
      power: -10,
      aliases: ['终端机', '出货机', '外运机', '结算终端', '出口机'],
      features: [
        '占地 2×2 巨构核心设施，全厂有且仅限建造 1 台！',
        '流水线成品最终唯一出运关口，打包直运庄园主仓库。',
        '四向外围 8 个边缘格皆可接入输送带，吞吐四面八方。',
        '直达庄园仓与期货交易所，实现工业财富最终闭环！'
      ],
      cmd: '.工业 建造 物流终端机 E1'
    },
    {
      type: 'generator',
      icon: '⚡',
      name: '火力发电机',
      tag: '基荷能源',
      tagBg: 'rgba(237, 137, 54, 0.2)',
      tagColor: '#fbd38d',
      cost: '1000 币',
      power: 80,
      aliases: ['发电机', '燃煤发电机', '电站', '火电厂'],
      features: [
        '燃烧原煤生成高压蒸汽驱动涡轮，强力输出 +80W 电力。',
        '单机即可同时支撑 2 台高炉 + 1 台挖矿机稳健运转。',
        '前期工业极速扩张的基荷供电基石，投资成本经济。',
        '配合电网实时负荷监控，点亮整座异星工业复合体。'
      ],
      cmd: '.工业 建造 火力发电机 F1'
    },
    {
      type: 'solar_panel',
      icon: '☀️',
      name: '太阳能电板',
      tag: '清洁能源',
      tagBg: 'rgba(56, 178, 172, 0.2)',
      tagColor: '#81e6d9',
      cost: '2200 币',
      power: 40,
      aliases: ['太阳能', '光伏板', '光伏', '太阳能板'],
      features: [
        '超高纯度多晶硅阵列，永久零耗材产出 +40W 洁净电能。',
        '无需煤炭等耗材补充，全天候零维护自律运转。',
        '深空永动基地与终极星际工厂的最佳清洁能源选择。',
        '多板并联可构筑数千瓦绿色供电矩阵，彻底告别化石燃料。'
      ],
      cmd: '.工业 建造 太阳能电板 G1'
    }
  ];

  machineDetails.forEach((m, idx) => {
    const col = idx % 5;
    const row = Math.floor(idx / 5);
    const mX = 36 + col * (mW + gapX);
    const mY = 174 + row * (mH + gapY);

    roundedRect(ctx, mX, mY, mW, mH, 10);
    ctx.fillStyle = 'rgba(16, 20, 26, 0.94)';
    ctx.fill();
    ctx.strokeStyle = m.power > 0 ? 'rgba(72, 187, 120, 0.4)' : 'rgba(56, 178, 172, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Top Card Bar
    roundedRect(ctx, mX + 10, mY + 10, mW - 20, 52, 6);
    ctx.fillStyle = 'rgba(26, 32, 44, 0.8)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 17px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`${m.icon} ${m.name}`, mX + 16, mY + 42);

    roundedRect(ctx, mX + mW - 78, mY + 22, 64, 26, 4);
    ctx.fillStyle = m.tagBg;
    ctx.fill();
    ctx.fillStyle = m.tagColor;
    ctx.font = '700 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(m.tag, mX + mW - 46, mY + 39);
    ctx.textAlign = 'left';

    // Metrics Bar: Cost & Power
    roundedRect(ctx, mX + 10, mY + 70, mW - 20, 40, 6);
    ctx.fillStyle = 'rgba(24, 30, 40, 0.6)';
    ctx.fill();

    ctx.fillStyle = '#f6ad55';
    ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`💰 造价: ${m.cost}`, mX + 16, mY + 95);

    ctx.textAlign = 'right';
    ctx.fillStyle = (typeof m.power === 'number' && m.power > 0) ? '#48bb78' : (m.power === 0 ? '#cbd5e0' : '#f56565');
    ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    let powerStr;
    if (typeof m.power === 'number') {
      powerStr = m.power > 0 ? `⚡ +${m.power}W` : (m.power === 0 ? `⚡ 零功耗` : `⚡ ${m.power}W`);
    } else {
      powerStr = `⚡ 耗电: ${m.power}W`;
    }
    ctx.fillText(powerStr, mX + mW - 16, mY + 95);
    ctx.textAlign = 'left';

    // Aliases
    ctx.fillStyle = '#a0aec0';
    ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`别名: ${m.aliases.join('/')}`, mX + 14, mY + 128, mW - 28);

    // Features List
    const fStartY = mY + 148;
    const fGap = 48;
    m.features.forEach((feat, fIdx) => {
      const fy = fStartY + fIdx * fGap;
      ctx.fillStyle = '#4fd1c5';
      ctx.fillText('•', mX + 14, fy + 14);

      ctx.fillStyle = '#e2e8f0';
      ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      const lines = wrapLine(ctx, feat, mW - 36);
      ctx.fillText(lines[0] || '', mX + 24, fy + 14, mW - 36);
      if (lines[1]) ctx.fillText(lines[1], mX + 24, fy + 32, mW - 36);
    });

    // Command block
    roundedRect(ctx, mX + 10, mY + mH - 52, mW - 20, 38, 6);
    ctx.fillStyle = 'rgba(10, 14, 18, 0.85)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 178, 172, 0.3)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#81e6d9';
    ctx.font = '600 11px "Consolas", "Segoe UI Emoji", "Microsoft YaHei", monospace';
    ctx.fillText(m.cmd, mX + 14, mY + mH - 28, mW - 28);
  });

  // Bottom Rules Quick Bar
  const bY = 1120;
  roundedRect(ctx, 36, bY, 1528, 56, 8);
  ctx.fillStyle = 'rgba(18, 24, 32, 0.95)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 178, 172, 0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#81e6d9';
  ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('⚡ 电网与拆除规则说明：', 56, bY + 34);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('总发电量 ≥ 总耗电量时电网满载(100%)；缺电时全厂机器等比例降速 | 【.工业 拆除 <坐标>】100% 全额回收金币造价并物料归仓', 225, bY + 34);
}

function drawIndustryWarehouseScene(ctx, view) {
  const scene = view.industryWarehouseScene || {};
  drawIndustryHeader(ctx, view, '#e57e25');

  // Top Summary & Notice Banner
  const topY = 114;
  const topH = 84;
  roundedRect(ctx, 36, topY, 1528, topH, 8);
  ctx.fillStyle = 'rgba(16, 22, 30, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 126, 37, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  let storedItems = Array.isArray(scene.storedItems) ? scene.storedItems.slice() : [];
  if (storedItems.length === 0 && scene.storage && typeof scene.storage === 'object') {
    INDUSTRY_ITEMS.forEach((it) => {
      const cnt = (scene.storage[it.id] || 0) + (scene.storage[it.name] || 0);
      if (cnt > 0) {
        const p = it.basePrice || 1;
        storedItems.push({
          id: it.id,
          name: it.name,
          tier: it.tier,
          icon: it.icon,
          count: cnt,
          stock: cnt,
          price: p,
          totalValue: cnt * p,
          trendStr: '+0%',
          isUp: true,
          desc: it.desc
        });
      }
    });
  }

  const totalCount = typeof scene.totalCount === 'number'
    ? scene.totalCount
    : storedItems.reduce((s, it) => s + (Number(it.count) || 0), 0);
  const totalValue = typeof scene.totalValue === 'number'
    ? scene.totalValue
    : storedItems.reduce((s, it) => s + (Number(it.totalValue != null ? it.totalValue : ((Number(it.price) || Number(it.basePrice) || 0) * (Number(it.count) || 0))) || 0), 0);
  const exportedCount = Number(scene.exportedCount || (scene.stats && scene.stats.totalExportedItems)) || 0;
  const epoch = scene.epoch || 1;
  const countdown = scene.countdown || '30:00';
  const indexMult = scene.indexMult || 1.0;
  const coins = Number(scene.coins != null ? scene.coins : view.coins) || 0;

  ctx.fillStyle = '#f7f3ea';
  ctx.font = '700 17px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`📦 工业总存量: ${(Number(totalCount) || 0).toLocaleString()} 件   |   💰 现货交割总估值: ${(Number(totalValue) || 0).toLocaleString()} 游戏币   |   🛸 累计直运出货: ${(Number(exportedCount) || 0).toLocaleString()} 件   |   💵 现金: ${(Number(coins) || 0).toLocaleString()} 币`, 58, topY + 34);

  ctx.fillStyle = '#68d391';
  ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`⏰ 交易周期: #${epoch} (倒计时 ${countdown})   |   🏢 重工业指数: ${indexMult}x   |   ✨ 工业物料统一汇入庄园总仓，享有永久 0% 陈化率！`, 58, topY + 64);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#90cdf4';
  ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('常用指令：.工业 市场 卖出 <物品> [数量]  |  .工业 建造 仓库 <坐标>', 1540, topY + 64);
  ctx.textAlign = 'left';

  // Main area layout
  const startY = 212;
  const mainH = 952;
  const leftW = 1040;
  const rightW = 464;
  const leftX = 36;
  const rightX = 1100;

  // ----------------------------------------------------
  // LEFT CONTAINER: 庄园总仓工业现货明细
  // ----------------------------------------------------
  roundedRect(ctx, leftX, startY, leftW, mainH, 8);
  ctx.fillStyle = 'rgba(16, 20, 26, 0.94)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 126, 37, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Left Container Top Bar
  roundedRect(ctx, leftX + 8, startY + 8, leftW - 16, 42, 6);
  ctx.fillStyle = 'rgba(229, 126, 37, 0.12)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 126, 37, 0.3)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#f6ad55';
  ctx.fillRect(leftX + 18, startY + 17, 5, 24);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 17px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`📦 庄园总仓 · 工业现货储备清单 (${storedItems.length}/32 种物料在库)`, leftX + 32, startY + 35);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#a0aec0';
  ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('实时大盘市价交割变现  |  无机物永久零折旧', leftX + leftW - 20, startY + 35);
  ctx.textAlign = 'left';

  // Handle storedItems
  if (storedItems.length === 0) {
    // Empty state
    ctx.textAlign = 'center';
    ctx.font = '64px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.fillText('📦', leftX + leftW / 2, startY + 180);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 24px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('当前庄园总仓暂无任何工业物资库存', leftX + leftW / 2, startY + 235);

    ctx.fillStyle = '#a0aec0';
    ctx.font = '15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('流水线产物尚未经由物流终端机直运入库，或所有现货已在期货大盘完成售出。', leftX + leftW / 2, startY + 270);
    ctx.textAlign = 'left';

    // Guide card
    const guideY = startY + 310;
    const guideW = leftW - 80;
    const guideH = 290;
    roundedRect(ctx, leftX + 40, guideY, guideW, guideH, 8);
    ctx.fillStyle = 'rgba(20, 26, 36, 0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(229, 126, 37, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#ecc94b';
    ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('💡【工业物料自动化入库与储备指南】', leftX + 65, guideY + 36);

    const tips = [
      '1. 自动化流水线：建造采矿机开采自然矿床，传送带送入熔炼炉与组装机加工深空构件；',
      '2. 物流出口终端：在流水线终点建造【物流终端机】（.工业 建造 终端机 <坐标>），产物将自动打包直运入库！',
      '3. 期货大盘采购：发送【.工业 市场 买入 <物品> <数量>】可直接在现货大盘采购原料（反投机双倍单价）；',
      '4. 设备拆除回收：使用【.工业 拆除 <坐标>】拆除任何设施，机内与传送带缓冲区物料 100% 自动无损存入总仓；',
      '5. 永久保鲜零陈化：与农林畜牧生鲜产品不同，所有工业无机物永不随时间折价，保值率永久 100%！',
      '6. 自由大盘套现：输入【.工业 市场 卖出 <物品> <数量>】或【.市场 卖出】即可在大盘高位批量变现套利！'
    ];
    tips.forEach((tip, tIdx) => {
      ctx.fillStyle = '#cbd5e0';
      ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(tip, leftX + 65, guideY + 76 + tIdx * 34, guideW - 50);
    });

    // 5 Tier preview row at bottom of empty state
    const tBoxY = guideY + guideH + 30;
    const tColW = Math.floor((guideW - 32) / 5);
    const tierPreviews = [
      { tier: 1, name: 'T1 生矿', color: '#a0aec0', items: '铁矿石、铜矿石、原煤、石英砂...' },
      { tier: 2, name: 'T2 板材', color: '#ed8936', items: '铁板、铜板、钢锭、高纯玻璃...' },
      { tier: 3, name: 'T3 构件', color: '#48bb78', items: '铁齿轮、铜导线、绿卡、蓄电池...' },
      { tier: 4, name: 'T4 控制', color: '#e53e3e', items: '红卡芯片、电驱动机、工程无人机...' },
      { tier: 5, name: 'T5 巨构', color: '#9f7aea', items: '蓝卡芯片、量子计算、聚变堆芯、戴森球...' }
    ];
    tierPreviews.forEach((tp, pIdx) => {
      const pX = leftX + 40 + pIdx * (tColW + 8);
      roundedRect(ctx, pX, tBoxY, tColW, 200, 6);
      ctx.fillStyle = 'rgba(24, 30, 42, 0.75)';
      ctx.fill();
      ctx.strokeStyle = tp.color;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = tp.color;
      ctx.font = '700 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(tp.name, pX + 14, tBoxY + 30);

      ctx.fillStyle = '#a0aec0';
      ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      wrapLine(ctx, tp.items, tColW - 28).forEach((wl, lIdx) => {
        ctx.fillText(wl, pX + 14, tBoxY + 60 + lIdx * 22, tColW - 28);
      });
    });
  } else {
    // Non-empty table
    const tableHeaderY = startY + 58;
    const cols = [
      { key: 'idx', text: '#', x: leftX + 24, w: 30 },
      { key: 'tier', text: '梯队', x: leftX + 64, w: 72 },
      { key: 'name', text: '工业品名称', x: leftX + 148, w: 196 },
      { key: 'count', text: '庄园库存', x: leftX + 354, w: 106 },
      { key: 'price', text: '实时市价', x: leftX + 470, w: 130 },
      { key: 'val', text: '现货总估值', x: leftX + 610, w: 136 },
      { key: 'desc', text: '制造用途 / 科技说明', x: leftX + 756, w: 260 }
    ];

    // Header bar
    roundedRect(ctx, leftX + 12, tableHeaderY, leftW - 24, 32, 4);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.fill();

    ctx.fillStyle = '#a0aec0';
    ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    cols.forEach(c => ctx.fillText(c.text, c.x, tableHeaderY + 21));

    const tierColors = { 1: '#a0aec0', 2: '#ed8936', 3: '#48bb78', 4: '#e53e3e', 5: '#9f7aea' };
    const tierLabels = { 1: 'T1 生矿', 2: 'T2 板材', 3: 'T3 构件', 4: 'T4 控制', 5: 'T5 巨构' };

    // Dynamic row height: if <= 18 items use 36px, else 25px
    const isDense = storedItems.length > 20;
    const rowH = isDense ? 25 : 36;
    const maxItems = isDense ? 32 : 22;
    const displayItems = storedItems.slice(0, maxItems);

    displayItems.forEach((it, idx) => {
      const rY = tableHeaderY + 36 + idx * rowH;
      if (idx % 2 === 1) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
        ctx.fillRect(leftX + 12, rY, leftW - 24, rowH);
      }

      const textY = rY + (isDense ? 17 : 24);

      // Index
      ctx.fillStyle = '#718096';
      ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(String(idx + 1).padStart(2, '0'), cols[0].x, textY);

      // Tier Badge
      const tColor = tierColors[it.tier] || '#a0aec0';
      const tBadgeH = isDense ? 18 : 22;
      const tBadgeY = rY + (isDense ? 2 : 4);
      roundedRect(ctx, cols[1].x, tBadgeY, 64, tBadgeH, 3);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.fill();
      ctx.strokeStyle = tColor;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = tColor;
      ctx.font = '700 11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(tierLabels[it.tier] || `T${it.tier}`, cols[1].x + 7, textY - (isDense ? 1 : 2));

      // Item Name
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${it.icon || '📦'} ${it.name}`, cols[2].x, textY);

      // Count
      const countNum = Number(it.count) || 0;
      ctx.fillStyle = '#68d391';
      ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${countNum.toLocaleString()} 件`, cols[3].x, textY);

      // Price & Trend
      const priceNum = Number(it.price) || 0;
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`@${priceNum} 币`, cols[4].x, textY);

      const priceW = ctx.measureText(`@${priceNum} 币`).width;
      ctx.fillStyle = it.isUp ? '#48bb78' : '#e53e3e';
      ctx.font = '700 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(` ${it.trendStr || '+0%'} ${it.isUp ? '▲' : '▼'}`, cols[4].x + priceW + 4, textY);

      // Total Value
      const itemVal = Number(it.totalValue !== undefined && it.totalValue !== null ? it.totalValue : (countNum * priceNum)) || 0;
      ctx.fillStyle = '#f3c969';
      ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${itemVal.toLocaleString()} 币`, cols[5].x, textY);

      // Desc
      ctx.fillStyle = '#a0aec0';
      ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(it.desc || '', cols[6].x, textY, cols[6].w);
    });

    // Summary footer inside Left Container
    const footY = startY + mainH - 46;
    roundedRect(ctx, leftX + 12, footY, leftW - 24, 36, 6);
    ctx.fillStyle = 'rgba(229, 126, 37, 0.15)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(229, 126, 37, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#f6ad55';
    ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`📈 现货统计：已存入 ${storedItems.length} 种工业物资，合计 ${(Number(totalCount) || 0).toLocaleString()} 件`, leftX + 26, footY + 23);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#f3c969';
    ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`💰 大盘现货交割总估值: ${(Number(totalValue) || 0).toLocaleString()} 游戏币`, leftX + leftW - 26, footY + 23);
    ctx.textAlign = 'left';
  }

  // ----------------------------------------------------
  // RIGHT CONTAINER: 调峰缓冲仓、物流终端机与指令速查
  // ----------------------------------------------------
  roundedRect(ctx, rightX, startY, rightW, mainH, 8);
  ctx.fillStyle = 'rgba(16, 20, 26, 0.94)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 126, 37, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Card 1: 场内调峰缓冲仓监视
  const c1Y = startY + 12;
  const c1H = 340;
  roundedRect(ctx, rightX + 12, c1Y, rightW - 24, c1H, 6);
  ctx.fillStyle = 'rgba(24, 30, 42, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 126, 37, 0.3)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const warehouses = scene.warehouses || [];
  ctx.fillStyle = '#f6ad55';
  ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`📦 场内调峰缓冲仓 (${warehouses.length} 座)`, rightX + 26, c1Y + 30);

  ctx.textAlign = 'right';
  ctx.fillStyle = warehouses.length > 0 ? '#68d391' : '#718096';
  ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(warehouses.length > 0 ? '🟢 调峰运转中' : '⚪ 暂未部署', rightX + rightW - 26, c1Y + 30);
  ctx.textAlign = 'left';

  if (warehouses.length > 0) {
    const whMax = Math.min(3, warehouses.length);
    for (let i = 0; i < whMax; i++) {
      const wh = warehouses[i];
      const whY = c1Y + 48 + i * 92;
      roundedRect(ctx, rightX + 22, whY, rightW - 44, 82, 4);
      ctx.fillStyle = 'rgba(16, 22, 30, 0.8)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${wh.name || '工业仓库'} (${wh.key}) · Lv.${wh.level || 1}`, rightX + 32, whY + 24);

      ctx.textAlign = 'right';
      const whCount = Number(wh.count) || 0;
      const whCap = Math.max(1, Number(wh.capacity) || 1000);
      const pct = Math.round((whCount / whCap) * 100);
      ctx.fillStyle = pct > 85 ? '#fc8181' : '#68d391';
      ctx.font = '700 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${whCount.toLocaleString()} / ${whCap.toLocaleString()} 格 (${pct}%)`, rightX + rightW - 32, whY + 24);
      ctx.textAlign = 'left';

      // Bar
      const barW = rightW - 64;
      roundedRect(ctx, rightX + 32, whY + 34, barW, 8, 3);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.fill();
      const fillW = Math.max(0, Math.min(barW, Math.round(barW * (whCount / whCap))));
      if (fillW > 0) {
        roundedRect(ctx, rightX + 32, whY + 34, fillW, 8, 3);
        ctx.fillStyle = pct > 85 ? '#fc8181' : '#ed8936';
        ctx.fill();
      }

      // Buffer details
      const bObj = (wh.buffer && typeof wh.buffer === 'object') ? wh.buffer : {};
      const bKeys = Object.keys(bObj);
      const bufferText = bKeys.length
        ? bKeys.slice(0, 3).map(k => `${(findIndustryItem(k) || { name: k, icon: '📦' }).icon} ${k}×${Number(bObj[k]) || 0}`).join('  ')
        : '仓内暂无积压物料（通畅）';
      ctx.fillStyle = '#a0aec0';
      ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(bufferText, rightX + 32, whY + 62, barW);
    }
  } else {
    // Empty warehouse card
    ctx.fillStyle = '#cbd5e0';
    ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('工厂区域尚未建造工业仓库', rightX + 26, c1Y + 70);

    const whGuides = [
      '• 标准 1×1 仓库：造价 1200 币，基础 1000 格容量',
      '• 巨构 2×2 仓库：造价 2800 币，基础 5000 格容量',
      '• 核心价值：零功耗、4倍超大输出通量、支持定向分拣',
      '• 调峰作用：放置在熔炉与组装机之间，平抑原料供需波峰',
      '• 建造指令：.工业 建造 仓库 <坐标> [2x2]'
    ];
    whGuides.forEach((g, gIdx) => {
      ctx.fillStyle = '#a0aec0';
      ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(g, rightX + 26, c1Y + 110 + gIdx * 38, rightW - 52);
    });
  }

  // Card 2: 物流出口大动脉监视
  const c2Y = c1Y + c1H + 12;
  const c2H = 260;
  roundedRect(ctx, rightX + 12, c2Y, rightW - 24, c2H, 6);
  ctx.fillStyle = 'rgba(24, 30, 42, 0.85)';
  ctx.fill();
  ctx.strokeStyle = scene.hasExporter ? 'rgba(72, 187, 120, 0.35)' : 'rgba(229, 62, 62, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = scene.hasExporter ? '#68d391' : '#fc8181';
  ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('🛸 物流出口大动脉监视', rightX + 26, c2Y + 30);

  ctx.textAlign = 'right';
  ctx.fillStyle = scene.hasExporter ? '#68d391' : '#fc8181';
  ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(scene.hasExporter ? '🟢 已联通总仓' : '⚠️ 尚未部署', rightX + rightW - 26, c2Y + 30);
  ctx.textAlign = 'left';

  if (scene.hasExporter) {
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('🛸 2×2 物流终端机运转正常 · 连通庄园总仓', rightX + 26, c2Y + 58);

    let exportedList = Array.isArray(scene.exportedList) ? scene.exportedList : [];
    if (exportedList.length === 0 && Array.isArray(scene.storedItems) && scene.storedItems.length > 0) {
      exportedList = scene.storedItems.filter(it => (Number(it.count) || 0) > 0).map(it => ({
        id: it.id,
        name: it.name,
        tier: it.tier,
        icon: it.icon,
        count: Number(it.count) || 0,
        stock: Number(it.count) || 0
      }));
      exportedList.sort((a, b) => (b.tier - a.tier) || (b.count - a.count));
    }
    const recentExports = Array.isArray(scene.recentExports) ? scene.recentExports : ((scene.stats && Array.isArray(scene.stats.recentExports)) ? scene.stats.recentExports : []);

    const totalRateStr = scene.totalPlannedRateStr || (scene.totalPlannedRate ? `${scene.totalPlannedRate} 个/h` : '');
    ctx.fillStyle = '#ecc94b';
    ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    if (totalRateStr && totalRateStr !== '0 个/h') {
      ctx.fillText(`⚡ 预计总入库：${totalRateStr}   |   累计：${exportedCount.toLocaleString()} 件`, rightX + 26, c2Y + 84);
    } else {
      ctx.fillText(`累计直运入库：${exportedCount.toLocaleString()} 件   |   已入库品类：${exportedList.length} 种`, rightX + 26, c2Y + 84);
    }

    if (exportedList.length > 0) {
      ctx.fillStyle = '#68d391';
      ctx.font = '700 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText('📦 已顺利进入终端并入库物资明细 (按珍稀度排序):', rightX + 26, c2Y + 108);

      const maxPills = Math.min(4, exportedList.length);
      const pillW = Math.floor((rightW - 58) / 2);
      const pillH = 26;
      for (let pIdx = 0; pIdx < maxPills; pIdx++) {
        const item = exportedList[pIdx];
        const col = pIdx % 2;
        const row = Math.floor(pIdx / 2);
        const px = rightX + 26 + col * (pillW + 6);
        const py = c2Y + 116 + row * (pillH + 4);

        roundedRect(ctx, px, py, pillW, pillH, 4);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(104, 211, 145, 0.3)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = '#e2e8f0';
        ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        const ratePart = item.rateStr && item.rateStr !== '0 个/h' ? ` ⚡${item.rateStr}` : '';
        const label = `${item.icon || '📦'} ${item.name}${ratePart} (存${(Number(item.count) || 0).toLocaleString()})`;
        ctx.fillText(label, px + 8, py + 18, pillW - 14);
      }

      if (exportedList.length > 4) {
        ctx.fillStyle = '#a0aec0';
        ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(`...以及其他 ${exportedList.length - 4} 种工业物资（输入【.工业 终端】查看明细）`, rightX + 26, c2Y + 188);
      } else {
        ctx.fillStyle = '#a0aec0';
        ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText('💡 传送带运入终端的物品瞬时打包进庄园总仓，输入【.工业 市场】可挂单变现', rightX + 26, c2Y + 188, rightW - 52);
      }

      // Recent arrival note at bottom
      if (recentExports.length > 0) {
        const recentStr = recentExports.slice(0, 2).map(r => `${r.icon || '📦'} ${r.name}×${r.count}`).join(' · ');
        ctx.fillStyle = '#f6ad55';
        ctx.font = '700 11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(`🟢 最新终端受料: ${recentStr}`, rightX + 26, c2Y + 218, rightW - 52);
      } else {
        ctx.fillStyle = '#68d391';
        ctx.font = '700 11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText('✨ 入库工业品永久享受 0% 陈化率，永不随时间折价！', rightX + 26, c2Y + 218, rightW - 52);
      }

      ctx.fillStyle = '#718096';
      ctx.font = '10px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText('• 更多终端吞吐流水与库存对比，请发送【.工业 终端】查验', rightX + 26, c2Y + 242, rightW - 52);
    } else {
      ctx.fillStyle = '#cbd5e0';
      ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText('⏳ 终端机已部署就绪，等待下游传送带接入输送成品...', rightX + 26, c2Y + 115, rightW - 52);

      const expNotes = [
        '• 全厂限建 1 台 2×2 巨构设施，唯一连通庄园总仓枢纽',
        '• 传送带运入的物品瞬时打包进庄园总仓，并自动入库记账',
        '• 成功入库后，在此处可实时查看所有入库物料品类与件数',
        '• 入库工业品永久享受 0% 陈化率，永不随时间折价！'
      ];
      expNotes.forEach((n, nIdx) => {
        ctx.fillStyle = '#a0aec0';
        ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(n, rightX + 26, c2Y + 142 + nIdx * 27, rightW - 52);
      });
    }
  } else {
    ctx.fillStyle = '#fc8181';
    ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('⚠️ 基地尚未安置物流终端机！', rightX + 26, c2Y + 68);

    const noExpNotes = [
      '• 造价 2000 币，功耗 -10W（2×2 巨构重型设施）',
      '• 警示：若未建造终端机，工业成品将无法直运入库！',
      '• 产物将停留在末端传送带与设备中，导致全线停工堵塞',
      '• 建造指令：.工业 建造 终端机 <坐标>'
    ];
    noExpNotes.forEach((n, nIdx) => {
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(n, rightX + 26, c2Y + 104 + nIdx * 34, rightW - 52);
    });
  }

  // Card 3: 常用指令速查
  const c3Y = c2Y + c2H + 12;
  const c3H = mainH - (c1H + c2H + 36);
  roundedRect(ctx, rightX + 12, c3Y, rightW - 24, c3H, 6);
  ctx.fillStyle = 'rgba(24, 30, 42, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 126, 37, 0.3)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#f6ad55';
  ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('💼 仓储与市场操作指南', rightX + 26, c3Y + 30);

  const quickCmds = [
    { label: '🛸 终端明细', cmd: '.工业 终端 (查验已入库清单)' },
    { label: '💰 现货卖出', cmd: '.工业 市场 卖出 <物品> [数量]' },
    { label: '🛒 紧急采购', cmd: '.工业 市场 买入 <物品> [数量]' },
    { label: '🏛️ 庄园总仓', cmd: '.仓库 (查验全服物产与工业品)' },
    { label: '🏭 工业实景', cmd: '.工业 (查看30×30工厂大图)' },
    { label: '🎬 产线全息', cmd: '.工业 预览 (动态物料流向分析)' },
    { label: '📜 配方全表', cmd: '.工业 配方库' }
  ];

  quickCmds.forEach((qc, qIdx) => {
    const qy = c3Y + 54 + qIdx * 35;
    roundedRect(ctx, rightX + 22, qy, rightW - 44, 28, 4);
    ctx.fillStyle = 'rgba(16, 22, 30, 0.6)';
    ctx.fill();

    ctx.fillStyle = '#ecc94b';
    ctx.font = '700 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(qc.label, rightX + 32, qy + 19);

    ctx.fillStyle = '#90cdf4';
    ctx.font = '12px "Consolas", "Segoe UI Emoji", "Microsoft YaHei", monospace';
    ctx.fillText(qc.cmd, rightX + 130, qy + 19, rightW - 146);
  });
}

function drawMilestonesScene(ctx, view) {
  drawIndustryHeader(ctx, view, '#ecc94b');

  const overview = view.overview || { unlockedCount: 0, totalCount: 8, overallPercent: 0, list: [] };
  const topY = 116;

  // Top Statistics & Global Progress Bar (Y = 116, H = 54)
  roundedRect(ctx, 36, topY, 1528, 54, 8);
  ctx.fillStyle = 'rgba(18, 24, 32, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(236, 201, 75, 0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Left text
  ctx.fillStyle = '#fbd38d';
  ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`🏆 科技里程碑达成总览：${overview.unlockedCount} / ${overview.totalCount} 项达成 (${overview.overallPercent}%)`, 56, topY + 34);

  // Global Progress Bar
  const barX = 640;
  const barY = topY + 16;
  const barW = 890;
  const barH = 22;
  roundedRect(ctx, barX, barY, barW, barH, 11);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const fillW = Math.max(12, Math.round((overview.overallPercent / 100) * barW));
  const grad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
  grad.addColorStop(0, '#38b2ac');
  grad.addColorStop(0.5, '#ecc94b');
  grad.addColorStop(1, '#48bb78');
  roundedRect(ctx, barX, barY, fillW, barH, 11);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${overview.overallPercent}% COMPLETED`, barX + barW / 2, barY + 16);
  ctx.textAlign = 'left';

  // Check if viewing single detail or cards overview
  const items = overview.list || [];
  const singleItem = view.targetMilestone || (view.targetQuery && items.length === 1 ? items[0] : null) || (items.length === 1 ? items[0] : null);
  if (singleItem) {
    // Single Detail Dossier Card
    const m = singleItem;
    const cardX = 180;
    const cardY = 190;
    const cardW = 1240;
    const cardH = 890;
    roundedRect(ctx, cardX, cardY, cardW, cardH, 12);
    ctx.fillStyle = 'rgba(15, 20, 28, 0.94)';
    ctx.fill();
    ctx.strokeStyle = m.unlocked ? '#48bb78' : 'rgba(236, 201, 75, 0.5)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Top icon and name
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 32px "ModernSegoeEmoji", "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(sanitizeEmojis(`${m.icon} [${m.tier}] ${m.name}`), cardX + 40, cardY + 60);

    // Status pill
    const pillText = m.unlocked ? '✅ 已达成生效 (UNLOCKED)' : `🔒 攻坚推进中 (${m.overallPercent}%)`;
    const pillW = 240;
    roundedRect(ctx, cardX + cardW - pillW - 40, cardY + 28, pillW, 42, 8);
    ctx.fillStyle = m.unlocked ? 'rgba(72, 187, 120, 0.2)' : 'rgba(237, 137, 54, 0.2)';
    ctx.fill();
    ctx.strokeStyle = m.unlocked ? '#48bb78' : '#ed8936';
    ctx.stroke();
    ctx.fillStyle = m.unlocked ? '#68d391' : '#fbd38d';
    ctx.font = '700 15px "ModernSegoeEmoji", "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(sanitizeEmojis(pillText), cardX + cardW - pillW / 2 - 40, cardY + 54);
    ctx.textAlign = 'left';

    // Description
    ctx.fillStyle = '#cbd5e0';
    ctx.font = '16px "ModernSegoeEmoji", "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(sanitizeEmojis(`📖 科技描述：${m.desc}`), cardX + 40, cardY + 110);

    // Unlocks Box
    roundedRect(ctx, cardX + 40, cardY + 135, cardW - 80, 50, 8);
    ctx.fillStyle = 'rgba(236, 201, 75, 0.1)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(236, 201, 75, 0.35)';
    ctx.stroke();
    ctx.fillStyle = '#f6e05e';
    ctx.font = '700 15px "ModernSegoeEmoji", "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(sanitizeEmojis(`🎁 核心特权与产出加成：${m.unlocks}`), cardX + 58, cardY + 166);

    // Logic rule prompt
    ctx.fillStyle = '#a0aec0';
    ctx.font = '14px "ModernSegoeEmoji", "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(sanitizeEmojis(`💡 判定规则：${m.logic === 'AND' ? '需同时满足以下全部条件' : '满足以下任意 1 项条件即可达成'}`), cardX + 40, cardY + 215);

    // Conditions
    let cy = cardY + 245;
    (m.conditions || []).forEach((c, idx) => {
      roundedRect(ctx, cardX + 40, cy, cardW - 80, 110, 8);
      ctx.fillStyle = c.met ? 'rgba(72, 187, 120, 0.08)' : 'rgba(26, 32, 44, 0.8)';
      ctx.fill();
      ctx.strokeStyle = c.met ? 'rgba(72, 187, 120, 0.35)' : 'rgba(255, 255, 255, 0.1)';
      ctx.stroke();

      ctx.fillStyle = c.met ? '#68d391' : '#e2e8f0';
      ctx.font = '700 17px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${c.met ? '✅' : '⏳'} 指标 ${idx + 1}：${c.label}`, cardX + 60, cy + 34);

      ctx.fillStyle = '#a0aec0';
      ctx.font = '15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`当前达成：${c.currentText} / 目标：${c.targetText} (${c.percent}%)`, cardX + 60, cy + 62);

      // Mini bar
      const cBarW = cardW - 200;
      roundedRect(ctx, cardX + 60, cy + 74, cBarW, 16, 8);
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fill();
      const cFill = Math.max(8, Math.round((c.percent / 100) * cBarW));
      roundedRect(ctx, cardX + 60, cy + 74, cFill, 16, 8);
      ctx.fillStyle = c.met ? '#48bb78' : '#4299e1';
      ctx.fill();

      cy += 125;
    });

  } else {
    // 8 Milestone Cards in 4 columns x 2 rows
    const cW = 370;
    const cH = 440;
    const gapX = 16;
    const gapY = 20;

    items.forEach((m, idx) => {
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      const x = 36 + col * (cW + gapX);
      const y = 186 + row * (cH + gapY);

      // Card frame
      roundedRect(ctx, x, y, cW, cH, 10);
      ctx.fillStyle = m.unlocked ? 'rgba(16, 32, 28, 0.94)' : 'rgba(18, 24, 32, 0.92)';
      ctx.fill();
      ctx.strokeStyle = m.unlocked ? 'rgba(72, 187, 120, 0.65)' : 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = m.unlocked ? 2 : 1;
      ctx.stroke();

      // Top Tag & Tier
      roundedRect(ctx, x + 14, y + 14, 52, 24, 6);
      ctx.fillStyle = m.unlocked ? 'rgba(72, 187, 120, 0.25)' : 'rgba(66, 153, 225, 0.2)';
      ctx.fill();
      ctx.fillStyle = m.unlocked ? '#68d391' : '#90cdf4';
      ctx.font = '700 13px "ModernSegoeEmoji", "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(m.tier, x + 40, y + 31);
      ctx.textAlign = 'left';

      // Name & Icon
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 17px "ModernSegoeEmoji", "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(sanitizeEmojis(`${m.icon} ${m.name}`), x + 74, y + 32, 180);

      // Status Pill
      roundedRect(ctx, x + cW - 90, y + 14, 76, 24, 6);
      ctx.fillStyle = m.unlocked ? 'rgba(72, 187, 120, 0.2)' : 'rgba(237, 137, 54, 0.15)';
      ctx.fill();
      ctx.fillStyle = m.unlocked ? '#68d391' : '#fbd38d';
      ctx.font = '700 12px "ModernSegoeEmoji", "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(m.unlocked ? '已达成' : `${m.overallPercent}%`, x + cW - 52, y + 30);
      ctx.textAlign = 'left';

      // Description (wrapped)
      ctx.fillStyle = '#a0aec0';
      ctx.font = '13px "ModernSegoeEmoji", "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      wrapLine(ctx, sanitizeEmojis(m.desc), cW - 28).slice(0, 2).forEach((l, i) => {
        ctx.fillText(l, x + 14, y + 66 + i * 18, cW - 28);
      });

      // Unlocks box
      roundedRect(ctx, x + 12, y + 108, cW - 24, 46, 6);
      ctx.fillStyle = 'rgba(236, 201, 75, 0.08)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(236, 201, 75, 0.2)';
      ctx.stroke();
      ctx.fillStyle = '#f6e05e';
      ctx.font = '700 12px "ModernSegoeEmoji", "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      wrapLine(ctx, sanitizeEmojis(`🎁 特权：${m.unlocks}`), cW - 40).slice(0, 2).forEach((l, i) => {
        ctx.fillText(l, x + 20, y + 126 + i * 16, cW - 40);
      });

      // Progress bar
      const pY = y + 168;
      roundedRect(ctx, x + 14, pY, cW - 28, 12, 6);
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fill();
      const fW = Math.max(6, Math.round((m.overallPercent / 100) * (cW - 28)));
      roundedRect(ctx, x + 14, pY, fW, 12, 6);
      ctx.fillStyle = m.unlocked ? '#48bb78' : '#3182ce';
      ctx.fill();

      // Condition items
      let condY = y + 196;
      (m.conditions || []).slice(0, 3).forEach((c) => {
        roundedRect(ctx, x + 12, condY, cW - 24, 64, 6);
        ctx.fillStyle = c.met ? 'rgba(72, 187, 120, 0.06)' : 'rgba(0, 0, 0, 0.25)';
        ctx.fill();

        ctx.fillStyle = c.met ? '#68d391' : '#cbd5e0';
        ctx.font = '700 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(`${c.met ? '✅' : '⏳'} ${c.label}`, x + 20, condY + 20, cW - 40);

        ctx.fillStyle = '#a0aec0';
        ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(`${c.currentText} / ${c.targetText} (${c.percent}%)`, x + 20, condY + 38);

        // mini bar
        roundedRect(ctx, x + 20, condY + 46, cW - 40, 8, 4);
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.fill();
        const mFill = Math.max(4, Math.round((c.percent / 100) * (cW - 40)));
        roundedRect(ctx, x + 20, condY + 46, mFill, 8, 4);
        ctx.fillStyle = c.met ? '#48bb78' : '#4299e1';
        ctx.fill();

        condY += 72;
      });
    });
  }

  // Bottom Command Tips Bar (Y = 1120, H = 50)
  const botY = 1120;
  roundedRect(ctx, 36, botY, 1528, 50, 8);
  ctx.fillStyle = 'rgba(18, 24, 32, 0.95)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(236, 201, 75, 0.4)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#cbd5e0';
  ctx.font = '14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('💡 指令操作：发送【.里程碑 工业】查看工业赛道 | 【.里程碑 庄园】查看庄园商业 | 【.里程碑 <名称/ID>】查看单项技术档案与指标细则', 56, botY + 31);
}

function extractFactoryPipelines(scene) {
  const machines = scene.machines || {};
  const veins = scene.veins || [];
  const veinMap = {};
  veins.forEach((v) => { veinMap[v.coord || `${v.x},${v.y}`] = v; });

  const dirDelta = {
    '>': { dx: 1, dy: 0 },
    '<': { dx: -1, dy: 0 },
    'v': { dx: 0, dy: 1 },
    '^': { dx: 0, dy: -1 }
  };

  const inDegree = {};
  Object.keys(machines).forEach((k) => { inDegree[k] = 0; });
  Object.entries(machines).forEach(([k, m]) => {
    if (!m || m.isPart) return;
    const parts = k.split(',');
    const x = parseInt(parts[0], 10), y = parseInt(parts[1], 10);
    const d = dirDelta[m.dir || '>'] || dirDelta['>'];
    const tk = `${x + d.dx},${y + d.dy}`;
    if (machines[tk]) inDegree[tk] = (inDegree[tk] || 0) + 1;
  });

  const startKeys = [];
  // 1. Miners first
  Object.entries(machines).forEach(([k, m]) => {
    if (!m || m.isPart) return;
    if (m.type === 'miner') startKeys.push(k);
  });
  // 2. Unconnected conveyors/generators/sources
  Object.entries(machines).forEach(([k, m]) => {
    if (!m || m.isPart) return;
    if (m.type !== 'miner' && (inDegree[k] || 0) === 0) {
      if (['conveyor', 'filter_conveyor', 'inverse_filter_conveyor', 'smelter', 'assembler'].includes(m.type)) {
        startKeys.push(k);
      }
    }
  });

  const routes = [];
  const globalSeen = new Set();

  startKeys.forEach((startKey) => {
    if (globalSeen.has(startKey)) return;
    const waypoints = [];
    let curKey = startKey;
    const visited = new Set();

    let curItem = 'iron_ore';
    const startM = machines[startKey];
    if (startM && startM.type === 'miner') {
      const v = veinMap[startKey];
      if (v && v.type) curItem = v.type;
    } else if (startM && startM.buffer) {
      const bKeys = Object.keys(startM.buffer);
      if (bKeys.length > 0) curItem = bKeys[0];
    }

    while (curKey && !visited.has(curKey) && waypoints.length < 32) {
      visited.add(curKey);
      globalSeen.add(curKey);

      const m = machines[curKey];
      if (!m) break;
      const parts = curKey.split(',');
      const x = parseInt(parts[0], 10), y = parseInt(parts[1], 10);
      const label = `${colToLetters(x)}${y}`;

      let transformed = null;
      let nextItem = curItem;

      if (m.type === 'smelter') {
        const recipeId = m.recipe || 'iron_plate';
        const r = findIndustryRecipe(recipeId);
        if (r) {
          transformed = { from: curItem, to: r.output, type: 'smelt' };
          nextItem = r.output;
        }
      } else if (m.type === 'assembler' || m.type === 'adv_assembler') {
        const recipeId = m.recipe || 'iron_gear';
        const r = findIndustryRecipe(recipeId);
        if (r) {
          transformed = { from: curItem, to: r.output, type: 'assemble' };
          nextItem = r.output;
        }
      } else if (m.type === 'exporter') {
        transformed = { from: curItem, to: 'warehouse', type: 'export' };
      }

      waypoints.push({
        coord: curKey,
        x, y, label,
        machineType: m.type,
        dir: m.dir || '>',
        item: curItem,
        nextItem,
        transformed
      });

      curItem = nextItem;

      if (m.type === 'exporter' || m.type === 'warehouse') {
        break;
      }

      const d = dirDelta[m.dir || '>'] || dirDelta['>'];
      const nextKey = `${x + d.dx},${y + d.dy}`;
      if (machines[nextKey]) {
        curKey = nextKey;
      } else {
        // check 2x2 target parent coord
        let foundTarget = null;
        Object.entries(machines).forEach(([mk, targetM]) => {
          if ((targetM.size === '2x2' || targetM.w === 2) && (targetM.anchor || targetM.parentCoord)) {
            if (mk === nextKey) foundTarget = targetM.anchor || targetM.parentCoord;
          }
        });
        if (foundTarget && machines[foundTarget]) {
          curKey = foundTarget;
        } else {
          break;
        }
      }
    }

    if (waypoints.length >= 2) {
      routes.push({
        id: `route_${routes.length + 1}`,
        waypoints,
        length: waypoints.length,
        startItem: waypoints[0].item,
        endItem: waypoints[waypoints.length - 1].nextItem
      });
    }
  });

  return routes;
}

const INDUSTRY_ITEM_COLORS = {
  iron_ore: '#cbd5e0', copper_ore: '#ed8936', coal: '#4a5568', crude_oil: '#2d3748',
  quartz: '#81e6d9', titanium_ore: '#63b3ed', uranium_ore: '#48bb78',
  iron_plate: '#e2e8f0', copper_plate: '#f6ad55', steel_ingot: '#90cdf4',
  plastic: '#e2e8f0', glass: '#81e6d9', titanium_alloy: '#63b3ed', enriched_uranium: '#48bb78',
  iron_gear: '#ecc94b', copper_wire: '#ed8936', green_circuit: '#48bb78',
  engine_unit: '#ed8936', solar_cell: '#4fd1c5', battery: '#48bb78', concrete: '#a0aec0',
  red_circuit: '#f56565', electric_engine: '#f6e05e', construction_robot: '#63b3ed',
  logistic_robot: '#b794f4', uranium_fuel_cell: '#68d391', fiber_optic: '#81e6d9',
  blue_circuit: '#4299e1', quantum_cpu: '#b794f4', fusion_reactor_core: '#f6ad55',
  antimatter_capsule: '#d6bcfa', dyson_sphere_component: '#ffd700', warehouse: '#9f7aea'
};
const itemColorMap = INDUSTRY_ITEM_COLORS;

function drawContinuousPipelineTracks(ctx, scene, routes, phi, frameIndex, totalFrames, tileStartX, tileStartY, tileW, tileH) {
  if (!routes || routes.length === 0) return;
  const wx = (c) => tileStartX + (c - 1) * tileW + tileW / 2;
  const wy = (r) => tileStartY + (r - 1) * tileH + tileH / 2;
  const flowScale = Math.min(1, Math.max(0.55, tileW / 35));

  routes.forEach((route) => {
    const wps = route.waypoints;
    const L = wps.length;
    if (L < 2) return;

    // Glowing centerline connection between nodes
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(wx(wps[0].x), wy(wps[0].y));
    for (let i = 1; i < L; i++) {
      ctx.lineTo(wx(wps[i].x), wy(wps[i].y));
    }
    ctx.strokeStyle = 'rgba(72, 187, 120, 0.28)';
    ctx.lineWidth = 3.5 * flowScale;
    ctx.stroke();

    // Flowing neon directional dash pulses
    ctx.setLineDash([Math.round(4 * flowScale), Math.round(6 * flowScale)]);
    ctx.lineDashOffset = -phi * 36;
    ctx.strokeStyle = 'rgba(104, 211, 145, 0.85)';
    ctx.lineWidth = 1.6 * flowScale;
    ctx.stroke();
    ctx.restore();
  });
}

function drawContinuousPipelineCargoPackets(ctx, scene, routes, phi, frameIndex, totalFrames, tileStartX, tileStartY, tileW, tileH) {
  if (!routes || routes.length === 0) return;
  const wx = (c) => tileStartX + (c - 1) * tileW + tileW / 2;
  const wy = (r) => tileStartY + (r - 1) * tileH + tileH / 2;
  const flowScale = Math.min(1, Math.max(0.55, tileW / 35));

  routes.forEach((route) => {
    const wps = route.waypoints;
    const L = wps.length;
    if (L < 2) return;

    const numPackets = Math.max(1, Math.min(3, Math.floor(L / 3)));
    for (let p = 0; p < numPackets; p++) {
      const prog = (phi + p / numPackets) % 1.0;
      const u = prog * (L - 1);
      const idx = Math.min(L - 2, Math.floor(u));
      const alpha = u - idx;
      const curWp = wps[idx];
      const nextWp = wps[idx + 1];

      const cx = wx(curWp.x) * (1 - alpha) + wx(nextWp.x) * alpha;
      const cy = wy(curWp.y) * (1 - alpha) + wy(nextWp.y) * alpha;

      const cargoItem = alpha < 0.5 ? curWp.item : curWp.nextItem;
      const cColor = INDUSTRY_ITEM_COLORS[cargoItem] || '#ecc94b';

      ctx.save();
      // Outer aura glow
      ctx.beginPath();
      ctx.arc(cx, cy, 7.5 * flowScale, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba(cColor, 0.42);
      ctx.fill();

      // Inner cargo core sphere
      ctx.beginPath();
      ctx.arc(cx, cy, 4.2 * flowScale, 0, Math.PI * 2);
      ctx.fillStyle = cColor;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2 * flowScale;
      ctx.stroke();

      // Transformation Special Effects
      if (curWp.machineType === 'smelter' && alpha < 0.35) {
        ctx.beginPath();
        ctx.arc(cx, cy, 9.5 * flowScale, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(237, 137, 54, 0.7)';
        ctx.fill();
      }
      if ((curWp.machineType === 'assembler' || curWp.machineType === 'adv_assembler') && alpha < 0.35) {
        ctx.beginPath();
        ctx.arc(cx, cy, 9.5 * flowScale, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(66, 153, 225, 0.7)';
        ctx.fill();
      }
      if (nextWp.machineType === 'exporter' && alpha > 0.6) {
        ctx.beginPath();
        ctx.arc(cx, cy, (8 + (frameIndex % 4) * 2.5) * flowScale, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(159, 122, 234, 0.9)';
        ctx.lineWidth = 1.8 * flowScale;
        ctx.stroke();
      }
      ctx.restore();
    }
  });
}

function drawContinuousPipelineFlows(ctx, scene, routes, phi, frameIndex, totalFrames, tileStartX, tileStartY, tileW, tileH) {
  drawContinuousPipelineTracks(ctx, scene, routes, phi, frameIndex, totalFrames, tileStartX, tileStartY, tileW, tileH);
  drawContinuousPipelineCargoPackets(ctx, scene, routes, phi, frameIndex, totalFrames, tileStartX, tileStartY, tileW, tileH);
}

function drawIndustryPreviewFrame(ctx, scene, frameIndex = 0, totalFrames = 8) {
  const analysis = scene.analysis || {
    score: 100,
    grade: 'S',
    gradeLabel: '极速畅通',
    gradeColor: '#48bb78',
    totalMiners: 0,
    activeMiners: 0,
    blockedMiners: 0,
    noVeinMiners: 0,
    totalConveyors: 0,
    filterConveyors: 0,
    inverseFilterConveyors: 0,
    carryingConveyors: 0,
    totalRouters: 0,
    totalCrossings: 0,
    totalSmelters: 0,
    activeSmelters: 0,
    totalAssemblers: 0,
    activeAssemblers: 0,
    totalExporters: 0,
    totalWarehouses: 0,
    advice: ['💡 产线当前处于建设初期，放置更多采矿机与传送带开启自动化！']
  };

  const W = 1200, H = 900;
  // Background
  ctx.fillStyle = '#0c1016';
  ctx.fillRect(0, 0, W, H);

  // Subtle sci-fi tech grid lines
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.025)';
  ctx.lineWidth = 1;
  for (let gx = 40; gx < W; gx += 40) {
    ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke();
  }
  for (let gy = 40; gy < H; gy += 40) {
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
  }
  ctx.restore();

  // Top Header (X = 24, Y = 16, W = 1152, H = 62)
  roundedRect(ctx, 24, 16, 1152, 62, 8);
  ctx.fillStyle = 'rgba(16, 21, 28, 0.95)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 126, 37, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Orange Accent Bar
  ctx.fillStyle = '#e57e25';
  ctx.fillRect(40, 27, 5, 40);

  // Title & Subtitle
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f7f3ea';
  ctx.font = '700 22px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('🎬 异星工业复合体 · 产线动态全息预览', 56, 50);

  ctx.fillStyle = '#a0aec0';
  ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`${scene.name || scene.playerName || '指挥官'} 的工业产线 | 走向追踪 · 采矿掘进 · 支配器分流 · 深度诊断`, 56, 68);

  // Right Header Status
  const livePulse = 0.4 + 0.6 * Math.abs(Math.sin((frameIndex / totalFrames) * Math.PI));
  ctx.save();
  ctx.beginPath();
  ctx.arc(885, 47, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(72, 187, 120, ${livePulse})`;
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = '#48bb78';
  ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`LIVE 仿真回放 [ 帧 ${frameIndex + 1}/${totalFrames} ]`, 896, 51);

  ctx.textAlign = 'right';
  ctx.fillStyle = analysis.gradeColor || '#48bb78';
  ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`${analysis.score || 100}分 [ ${analysis.grade || 'S'}级 · ${analysis.gradeLabel || '极速畅通'} ]`, 1156, 42);

  ctx.fillStyle = '#f3c969';
  ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`💰 资金: ${(scene.coins != null ? scene.coins : 0).toLocaleString()} 币`, 1156, 62);
  ctx.textAlign = 'left';

  // Left/Center: Factory Grid Canvas (X = 24, Y = 88, W = 756, H = 796)
  const gridBoxX = 24, gridBoxY = 88, gridBoxW = 756, gridBoxH = 796;
  roundedRect(ctx, gridBoxX, gridBoxY, gridBoxW, gridBoxH, 10);
  ctx.fillStyle = 'rgba(14, 18, 24, 0.96)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 126, 37, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Subheader banner in factory grid
  roundedRect(ctx, gridBoxX + 10, gridBoxY + 10, gridBoxW - 20, 32, 6);
  ctx.fillStyle = 'rgba(229, 126, 37, 0.12)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 126, 37, 0.3)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#e57e25';
  ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('📐【自动化流水线阵列 · 动态物料流向追踪】', gridBoxX + 20, gridBoxY + 31);

  const cols = Math.min(30, Math.max(10, scene.unlockedCols || 10));
  const rows = Math.min(30, Math.max(10, scene.unlockedRows || 10));

  ctx.textAlign = 'right';
  ctx.fillStyle = '#cbd5e0';
  ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`已解锁: ${scene.unlockedTiles || 100}/900 格 (${cols}×${rows})`, gridBoxX + gridBoxW - 20, gridBoxY + 31);
  ctx.textAlign = 'left';

  // Grid Dimensions
  const tileStartX = gridBoxX + 14;
  const tileStartY = gridBoxY + 48;
  const availW = gridBoxW - 28;
  const availH = gridBoxH - 58;
  const tileW = Math.floor(availW / cols);
  const tileH = Math.floor(availH / rows);
  const isDenseGrid = cols > 20 || rows > 20;

  let unlockedMap = scene.unlockedMap || {};
  if (!unlockedMap || Object.keys(unlockedMap).length === 0) {
    unlockedMap = {};
    const defaultCols = Math.min(30, Math.max(10, scene.unlockedCols || 10));
    const defaultRows = Math.min(30, Math.max(10, scene.unlockedRows || 10));
    for (let x = 1; x <= defaultCols; x++) {
      for (let y = 1; y <= defaultRows; y++) {
        unlockedMap[`${x},${y}`] = true;
      }
    }
  }
  const machines = scene.machines || {};
  const veins = scene.veins || [];
  const veinMap = {};
  veins.forEach((v) => { veinMap[v.coord || `${v.x},${v.y}`] = v; });

  const pipelines = extractFactoryPipelines(scene);
  const pipelineTileSet = new Set();
  pipelines.forEach((p) => p.waypoints.forEach((wp) => pipelineTileSet.add(wp.coord)));

  const machineDefMap = {
    miner: { name: '矿机', icon: '⛏️', color: '#ecc94b', bg: 'rgba(236, 201, 75, 0.22)' },
    conveyor: { name: '皮带', icon: '', color: '#a0aec0', bg: 'rgba(74, 85, 104, 0.45)' },
    filter_conveyor: { name: '筛选', icon: '⎇', color: '#ed8936', bg: 'rgba(237, 137, 54, 0.3)' },
    inverse_filter_conveyor: { name: '反筛', icon: '⧡', color: '#dd6b20', bg: 'rgba(221, 107, 32, 0.3)' },
    router: { name: '路由', icon: '🔀', color: '#38b2ac', bg: 'rgba(56, 178, 172, 0.25)' },
    crossing: { name: '交叉', icon: '➕', color: '#9f7aea', bg: 'rgba(159, 122, 234, 0.25)' },
    smelter: { name: '熔炉', icon: '🔥', color: '#e53e3e', bg: 'rgba(229, 62, 62, 0.25)' },
    assembler: { name: '组装', icon: '⚙️', color: '#3182ce', bg: 'rgba(49, 130, 206, 0.25)' },
    warehouse: { name: '仓库', icon: '📦', color: '#319795', bg: 'rgba(49, 151, 149, 0.25)' },
    exporter: { name: '终端', icon: '🛸', color: '#805ad5', bg: 'rgba(128, 90, 213, 0.28)' },
    generator: { name: '电站', icon: '⚡', color: '#d69e2e', bg: 'rgba(214, 158, 46, 0.25)' },
    solar_panel: { name: '光伏', icon: '☀️', color: '#4299e1', bg: 'rgba(66, 153, 225, 0.25)' }
  };

  const veinColorMap = {
    iron_ore: { name: '铁矿', color: '#a0aec0', border: '#cbd5e0' },
    copper_ore: { name: '铜矿', color: '#ed8936', border: '#f6ad55' },
    coal: { name: '原煤', color: '#4a5568', border: '#718096' },
    crude_oil: { name: '原油', color: '#2d3748', border: '#4a5568' },
    quartz: { name: '石英', color: '#81e6d9', border: '#b2f5ea' },
    titanium_ore: { name: '钛矿', color: '#63b3ed', border: '#90cdf4' },
    uranium_ore: { name: '铀矿', color: '#48bb78', border: '#68d391' }
  };

  const phi = frameIndex / totalFrames;

  for (let r = 1; r <= rows; r++) {
    for (let c = 1; c <= cols; c++) {
      const x = tileStartX + (c - 1) * tileW;
      const y = tileStartY + (r - 1) * tileH;
      const coordKey = `${c},${r}`;
      const isUnlocked = Boolean(unlockedMap[coordKey]) || Boolean(machines[coordKey]) || (c <= 10 && r <= 10);
      const coordLabel = `${colToLetters(c)}${r}`;

      roundedRect(ctx, x + 1, y + 1, tileW - 2, tileH - 2, isDenseGrid ? 2 : 3);

      if (!isUnlocked) {
        ctx.fillStyle = 'rgba(12, 15, 18, 0.85)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
        ctx.font = isDenseGrid ? '8px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '10px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🔒', x + tileW / 2, y + tileH / 2 + (isDenseGrid ? 2 : 3));
        ctx.textAlign = 'left';
        continue;
      }

      ctx.fillStyle = 'rgba(20, 26, 34, 0.9)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
      ctx.font = isDenseGrid ? '700 6.5px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 8px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(coordLabel, x + (isDenseGrid ? 2 : 3), y + (isDenseGrid ? 7 : 9));

      // Vein Rendering
      const vein = veinMap[coordKey];
      if (vein) {
        const vDef = veinColorMap[vein.type] || { name: '矿脉', color: '#e2e8f0', border: '#edf2f7' };
        ctx.save();
        ctx.beginPath();
        const veinGlow = Math.sin(phi * Math.PI * 2) * (isDenseGrid ? 0.8 : 1.5);
        ctx.arc(x + tileW / 2, y + tileH / 2, Math.max(2, Math.min(tileW, tileH) * (isDenseGrid ? 0.28 : 0.3) + veinGlow), 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(vDef.color, 0.22);
        ctx.fill();
        ctx.strokeStyle = hexToRgba(vDef.border, 0.55);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = vDef.color;
        ctx.font = isDenseGrid ? '700 6.5px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 8px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(vDef.name, x + tileW / 2, y + tileH - (isDenseGrid ? 2 : 3));
        ctx.textAlign = 'left';
      }
    }
  }

  // Pass 2: Continuous Pipeline Transport Tracks
  drawContinuousPipelineTracks(ctx, scene, pipelines, phi, frameIndex, totalFrames, tileStartX, tileStartY, tileW, tileH);

  // Pass 3: Machine Rendering Layer
  for (let r = 1; r <= rows; r++) {
    for (let c = 1; c <= cols; c++) {
      const coordKey = `${c},${r}`;
      if (!unlockedMap[coordKey] && !machines[coordKey] && !(c <= 10 && r <= 10)) continue;
      const m = machines[coordKey];
      if (!m || m.isPart) continue;

      const x = tileStartX + (c - 1) * tileW;
      const y = tileStartY + (r - 1) * tileH;
      const vein = veinMap[coordKey];
      const is2x2 = Boolean(m.size === '2x2' || m.type === 'exporter' || m.type === 'adv_assembler' || m.w === 2 || (m.type === 'warehouse' && m.capacity > 1000));
      const mDef = machineDefMap[m.type] || { name: m.type, icon: '⚙️', color: '#e2e8f0', bg: 'rgba(255, 255, 255, 0.15)' };
      const boxW = is2x2 ? (tileW * 2 - (isDenseGrid ? 2 : 4)) : (tileW - (isDenseGrid ? 2 : 4));
      const boxH = is2x2 ? (tileH * 2 - (isDenseGrid ? 2 : 4)) : (tileH - (isDenseGrid ? 2 : 4));
      const centerX = is2x2 ? (x + tileW) : (x + tileW / 2);
      const centerY = is2x2 ? (y + tileH) : (y + tileH / 2);

      roundedRect(ctx, x + (isDenseGrid ? 1 : 2), y + (isDenseGrid ? 1 : 2), boxW, boxH, isDenseGrid ? (is2x2 ? 4 : 2) : (is2x2 ? 6 : 3));
      ctx.fillStyle = mDef.bg;
      ctx.fill();
      ctx.strokeStyle = mDef.color;
      ctx.lineWidth = is2x2 ? 2 : 1.5;
      ctx.stroke();
      ctx.textAlign = 'center';

          // 1. Conveyor Family (Moving Arrow Flow + Moving Cargo Items)
          if (m.type === 'conveyor' || m.type === 'filter_conveyor' || m.type === 'inverse_filter_conveyor') {
            const dir = m.dir || '>';
            const dirSymbols = { '^': '▲', 'v': '▼', '<': '◄', '>': '►' };
            const arrow = dirSymbols[dir] || '►';
            const arrowColor = (m.type === 'inverse_filter_conveyor' || m.filterMode === 'inverse') ? '#dd6b20' : ((m.type === 'filter_conveyor' || m.filter) ? '#ed8936' : '#f6e05e');

            // Draw traveling direction arrows (2 wave chevrons moving along dir)
            const p1 = (phi + 0.15) % 1.0;
            const p2 = (phi + 0.65) % 1.0;
            let a1x = x + tileW / 2, a1y = y + tileH / 2 + (isDenseGrid ? 1 : 2);
            let a2x = x + tileW / 2, a2y = y + tileH / 2 + (isDenseGrid ? 1 : 2);

            const arrowPad = isDenseGrid ? 2 : 4;
            if (dir === '>') {
              a1x = x + arrowPad + p1 * (tileW - arrowPad * 2);
              a2x = x + arrowPad + p2 * (tileW - arrowPad * 2);
            } else if (dir === '<') {
              a1x = x + arrowPad + (1.0 - p1) * (tileW - arrowPad * 2);
              a2x = x + arrowPad + (1.0 - p2) * (tileW - arrowPad * 2);
            } else if (dir === 'v') {
              a1y = y + arrowPad + p1 * (tileH - arrowPad * 2);
              a2y = y + arrowPad + p2 * (tileH - arrowPad * 2);
            } else if (dir === '^') {
              a1y = y + arrowPad + (1.0 - p1) * (tileH - arrowPad * 2);
              a2y = y + arrowPad + (1.0 - p2) * (tileH - arrowPad * 2);
            }

            ctx.font = isDenseGrid ? '700 9px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
            ctx.fillStyle = hexToRgba(arrowColor, 0.9);
            ctx.fillText(arrow, a1x, a1y);
            ctx.fillStyle = hexToRgba(arrowColor, 0.45);
            ctx.fillText(arrow, a2x, a2y);

            // Filter indicator icon & route badge
            if (m.type === 'filter_conveyor' || m.type === 'inverse_filter_conveyor' || m.filter) {
              const isInv = (m.type === 'inverse_filter_conveyor' || m.filterMode === 'inverse');
              const targetDest = m.filterTarget || (isInv ? 'side' : 'front');
              let badge = isInv ? '⧡反' : '⎇筛';
              if (m.filter) {
                const fItem = findIndustryItem(m.filter) || { name: m.filter };
                badge = `${fItem.name.slice(0, 2)}➔${targetDest === 'front' ? '前' : '侧'}`;
              }
              const fBadgeH = isDenseGrid ? 9 : 11;
              roundedRect(ctx, x + 2, y + 2, tileW - 4, fBadgeH, 2);
              ctx.fillStyle = isInv ? 'rgba(221, 107, 32, 0.92)' : 'rgba(237, 137, 54, 0.92)';
              ctx.fill();
              ctx.fillStyle = '#ffffff';
              ctx.font = isDenseGrid ? '700 6px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 7px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
              ctx.fillText(badge, x + tileW / 2, y + (isDenseGrid ? 7 : 9));

              const frontDir = m.dir || '>';
              const perpDirs = (frontDir === '>' || frontDir === '<') ? ['v', '^'] : ['>', '<'];
              const sDir = m.sideDir || perpDirs[0];
              const sArrow = dirSymbols[sDir] || '▼';
              let saX = x + tileW / 2, saY = y + tileH / 2;
              const sOff = isDenseGrid ? 6 : 10;
              if (sDir === 'v') saY += sOff;
              else if (sDir === '^') saY -= (isDenseGrid ? 4 : 6);
              else if (sDir === '>') saX += sOff;
              else if (sDir === '<') saX -= sOff;
              ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
              ctx.font = isDenseGrid ? '700 7px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 9px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
              ctx.fillText(sArrow, saX, saY);
            }

            // Moving Product Cargo Particles (产物移动)
            const buf = m.buffer || {};
            const bufItems = Object.entries(buf).filter(e => e[1] > 0);
            const bufCnt = bufItems.reduce((s, c) => s + c[1], 0);

            if (bufCnt > 0) {
              const topItem = bufItems[0][0];
              const pColor = itemColorMap[topItem] || '#68d391';
              const itemPhase = (phi + 0.4) % 1.0;
              let px = x + tileW / 2, py = y + tileH / 2;
              const pPad = isDenseGrid ? 2 : 4;
              if (dir === '>') px = x + pPad + itemPhase * (tileW - pPad * 2);
              else if (dir === '<') px = x + pPad + (1.0 - itemPhase) * (tileW - pPad * 2);
              else if (dir === 'v') py = y + pPad + itemPhase * (tileH - pPad * 2);
              else if (dir === '^') py = y + pPad + (1.0 - itemPhase) * (tileH - pPad * 2);

              ctx.save();
              ctx.beginPath();
              ctx.arc(px, py, isDenseGrid ? 2.2 : 3.2, 0, Math.PI * 2);
              ctx.fillStyle = pColor;
              ctx.fill();
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = isDenseGrid ? 0.6 : 0.8;
              ctx.stroke();
              ctx.restore();

              ctx.fillStyle = '#68d391';
              ctx.font = isDenseGrid ? '700 6.5px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 8px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
              ctx.fillText(`+${bufCnt}`, x + tileW / 2, y + tileH - (isDenseGrid ? 2 : 3));
            }
          }
          // 2. Miner (Vibration + Ore Output Particles)
          else if (m.type === 'miner') {
            const vOff = frameIndex % 2 === 0 ? 1 : -1;
            ctx.fillStyle = '#ffffff';
            ctx.font = isDenseGrid ? '9px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
            ctx.fillText('⛏️', x + tileW / 2 + vOff, y + tileH / 2 - (isDenseGrid ? 1 : 2));

            // Mineral particle burst towards output dir
            const od = m.dir || '>';
            const sparkDist = (phi * 0.45) * Math.min(tileW, tileH);
            let sx = x + tileW / 2, sy = y + tileH / 2;
            if (od === '>') sx += sparkDist;
            else if (od === '<') sx -= sparkDist;
            else if (od === 'v') sy += sparkDist;
            else if (od === '^') sy -= sparkDist;

            const vDef = vein ? (veinColorMap[vein.type] || { name: '矿脉', color: '#cbd5e0' }) : null;
            ctx.beginPath();
            ctx.arc(sx, sy, isDenseGrid ? 1.5 : 2, 0, Math.PI * 2);
            ctx.fillStyle = vDef ? vDef.color : '#ecc94b';
            ctx.fill();

            if (vein && vDef) {
              ctx.fillStyle = vDef.color;
              ctx.font = isDenseGrid ? '700 6.5px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 8px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
              ctx.fillText(vDef.name, x + tileW / 2, y + tileH - (isDenseGrid ? 2 : 4));
            } else {
              ctx.save();
              ctx.strokeStyle = 'rgba(252, 129, 129, 0.75)';
              ctx.lineWidth = isDenseGrid ? 1 : 1.2;
              ctx.strokeRect(x + (isDenseGrid ? 1 : 2), y + (isDenseGrid ? 1 : 2), tileW - (isDenseGrid ? 2 : 4), tileH - (isDenseGrid ? 2 : 4));
              ctx.restore();

              ctx.fillStyle = '#fc8181';
              ctx.font = isDenseGrid ? '700 6.5px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 8px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
              ctx.fillText('无矿', x + tileW / 2, y + tileH - (isDenseGrid ? 2 : 4));
            }
          }
          // 3. Router (3-Way Round Robin Output Animation)
          else if (m.type === 'router') {
            ctx.fillStyle = '#ffffff';
            ctx.font = isDenseGrid ? '9px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
            ctx.fillText('🔀', x + tileW / 2, y + tileH / 2 - (isDenseGrid ? 1 : 2));

            // Active output port cycling highlight (frameIndex % 3)
            const activePort = frameIndex % 3;
            const pOffsets = [
              { dx: tileW / 2 - (isDenseGrid ? 3 : 4), dy: 0 },
              { dx: -(tileW / 2 - (isDenseGrid ? 3 : 4)), dy: 0 },
              { dx: 0, dy: tileH / 2 - (isDenseGrid ? 3 : 4) }
            ];
            const po = pOffsets[activePort];
            ctx.beginPath();
            ctx.arc(x + tileW / 2 + po.dx, y + tileH / 2 + po.dy, isDenseGrid ? 1.5 : 2, 0, Math.PI * 2);
            ctx.fillStyle = '#4fd1c5';
            ctx.fill();

            ctx.fillStyle = mDef.color;
            ctx.font = isDenseGrid ? '700 6.5px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 8px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
            ctx.fillText(mDef.name, x + tileW / 2, y + tileH - (isDenseGrid ? 2 : 4));
          }
          // 4. Crossing (Orthogonal Dual Flow Passing Animation)
          else if (m.type === 'crossing') {
            ctx.fillStyle = '#ffffff';
            ctx.font = isDenseGrid ? '9px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
            ctx.fillText('➕', x + tileW / 2, y + tileH / 2 - (isDenseGrid ? 1 : 2));

            const cPad = isDenseGrid ? 2 : 3;
            const hDotX = x + cPad + phi * (tileW - cPad * 2);
            const vDotY = y + cPad + phi * (tileH - cPad * 2);
            const cDotR = isDenseGrid ? 1.3 : 1.8;
            ctx.beginPath(); ctx.arc(hDotX, y + tileH / 2, cDotR, 0, Math.PI * 2); ctx.fillStyle = '#9f7aea'; ctx.fill();
            ctx.beginPath(); ctx.arc(x + tileW / 2, vDotY, cDotR, 0, Math.PI * 2); ctx.fillStyle = '#b794f4'; ctx.fill();

            ctx.fillStyle = mDef.color;
            ctx.font = isDenseGrid ? '700 6.5px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 8px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
            ctx.fillText(mDef.name, x + tileW / 2, y + tileH - (isDenseGrid ? 2 : 4));
          }
          // 5. Smelter (Pulsing Flame & Glow Aura)
          else if (m.type === 'smelter') {
            const dirSymbols = { '^': '▲', 'v': '▼', '<': '◄', '>': '►' };
            const mDir = m.dir || '>';
            const outArrow = dirSymbols[mDir] || '►';

            let pipX = x + tileW / 2, pipY = y + tileH / 2;
            const sPipPad = isDenseGrid ? 3 : 5;
            if (mDir === '>') pipX = x + tileW - sPipPad;
            else if (mDir === '<') pipX = x + sPipPad;
            else if (mDir === '^') pipY = y + sPipPad;
            else if (mDir === 'v') pipY = y + tileH - sPipPad;

            ctx.save();
            ctx.fillStyle = '#48bb78';
            ctx.font = isDenseGrid ? '700 7px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 9px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
            ctx.fillText(outArrow, pipX, pipY);
            ctx.restore();

            const flamePulse = Math.sin(phi * Math.PI * 2);
            ctx.save();
            ctx.beginPath();
            ctx.arc(x + tileW / 2, y + tileH / 2 - (isDenseGrid ? 1 : 2), Math.max(2, (isDenseGrid ? 6 : 9) + flamePulse * (isDenseGrid ? 1.5 : 2.5)), 0, Math.PI * 2);
            ctx.fillStyle = `rgba(229, 62, 62, ${0.2 + flamePulse * 0.1})`;
            ctx.fill();
            ctx.restore();

            ctx.fillStyle = '#ffffff';
            ctx.font = `${(isDenseGrid ? 9 : 13) + Math.round(flamePulse * (isDenseGrid ? 1 : 2))}px "Segoe UI Emoji", "Microsoft YaHei", sans-serif`;
            ctx.fillText('🔥', x + tileW / 2, y + tileH / 2 - (isDenseGrid ? 1 : 2));

            ctx.fillStyle = mDef.color;
            ctx.font = isDenseGrid ? '700 6.5px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 8px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
            let label = mDef.name;
            if (m.recipe) {
              const rItem = findIndustryRecipe(m.recipe);
              if (rItem) label = rItem.name.slice(0, 3);
            }
            label = `${label}${outArrow}`;
            ctx.fillText(label, x + tileW / 2, y + tileH - (isDenseGrid ? 2 : 4));
          }
          // 6. Assembler / Adv_Assembler (Rotating Gear Animation)
          else if (m.type === 'assembler' || m.type === 'adv_assembler') {
            const dirSymbols = { '^': '▲', 'v': '▼', '<': '◄', '>': '►' };
            const mDir = m.dir || '>';
            const outArrow = dirSymbols[mDir] || '►';

            let pipX = centerX, pipY = centerY;
            const aPipPad = isDenseGrid ? (is2x2 ? 6 : 3) : (is2x2 ? 8 : 5);
            if (mDir === '>') pipX = x + (is2x2 ? tileW * 2 : tileW) - aPipPad;
            else if (mDir === '<') pipX = x + aPipPad;
            else if (mDir === '^') pipY = y + aPipPad;
            else if (mDir === 'v') pipY = y + (is2x2 ? tileH * 2 : tileH) - aPipPad;

            ctx.save();
            ctx.fillStyle = '#48bb78';
            ctx.font = isDenseGrid ? (is2x2 ? '700 10px' : '700 7px') + ' "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : (is2x2 ? '700 13px' : '700 9px') + ' "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
            ctx.fillText(outArrow, pipX, pipY);
            ctx.restore();

            const iconY = centerY - (isDenseGrid ? (is2x2 ? 4 : 1) : (is2x2 ? 6 : 2));
            ctx.save();
            ctx.translate(centerX, iconY);
            ctx.rotate((frameIndex / totalFrames) * Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.font = isDenseGrid ? (is2x2 ? '17px' : '9px') + ' "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : (is2x2 ? '24px' : '13px') + ' "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
            ctx.fillText('⚙️', 0, isDenseGrid ? (is2x2 ? 5 : 3) : (is2x2 ? 7 : 4));
            ctx.restore();

            ctx.fillStyle = mDef.color;
            ctx.font = isDenseGrid ? (is2x2 ? '700 8px' : '700 6.5px') + ' "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : (is2x2 ? '700 11px' : '700 8px') + ' "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
            let label = is2x2 ? '[2x2]组装' : mDef.name;
            if (m.recipe) {
              const rItem = findIndustryRecipe(m.recipe);
              if (rItem) label = rItem.name.slice(0, 3);
            }
            label = `${label}${outArrow}`;
            ctx.fillText(label, centerX, is2x2 ? (centerY + (isDenseGrid ? 9 : 13)) : (y + tileH - (isDenseGrid ? 2 : 4)));
          }
          // 7. Exporter (Teleport Warp Ripple)
          else if (m.type === 'exporter') {
            const rippleCenterY = centerY - (isDenseGrid ? 3 : 5);
            const baseRippleR = (isDenseGrid ? 6 : 10);
            const rippleR = baseRippleR + (frameIndex % 4) * (isDenseGrid ? 3 : 5);
            ctx.save();
            ctx.beginPath();
            ctx.arc(centerX, rippleCenterY, rippleR, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(183, 148, 244, ${0.8 - (frameIndex % 4) * 0.2})`;
            ctx.lineWidth = isDenseGrid ? 1.2 : 1.6;
            ctx.stroke();
            ctx.restore();

            ctx.fillStyle = '#ffffff';
            ctx.font = isDenseGrid ? '18px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '24px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
            ctx.fillText('🛸', centerX, rippleCenterY);

            ctx.fillStyle = mDef.color;
            ctx.font = isDenseGrid ? '700 8px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
            ctx.fillText('[2x2]终端', centerX, centerY + (isDenseGrid ? 9 : 13));
          }
          // 8. Other Machines
          else {
            const dirSymbols = { '^': '▲', 'v': '▼', '<': '◄', '>': '►' };
            const mDir = m.dir || '>';
            const outArrow = dirSymbols[mDir] || '►';

            if (['warehouse', 'generator'].includes(m.type)) {
              let pipX = centerX, pipY = centerY;
              const oPipPad = isDenseGrid ? (is2x2 ? 6 : 3) : (is2x2 ? 8 : 5);
              if (mDir === '>') pipX = x + (is2x2 ? tileW * 2 : tileW) - oPipPad;
              else if (mDir === '<') pipX = x + oPipPad;
              else if (mDir === '^') pipY = y + oPipPad;
              else if (mDir === 'v') pipY = y + (is2x2 ? tileH * 2 : tileH) - oPipPad;

              ctx.save();
              ctx.fillStyle = '#48bb78';
              ctx.font = isDenseGrid ? (is2x2 ? '700 10px' : '700 7px') + ' "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : (is2x2 ? '700 13px' : '700 9px') + ' "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
              ctx.fillText(outArrow, pipX, pipY);
              ctx.restore();
            }

            ctx.fillStyle = '#ffffff';
            ctx.font = isDenseGrid ? (is2x2 ? '17px' : '9px') + ' "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : (is2x2 ? '24px' : '13px') + ' "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
            ctx.fillText(mDef.icon, centerX, centerY - (isDenseGrid ? (is2x2 ? 4 : 1) : (is2x2 ? 6 : 2)));

            ctx.fillStyle = mDef.color;
            ctx.font = isDenseGrid ? (is2x2 ? '700 8px' : '700 6.5px') + ' "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : (is2x2 ? '700 11px' : '700 8px') + ' "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
            let label = mDef.name;
            if (m.type === 'warehouse' && is2x2) label = '[2x2]巨构仓';
            else if (is2x2) label = `[2x2]${label}`;
            if (['warehouse', 'generator'].includes(m.type)) {
              label = `${label}${outArrow}`;
            }
            ctx.fillText(label, centerX, is2x2 ? (centerY + (isDenseGrid ? 9 : 13)) : (y + tileH - (isDenseGrid ? 2 : 4)));
          }

          // In/Out Buffer Indicators
          const outBufCnt = Object.values(m.outBuffer || {}).reduce((s, c) => s + c, 0);
          const inBufCnt = Object.values(m.buffer || {}).reduce((s, c) => s + c, 0);
          const bRight = x + (is2x2 ? tileW * 2 : tileW) - (isDenseGrid ? 6 : 10);
          if (outBufCnt > 0) {
            ctx.fillStyle = '#68d391';
            ctx.font = isDenseGrid ? '700 6px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 7px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
            ctx.fillText(`▲${outBufCnt}`, bRight, y + (isDenseGrid ? 6 : 8));
          } else if (inBufCnt > 0) {
            ctx.fillStyle = '#63b3ed';
            ctx.font = isDenseGrid ? '700 6px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '700 7px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
            ctx.fillText(`▼${inBufCnt}`, x + (isDenseGrid ? 6 : 10), y + (isDenseGrid ? 6 : 8));
          }

          ctx.textAlign = 'left';
    }
  }

  // Pass 4: Continuous Pipeline Floating Cargo Packets (TOP LAYER / 物资浮现顶层)
  drawContinuousPipelineCargoPackets(ctx, scene, pipelines, phi, frameIndex, totalFrames, tileStartX, tileStartY, tileW, tileH);

  // Right Side: Diagnostic & Pipeline Flow Analysis HUD (X = 794, Y = 88, W = 382, H = 796)
  const hudX = 794, hudY = 88, hudW = 382, hudH = 796;
  roundedRect(ctx, hudX, hudY, hudW, hudH, 10);
  ctx.fillStyle = 'rgba(14, 18, 24, 0.96)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 126, 37, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const padX = hudX + 12;
  const innerW = hudW - 24;
  let curY = hudY + 12;

  // Card 1: 📊 产线综合健康度 (Health Score & Power Status)
  roundedRect(ctx, padX, curY, innerW, 142, 8);
  ctx.fillStyle = 'rgba(22, 28, 38, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(72, 187, 120, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#68d391';
  ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('📊 产线综合运转健康度', padX + 12, curY + 24);

  // Large Score
  ctx.fillStyle = analysis.gradeColor || '#48bb78';
  ctx.font = '700 26px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`${analysis.score || 100}`, padX + 12, curY + 58);

  ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`分 · [ ${analysis.grade || 'S'}级 ]`, padX + 68, curY + 56);

  ctx.fillStyle = '#cbd5e0';
  ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(analysis.gradeLabel || '极速畅通', padX + 160, curY + 56);

  // Health Score Progress Bar
  roundedRect(ctx, padX + 12, curY + 70, innerW - 24, 10, 3);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
  ctx.fill();

  const healthRatio = Math.max(0.1, (analysis.score || 100) / 100);
  const healthFillW = Math.floor((innerW - 24) * healthRatio);
  roundedRect(ctx, padX + 12, curY + 70, healthFillW, 10, 3);
  ctx.fillStyle = analysis.gradeColor || '#48bb78';
  ctx.fill();

  // Power Balance
  const pGen = scene.powerGen || (scene.stats && scene.stats.totalPowerGen) || 0;
  const pCons = scene.powerCons || (scene.stats && scene.stats.totalPowerCons) || 0;
  const pPct = pCons > 0 ? Math.round(Math.min(1.0, pGen / pCons) * 100) : 100;
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`⚡ 工业电网: 发电 ${pGen}W / 耗电 ${pCons}W (满足率: ${pPct}%)`, padX + 12, curY + 104);

  ctx.fillStyle = '#a0aec0';
  ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(pPct >= 100 ? '✅ 电网负载满足率 100%，全厂设施全速运转' : '⚠️ 电网存在缺口，全厂机器将等比例降速', padX + 12, curY + 124);

  curY += 154;

  // Card 2: 🔍 核心链路走向拓扑与全流程流向巡航 (Topology & Full Journey Route Flow)
  roundedRect(ctx, padX, curY, innerW, 168, 8);
  ctx.fillStyle = 'rgba(22, 28, 38, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(66, 153, 225, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#63b3ed';
  ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('🔍 核心链路走向拓扑 · 全流程流向', padX + 12, curY + 24);

  if (pipelines && pipelines.length > 0) {
    const mainRoute = pipelines[0];
    const wps = mainRoute.waypoints;
    const L = wps.length;
    const activeIdx = Math.min(L - 1, Math.floor(phi * L));

    // Summarize route stages
    const stages = [];
    let beltStart = null;
    wps.forEach((wp, wi) => {
      if (['conveyor', 'filter_conveyor', 'inverse_filter_conveyor'].includes(wp.machineType)) {
        if (!beltStart) beltStart = wp.label;
        if (wi === wps.length - 1 || !['conveyor', 'filter_conveyor', 'inverse_filter_conveyor'].includes(wps[wi + 1].machineType)) {
          const isCurr = (activeIdx >= (beltStart === wp.label ? wi : wi - 1) && activeIdx <= wi);
          stages.push({ text: beltStart === wp.label ? `⏩${wp.label}` : `⏩${beltStart}-${wp.label}`, isCurr });
          beltStart = null;
        }
      } else {
        const mType = wp.machineType || '';
        const icon = mType === 'miner' ? '⛏️' : (mType === 'smelter' ? '🔥' : (mType.includes('assembler') ? '⚙️' : (mType === 'exporter' ? '🛸' : '📦')));
        const itemObj = findIndustryItem(wp.nextItem || wp.item) || { name: wp.nextItem };
        const shortName = itemObj.name ? itemObj.name.slice(0, 2) : '';
        stages.push({ text: `${icon}${wp.label}${shortName ? ' ' + shortName : ''}`, isCurr: activeIdx === wi });
      }
    });

    const routeFlowStr = stages.slice(0, 4).map(s => s.isCurr ? `[🟢${s.text}]` : `[${s.text}]`).join('➔');
    ctx.fillStyle = '#68d391';
    ctx.font = '700 11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`🚀 全流程追踪: ${routeFlowStr}`, padX + 12, curY + 46, innerW - 24);

    const topoItems = [
      `⛏️ 采矿总成: ${analysis.totalMiners || 0} 座 (运作 ${analysis.activeMiners || 0} / 待机 ${(analysis.blockedMiners || 0) + (analysis.noVeinMiners || 0)})`,
      `⏩ 输送网络: ${analysis.totalConveyors || 0} 格 (重载 ${analysis.carryingConveyors || 0} / 筛选 ${(analysis.filterConveyors || 0) + (analysis.inverseFilterConveyors || 0)} 处)`,
      `🔥 加工制造: 熔炉 ${analysis.activeSmelters || 0}/${analysis.totalSmelters || 0} | 组装 ${analysis.activeAssemblers || 0}/${analysis.totalAssemblers || 0}`,
      `🛸 仓储物流: 终端 ${analysis.totalExporters || 0} 台 | 调峰仓 ${analysis.totalWarehouses || 0} 座`
    ];

    topoItems.forEach((t, i) => {
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '11.5px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(t, padX + 12, curY + 70 + i * 23);
    });
  } else {
    const topoItems = [
      `⛏️ 采矿总成: ${analysis.totalMiners || 0} 座 (运作 ${analysis.activeMiners || 0} / 待机 ${(analysis.blockedMiners || 0) + (analysis.noVeinMiners || 0)})`,
      `⏩ 输送网络: ${analysis.totalConveyors || 0} 格 (重载 ${analysis.carryingConveyors || 0} / 筛选 ${(analysis.filterConveyors || 0) + (analysis.inverseFilterConveyors || 0)} 处)`,
      `🔀 支配路由: 路由 ${analysis.totalRouters || 0} 处 | 交叉 ${analysis.totalCrossings || 0} 处`,
      `🔥 加工制造: 熔炉 ${analysis.activeSmelters || 0}/${analysis.totalSmelters || 0} | 组装 ${analysis.activeAssemblers || 0}/${analysis.totalAssemblers || 0}`,
      `🛸 仓储物流: 终端 ${analysis.totalExporters || 0} 台 | 调峰仓 ${analysis.totalWarehouses || 0} 座`
    ];

    topoItems.forEach((t, i) => {
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(t, padX + 12, curY + 50 + i * 23);
    });
  }

  curY += 180;

  // Card 3: ⚠️ 供需与瓶颈实时诊断 (Diagnostics & Advice)
  roundedRect(ctx, padX, curY, innerW, 214, 8);
  ctx.fillStyle = 'rgba(22, 28, 38, 0.9)';
  ctx.fill();
  ctx.strokeStyle = analysis.targetDiagnosis ? 'rgba(99, 179, 237, 0.45)' : 'rgba(237, 137, 54, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = analysis.targetDiagnosis ? '#63b3ed' : '#ed8936';
  ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(analysis.targetDiagnosis ? '🎯 目标溯源与供需瓶颈诊断' : '⚠️ 供需与瓶颈实时诊断', padX + 12, curY + 24);

  if (analysis.targetDiagnosis) {
    const td = analysis.targetDiagnosis;
    const isGood = !td.isBlocked;
    const boxColor = isGood ? 'rgba(72, 187, 120, 0.14)' : 'rgba(229, 62, 62, 0.14)';
    const boxBorder = isGood ? 'rgba(72, 187, 120, 0.35)' : 'rgba(229, 62, 62, 0.35)';

    roundedRect(ctx, padX + 10, curY + 36, innerW - 20, 62, 6);
    ctx.fillStyle = boxColor;
    ctx.fill();
    ctx.strokeStyle = boxBorder;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = isGood ? '#68d391' : '#fc8181';
    ctx.font = '700 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`🎯【${analysis.targetName || scene.targetProduct}】 状态: [ ${td.status} ]`, padX + 18, curY + 54);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '11.5px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`📍 瓶颈卡点: ${td.bottleneck || '无'}`, padX + 18, curY + 72);

    ctx.fillStyle = isGood ? '#9ae6b4' : '#feb2b2';
    ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    const cleanAdv = td.advice.length > 32 ? td.advice.slice(0, 31) + '…' : td.advice;
    ctx.fillText(cleanAdv, padX + 18, curY + 89);

    const otherAdv = (analysis.advice || []).filter(a => a !== td.advice).slice(0, 2);
    otherAdv.forEach((adv, i) => {
      const advIsGood = adv.startsWith('✅');
      const advIsWarn = adv.includes('⚠️') || adv.includes('发现') || adv.includes('无接收') || adv.includes('无法开采');
      ctx.fillStyle = advIsGood ? '#68d391' : (advIsWarn ? '#f6ad55' : '#cbd5e0');
      ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      const cAdv = adv.length > 33 ? adv.slice(0, 32) + '…' : adv;
      ctx.fillText(cAdv, padX + 12, curY + 118 + i * 20);
    });
  } else {
    const adviceList = (analysis.advice && analysis.advice.length > 0) ? analysis.advice.slice(0, 4) : ['💡 产线当前处于建设初期，放置更多采矿机与传送带开启自动化！'];
    adviceList.forEach((adv, i) => {
      const isGood = adv.startsWith('✅');
      const isWarn = adv.includes('⚠️') || adv.includes('发现') || adv.includes('无接收') || adv.includes('无法开采');
      ctx.fillStyle = isGood ? '#68d391' : (isWarn ? '#f6ad55' : '#e2e8f0');
      ctx.font = '11.5px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      const cleanAdv = adv.length > 32 ? adv.slice(0, 31) + '…' : adv;
      ctx.fillText(cleanAdv, padX + 12, curY + 52 + i * 26);
    });
  }

  // Diagnostic Note
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.fillRect(padX + 12, curY + 162, innerW - 24, 1);
  ctx.fillStyle = '#a0aec0';
  ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('💡 诊断提示：传送带箭头需连续顺接，避免对冲逆撞与断头盲区', padX + 12, curY + 182);
  ctx.fillText('🔀 筛选传送带支持前/侧分流，反向筛选器排除杂质保障纯度', padX + 12, curY + 202);

  curY += 226;

  // Card 4: 📦 产物生产与吞吐率 (Products Throughput)
  roundedRect(ctx, padX, curY, innerW, 134, 8);
  ctx.fillStyle = 'rgba(22, 28, 38, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(183, 148, 244, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#b794f4';
  ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('⚙️ 设备产出 · 原料消耗 · 终端直运', padX + 12, curY + 24);

  const topProd = Object.entries((scene.stats && scene.stats.totalProduced) || {}).sort((a, b) => b[1] - a[1]).slice(0, 2);
  const topCons = Object.entries((scene.stats && scene.stats.totalConsumed) || {}).sort((a, b) => b[1] - a[1]).slice(0, 2);

  ctx.fillStyle = '#68d391';
  ctx.font = '700 11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('🟢 产出Top:', padX + 12, curY + 46);
  if (topProd.length > 0) {
    topProd.forEach((p, i) => {
      const it = findIndustryItem(p[0]) || { name: p[0], icon: '📦' };
      ctx.fillStyle = '#e2e8f0'; ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${it.icon} ${it.name}×${p[1]}`, padX + 12, curY + 66 + i * 18);
    });
  } else {
    ctx.fillStyle = '#718096'; ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('暂无产出记录', padX + 12, curY + 66);
  }

  ctx.fillStyle = '#fc8181';
  ctx.font = '700 11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('🔴 消耗Top:', padX + 180, curY + 46);
  if (topCons.length > 0) {
    topCons.forEach((c, i) => {
      const it = findIndustryItem(c[0]) || { name: c[0], icon: '🔥' };
      ctx.fillStyle = '#e2e8f0'; ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`${it.icon} ${it.name}×${c[1]}`, padX + 180, curY + 66 + i * 18);
    });
  } else {
    ctx.fillStyle = '#718096'; ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('暂无原料消耗', padX + 180, curY + 66);
  }

  const expCnt = (scene.stats && scene.stats.totalExportedItems) || 0;
  ctx.fillStyle = '#f3c969';
  ctx.font = '700 11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(`🛸 终端直运庄园主仓库累计: ${expCnt} 件物料`, padX + 12, curY + 118);

  curY += 144;

  // Card 5: 🕹️ 控制指令指引 (Quick Guide)
  const remH = Math.max(50, hudH - (curY - hudY) - 10);
  roundedRect(ctx, padX, curY, innerW, remH, 8);
  ctx.fillStyle = 'rgba(22, 28, 38, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(229, 126, 37, 0.3)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#ed8936';
  ctx.font = '700 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('🕹️ 控制指令指引', padX + 12, curY + 18);

  ctx.fillStyle = '#cbd5e0';
  ctx.font = '11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText('· 拆除: .工业 拆除 A1 B2 (多格点选) | .工业 框选拆除 A1 C3', padX + 12, curY + 36);
  ctx.fillText('· 传送: .工业 铺设 传送带 A1 A5 R | 筛选 A3 铁矿 侧', padX + 12, curY + 52);
}

function renderIndustryPreviewGif(scene) {
  const width = 1200;
  const height = 900;
  const encoder = new GifEncoder(width, height);
  encoder.setRepeat(0);

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const totalFrames = 16;
  const frameDelayCs = 12; // 120ms per frame -> 1.92s full journey loop

  for (let i = 0; i < totalFrames; i++) {
    drawIndustryPreviewFrame(ctx, scene, i, totalFrames);
    encoder.addFrame(ctx, frameDelayCs);
  }

  return encoder.finish();
}

async function renderView(rawView) {
  if (rawView?.kind==='cricket'&&rawView.cricketPanel) {
    return require('./cricket_panel').renderCricketPanel(rawView.cricketPanel,{createCanvas,cachedImage});
  }
  const view = normalizeView(rawView);
  if (view.industryPreviewScene || view.kind === 'industryPreview') {
    const scene = view.industryPreviewScene || view;
    if (scene.static) {
      const canvas = createCanvas(1200, 900);
      const ctx = canvas.getContext('2d');
      drawIndustryPreviewFrame(ctx, scene, 0, 8);
      return canvas.toBuffer('image/png');
    }
    const gifBuffer = renderIndustryPreviewGif(scene);
    return { buffer: gifBuffer, mime: 'image/gif' };
  }
  const isIndustry = view.kind === 'industry' || view.kind === 'industryMarket' || view.kind === 'industryWarehouse' || view.kind === 'industryTutorial' || view.kind === 'industryRecipes' || view.kind === 'industryMachines' || view.kind === 'milestones' || view.milestonesScene || !!view.industryScene || !!view.industryMarketScene || !!view.industryWarehouseScene || !!view.industryTutorialScene || !!view.industryRecipesScene || !!view.industryMachinesScene;
  const baseWidth = isIndustry ? 1600 : 1200;
  const baseHeight = isIndustry ? 1200 : 900;
  const renderScale = view.alchemyTable ? 2 : 1;
  const width = baseWidth * renderScale;
  const height = baseHeight * renderScale;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (renderScale !== 1) ctx.scale(renderScale, renderScale);
  const backgroundPath = view.auctionScene && view.auctionScene.mode === 'result' && view.auctionScene.sold
    ? BACKGROUNDS.auctionOpen
    : view.bountyScene && view.bountyScene.mode === 'finished'
      ? BACKGROUNDS.bountyResult
      : backgroundFor(view.kind);
  const background = await cachedImage(backgroundPath);
  const accent = accentFor(view.kind);
  const fishingSprites = view.fishingScene ? await loadFishingSprites(view.fishingScene) : new Map();
  const alchemyArt = {};
  if (view.alchemyTable) {
    const assetNames = { SPIRIT: 'spirit.png', WATER: 'water.png', FIRE: 'fire.png', EARTH: 'earth.png', AIR: 'air.png', CONSERVATION: 'conservation.png', DARKSACRIFICE: 'dark-sacrifice.png', SNATCH: 'snatch.png', ORACLE: 'oracle.png', TIMEMACHINE: 'time-machine.png' };
    await Promise.all(Object.keys(assetNames).map(async (key) => { const file = path.join(ALCHEMY_ASSET_DIR, assetNames[key]); if (fs.existsSync(file)) { try { alchemyArt[key] = await cachedImage(file); } catch (error) {} } }));
  }

  drawCover(ctx, background, baseWidth, baseHeight);
  ctx.fillStyle = 'rgba(12, 16, 18, 0.36)';
  ctx.fillRect(0, 0, baseWidth, baseHeight);

  if (view.tutorial) {
    drawTutorial(ctx, view, accent);
    return canvas.toBuffer('image/png');
  }
  if (view.pokerTable) {
    drawPokerTable(ctx, view, accent);
    return canvas.toBuffer('image/png');
  }
  if (view.blackjackTable) {
    drawBlackjackTable(ctx, view, accent);
    return canvas.toBuffer('image/png');
  }
  if (view.videoPokerScene) {
    drawVideoPokerScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.lotteryScene) {
    drawLotteryScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.deathDiceScene) {
    drawDeathDiceScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.loanScene) {
    drawLoanScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.scratchTicket) {
    drawScratchTicket(ctx, view, accent);
    return canvas.toBuffer('image/png');
  }
  if (view.slotScene) {
    if (view.slotScene.static) {
      drawSlotFrame(ctx, view.slotScene, 12, true);
      return canvas.toBuffer('image/png');
    }
    const gifBuffer = renderSlotGif(view.slotScene);
    return { buffer: gifBuffer, mime: 'image/gif' };
  }
  if (view.dmdTable) {
    drawDmdTable(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.farkleTable) {
    drawFarkleTable(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.loveTable) {
    drawLoveTable(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.fourKnifeTable) {
    drawFourKnifeTable(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.landlordTable) {
    drawLandlordTable(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.fishingCardTable) {
    drawFishingCardTable(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.fishingScene) {
    drawFishingScene(ctx, view, fishingSprites);
    return canvas.toBuffer('image/png');
  }
  if (view.dailyScene) {
    drawDailyScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.giftScene) {
    drawGiftScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.auctionScene) {
    drawAuctionScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.tombScene) {
    drawTombScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.bountyScene) {
    drawBountyScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.demonScene) {
    drawDemonScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.alchemyTable) {
    drawAlchemyTable(ctx, view, alchemyArt);
    return canvas.toBuffer('image/png');
  }
  if (view.workScene) {
    drawWorkScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.cthulhudleScene) {
    drawCthulhudleScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.storeScene) {
    drawStoreScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.seedStoreScene) {
    drawSeedStoreScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.cubStoreScene) {
    drawCubStoreScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.buildingStoreScene) {
    drawBuildingStoreScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.estateHubScene) {
    drawEstateHubScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.farmScene) {
    drawFarmScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.ranchScene) {
    drawRanchScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.estateScene) {
    drawEstateScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.estateCollectScene || view.kind === 'estateCollect') {
    drawEstateCollectScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.marketScene) {
    drawMarketScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.rentalScene) {
    drawRentalScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.securityScene) {
    drawSecurityScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.stealRadarScene) {
    drawStealRadarScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.marketReceiptScene) {
    drawMarketReceiptScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.warehouseScene) {
    drawWarehouseScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.helpScene) {
    drawHelpScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.industryScene || view.kind === 'industry') {
    drawIndustryScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.industryMarketScene || view.kind === 'industryMarket') {
    drawIndustryMarketScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.industryTutorialScene || view.kind === 'industryTutorial') {
    drawIndustryTutorialScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.industryRecipesScene || view.kind === 'industryRecipes') {
    drawIndustryRecipesScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.industryMachinesScene || view.kind === 'industryMachines') {
    drawIndustryMachinesScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.industryWarehouseScene || view.kind === 'industryWarehouse') {
    drawIndustryWarehouseScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.milestonesScene || view.kind === 'milestones') {
    drawMilestonesScene(ctx, view);
    return canvas.toBuffer('image/png');
  }
  if (view.exchangeScene || view.kind === 'exchange' || view.kind === '证券' || view.kind === '交易' || view.kind === '外汇' || view.kind === '股市') {
    drawExchangeScene(ctx, view, accent);
    return canvas.toBuffer('image/png');
  }
  if (view.kind === 'landlord' && view.tutorial) {
    drawSceneHeader(ctx, view, '#e4b85c');
    roundedRect(ctx, 58, 120, 1084, 700, 10); ctx.fillStyle = 'rgba(15,20,18,0.86)'; ctx.fill();
    const entries = view.tutorial.entries || []; entries.forEach((entry, index) => { const x = 90 + (index % 2) * 510; const y = 160 + Math.floor(index / 2) * 145; roundedRect(ctx, x, y, 470, 116, 8); ctx.fillStyle = 'rgba(228,184,92,0.12)'; ctx.fill(); ctx.strokeStyle = 'rgba(228,184,92,0.45)'; ctx.stroke(); ctx.fillStyle = '#f3c969'; ctx.font = '700 20px "Microsoft YaHei", sans-serif'; ctx.fillText(entry.title || '', x + 18, y + 30, 430); ctx.fillStyle = '#e9ece7'; ctx.font = '15px "Microsoft YaHei", sans-serif'; wrapLine(ctx, entry.description || '', 430).slice(0, 4).forEach((line, i) => ctx.fillText(line, x + 18, y + 57 + i * 20, 430)); });
    ctx.fillStyle = '#cfd7d4'; ctx.font = '14px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(view.quote || '', 600, 790, 1000); ctx.textAlign = 'left';
    return canvas.toBuffer('image/png');
  }

  roundedRect(ctx, 56, 52, 1088, 796, 8);
  ctx.fillStyle = 'rgba(15, 20, 22, 0.84)';
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.fillRect(86, 91, 8, 70);
  ctx.fillStyle = '#f7f3ea';
  ctx.font = '700 48px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
  ctx.fillText(view.title, 116, 137, 970);
  if (view.subtitle) {
    ctx.fillStyle = '#cfd7d4';
    ctx.font = '23px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
    ctx.fillText(view.subtitle, 116, 174, 970);
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(86, 200); ctx.lineTo(1114, 200); ctx.stroke();

  const availableBottom = view.quote ? 728 : 805;
  if (view.rankings.length) drawRankings(ctx, view.rankings, accent);
  else {
    let y = drawMeters(ctx, view.meters, accent, 222);
    if (view.tiles.length) y = drawTiles(ctx, view.tiles, accent, y);
    else if (view.modules.length) y = drawModules(ctx, view.modules, y);
    const visualSummary = view.tiles.length || view.modules.length;
    const imageLines = visualSummary ? [] : view.lines;
    const usableHeight = Math.max(80, availableBottom - y);
    const totalRowsEstimate = imageLines.reduce((n, line) => n + Math.max(1, Math.ceil(Array.from(line).length / 44)), 0);
    const estimatedRowHeight = usableHeight / Math.max(1, totalRowsEstimate);
    const fontSize = estimatedRowHeight < 30 ? 18 : estimatedRowHeight < 35 ? 20 : 23;
    const rowHeight = fontSize + 11;
    ctx.font = `${fontSize}px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`;
    for (const line of imageLines) {
      const ranked = /^#\d+/.test(line);
      const logLine = /^·/.test(line);
      ctx.fillStyle = ranked ? accent : logLine ? '#b8c3c0' : '#f2efe8';
      const rows = wrapLine(ctx, line, 990);
      for (const row of rows) {
        if (y > availableBottom) break;
        ctx.fillText(row, 104, y, 990);
        y += rowHeight;
      }
      if (y > availableBottom) break;
    }
  }

  if (view.quote) {
    roundedRect(ctx, 86, 748, 1028, 72, 6);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.font = '21px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
    const quoteRows = wrapLine(ctx, view.quote, 960).slice(0, 2);
    quoteRows.forEach((row, index) => ctx.fillText(row, 116, 780 + index * 27, 960));
  }

  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = '15px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('骰娘好感度 · 小游戏合集', 1114, 838);
  ctx.textAlign = 'left';
  return canvas.toBuffer('image/png');
}

function sendJson(res, status, body) {
  res.estateEventPayload=body;
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': data.length,
    'Access-Control-Allow-Origin': '*'
  });
  res.end(data);
}

function sendPng(res, buffer) {
  sendImage(res, buffer, 'image/png');
}

function sendImage(res, buffer, mime = 'image/png') {
  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': buffer.length,
    'Cache-Control': res.getHeader('Cache-Control') || 'private, max-age=300',
    'Access-Control-Allow-Origin': '*'
  });
  res.end(buffer);
}

function readJson(req) {
  if(req.webGameBody)return Promise.resolve(req.webGameBody);
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    const MAX_SIZE = 50 * 1024 * 1024; // 50MB 保证大厂区(30x30)、全息预览帧数据及Web控制台档案同步畅通无阻
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_SIZE) {
        reject(new Error('request too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {const body=JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');if(req.url.startsWith('/api/room/'))req.realtimeRoomId=body.roomId;resolve(body);}
      catch (error) { reject(new Error('invalid json')); }
    });
    req.on('error', reject);
  });
}

// ==================== Estate Web Console Store & Backend ====================
const ESTATE_DATA_DIR = process.env.AFF_ESTATE_DATA_DIR ? path.resolve(process.env.AFF_ESTATE_DATA_DIR) : path.join(__dirname, 'data');
const ESTATE_PROFILES_FILE = path.join(ESTATE_DATA_DIR, 'estate_profiles.json');
const ESTATE_SESSIONS_FILE = path.join(ESTATE_DATA_DIR, 'estate_sessions.json');
const ESTATE_CONSOLE_HTML_FILE = path.join(__dirname, 'estate_console.html');

const estateTickets = new Map(); // key: playerName.toLowerCase() -> { playerId, playerName, code, expiresAt, profile }
const estateSessions = new Map(); // key: token -> { playerId, playerName, expiresAt }
const estateProfiles = new Map(); // key: playerId -> profile
const estateSource = require('./estate_source_engine');
const estateLoadedRules = Object.freeze({packageVersion:require('./package.json').version,sourceHash:estateSource.sourceHash,warehouseBatchPolicy:estateSource.warehouseBatchPolicy});

let configuredBotName = '骰娘 🎲';
let globalSealConfig = {
  duelWinAff: 5,
  duelLossAff: -10,
  duelSecondAff: 2,
  dmdGrandSlamAff:60, bountyEscapeCoins:300,
  botName: '骰娘 🎲'
};

function getBotName() {
  return configuredBotName;
}

function getAffectionConfig() {
  const number=(key,fallback)=>Number.isFinite(Number(globalSealConfig[key]))?Number(globalSealConfig[key]):fallback;
  const win=Math.max(0,number('duelWinAff',5));
  const loss=-Math.max(win+1,Math.abs(number('duelLossAff',-10)));
  const second=Math.max(0,Math.min(win-1,number('duelSecondAff',2)));
  return {win,loss,second,grandSlam:Math.max(0,number('dmdGrandSlamAff',60)),bountyReward:Math.max(0,number('bountyEscapeCoins',300))};
}

function savePluginConfig() {
  try {
    if (!fs.existsSync(ESTATE_DATA_DIR)) fs.mkdirSync(ESTATE_DATA_DIR, { recursive: true });
    const cfgPath = path.join(ESTATE_DATA_DIR, 'plugin_config.json');
    fs.writeFileSync(cfgPath, JSON.stringify({
      botName: configuredBotName,
      duelWinAff: globalSealConfig.duelWinAff,
      duelLossAff: globalSealConfig.duelLossAff,
      duelSecondAff: globalSealConfig.duelSecondAff,
      dmdGrandSlamAff:globalSealConfig.dmdGrandSlamAff,bountyEscapeCoins:globalSealConfig.bountyEscapeCoins,
      estatePluginSecret:globalSealConfig.estatePluginSecret
    }, null, 2), 'utf8');
  } catch (_) {}
}

function setBotName(name) {
  if (name && typeof name === 'string' && name.trim()) {
    let clean = name.trim();
    if (!clean.includes('🎲')) clean += ' 🎲';
    configuredBotName = clean;
    globalSealConfig.botName = clean;
    savePluginConfig();
  }
}

function setSealConfig(newCfg) {
  if (!newCfg || typeof newCfg !== 'object') return;
  if (!globalSealConfig.estatePluginSecret && typeof newCfg.estatePluginSecret === 'string' && newCfg.estatePluginSecret.length >= 24) globalSealConfig.estatePluginSecret = newCfg.estatePluginSecret;
  if (newCfg.botName) setBotName(newCfg.botName);
  if (newCfg.duelWinAff != null) globalSealConfig.duelWinAff = Number(newCfg.duelWinAff);
  if (newCfg.duelLossAff != null) globalSealConfig.duelLossAff = Number(newCfg.duelLossAff);
  if (newCfg.duelSecondAff != null) globalSealConfig.duelSecondAff = Number(newCfg.duelSecondAff);
  if (newCfg.dmdGrandSlamAff != null) globalSealConfig.dmdGrandSlamAff = Number(newCfg.dmdGrandSlamAff);
  if (newCfg.bountyEscapeCoins != null) globalSealConfig.bountyEscapeCoins = Number(newCfg.bountyEscapeCoins);
  savePluginConfig();
}

try {
  const cfgPath = path.join(ESTATE_DATA_DIR, 'plugin_config.json');
  if (fs.existsSync(cfgPath)) {
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    if (raw) {
      if (raw.estatePluginSecret) globalSealConfig.estatePluginSecret = raw.estatePluginSecret;
      if (raw.botName) {
        configuredBotName = raw.botName;
        globalSealConfig.botName = raw.botName;
      }
      if (raw.duelWinAff != null) globalSealConfig.duelWinAff = Number(raw.duelWinAff);
      if (raw.duelLossAff != null) globalSealConfig.duelLossAff = Number(raw.duelLossAff);
      if (raw.duelSecondAff != null) globalSealConfig.duelSecondAff = Number(raw.duelSecondAff);
      if (raw.dmdGrandSlamAff != null) globalSealConfig.dmdGrandSlamAff = Number(raw.dmdGrandSlamAff);
      if (raw.bountyEscapeCoins != null) globalSealConfig.bountyEscapeCoins = Number(raw.bountyEscapeCoins);
    }
  }
} catch (_) {}

// ==================== Web Room Manager & Multi-Game Concurrency ====================
const webRooms = new Map(); // key: roomId -> RoomState

function getIndustryVeinAt(playerIdOrProfile,x,y) { return estateSource.veinAt(playerIdOrProfile,x,y); }

function syncFutWithDisk(profile) {
  try {
    const achievementsDir = path.resolve(__dirname, '../../achievements');
    if (!fs.existsSync(achievementsDir)) return;
    const safeUserKey = String(profile.id || '').replace(/[:\\/*?"<>|\x00-\x1f]/g, '_').trim();
    const userCardsDir = path.join(achievementsDir, 'cards', safeUserKey);
    const userSquadPath = path.join(achievementsDir, 'squads', `${safeUserKey}.json`);

    if (!profile.fut) profile.fut = { clubName: '海豹竞技联队', formation: '4-3-3', players: [] };

    if (fs.existsSync(userCardsDir)) {
      const files = fs.readdirSync(userCardsDir);
      const diskPlayers = [];
      for (const fn of files) {
        if (fn.endsWith('.json')) {
          try {
            const raw = JSON.parse(fs.readFileSync(path.join(userCardsDir, fn), 'utf8'));
            if (raw && (raw.card_id || raw.name)) {
              diskPlayers.push({
                id: raw.card_id || fn.replace('.json', ''),
                name: raw.name || '球员',
                pos: raw.position || raw.pos || 'ST',
                ovr: raw.ovr || 80,
                pac: (raw.stats && raw.stats.pac) || 75,
                sho: (raw.stats && raw.stats.sho) || 75,
                pas: (raw.stats && raw.stats.pas) || 75,
                dri: (raw.stats && raw.stats.dri) || 75,
                def: (raw.stats && raw.stats.def) || 75,
                phy: (raw.stats && raw.stats.phy) || 75,
                rarity: raw.tier || 'gold'
              });
            }
          } catch (_) {}
        }
      }
      if (diskPlayers.length > 0) {
        profile.fut.players = diskPlayers;
      }
    }

    if (fs.existsSync(userSquadPath)) {
      try {
        const sq = JSON.parse(fs.readFileSync(userSquadPath, 'utf8'));
        const activeSlot = (sq.slots && sq.slots.default) || sq;
        if (activeSlot && activeSlot.formation) {
          profile.fut.formation = activeSlot.formation;
        }
      } catch (_) {}
    }

    if (!profile.fut.players || profile.fut.players.length === 0) {
      profile.fut.players = [
        { id: 'c_hld', name: '埃尔林·哈兰德', pos: 'ST', ovr: 89, pac: 89, sho: 93, pas: 68, dri: 80, def: 45, phy: 88, rarity: 'gold' },
        { id: 'c_kdb', name: '凯文·德布劳内', pos: 'CM', ovr: 88, pac: 72, sho: 86, pas: 94, dri: 87, def: 65, phy: 78, rarity: 'gold' },
        { id: 'c_vjr', name: '维尼修斯·儒尼奥尔', pos: 'LW', ovr: 88, pac: 95, sho: 82, pas: 80, dri: 90, def: 35, phy: 68, rarity: 'gold' },
        { id: 'c_sak', name: '布卡约·萨卡', pos: 'RW', ovr: 86, pac: 86, sho: 83, pas: 82, dri: 87, def: 55, phy: 70, rarity: 'gold' },
        { id: 'c_rod', name: '罗德里·埃尔南德斯', pos: 'CDM', ovr: 89, pac: 66, sho: 79, pas: 86, dri: 84, def: 87, phy: 85, rarity: 'gold' },
        { id: 'c_bel', name: '祖德·贝林厄姆', pos: 'CM', ovr: 88, pac: 80, sho: 85, pas: 83, dri: 88, def: 78, phy: 82, rarity: 'gold' },
        { id: 'c_dav', name: '阿方索·戴维斯', pos: 'LB', ovr: 85, pac: 95, sho: 68, pas: 77, dri: 84, def: 76, phy: 76, rarity: 'gold' },
        { id: 'c_vvd', name: '维吉尔·范戴克', pos: 'CB', ovr: 88, pac: 78, sho: 60, pas: 71, dri: 72, def: 89, phy: 86, rarity: 'gold' },
        { id: 'c_dia', name: '鲁本·迪亚斯', pos: 'CB', ovr: 88, pac: 64, sho: 39, pas: 70, dri: 68, def: 89, phy: 87, rarity: 'gold' },
        { id: 'c_wlk', name: '凯尔·沃克', pos: 'RB', ovr: 84, pac: 90, sho: 63, pas: 76, dri: 78, def: 80, phy: 82, rarity: 'gold' },
        { id: 'c_ali', name: '阿利松·贝克尔', pos: 'GK', ovr: 87, pac: 85, sho: 86, pas: 85, dri: 89, def: 54, phy: 88, rarity: 'gold' }
      ];
    }

    const ovrSum = profile.fut.players.slice(0, 11).reduce((acc, cur) => acc + cur.ovr, 0);
    profile.fut.ovr = Math.round(ovrSum / Math.min(11, profile.fut.players.length));
  } catch (e) {
    console.warn('[FUT Sync] failed:', e);
  }
}

function ensureProfileDefaults(profile) {
  if (!profile) return;
  const previousExchange=profile.exchange;
  // Only original-plugin plots and warehouse lots are playable assets. Preserve
  // old preview arrays separately without converting them into free property.
  estateSource.normalize(profile);

  // Keep old demo holdings as a backup; they are not source-plugin assets.
  const demoSymbols=['SD_IND','EST_AGRI'];
  if(demoSymbols.some(code=>previousExchange?.stocks?.[code])||previousExchange?.forex||previousExchange?.forexPositions){
    if(!profile.estateWebLegacyExchange)profile.estateWebLegacyExchange=JSON.parse(JSON.stringify(previousExchange));
    for(const code of demoSymbols)delete profile.exchange.stocks[code];
    delete profile.exchange.forex;delete profile.exchange.forexPositions;
  }

  if (!profile.stats) profile.stats = {};
  if (!profile.stats.demon) profile.stats.demon = { plays:0,wins:0,losses:0 };
  if (!profile.stats.fishingCard) profile.stats.fishingCard = { plays:0,wins:0,losses:0 };
  if (!profile.stats.auction) profile.stats.auction = { plays:0,wins:0,losses:0 };
  if (!profile.stats.dmd) profile.stats.dmd = { plays:0,wins:0,losses:0 };
  if (!profile.stats.love) profile.stats.love = { plays: 0, wins: 0, losses: 0, loveRoundsWon: 0, loveWinsAll: 0, loveBestChips: 20 };
  if (!profile.stats.alchemy) profile.stats.alchemy = { plays: 0, wins: 0, losses: 0, alchemyRounds: 0, alchemyBestScore: 0 };
  if (!profile.stats.tomb) profile.stats.tomb = { plays: 0, wins: 0, losses: 0, tombSurvivals: 0, tombBestEscape: 0 };
  if (!profile.stats.bounty) profile.stats.bounty = { plays: 0, wins: 0, losses: 0, bountyEscapes: 0, bountyBounties: 0 };

  if (!profile.demon) profile.demon = { rating:1000,wins:0,losses:0,kills:0,damage:0,modeStats:{} };
  if (!profile.bounty) profile.bounty = { plays: 0, wins: 0, losses: 0, escapes: 0, bounties: 0, kills: 0, bossKills: 0, clues: 0, rounds: 0 };

  if (!profile.dex) profile.dex = {};
  if (!profile.dex.fish) {
    profile.dex.fish = [
      { name: '深渊电鳗', ground: '大海', size: 7.8, count: 3, rarity: 'legendary' },
      { name: '锦鲤', ground: '湖泊', size: 3.2, count: 12, rarity: 'rare' },
      { name: '溪哥', ground: '溪流', size: 0.45, count: 28, rarity: 'common' }
    ];
  }
  if (!profile.dex.curios) {
    profile.dex.curios = [
      { name: '古代星图原稿', rarity: 'legendary', value: 3400000, appraisal: '近乎全新' },
      { name: '失落文明罗盘', rarity: 'epic', value: 1200000, appraisal: '完好' },
      { name: '维多利亚机械怀表', rarity: 'rare', value: 450000, appraisal: '微瑕' }
    ];
  }
  if (!profile.dex.weapons) {
    profile.dex.weapons = [
      { name: '卡宾猎枪 (穿甲弹)', slot: 'main', perk: '鹰眼瞄准' },
      { name: '双持重型左轮', slot: 'sub', perk: '隐秘行动' }
    ];
  }

  syncFutWithDisk(profile);
}

function populateVeinsForProfile(profile) {
  if (!profile) return;
  if (!profile.estate) profile.estate = {};
  if (!profile.estate.industry) profile.estate.industry = { unlockedMap: {}, machines: {}, veinOverrides: {} };
  const ind = profile.estate.industry;
  if (!ind.unlockedMap || Object.keys(ind.unlockedMap).length === 0) {
    ind.unlockedMap = {};
    for (let y = 1; y <= 10; y++) {
      for (let x = 1; x <= 10; x++) {
        ind.unlockedMap[`${x},${y}`] = true;
      }
    }
  }
  ind.veins = {};
  for (let y = 1; y <= 30; y++) {
    for (let x = 1; x <= 30; x++) {
      const v = getIndustryVeinAt(profile, x, y);
      ind.veins[`${x},${y}`] = v;
    }
  }
  ensureProfileDefaults(profile);
}

const webGameSaveScope=new (require('node:async_hooks').AsyncLocalStorage)();
function saveEstateDataToDisk() {
  if(webGameSaveScope.getStore())return;
  try {
    if (!fs.existsSync(ESTATE_DATA_DIR)) fs.mkdirSync(ESTATE_DATA_DIR, { recursive: true });
    const obj = {};
    for (const [k, v] of estateProfiles) obj[k] = v;
    fs.writeFileSync(ESTATE_PROFILES_FILE+'.tmp', JSON.stringify(obj, null, 2), 'utf8');
    fs.renameSync(ESTATE_PROFILES_FILE+'.tmp',ESTATE_PROFILES_FILE);
  } catch (error) { console.error('[Estate profile save]',error.message);throw error; }
}

function saveEstateSessionsToDisk() {
  try {
    if (!fs.existsSync(ESTATE_DATA_DIR)) fs.mkdirSync(ESTATE_DATA_DIR, { recursive: true });
    const obj = {};
    const now = Date.now();
    for (const [k, v] of estateSessions) {
      if (v && v.expiresAt > now) obj[k] = v;
    }
    fs.writeFileSync(ESTATE_SESSIONS_FILE, JSON.stringify(obj, null, 2), 'utf8');
  } catch (_) {}
}

function loadEstateDataFromDisk() {
  try {
    if (fs.existsSync(ESTATE_PROFILES_FILE)) {
      const data = JSON.parse(fs.readFileSync(ESTATE_PROFILES_FILE, 'utf8'));
      for (const [k, v] of Object.entries(data)) {
        populateVeinsForProfile(v);
        estateProfiles.set(k, v);
      }
    }
    if (fs.existsSync(ESTATE_SESSIONS_FILE)) {
      const sessData = JSON.parse(fs.readFileSync(ESTATE_SESSIONS_FILE, 'utf8'));
      const now = Date.now();
      for (const [k, v] of Object.entries(sessData)) {
        if (v && v.expiresAt > now) estateSessions.set(k, v);
      }
    }
  } catch (_) {}
}
loadEstateDataFromDisk();
const estateEngine = estateSource.createEstateEngine({profiles:estateProfiles,save:saveEstateDataToDisk,dataDir:ESTATE_DATA_DIR});
const webGameStore=require('./web_game_store').createWebGameStore(webRooms);
function cricketCanonicalActor(id) {
  const visited=new Set();
  while(!visited.has(id)) {
    visited.add(id);
    const identity=estateEngine.identityStatus(id);
    if(!identity?.targetId||identity.targetId===id) return id;
    id=identity.targetId;
  }
  throw Error('账户身份迁移记录循环');
}
function cricketCanonicalGroup(gid) {
  const map=estateEngine.shared().groupIdentities||{};
  const visited=new Set();
  while(gid&&!visited.has(gid)) {
    visited.add(gid);
    const next=map[gid]?.targetId;
    if(!next||next===gid) return gid;
    gid=next;
  }
  return gid;
}
const cricket=require('./cricket_match').createCricketMatches({profiles:estateProfiles,canonical:cricketCanonicalActor,canonicalGroup:cricketCanonicalGroup});
const cricketHttp=require('./cricket_http').createCricketHttp({
  cricket,estateEngine,readJson,sendJson,
  secret:()=>globalSealConfig.estatePluginSecret,
  getSession:(req,body)=>getSessionFromRequest(req,body),
  getProfile:id=>estateProfiles.get(id)
});
let recoverCricketStats=false;
let recoverCricketCombatStats=false;
estateEngine.registerWebStore({
  ...webGameStore,
  cricketStatsFor:cricket.statsFor,
  capture:()=>({...webGameStore.capture(),cricket:cricket.capture(),cricketGroupAccess:cricket.captureGroupAccess(),
    cricketStats:cricket.captureStats(),cricketCombatStats:cricket.captureCombatStats()}),
  restore(snapshot){
    webGameStore.restore(snapshot);
    cricket.restore(snapshot?.cricket);
    cricket.restoreGroupAccess(snapshot?.cricketGroupAccess);
    recoverCricketStats=cricket.restoreStats(snapshot?.cricketStats);
    recoverCricketCombatStats=cricket.restoreCombatStats(snapshot?.cricketCombatStats);
  }
},()=>{
  const before=JSON.stringify([...estateProfiles]);
  webGamesRouter.recoverAuctionEscrow(estateProfiles,()=>{},new Set(webRooms.keys()));
  return recoverCricketStats||recoverCricketCombatStats||before!==JSON.stringify([...estateProfiles]);
});
const webGameEconomy=require('./web_game_economy');
const webGameSettlementRuntime=require('./source_rules_runtime').createRulesRuntime();
const estateFinanceTimer=setInterval(()=>estateEngine.tickFinance().catch(error=>console.error('[Estate finance tick]',error.message)),30000);
estateFinanceTimer.unref();

function executeEstateAction(playerId, action, payload = {}, requestId) {
  let profile = estateProfiles.get(playerId);
  if (!profile) throw new Error('未找到当前玩家的庄园档案');
  const sourceCommand = estateEngine.legacy(action,payload,profile);
  if (sourceCommand) {const [domain,args,options]=sourceCommand;return estateEngine.run(playerId,domain,args,{...options,requestId});}
  if (!profile.estate) profile.estate = {};
  if (!profile.estate.industry) profile.estate.industry = { unlockedMap: {}, machines: {}, veinOverrides: {} };
  const ind = profile.estate.industry;
  if (!ind.unlockedMap) ind.unlockedMap = {};
  if (!ind.machines) ind.machines = {};
  if (!ind.veinOverrides) ind.veinOverrides = {};
  if (!profile.estate.recentLogs) profile.estate.recentLogs = [];

  if (action === 'collectRent') {
    const rent = profile.estate.pendingRent || 0;
    if (rent <= 0) return { message: '当前没有待收租金' };
    profile.estate.pendingRent = 0;
    profile.coins = (profile.coins || 0) + rent;
    profile.estate.recentLogs.unshift(`[Web控制台] 收取商业楼市租金 ${rent} 游戏币`);
    bumpProfile(profile);
    return { message: `收租成功！获得 ${rent} 游戏币` };
  }

  if (action === 'harvestAllFarm') {
    const farms = profile.estate.farms || [];
    let totalHarvested = 0;
    if (!profile.estate.warehouse) profile.estate.warehouse = {};
    farms.forEach(f => {
      const cName = f.cropName || f.crop || '小麦';
      const y = f.yield || 20;
      profile.estate.warehouse[cName] = (profile.estate.warehouse[cName] || 0) + y;
      totalHarvested += y;
      f.ripe = false;
    });
    profile.estate.recentLogs.unshift(`[Web控制台] 一键收获农田，入库 ${totalHarvested} 件农产`);
    bumpProfile(profile);
    return { message: `收获完毕！共入库 ${totalHarvested} 件农产到大仓库` };
  }

  if (action === 'harvestFarmSlot') {
    const slot = parseInt(payload.slot, 10);
    const farms = profile.estate.farms || [];
    if (!farms[slot]) throw new Error('农田槽位不存在');
    if (!profile.estate.warehouse) profile.estate.warehouse = {};
    const f = farms[slot];
    const cName = f.cropName || f.crop || '小麦';
    const y = f.yield || 20;
    profile.estate.warehouse[cName] = (profile.estate.warehouse[cName] || 0) + y;
    f.ripe = false;
    profile.estate.recentLogs.unshift(`[Web控制台] 收获了农田 #${slot + 1}，入库 ${y} 件【${cName}】`);
    bumpProfile(profile);
    return { message: `收获成功！获得 ${y} 件【${cName}】` };
  }

  if (action === 'marketBuy') {
    const qty = Math.max(1, parseInt(payload.qty || 1, 10));
    const itemPrices = { iron_ore: 3, copper_ore: 3, coal: 4, iron_plate: 9, copper_plate: 9, steel_ingot: 28, iron_gear: 28, green_circuit: 58, red_circuit: 231, dyson_sphere_component: 60365 };
    const basePrice = itemPrices[payload.item] || 10;
    const buyPrice = basePrice * 2;
    const totalCost = buyPrice * qty;
    if ((profile.coins || 0) < totalCost) throw new Error(`采购需要 ${totalCost} 游戏币，余额不足`);
    profile.coins -= totalCost;
    if (!profile.estate.warehouse) profile.estate.warehouse = {};
    const name = payload.name || payload.item;
    profile.estate.warehouse[name] = (profile.estate.warehouse[name] || 0) + qty;
    profile.estate.recentLogs.unshift(`[Web控制台] 从大宗市场采购了 ${qty} 件【${name}】（反投机单价: ${buyPrice}币），支出 ${totalCost} 币`);
    bumpProfile(profile);
    return { message: `采购成功！支出 ${totalCost} 币，${qty} 件【${name}】已入库` };
  }

  if (action === 'marketSell') {
    const qty = Math.max(1, parseInt(payload.qty || 1, 10));
    const name = payload.name || payload.item;
    const wh = profile.estate.warehouse || {};
    const stock = wh[name] || wh[payload.item] || 0;
    if (stock < qty) throw new Error(`库存不足！当前仅有 ${stock} 件【${name}】`);
    const itemPrices = { iron_ore: 3, copper_ore: 3, coal: 4, iron_plate: 9, copper_plate: 9, steel_ingot: 28, iron_gear: 28, green_circuit: 58, red_circuit: 231, dyson_sphere_component: 60365 };
    const unitPrice = itemPrices[payload.item] || 10;
    const revenue = unitPrice * qty;
    if (wh[name]) wh[name] -= qty;
    else if (wh[payload.item]) wh[payload.item] -= qty;
    profile.coins = (profile.coins || 0) + revenue;
    profile.estate.recentLogs.unshift(`[Web控制台] 卖出 ${qty} 件【${name}】，获得 ${revenue} 游戏币`);
    bumpProfile(profile);
    return { message: `卖出成功！获得 ${revenue} 游戏币` };
  }

  // --- 🌾 农牧庄园互动动作 ---
  if (action === 'cultivateFarm') {
    if (!profile.estate.farms) profile.estate.farms = [];
    const maxPlots = 8;
    if (profile.estate.farms.length >= maxPlots) throw new Error(`农田已达上限 ${maxPlots} 块`);
    const cost = 2000;
    if ((profile.coins || 0) < cost) throw new Error(`开垦新农田需要 ${cost} 游戏币，余额不足`);
    profile.coins -= cost;
    profile.estate.farms.push({
      id: profile.estate.farms.length + 1,
      crop: '',
      cropName: '',
      plantedAt: 0,
      matureAt: 0,
      fertility: 100,
      yield: 0,
      ripe: false
    });
    profile.estate.recentLogs.unshift(`[Web控制台] 开垦了第 ${profile.estate.farms.length} 块沃土良田，支出 ${cost} 币`);
    bumpProfile(profile);
    return { message: `开垦成功！当前拥有 ${profile.estate.farms.length} 块农田` };
  }

  if (action === 'plantCrop') {
    const slot = parseInt(payload.slot, 10);
    if (!profile.estate.farms || !profile.estate.farms[slot]) throw new Error('农田地块不存在');
    const f = profile.estate.farms[slot];
    if (f.crop && !f.ripe) throw new Error('该地块正在培育作物中');
    const cropCatalog = {
      wheat: { name: '小麦', cost: 100, growMinutes: 3, yield: 25 },
      corn: { name: '金玉甜玉米', cost: 300, growMinutes: 8, yield: 50 },
      truffle: { name: '黑松露菌种', cost: 1500, growMinutes: 20, yield: 18 },
      pasture: { name: '高产黑麦草', cost: 200, growMinutes: 5, yield: 60 }
    };
    const cropType = payload.crop || 'wheat';
    const spec = cropCatalog[cropType] || cropCatalog.wheat;
    if ((profile.coins || 0) < spec.cost) throw new Error(`播种【${spec.name}】需 ${spec.cost} 游戏币，余额不足`);
    profile.coins -= spec.cost;
    f.crop = cropType;
    f.cropName = spec.name;
    f.plantedAt = Date.now();
    f.matureAt = Date.now() + spec.growMinutes * 60 * 1000;
    f.yield = spec.yield;
    f.ripe = false;
    profile.estate.recentLogs.unshift(`[Web控制台] 在田块 #${slot + 1} 播种了【${spec.name}】，支出 ${spec.cost} 币`);
    bumpProfile(profile);
    return { message: `播种成功！预计 ${spec.growMinutes} 分钟后成熟` };
  }

  if (action === 'fertilizeFarm') {
    const slot = parseInt(payload.slot, 10);
    if (!profile.estate.farms || !profile.estate.farms[slot]) throw new Error('农田地块不存在');
    const f = profile.estate.farms[slot];
    if (!f.crop || f.ripe) throw new Error('当前没有正在生长的作物');
    const cost = 150;
    if ((profile.coins || 0) < cost) throw new Error(`高级肥料需 ${cost} 游戏币`);
    profile.coins -= cost;
    f.matureAt = Math.max(Date.now(), (f.matureAt || Date.now()) - 5 * 60 * 1000);
    if (Date.now() >= f.matureAt) f.ripe = true;
    profile.estate.recentLogs.unshift(`[Web控制台] 为田块 #${slot + 1} 施加了有机促熟复合肥，缩短 5 分钟生长期`);
    bumpProfile(profile);
    return { message: '施肥成功！作物生长期已大幅加速' };
  }

  if (action === 'buildRanch') {
    if (!profile.estate.ranches) profile.estate.ranches = [];
    const maxPens = 4;
    if (profile.estate.ranches.length >= maxPens) throw new Error(`牧场圈舍已达上限 ${maxPens} 间`);
    const cost = 5000;
    if ((profile.coins || 0) < cost) throw new Error(`兴建圈舍需要 ${cost} 游戏币`);
    profile.coins -= cost;
    profile.estate.ranches.push({
      id: profile.estate.ranches.length + 1,
      animal: '',
      animalName: '',
      count: 0,
      fullness: 100,
      lastFedAt: Date.now()
    });
    profile.estate.recentLogs.unshift(`[Web控制台] 兴建了第 ${profile.estate.ranches.length} 间恒温牧场圈舍，支出 ${cost} 币`);
    bumpProfile(profile);
    return { message: `建设成功！现有 ${profile.estate.ranches.length} 间圈舍` };
  }

  if (action === 'buyLivestock') {
    const slot = parseInt(payload.slot, 10);
    if (!profile.estate.ranches || !profile.estate.ranches[slot]) throw new Error('圈舍不存在');
    const r = profile.estate.ranches[slot];
    const catalog = {
      cow: { name: '纯种安格斯牛', cost: 3000, yieldItem: '特级安格斯牛肉', yieldQty: 10 },
      sheep: { name: '黑头美利奴羊', cost: 1500, yieldItem: '优质羊毛', yieldQty: 15 },
      chicken: { name: '芦花土鸡群', cost: 800, yieldItem: '无抗土鸡蛋', yieldQty: 40 }
    };
    const type = payload.type || 'cow';
    const spec = catalog[type] || catalog.cow;
    if ((profile.coins || 0) < spec.cost) throw new Error(`购入【${spec.name}】需 ${spec.cost} 游戏币`);
    profile.coins -= spec.cost;
    r.animal = type;
    r.animalName = spec.name;
    r.count = (r.count || 0) + 1;
    r.yieldItem = spec.yieldItem;
    r.yieldQty = spec.yieldQty;
    r.fullness = 100;
    profile.estate.recentLogs.unshift(`[Web控制台] 在圈舍 #${slot + 1} 引进了 1 头【${spec.name}】，支出 ${spec.cost} 币`);
    bumpProfile(profile);
    return { message: `引种成功！【${spec.name}】已健康入栏` };
  }

  if (action === 'feedLivestock' || action === 'feedRanchSlot') {
    const slot = parseInt(payload.slot, 10);
    if (!profile.estate.ranches || !profile.estate.ranches[slot]) throw new Error('圈舍不存在');
    const r = profile.estate.ranches[slot];
    if (!r.animal) throw new Error('该圈舍尚未入栏牲畜');
    if (!profile.estate.warehouse) profile.estate.warehouse = {};
    const wh = profile.estate.warehouse;
    const hasGrass = (wh['高产黑麦草'] || wh['小麦'] || 0) > 0;
    let cost = 0;
    if (hasGrass) {
      if (wh['高产黑麦草'] > 0) wh['高产黑麦草']--;
      else wh['小麦']--;
    } else {
      cost = 100;
      if ((profile.coins || 0) < cost) throw new Error('仓库无多余牧草且游戏币不足采购饲料');
      profile.coins -= cost;
    }
    r.fullness = 100;
    const yItem = r.yieldItem || '特级安格斯牛肉';
    const addQty = Math.max(1, Math.floor((r.yieldQty || 10) / 2));
    wh[yItem] = (wh[yItem] || 0) + addQty;
    profile.estate.recentLogs.unshift(`[Web控制台] 喂养了圈舍 #${slot + 1} 的【${r.animalName}】，产出 ${addQty} 件【${yItem}】存入仓库`);
    bumpProfile(profile);
    return { message: `喂养完成！获得 ${addQty} 件【${yItem}】并存入大宗仓库` };
  }

  if (action === 'buyHouse') {
    const houseCatalog = {
      apt: { name: '赛博豪华单身公寓', cost: 50000, dailyRent: 2500 },
      shop: { name: '商业街核心便利店', cost: 180000, dailyRent: 10000 },
      office: { name: '甲级CBD写字楼层', cost: 600000, dailyRent: 38000 },
      hotel: { name: '滨海五星级度假酒店', cost: 2000000, dailyRent: 150000 }
    };
    const type = payload.type || 'apt';
    const spec = houseCatalog[type];
    if (!spec) throw new Error('未知的房产类型');
    if ((profile.coins || 0) < spec.cost) throw new Error(`购买【${spec.name}】需要 ${spec.cost} 游戏币`);
    profile.coins -= spec.cost;
    if (!profile.estate.houses) profile.estate.houses = [];
    profile.estate.houses.push({
      id: type,
      name: spec.name,
      cost: spec.cost,
      dailyRent: spec.dailyRent,
      boughtAt: Date.now()
    });
    profile.estate.pendingRent = (profile.estate.pendingRent || 0) + spec.dailyRent;
    profile.estate.recentLogs.unshift(`[Web控制台] 购置了房产【${spec.name}】，支出 ${spec.cost} 币`);
    bumpProfile(profile);
    return { message: `购置成功！【${spec.name}】已加入您的名下，每日产生租金收益` };
  }

  // --- ⚽ FUT 绿茵俱乐部与卡牌动作 ---
  if (action === 'futOpenPack') {
    const packType = payload.pack || 'gold';
    const cost = packType === 'icon' ? 200000 : 50000;
    if ((profile.coins || 0) < cost) throw new Error(`游戏币不足！开包需要 ${cost} 币`);
    profile.coins -= cost;
    if (!profile.fut) profile.fut = { clubName: '海豹竞技联队', formation: '4-3-3', players: [] };
    
    const goldPool = [
      { name: '埃尔林·哈兰德', pos: 'ST', ovr: 89, pac: 89, sho: 93, pas: 68, dri: 80, def: 45, phy: 88, rarity: 'gold' },
      { name: '凯文·德布劳内', pos: 'CM', ovr: 88, pac: 72, sho: 86, pas: 94, dri: 87, def: 65, phy: 78, rarity: 'gold' },
      { name: '维尼修斯·儒尼奥尔', pos: 'LW', ovr: 88, pac: 95, sho: 82, pas: 80, dri: 90, def: 35, phy: 68, rarity: 'gold' },
      { name: '布卡约·萨卡', pos: 'RW', ovr: 86, pac: 86, sho: 83, pas: 82, dri: 87, def: 55, phy: 70, rarity: 'gold' },
      { name: '维吉尔·范戴克', pos: 'CB', ovr: 88, pac: 78, sho: 60, pas: 71, dri: 72, def: 89, phy: 86, rarity: 'gold' },
      { name: '阿利松·贝克尔', pos: 'GK', ovr: 87, pac: 85, sho: 86, pas: 85, dri: 89, def: 54, phy: 88, rarity: 'gold' }
    ];
    const iconPool = [
      { name: '齐内丁·齐达内', pos: 'CAM', ovr: 94, pac: 84, sho: 90, pas: 95, dri: 94, def: 75, phy: 84, rarity: 'icon' },
      { name: '罗纳尔多·纳扎里奥', pos: 'ST', ovr: 95, pac: 96, sho: 94, pas: 80, dri: 95, def: 42, phy: 80, rarity: 'icon' },
      { name: '保罗·马尔蒂尼', pos: 'CB', ovr: 93, pac: 86, sho: 56, pas: 75, dri: 70, def: 95, phy: 83, rarity: 'icon' },
      { name: '列夫·雅辛', pos: 'GK', ovr: 94, pac: 93, sho: 90, pas: 88, dri: 94, def: 60, phy: 92, rarity: 'icon' }
    ];
    const pool = packType === 'icon' ? iconPool : goldPool;
    const drawn = pool[Math.floor(Math.random() * pool.length)];
    if (!profile.fut.players) profile.fut.players = [];
    const cardId = 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const cardObj = {
      id: cardId,
      name: drawn.name,
      pos: drawn.pos,
      ovr: drawn.ovr,
      pac: drawn.pac,
      sho: drawn.sho,
      pas: drawn.pas,
      dri: drawn.dri,
      def: drawn.def,
      phy: drawn.phy,
      rarity: drawn.rarity
    };
    profile.fut.players.unshift(cardObj);

    // 存储至 achievements 真实目录
    try {
      const achievementsDir = path.resolve(__dirname, '../../achievements');
      const safeUserKey = String(profile.id || '').replace(/[:\\/*?"<>|\x00-\x1f]/g, '_').trim();
      const userCardsDir = path.join(achievementsDir, 'cards', safeUserKey);
      if (!fs.existsSync(userCardsDir)) fs.mkdirSync(userCardsDir, { recursive: true });
      fs.writeFileSync(path.join(userCardsDir, `${cardId}.json`), JSON.stringify({
        card_id: cardId,
        name: drawn.name,
        position: drawn.pos,
        ovr: drawn.ovr,
        tier: drawn.rarity,
        tier_name: drawn.rarity === 'icon' ? '传奇偶像' : '黄金稀有',
        owner: safeUserKey,
        stats: {
          pac: drawn.pac, sho: drawn.sho, pas: drawn.pas,
          dri: drawn.dri, def: drawn.def, phy: drawn.phy
        },
        created_at: Math.floor(Date.now() / 1000)
      }, null, 2), 'utf8');

      const userSquadPath = path.join(achievementsDir, 'squads', `${safeUserKey}.json`);
      let sq = { active: { pvp: 'default', pve: 'default' }, slots: { default: { formation: profile.fut.formation || '4-3-3', starters: {}, bench: [] } } };
      if (fs.existsSync(userSquadPath)) {
        try { sq = JSON.parse(fs.readFileSync(userSquadPath, 'utf8')); } catch (_) {}
      }
      if (!sq.slots) sq.slots = { default: { formation: profile.fut.formation || '4-3-3', starters: {}, bench: [] } };
      if (!sq.slots.default) sq.slots.default = { formation: profile.fut.formation || '4-3-3', starters: {}, bench: [] };
      if (!sq.slots.default.starters) sq.slots.default.starters = {};
      if (!sq.slots.default.bench) sq.slots.default.bench = [];
      if (!sq.slots.default.starters[drawn.pos]) {
        sq.slots.default.starters[drawn.pos] = cardId;
      } else {
        sq.slots.default.bench.push(cardId);
      }
      fs.writeFileSync(userSquadPath, JSON.stringify(sq, null, 2), 'utf8');
    } catch (e) {
      console.warn('[FUT Card Save Error]:', e);
    }
    
    const ovrSum = profile.fut.players.slice(0, 11).reduce((acc, cur) => acc + cur.ovr, 0);
    profile.fut.ovr = Math.round(ovrSum / Math.min(11, profile.fut.players.length));
    
    profile.estate.recentLogs.unshift(`[Web控制台] 开启【${packType === 'icon' ? '传奇偶像包' : '黄金球员包'}】，开出【${drawn.name} (OVR ${drawn.ovr} ${drawn.pos})】！`);
    bumpProfile(profile);
    return { message: `🎉 恭喜开出【${drawn.name}】(OVR ${drawn.ovr} ${drawn.pos})！已加入俱乐部阵容`, card: cardObj };
  }

  if (action === 'futReplenish') {
    if (!profile.estate.warehouse) profile.estate.warehouse = {};
    const wh = profile.estate.warehouse;
    let itemUsed = '';
    if (wh['特级安格斯牛肉'] > 0) {
      wh['特级安格斯牛肉']--;
      itemUsed = '特级安格斯牛肉';
    } else if (wh['小麦'] > 0) {
      wh['小麦']--;
      itemUsed = '庄园谷物能量餐';
    } else {
      throw new Error('庄园仓库中没有【特级安格斯牛肉】或【小麦】，请先在农牧庄园收获！');
    }
    if (!profile.fut) profile.fut = {};
    profile.fut.stamina = 100;
    profile.fut.buff = '名誉教练顶级应援 (+15% 射门骰点)';
    profile.estate.recentLogs.unshift(`[Web控制台] 调拨庄园特产【${itemUsed}】全额恢复了 FUT 球队体能与士气`);
    bumpProfile(profile);
    return { message: `已消耗 1 件【${itemUsed}】，全队体能与士气恢复至 100%！` };
  }

  if (action === 'futSetFormation') {
    if (!profile.fut) profile.fut = {};
    profile.fut.formation = String(payload.formation || '4-3-3');
    try {
      const achievementsDir = path.resolve(__dirname, '../../achievements');
      const safeUserKey = String(profile.id || '').replace(/[:\\/*?"<>|\x00-\x1f]/g, '_').trim();
      const userSquadPath = path.join(achievementsDir, 'squads', `${safeUserKey}.json`);
      if (fs.existsSync(userSquadPath)) {
        const sq = JSON.parse(fs.readFileSync(userSquadPath, 'utf8'));
        if (sq && sq.slots && sq.slots.default) {
          sq.slots.default.formation = profile.fut.formation;
          fs.writeFileSync(userSquadPath, JSON.stringify(sq, null, 2), 'utf8');
        }
      }
    } catch (_) {}
    profile.estate.recentLogs.unshift(`[Web控制台] 切换了 FUT 球队战术阵型为【${profile.fut.formation}】`);
    bumpProfile(profile);
    return { message: `战术阵型已调整为【${profile.fut.formation}】` };
  }

  throw new Error(`未知操作: ${action}`);
}

function bumpProfile(profile) {
  profile.syncVersion = (profile.syncVersion || 0) + 1;
  profile.lastWebActionAt = Date.now();
  profile._dirty = true;
  populateVeinsForProfile(profile);
  estateProfiles.set(profile.id, profile);
  saveEstateDataToDisk();
}

function getSessionFromRequest(req, body = null) {
  const urlObj = new URL(req.url, 'http://127.0.0.1');
  let token = req.headers['x-session-token'] || (body && (body.token || body.sessionToken)) || urlObj.searchParams.get('token');
  if (!token && req.headers.authorization) {
    token = req.headers.authorization.replace(/^Bearer\s+/i, '');
  }
  if (!token) return null;
  const sess = estateSessions.get(token);
  if (!sess || Date.now() > sess.expiresAt || estateEngine.identityStatus(sess.playerId) || (Number(sess.identityEpoch)||0)!==estateEngine.sessionEpoch(sess.playerId)) return null;
  const liveName=estateProfiles.get(sess.playerId)?.name;if(liveName)sess.playerName=liveName;
  return sess;
}

const tabletopCardImages = require('./tabletop_card_images');
const tabletopCardCache = new Map();
async function renderTabletopCard(params) {
  const {game,card,key} = tabletopCardImages.resolveCard(params);
  if (tabletopCardCache.has(key)) return tabletopCardCache.get(key);
  const w=220,h=300,canvas=createCanvas(w+8,h+8),ctx=canvas.getContext('2d');
  if (game==='blackjack') drawNumberCard(ctx,card,4,4,w,h);
  else if (game==='fourKnife') drawPlayingCard(ctx,card,4,4,w,h);
  else if (game==='love') {ctx.scale(2,2);drawLoveCard(ctx,card,2,2,w/2,h/2,false);}
  else if (card.hidden) drawPlayingCard(ctx,card,4,4,w,h);
  else if (game==='dmd') {ctx.scale(2,2);drawDmdCard(ctx,card,2,2,w/2,h/2,false);}
  else if (game==='fishingCard') {ctx.scale(2,2);drawFishingCardFace(ctx,card,2,2,w/2,h/2,true);}
  else if (game==='tomb') drawTombTreasure(ctx,card,4,4,w,h);
  else if (game==='alchemy') drawAlchemyCard(ctx,card,4,4,w,h,await cachedImage(path.join(ALCHEMY_ASSET_DIR,tabletopCardImages.alchemyFiles[card.attr])));
  else if (game==='blackjackTrump') {
    roundedRect(ctx,4,4,w,h,8);ctx.fillStyle='#cec3a3';ctx.fill();ctx.strokeStyle='#65543b';ctx.lineWidth=7;ctx.stroke();
    ctx.strokeStyle='rgba(82,67,43,.35)';ctx.lineWidth=2;ctx.strokeRect(16,16,w-24,h-24);
    // Worn paper, name only; readable effects belong to the HTML inspector.
    for(let i=0;i<70;i++){ctx.fillStyle=i%2?'rgba(73,61,39,.07)':'rgba(255,249,220,.15)';ctx.fillRect(18+(i*43)%(w-32),18+(i*71)%(h-32),2+(i%4),10+(i%9));}
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#28261e';ctx.font='700 70px "Microsoft YaHei",sans-serif';
    const characters=Array.from(card.name),lines=[];for(let i=0;i<characters.length;i+=2)lines.push(characters.slice(i,i+2).join(''));
    lines.forEach((line,i)=>ctx.fillText(line,w/2+4,h/2+4+(i-(lines.length-1)/2)*78,w-32));
  }
  const buffer=canvas.toBuffer('image/png');tabletopCardCache.set(key,buffer);return buffer;
}
const webGuestIdentity=require('./web_guest_identity');
const webGuests=webGuestIdentity.createGuestIdentity(ESTATE_DATA_DIR);
async function handleHttpRequest(req,res){
  const parsedUrl = new URL(req.url, 'http://127.0.0.1');
  const pathname = parsedUrl.pathname;
  if(req.method==='GET' && pathname==='/api/tabletop/card') {
    try { const buffer=await renderTabletopCard(parsedUrl.searchParams);res.setHeader('Cache-Control','public, max-age=86400');sendImage(res,buffer,'image/png'); }
    catch(error) {sendJson(res,400,{ok:false,error:error.message});}return;
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-session-token, x-guest-token',
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS'
    });
    res.end();
    return;
  }

  if (await cricketHttp(req,res,parsedUrl)) return;

  if(req.method==='POST'&&pathname==='/api/guest/session'){
    try{const body=await readJson(req),token=req.headers['x-guest-token'],existing=token&&webGuests.verify(token);
      if(token&&!existing){sendJson(res,401,{ok:false,error:'游客凭证已过期，请重新进入'});return;}
      res.setHeader('Cache-Control','no-store');
      sendJson(res,200,{ok:true,...(existing?{token,playerId:existing.playerId,playerName:existing.playerName,expiresAt:existing.expiresAt}:webGuests.issue(body.playerName))});
    }catch(error){sendJson(res,400,{ok:false,error:error.message});}return;
  }

  // Static Estate Console Web Page
  if (req.method === 'GET' && (pathname === '/' || pathname === '/estate' || pathname === '/estate/' || pathname === '/console')) {
    try {
      if (fs.existsSync(ESTATE_CONSOLE_HTML_FILE)) {
        const html = fs.readFileSync(ESTATE_CONSOLE_HTML_FILE, 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control':'no-cache' });
        res.end(html);
        return;
      }
    } catch (_) {}
  }

  if (req.method === 'GET' && pathname === '/health') {
    sendJson(res, 200, { ok: true, service: 'affection-renderer', estateRulesBuild:estateLoadedRules, estateRules:'source-v1', estateExternal:'source-v1', estateEconomyTransactions:'lean-v1', estateRealtime:'ws-v1',estateAccounts:'rename-v1',estateIdentityTransactions:'v1',estateIdentityBindings:'v1',estateGroupBindings:'v1',estateHoldings:'v1',estateGuestIdentity:'signed-v1',estateWebTransactions:'v1',estateQQGames:'source-v1', estateIndustry:'source-v1', estateMultiplayer:'source-v1', estateFinance:'source-v1', estateScratch:'source-v1', estateArcade:'source-v1', estateLeisure:'source-v1', estateCards:'source-v1', estateCanvas:'browser-v1', estateMedia:'binary-v1', estateUi:'20261013-fx-intent-heart' });
    return;
  }

  // --- Estate Web Console APIs ---
  const estateVisualFiles = {
    '/estate/estate_visual.css': ['estate_visual.css', 'text/css; charset=utf-8'],
    '/estate/art/icons.png': ['assets/estate-icons.png', 'image/png'],
    '/estate/art/yard.png': ['assets/auction-yard.png', 'image/png'],
    '/estate/art/table.png': ['assets/casino-table.png', 'image/png'],
    '/estate/art/water.png': ['assets/fishing-water.png', 'image/png']
  };
  if (req.method === 'GET' && estateVisualFiles[pathname]) {
    const [file,mime] = estateVisualFiles[pathname];
    res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-cache'});
    res.end(fs.readFileSync(path.join(__dirname,file)));return;
  }
  const canvasAsset=/^\/estate\/canvas-art\/((?:casino-table|dice-table|fishing-water|auction-yard|auction-open|bounty-hunt|bounty-result)\.png|alchemy\/(?:alchemy-background|spirit|water|fire|earth|air|conservation|dark-sacrifice|snatch|oracle|time-machine)\.png)$/.exec(pathname);
  if(req.method==='GET'&&canvasAsset){const file=path.join(ASSET_DIR,canvasAsset[1]);if(!fs.existsSync(file)){sendJson(res,404,{ok:false,error:'素材不存在'});return;}res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'public, max-age=86400'});res.end(fs.readFileSync(file));return;}
  const fishAsset=/^\/estate\/fish\/(fish-\d{3})\.png$/.exec(pathname);
  if(req.method==='GET'&&fishAsset){
    const file=path.join(DEFAULT_FISH_SPRITE_DIR,fishAsset[1]+'.png');
    if(!fs.existsSync(file)){sendJson(res,404,{ok:false,error:'鱼类图片不存在'});return;}
    res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'public, max-age=86400'});res.end(fs.readFileSync(file));return;
  }
  if (req.method === 'GET' && ['/estate/estate_domain_client.js','/estate/arcade_domain_client.js','/estate/leisure_domain_client.js','/estate/cards_domain_client.js','/estate/native_games_client.js','/estate/browser_canvas.js','/estate/realtime_client.js'].includes(pathname)) {
    const code=fs.readFileSync(path.join(__dirname,path.basename(pathname)),'utf8');
    if(pathname==='/estate/browser_canvas.js'){const compressed=require('node:zlib').gzipSync(code);const gzip=/\bgzip\b/.test(req.headers['accept-encoding']||'');res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'public, max-age=86400','Vary':'Accept-Encoding',...(gzip?{'Content-Encoding':'gzip'}:{})});res.end(gzip?compressed:code);return;}
    res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-cache'});res.end(code);return;
  }
  if(req.method==='POST' && pathname==='/api/estate/logout') {
    const session=getSessionFromRequest(req);const token=req.headers['x-session-token'];
    if(session && token){estateSessions.delete(token);saveEstateSessionsToDisk();realtimeEvents.revoke(token);}
    sendJson(res,200,{ok:true});return;
  }
  if (['/api/estate/domain','/api/estate/command'].includes(pathname)) {
    try {
      const mutate=pathname.endsWith('/command');
      if(req.method!==(mutate?'POST':'GET')) {sendJson(res,405,{ok:false,error:'不支持的方法'});return;}
      const body=mutate?await readJson(req):{},session=getSessionFromRequest(req,body);
      if(!session) {sendJson(res,401,{ok:false,error:'登录态已失效'});return;}
      if(body.domain==='external')throw Error('外部结算仅允许可信插件调用');
      const result=await estateEngine.run(session.playerId,mutate?body.domain:null,body.args||[],{requestId:mutate?body.requestId:undefined,diagnosticTarget:mutate?body.diagnosticTarget:String(parsedUrl.searchParams.get('diagnosticTarget')||'')});
      sendJson(res,200,result);
    }catch(error){sendJson(res,400,{ok:false,error:error.message});}return;
  }
  if (['/api/estate/plugin-command','/api/estate/plugin-economy','/api/estate/plugin-binding','/api/estate/world','/api/estate/world/ack'].includes(pathname)) {
    if(!globalSealConfig.estatePluginSecret || req.headers['x-estate-plugin-key']!==globalSealConfig.estatePluginSecret){sendJson(res,403,{ok:false,error:'请先通过 .庄园 网页 初始化联动凭证；插件和后端需同时更新'});return;}
    let bindingActorId=null;
    try {
      if(pathname==='/api/estate/world' && req.method==='GET') sendJson(res,200,{ok:true,world:estateEngine.shared()});
      else if(pathname==='/api/estate/world/ack' && req.method==='POST') {const body=await readJson(req);estateEngine.ackFees(body.ids);sendJson(res,200,{ok:true});}
      else if(pathname==='/api/estate/plugin-binding' && req.method==='POST') {
        const body=await readJson(req),binding=body.binding;
        const groupOnly=binding?.mode==='group';
        if(groupOnly){
          // The official identity bridge also maps groups between two Bot apps.
          // Keep actor/source proof checks; both targets use the same guarded
          // group migration transaction and must never merge user wallets.
          const validTarget=/^QQ-Group:\d+$/.test(binding.targetGroupId)||/^OpenQQ-Group:[^-]+-.+$/.test(binding.targetGroupId);
          if(binding.targetId!==body.profile?.id||binding.sourceId!==binding.sourceGroupId||!/^OpenQQ-Group:[^-]+-.+$/.test(binding.sourceGroupId)||!validTarget)throw Error('无效的群绑定身份映射');
        }else if(!binding||binding.sourceId!==body.profile?.id||!(/^(?:OpenQQ:[^-]+-.+|OpenQQCH:.+)$/.test(binding.sourceId))||!/^QQ:\d+$/.test(binding.targetId))throw Error('无效的绑定身份映射');
        for(const key of ['sourceGroupId','targetGroupId'])if(binding[key]!=null&&(typeof binding[key]!=='string'||binding[key].length>120))throw Error('无效的绑定群标识');
        bindingActorId=groupOnly?binding.targetId:binding.sourceId;
        const result=await estateEngine.run(groupOnly?binding.targetId:binding.sourceId,'account',groupOnly?['group-bind',binding.sourceGroupId,binding.targetGroupId]:['bind',binding.targetId,binding.sourceGroupId||'',binding.targetGroupId||''],{requestId:body.requestId,incoming:body.profile,snapshot:body.world,trustedPlugin:true,qqContext:{privilegeLevel:0,isPrivate:true,groupId:binding.sourceGroupId||'',binding}});
        sendJson(res,200,{...result,boundProfile:estateProfiles.get(binding.targetId)||null,world:estateEngine.shared()});
      }
      else if(pathname==='/api/estate/plugin-economy' && req.method==='POST') {
        const body=await readJson(req);
        if(body.economyProtocol!=null){
          if(body.economyProtocol!=='lean-v1'||typeof body.actorId!=='string'||!body.actorId||body.actorId.length>120||body.profile!=null||body.world?.economyConfigOnly!=='v1')throw Error('无效的精简外部结算请求');
          const result=await estateEngine.run(body.actorId,'external',body.args,{requestId:body.requestId,snapshot:body.world,trustedPlugin:true,diceMaster:body.diceMaster===true,externalLean:true});
          sendJson(res,200,{...result,world:estateEngine.shared()});return;
        }
        if(!body.profile?.id)throw Error('缺少外部结算档案');
        const result=await estateEngine.run(body.profile.id,'external',body.args,{requestId:body.requestId,incoming:body.profile,snapshot:body.world,trustedPlugin:true,diceMaster:body.diceMaster===true});
        sendJson(res,200,{...result,world:estateEngine.shared()});
      }
      else if(pathname==='/api/estate/plugin-command' && req.method==='POST') {
        const body=await readJson(req),profile=body.profile;
        if(!profile?.id||(!profile.registered&&body.domain!=='account'))throw Error('未注册的庄园档案');
        const result=await estateEngine.run(profile.id,body.domain,body.args,{requestId:body.requestId,incoming:profile,snapshot:body.world,qqContext:body.context,trustedPlugin:true});
        if(body.context&&!body.context.isPrivate&&body.context.groupId) cricket.grantGroupAccess(body.context.groupId,profile.id);
        sendJson(res,200,{...result,world:estateEngine.shared()});
      }else sendJson(res,405,{ok:false,error:'不支持的方法'});
    }catch(error){sendJson(res,400,{ok:false,error:error.message,...(error.bindingConflict===true?{bindingConflict:true,...(bindingActorId?{bindingExit:estateEngine.bindingExitRooms(bindingActorId)}:{})}:{})});}return;
  }

  // 1. Plugin registers temporary ticket (valid for 2 minutes)
  if (req.method === 'POST' && pathname === '/api/estate/ticket') {
    try {
      const body = await readJson(req);
      if(globalSealConfig.estatePluginSecret && body.config?.estatePluginSecret!==globalSealConfig.estatePluginSecret) {sendJson(res,403,{ok:false,error:'庄园联动密钥不匹配，请核对当前运行的插件'});return;}
      if (!body.playerId || !body.playerName || !body.code) {
        sendJson(res, 400, { ok: false, error: '缺少必需字段' });
        return;
      }
      if(estateEngine.identityStatus(String(body.playerId))){sendJson(res,409,{ok:false,error:'该身份已迁移，请使用新身份登录',identity:estateEngine.identityStatus(String(body.playerId))});return;}
      if(body.profile&&body.profile.id!==String(body.playerId))throw Error('登录凭证与档案身份不匹配');
      const normName = String(body.playerName).trim().toLowerCase();
      const expiresAt = body.expiresAt || (Date.now() + 120_000);
      estateTickets.set(normName, {
        playerId: String(body.playerId),
        playerName: String(body.playerName).trim(),
        code: String(body.code).trim(),
        expiresAt,identityEpoch:estateEngine.sessionEpoch(String(body.playerId))
      });
      if (body.profile) {
        estateEngine.canonicalEstateReferences(body.profile);
        const existingProfile = estateProfiles.get(String(body.playerId));
        const p = existingProfile && Number(existingProfile.syncVersion || 0) > Number(body.profile.syncVersion || 0) ? existingProfile : body.profile;
        if (!p.syncVersion) p.syncVersion = 1;
        populateVeinsForProfile(p);
        estateProfiles.set(String(body.playerId), p);
        saveEstateDataToDisk();
      }
      if (body.botName) {
        setBotName(body.botName);
      }
      if (body.config) {
        setSealConfig(body.config);
      }
      if (body.estateWorld) estateEngine.adopt(body.estateWorld);
      if (typeof body.groupId === 'string' && body.groupId && !/^private:/.test(body.groupId)) {
        cricket.grantGroupAccess(body.groupId, String(body.playerId));
      }
      sendJson(res, 200, { ok: true, expiresAt, estateAuthority:'source-v1',financeAuthority:estateEngine.shared().financeAuthority });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return;
  }

  // 1.1 System configuration query and sync
  if (req.method === 'GET' && pathname === '/api/system/config') {
    sendJson(res, 200, { ok: true, botName: configuredBotName });
    return;
  }
  if (req.method === 'POST' && pathname === '/api/system/config') {
    try {
      const body = await readJson(req);
      if (body.botName) setBotName(body.botName);
      sendJson(res, 200, { ok: true, botName: configuredBotName });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return;
  }

  // 2. Web client login with Name and 2-min Temporary Password
  if (req.method === 'POST' && pathname === '/api/estate/login') {
    try {
      const body = await readJson(req);
      const name = String(body.name || '').trim().toLowerCase();
      const code = String(body.code || '').trim();
      const ticket = estateTickets.get(name);
      if (!ticket) {
        sendJson(res, 401, { ok: false, error: '未找到该玩家的准入凭证，请先在私聊中输入【.庄园 网页】获取！' });
        return;
      }
      if(estateEngine.identityStatus(ticket.playerId)||(Number(ticket.identityEpoch)||0)!==estateEngine.sessionEpoch(ticket.playerId)){estateTickets.delete(name);sendJson(res,401,{ok:false,error:'账户身份已更新，请重新获取准入凭证'});return;}
      if (Date.now() > ticket.expiresAt) {
        estateTickets.delete(name);
        sendJson(res, 401, { ok: false, error: '准入临时密码已失效（超过 2 分钟有效期），请在私聊重新输入【.庄园 网页】获取！' });
        return;
      }
      if (ticket.code !== code) {
        sendJson(res, 401, { ok: false, error: '准入临时密码不正确，请核对后重试！' });
        return;
      }

      // Validated! Issue session token (valid 24h)
      const token = crypto.randomBytes(24).toString('hex');
      estateSessions.set(token, {
        playerId: ticket.playerId,
        playerName: ticket.playerName,
        expiresAt: Date.now() + 86_400_000,identityEpoch:estateEngine.sessionEpoch(ticket.playerId)
      });
      saveEstateSessionsToDisk();

      const profile = estateProfiles.get(ticket.playerId) || { id: ticket.playerId, name: ticket.playerName, coins: 0, estate: {} };
      populateVeinsForProfile(profile);
      sendJson(res, 200, {
        ok: true,
        token,
        player: profile
      });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return;
  }

  // 3. Web client gets live player profile
  if (req.method === 'GET' && pathname === '/api/estate/profile') {
    const sess = getSessionFromRequest(req);
    if (!sess) {
      sendJson(res, 401, { ok: false, error: '未登录或登录态已失效' });
      return;
    }
    const profile = estateProfiles.get(sess.playerId);
    if (!profile) {
      sendJson(res, 404, { ok: false, error: '玩家数据未同步' });
      return;
    }
    populateVeinsForProfile(profile);
    sendJson(res, 200, { ok: true, profile });
    return;
  }

  // Web query user profile by userId or playerId
  if (req.method === 'GET' && pathname === '/api/profile') {
    const session=getSessionFromRequest(req);
    if(!session){sendJson(res,401,{ok:false,error:'登录态已失效'});return;}
    const userId = parsedUrl.searchParams ? (parsedUrl.searchParams.get('userId') || parsedUrl.searchParams.get('playerId')) : null;
    if (!userId) {
      sendJson(res, 400, { ok: false, error: '缺少 userId 参数' });
      return;
    }
    if(userId!==session.playerId){sendJson(res,403,{ok:false,error:'不能读取他人的私人档案'});return;}
    let profile = estateProfiles.get(userId);
    if (!profile) {
      sendJson(res,404,{ok:false,error:'档案尚未同步'});return;
    } else {
      ensureProfileDefaults(profile);
    }
    sendJson(res, 200, { ok: true, profile });
    return;
  }

  // 4. Web client executes an estate action (build, demolish, recipe, upgrade, etc.)
  if (req.method === 'POST' && pathname === '/api/estate/action') {
    let body;
    try {
      body = await readJson(req);
    } catch (e) {
      sendJson(res, 400, { ok: false, error: '无效请求格式' });
      return;
    }
    const sess = getSessionFromRequest(req, body);
    if (!sess) {
      sendJson(res, 401, { ok: false, error: '未登录或登录态已失效' });
      return;
    }
    try {
      const resData = await executeEstateAction(sess.playerId, body.action, body.payload,body.requestId);
      const updatedProfile = estateProfiles.get(sess.playerId);
      if (updatedProfile) populateVeinsForProfile(updatedProfile);
      sendJson(res, 200, { ok: true, profile: updatedProfile, state:resData.state, rejected:resData.rejected, message: resData.message });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return;
  }

  // 5. Plugin checks for web updates or pulls latest profile
  if (req.method === 'GET' && pathname === '/api/estate/sync') {
    const playerId = parsedUrl.searchParams.get('playerId');
    const plugin=globalSealConfig.estatePluginSecret&&req.headers['x-estate-plugin-key']===globalSealConfig.estatePluginSecret;
    const session=getSessionFromRequest(req);
    if(!plugin&&session?.playerId!==playerId){sendJson(res,403,{ok:false,error:'无效联动凭证'});return;}
    const version = parseInt(parsedUrl.searchParams.get('version') || '0', 10);
    const profile = estateProfiles.get(playerId);
    if(estateEngine.identityStatus(playerId)){sendJson(res,200,{ok:true,updated:true,deleted:true,identity:estateEngine.identityStatus(playerId)});return;}
    if (profile && (profile.syncVersion || 0) > version) {
      sendJson(res, 200, { ok: true, updated: true, profile });
    } else {
      sendJson(res, 200, { ok: true, updated: false });
    }
    return;
  }

  // 6. Plugin pushes latest profile to server
  if (req.method === 'POST' && pathname === '/api/estate/sync') {
    if(!globalSealConfig.estatePluginSecret||req.headers['x-estate-plugin-key']!==globalSealConfig.estatePluginSecret){sendJson(res,403,{ok:false,error:'无效联动凭证'});return;}
    try {
      const body = await readJson(req);
      if (body.config) {
        setSealConfig(body.config);
      }
      if (body.profile && body.profile.id) {
        if(estateEngine.identityStatus(body.profile.id)){sendJson(res,409,{ok:false,error:'该身份已迁移，不能上传旧档案',identity:estateEngine.identityStatus(body.profile.id)});return;}
        estateEngine.canonicalEstateReferences(body.profile);
        const existingProfile = estateProfiles.get(body.profile.id);
        if (existingProfile && Number(existingProfile.syncVersion || 0) > Number(body.profile.syncVersion || 0)) { sendJson(res,409,{ok:false,error:'网页档案已更新，请先拉取最新版',profile:existingProfile}); return; }
        estateProfiles.set(body.profile.id, body.profile);
        saveEstateDataToDisk();
        sendJson(res, 200, { ok: true });
        return;
      }
      if (body.config) {
        sendJson(res, 200, { ok: true });
        return;
      }
      sendJson(res, 400, { ok: false, error: '无效档案' });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return;
  }

  // 6.1 Plugin pulls all dirty profiles updated on web (e.g. from games or console)
  if (req.method === 'GET' && pathname === '/api/estate/sync/dirty') {
    if(!globalSealConfig.estatePluginSecret||req.headers['x-estate-plugin-key']!==globalSealConfig.estatePluginSecret){sendJson(res,403,{ok:false,error:'无效联动凭证'});return;}
    const dirtyList = [];
    for (const [id, prof] of estateProfiles) {
      if (prof._dirty) {
        dirtyList.push(prof);
      }
    }
    sendJson(res, 200, { ok: true, profiles: dirtyList,identities:estateEngine.shared().identities });
    return;
  }
  if (req.method === 'POST' && pathname === '/api/estate/sync/ack') {
    if(!globalSealConfig.estatePluginSecret || req.headers['x-estate-plugin-key']!==globalSealConfig.estatePluginSecret){sendJson(res,403,{ok:false,error:'无效联动凭证'});return;}
    try {
      const body=await readJson(req);
      if(!Array.isArray(body.versions))throw Error('无效确认数据');
      for(const item of body.versions){const p=estateProfiles.get(item.id);if(p && p.syncVersion<=item.version)p._dirty=false;}
      saveEstateDataToDisk();sendJson(res,200,{ok:true});
    }catch(error){sendJson(res,400,{ok:false,error:error.message});}return;
  }

  // --- Platform & Multi-Room Concurrency APIs ---

  // 7. Get full profile for Personal Dashboard Hub
  if (req.method === 'GET' && pathname === '/api/profile/full') {
    const sess = getSessionFromRequest(req);
    if (!sess) {
      sendJson(res, 401, { ok: false, error: '未登录或登录凭证已失效' });
      return;
    }
    let profile = estateProfiles.get(sess.playerId);
    if (!profile) {
      profile = { id:sess.playerId,name:sess.playerName,coins:0,affection:0,stats:{} };
      estateProfiles.set(sess.playerId,profile);
    }
    populateVeinsForProfile(profile);
    sendJson(res, 200, { ok: true, profile });
    return;
  }

  // 8. List active rooms
  if (req.method === 'GET' && pathname === '/api/rooms') {
    const gameType = parsedUrl.searchParams.get('game');
    const rooms = Array.from(webRooms.values())
      .filter(r => !gameType || r.gameType === gameType)
      .map(r => ({
        id: r.id,
        title: r.title,
        gameType: r.gameType,
        gameMode: r.gameMode,
        hostId: r.hostId,
        hostName: r.hostName,
        hasPassword: !!r.hasPassword,
        entryFee: r.entryFee || 0,
        maxPlayers: r.maxPlayers,
        currentPlayers: (r.players || []).length,
        spectatorsCount: (r.spectators || []).length,
        turnTimeout: r.turnTimeout || 30,
        status: r.status,
        createdAt: r.createdAt
      }));
    sendJson(res, 200, { ok: true, rooms });
    return;
  }

  // 9. Create a new room
  if (req.method === 'POST' && pathname === '/api/room/create') {
    try {
      const body = await readJson(req);
      const sess = getSessionFromRequest(req, body);
      const hostId = sess ? sess.playerId : (body.hostId || 'player_' + Date.now().toString(36));
      const hostName = sess ? sess.playerName : (body.hostName || '探险家');

      let roomId = String(Math.floor(100000 + Math.random() * 900000));
      while (webRooms.has(roomId)) {
        roomId = String(Math.floor(100000 + Math.random() * 900000));
      }

      if (String(body.gameType || 'demon') === 'demon' && parseInt(body.maxPlayers, 10) > 4) throw new Error('该桌游最多支持4个席位');
      if (String(body.gameType) === 'dmd' && parseInt(body.maxPlayers, 10) > 6) throw new Error('亡命神抽最多六个席位');
      const hasPassword = !!body.password;
      const room = {
        id: roomId,
        title: String(body.title || `${hostName}的对决房间`).trim(),
        gameType: String(body.gameType || 'demon').trim(),
        gameMode: String(body.gameMode || (body.gameType === 'bounty' ? 'pvpve' : '经典')).trim(),
        hostId,
        hostName,
        hasPassword,
        password: hasPassword ? String(body.password).trim() : '',
        auctionAssistant: webGamesRouter.ENGINES.auction.engine.assistants.some(a => a.name === body.assistant) ? body.assistant : '加布里埃拉',
        entryFee: ['auction','bounty'].includes(body.gameType) ? 0 : body.gameType === 'demon' ? Math.round(100 * (webGamesRouter.ENGINES.demon.engine.DEMON_MODES[body.gameMode]?.multiplier || 1)) : ['fishingCard','dmd','love','alchemy','tomb'].includes(body.gameType) ? 100 : Math.max(0, parseInt(body.entryFee, 10) || 0),
        maxPlayers: body.gameType === 'bounty' ? 6 : body.gameType === 'love' ? 2 : ['fourKnife', 'fishingCard', 'alchemy', 'tomb'].includes(String(body.gameType || '').trim()) ? 4 : Math.max(2, Math.min(8, parseInt(body.maxPlayers, 10) || 2)),
        players: [{
          id: hostId,
          authenticated: !!sess,
          name: hostName,
          hp: String(body.gameType || '').trim() === 'blackjack' ? 5 : 4,
          maxHp: String(body.gameType || '').trim() === 'blackjack' ? 5 : 4,
          isReady: true,
          isBot: false,
          items: []
        }],
        spectators: [],
        turnTimeout: Math.max(15, Math.min(120, parseInt(body.turnTimeout, 10) || 30)),
        turnTimerRemaining: Math.max(15, Math.min(120, parseInt(body.turnTimeout, 10) || 30)),
        currentTurnPlayerId: hostId,
        status: 'waiting',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        logs: [`房间 #${roomId} 已创建（模式：${body.gameMode || '经典'}）`]
      };

      // 建房后保持 waiting 等待状态，直到第2位玩家加入或房主召唤骰娘，再正式开局
      webRooms.set(roomId, room);
      sendJson(res, 200, { ok: true, room: webGamesRouter.publicRoom(room), bjState: undefined });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return;
  }

  // 10. Join room
  if (req.method === 'POST' && pathname === '/api/room/join') {
    try {
      const body = await readJson(req);
      const sess = getSessionFromRequest(req, body);
      const playerId = sess ? sess.playerId : (body.playerId || 'guest_' + Date.now().toString(36));
      const playerName = sess ? sess.playerName : (body.playerName || '访客');

      const room = webRooms.get(String(body.roomId));
      if (!room) {
        sendJson(res, 404, { ok: false, error: '房间不存在或已解散' });
        return;
      }

      if (room.hasPassword && room.hostId !== playerId && room.password !== String(body.password || '').trim()) {
        sendJson(res, 403, { ok: false, error: '房间密码错误' });
        return;
      }

      const isSpectator = body.role === 'spectator';
      if (!isSpectator) {
        const alreadyIn = room.players.some(p => p.id === playerId);
        if (!sess && room.players.some(p => p.id === playerId && p.authenticated)) { sendJson(res, 403, { ok:false, error:'请登录本人账号后加入' }); return; }
        if (!alreadyIn && room.status !== 'waiting') { sendJson(res, 400, { ok: false, error: '对局已开始，请选择观战' }); return; }
        if (!alreadyIn && room.gameType === 'bounty' && ((room.gameMode === 'solo' && room.players.filter(p=>!p.isBot).length >= 1) || (room.gameMode === 'duo' && room.players.filter(p=>!p.isBot).length >= 2))) { sendJson(res,400,{ok:false,error:'当前模式的真人席位已满'}); return; }
        if (!alreadyIn && room.gameType === 'auction' && room.players.filter(p => !p.isBot).length >= 5) { sendJson(res, 400, { ok: false, error: '真人席位已满，必须保留三位Bot' }); return; }
        if (!alreadyIn && room.players.length >= room.maxPlayers) {
          sendJson(res, 400, { ok: false, error: '对决席位已满，可以作为观战者加入' });
          return;
        }
        if (!alreadyIn) {
          const initHp = room.gameType === 'blackjack' ? 5 : 4;
          room.players.push({
            id: playerId,
            authenticated: !!sess,
            name: playerName,
            hp: initHp,
            maxHp: initHp,
            isReady: false,
            isBot: false,
            items: []
          });
          room.logs.push(`${playerName} 加入了牌桌（席位 ${room.players.length}/${room.maxPlayers}）`);
          if (room.gameType === 'blackjack' && room.players.length >= 2) {
            room.status = 'playing';
            room.bjGame = blackjackEngine.createBlackjackGame({
              p1Id: room.players[0].id,
              p1Name: room.players[0].name,
              p2Id: room.players[1].id,
              p2Name: room.players[1].name,
              isSingle: false,
              entryFee: room.entryFee || 100,
              affConfig: getAffectionConfig()
            });
            room.logs.push(`⚡ 挑战者【${room.players[1].name}】已就位！生化危机7 21点联机对决正式开局！`);
          } else if (room.gameType === 'fourKnife' && room.players.length >= (room.maxPlayers || 4)) {
            room.status = 'playing';
            room.fkGame = fourknifeEngine.createFourKnifeGame({
              id: room.id,
              ownerId: room.hostId,
              ownerName: room.hostName,
              mode: 'pvp',
              entryFee: room.entryFee || 100,
              players: room.players,
              affConfig: getAffectionConfig()
            });
            room.logs.push(`🔪 4位牌友已全部就位！民间四只刀对决正式发牌！`);
          } else if (room.gameType === 'fourKnife') {
            room.logs.push(`🔪 牌友【${playerName}】进入了房间（当前 ${room.players.length}/${room.maxPlayers || 4} 人，等待人员到齐或房主召唤人机补满）！`);
          }
        }
      } else {
        if (!room.spectators.some(s => s.id === playerId)) {
          room.spectators.push({ id: playerId, name: playerName });
          room.logs.push(`观众 ${playerName} 进入了观战席`);
        }
      }

      room.updatedAt = Date.now();
      let bjState = undefined;
      if (room.gameType === 'blackjack' && room.bjGame) {
        bjState = blackjackEngine.sanitizeForClient(room.bjGame, playerId);
      }
      let fkState = undefined;
      if (room.gameType === 'fourKnife' && room.fkGame) {
        fkState = fourknifeEngine.sanitizeForClient(room.fkGame, playerId);
      }
      sendJson(res, 200, { ok: true, room: webGamesRouter.publicRoom(room), bjState, fkState });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return;
  }

  // 11. Get room state
  if(req.method==='POST'&&['/api/room/leave','/api/room/close'].includes(pathname)){
    try{
      const body=await readJson(req);req.realtimeRoomId=String(body.roomId||'');
      const result=require('./web_room_lifecycle').manage({rooms:webRooms,subject:req.webGameSubject,roomId:body.roomId,close:pathname.endsWith('/close')});
      sendJson(res,200,result);
    }catch(error){sendJson(res,error.status||400,{ok:false,error:error.message});}return;
  }
  if (req.method === 'GET' && pathname === '/api/room/state') {
    const roomId = parsedUrl.searchParams.get('roomId');
    const room = webRooms.get(String(roomId));
    if (!room) {
      sendJson(res, 404, { ok: false, error: '房间不存在' });
      return;
    }
    const sess = getSessionFromRequest(req);
    let observerId = sess ? sess.playerId : (parsedUrl.searchParams.get('playerId') || '');
    if(!room.players.some(p=>p.id===observerId)&&!room.spectators.some(p=>p.id===observerId)){sendJson(res,403,{ok:false,error:'请先加入房间'});return;}
    if (!sess && room.players.some(p => p.id === observerId && p.authenticated)) observerId = ''; 
    let bjState = undefined;
    if (room.gameType === 'blackjack' && room.bjGame) {
      bjState = blackjackEngine.sanitizeForClient(room.bjGame, observerId);
    }
    let fkState = undefined;
    if (room.gameType === 'fourKnife' && room.fkGame) {
      fkState = fourknifeEngine.sanitizeForClient(room.fkGame, observerId);
    }
    const extraState = webGamesRouter.sanitizeRoomGame(room, observerId);
    const extraView = Object.values(extraState)[0];
    const safeRoom = webGamesRouter.publicRoom(room);
    if (extraView) safeRoom.logs = extraView.logs || [];
    sendJson(res, 200, { ok: true, room: safeRoom, bjState, fkState, ...extraState });
    return;
  }

  function legacyGameRoom(game,key){return [...webRooms.values()].find(room=>room[key]===game);}
  function applyBlackjackSettlementToProfiles(game){webGameEconomy.settleGame(game,'blackjack',legacyGameRoom(game,'bjGame'),estateProfiles,webGameSettlementRuntime);}
  function applyFourKnifeSettlementToProfiles(game){webGameEconomy.settleGame(game,'fourKnife',legacyGameRoom(game,'fkGame'),estateProfiles,webGameSettlementRuntime);}

  // 12. Submit room action (Integrated with Blackjack and Four-Knife Engines)
  if (req.method === 'POST' && pathname === '/api/room/action') {
    try {
      const body = await readJson(req);
      const room = webRooms.get(String(body.roomId));
      if (!room) {
        sendJson(res, 404, { ok: false, error: '房间不存在' });
        return;
      }
      const sess = getSessionFromRequest(req, body);
      const actorId = sess ? sess.playerId : (body.actorId || 'player_guest');
      const actorName = sess ? sess.playerName : (body.actorName || '玩家');
      if (!sess && room.players.some(p => p.id === actorId && p.authenticated)) { sendJson(res, 403, { ok:false, error:'请登录本人账号后行动' }); return; }
      const action = String(body.action || 'action');
      if(!room.players.some(p=>p.id===actorId&&!p.isBot)){sendJson(res,403,{ok:false,error:'仅本房间玩家可以行动'});return;}
      if(['blackjack','fourKnife'].includes(room.gameType)&&room.status==='waiting'&&!['add_bot','fill_bots','start_game'].includes(action)){
        sendJson(res,400,{ok:false,error:'请等待玩家到齐或由房主召唤机器人'});return;
      }
      if(['blackjack','fourKnife'].includes(room.gameType)&&['add_bot','fill_bots','start_game','restart'].includes(action)){
        if(actorId!==room.hostId){sendJson(res,403,{ok:false,error:'仅房主可以开始或重开'});return;}
        const live=room.gameType==='blackjack'?room.bjGame:room.fkGame;
        if(live&&live.phase!=='finished'){sendJson(res,400,{ok:false,error:'当前对局尚未结束'});return;}
      }


      if (room.gameType === 'fourKnife') {
        if (!room.fkGame) {
          room.fkGame = fourknifeEngine.createFourKnifeGame({
            id: room.id,
            ownerId: room.hostId,
            ownerName: room.hostName,
            mode: 'pvp',
            entryFee: room.entryFee || 100,
            players: room.players,
            affConfig: getAffectionConfig()
          });
        }
        let game = room.fkGame;
        if (action === 'add_bot' || action === 'fill_bots' || action === 'start_game') {
          const maxP = room.maxPlayers || 4;
          const pool = [getBotName(), '牌九老九', '贪玩海豹', '海豹九叔', '骰宝灵狐', '运财童子'];
          let addedCount = 0;
          while (room.players.length < maxP) {
            const botIdx = room.players.filter(p => p.isBot).length + 1;
            const botName = pool[botIdx - 1] || `AI牌友_${botIdx}`;
            const botPlayer = { id: `bot_${botIdx}_${Date.now()}_${Math.floor(Math.random() * 1000)}`, name: botName, isReady: true, isBot: true };
            room.players.push(botPlayer);
            addedCount++;
          }
          room.status = 'playing';
          room.fkGame = fourknifeEngine.createFourKnifeGame({
            id: room.id,
            ownerId: room.hostId,
            ownerName: room.hostName,
            mode: 'pvp',
            entryFee: room.entryFee || 100,
            players: room.players,
            affConfig: getAffectionConfig()
          });
          game = room.fkGame;
          if (addedCount > 0) {
            room.logs.push(`🤖 房主已一键补齐 ${addedCount} 位AI牌友至 ${maxP} 人满席，四只刀牌局即刻开火！`);
          } else {
            room.logs.push(`⚔️ ${maxP} 位牌友全员就位，四只刀牌局即刻开火！`);
          }
        } else if (action === 'arrange') {
          const resArr = fourknifeEngine.arrangeHand(game, actorId, body.f1, body.f2);
          if (!resArr.ok) {
            sendJson(res, 400, { ok: false, error: resArr.msg });
            return;
          }
          applyFourKnifeSettlementToProfiles(game);
        } else if (action === 'auto_arrange') {
          const resArr = fourknifeEngine.arrangeHand(game, actorId, '智能');
          if (!resArr.ok) {
            sendJson(res, 400, { ok: false, error: resArr.msg });
            return;
          }
          applyFourKnifeSettlementToProfiles(game);
        } else if (['check', 'call', 'raise', 'allin', 'fold', '过牌', '跟注', '加注', '全押', '弃牌'].includes(action)) {
          const resBet = fourknifeEngine.placeBet(game, actorId, action, body.amount);
          if (!resBet.ok) {
            sendJson(res, 400, { ok: false, error: resBet.msg });
            return;
          }
          applyFourKnifeSettlementToProfiles(game);
        } else if (action === 'bot_step') {
          const resStep = fourknifeEngine.stepOneBot(game);
          if (!resStep.ok) {
            sendJson(res, 400, { ok: false, error: resStep.msg });
            return;
          }
          applyFourKnifeSettlementToProfiles(game);
        } else if (action === 'next_round') {
          const next=fourknifeEngine.nextRound(game,actorId);
          if(!next.ok){sendJson(res,400,{ok:false,error:next.msg});return;}
        } else if (action === 'restart') {
          room.fkGame = fourknifeEngine.createFourKnifeGame({
            id: room.id,
            ownerId: room.hostId,
            ownerName: room.hostName,
            mode: 'pvp',
            entryFee: room.entryFee || 100,
            players: room.players,
            affConfig: getAffectionConfig()
          });
          game = room.fkGame;
          room.logs.push(`🔄 牌局已重新洗牌发牌！`);
        } else {
          room.logs.push(`[${new Date().toLocaleTimeString()}] ${actorName}: 【${action}】`);
        }

        room.logs = game.logs.slice(-50);
        room.updatedAt = Date.now();
        webGameEconomy.syncRoomStatus(game,room);
        const clientState = fourknifeEngine.sanitizeForClient(game, actorId);
        sendJson(res, 200, { ok: true, fkState: clientState, logs: clientState.logs, room: webGamesRouter.publicRoom(room) });
        return;
      }

      if (webGamesRouter.isSupported(room.gameType)) {
        const result = webGamesRouter.handleRoomAction(
          room, actorId, actorName, action, body,
          getBotName, getAffectionConfig, estateProfiles, saveEstateDataToDisk
        );
        res.realtimeReplay=result.realtimeReplay;
        sendJson(res, result.ok ? 200 : 400, result);
        return;
      }

      if (room.gameType === 'blackjack') {
        if (!room.bjGame) {
          const p1 = room.players[0] || { id: actorId, name: actorName };
          const p2 = room.players[1] || { id: 'bot_dice_girl', name: getBotName(), isBot: true };
          room.bjGame = blackjackEngine.createBlackjackGame({
            p1Id: p1.id,
            p1Name: p1.name,
            p2Id: p2.id,
            p2Name: p2.name,
            isSingle: !!p2.isBot,
            entryFee: room.entryFee || 100,
            affConfig: getAffectionConfig()
          });
        }
        let game = room.bjGame;
        if (game.p2 && game.p2.isBot) {
          game.p2.name = getBotName();
        }
        const actor = game.p1.id === actorId ? game.p1 : (game.p2.id === actorId ? game.p2 : null);

        if (action === 'add_bot') {
          if (!room.players.some(p => p.isBot)) {
            const currentBotName = getBotName();
            const botPlayer = { id: 'bot_dice_girl', name: currentBotName, hp: 5, maxHp: 5, isReady: true, isBot: true, items: [] };
            if (room.players.length === 1) room.players.push(botPlayer);
            else room.players[1] = botPlayer;
            room.status = 'playing';
            room.bjGame = blackjackEngine.createBlackjackGame({
              p1Id: room.players[0].id,
              p1Name: room.players[0].name,
              p2Id: 'bot_dice_girl',
              p2Name: currentBotName,
              isSingle: true,
              entryFee: room.entryFee || 100,
              affConfig: getAffectionConfig()
            });
            game = room.bjGame;
            room.logs.push(`🤖 骰娘【${currentBotName}】已入座挑战席，牌局即刻开火！`);
          }
        } else if (action === 'draw' && actor) {
          const dRes = blackjackEngine.drawCard(game, actor, 'normal');
          if (dRes.ok) {
            if (game.p2.isBot && actor === game.p1) blackjackEngine.checkBotDecision(game);
            blackjackEngine.stepGame(game);
            applyBlackjackSettlementToProfiles(game);
          } else {
            sendJson(res, 400, { ok: false, error: dRes.msg });
            return;
          }
        } else if (action === 'stand' && actor) {
          actor.stand = true;
          game.logs.push(`${actor.name} 宣告停牌！`);
          if (game.p2.isBot && actor === game.p1) {
            blackjackEngine.checkBotDecision(game);
          }
          blackjackEngine.stepGame(game);
          applyBlackjackSettlementToProfiles(game);
        } else if (action === 'play_trump' && actor) {
          const tName = String(body.trumpName || '');
          const tRes = blackjackEngine.playTrump(game, actor, tName);
          if (tRes.ok) {
            // 王牌属于自由动作，绝不跳过玩家回合，也不触发 AI 决策
            blackjackEngine.stepGame(game);
            applyBlackjackSettlementToProfiles(game);
          } else {
            sendJson(res, 400, { ok: false, error: tRes.msg });
            return;
          }
        } else if (action === 'next_round') {
          if (game.phase === 'settled') {
            blackjackEngine.initRound(game);
          }
        } else if (action === 'restart') {
          room.bjGame = blackjackEngine.createBlackjackGame({
            p1Id: room.players[0] ? room.players[0].id : actorId,
            p1Name: room.players[0] ? room.players[0].name : actorName,
            p2Id: room.players[1] ? room.players[1].id : 'bot_dice_girl',
            p2Name: room.players[1] ? room.players[1].name : getBotName(),
            isSingle: !room.players[1] || !!room.players[1].isBot,
            entryFee: room.entryFee || 100,
            affConfig: getAffectionConfig()
          });
          game = room.bjGame;
          room.logs.push(`🔄 牌局已重新洗牌开局！`);
        } else {
          room.logs.push(`[${new Date().toLocaleTimeString()}] ${actorName}: 【${action}】`);
        }

        // 同步 logs
        room.logs = game.logs.slice(-50);
        room.updatedAt = Date.now();
        webGameEconomy.syncRoomStatus(game,room);
        const clientState = blackjackEngine.sanitizeForClient(game, actorId);
        sendJson(res, 200, { ok: true, bjState: clientState, logs: clientState.logs, room: webGamesRouter.publicRoom(room) });
        return;
      }

      room.logs.push(`[${new Date().toLocaleTimeString()}] ${actorName} 触发了操作：【${action}】`);
      if (room.logs.length > 50) room.logs = room.logs.slice(-50);
      room.updatedAt = Date.now();

      sendJson(res, 200, { ok: true, logs: room.logs, room: webGamesRouter.publicRoom(room) });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return;
  }

  // 12.1 Dedicated Single-Player Blackjack Endpoints
  if (req.method === 'GET' && pathname === '/api/blackjack/single/state') {
    const sess = getSessionFromRequest(req);
    const pId = sess ? sess.playerId : (parsedUrl.searchParams.get('playerId') || 'guest_single');
    const pName = sess ? sess.playerName : (parsedUrl.searchParams.get('playerName') || '探险家');
    const game = blackjackEngine.getOrCreateSingleGame(pId, pName, getBotName(), getAffectionConfig());
    if (game.p2 && game.p2.isBot) game.p2.name = getBotName();
    const clientState = blackjackEngine.sanitizeForClient(game, pId);
    sendJson(res, 200, { ok: true, state: clientState });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/blackjack/single/action') {
    try {
      const body = await readJson(req);
      const sess = getSessionFromRequest(req, body);
      const pId = sess ? sess.playerId : (body.playerId || 'guest_single');
      const pName = sess ? sess.playerName : (body.playerName || '探险家');
      const action = String(body.action || '');

      let game = blackjackEngine.getOrCreateSingleGame(pId, pName, getBotName(), getAffectionConfig());
      if (game.p2 && game.p2.isBot) game.p2.name = getBotName();
      if (action === 'restart') {
        game = blackjackEngine.createBlackjackGame({ p1Id: pId, p1Name: pName, p2Name: getBotName(), isSingle: true, entryFee: 100, affConfig: getAffectionConfig() });
        blackjackEngine.singlePlayerGames.set(pId, game);
      } else if (action === 'draw') {
        const resDraw = blackjackEngine.drawCard(game, game.p1, 'normal');
        if (!resDraw.ok) {
          sendJson(res, 400, { ok: false, error: resDraw.msg });
          return;
        }
        blackjackEngine.checkBotDecision(game);
        blackjackEngine.stepGame(game);
        applyBlackjackSettlementToProfiles(game);
      } else if (action === 'stand') {
        game.p1.stand = true;
        game.logs.push(`${game.p1.name} 宣告停牌 (点数: ${game.p1.hand.reduce((a,b)=>a+b,0)})`);
        blackjackEngine.checkBotDecision(game);
        blackjackEngine.stepGame(game);
        applyBlackjackSettlementToProfiles(game);
      } else if (action === 'play_trump') {
        const tName = String(body.trumpName || '');
        const resTrump = blackjackEngine.playTrump(game, game.p1, tName);
        if (!resTrump.ok) {
          sendJson(res, 400, { ok: false, error: resTrump.msg });
          return;
        }
        // 王牌属于自由动作，绝不跳过玩家回合，也不触发 AI 决策
        blackjackEngine.stepGame(game);
        applyBlackjackSettlementToProfiles(game);
      } else if (action === 'next_round') {
        if (game.phase === 'settled') {
          blackjackEngine.initRound(game);
        }
      }

      const clientState = blackjackEngine.sanitizeForClient(game, pId);
      sendJson(res, 200, { ok: true, state: clientState });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return;
  }

  // 12.2 Dedicated Single-Player Four-Knife Endpoints
  if (req.method === 'GET' && pathname === '/api/fourknife/single/state') {
    const sess = getSessionFromRequest(req);
    const pId = sess ? sess.playerId : (parsedUrl.searchParams.get('playerId') || 'guest_single');
    const pName = sess ? sess.playerName : (parsedUrl.searchParams.get('playerName') || '探险家');
    const botNames = [getBotName(), '牌九老九', '贪玩海豹'];
    const game = fourknifeEngine.getOrCreateSingleGame(pId, pName, botNames, getAffectionConfig());
    const clientState = fourknifeEngine.sanitizeForClient(game, pId);
    sendJson(res, 200, { ok: true, state: clientState });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/fourknife/single/action') {
    try {
      const body = await readJson(req);
      const sess = getSessionFromRequest(req, body);
      const pId = sess ? sess.playerId : (body.playerId || 'guest_single');
      const pName = sess ? sess.playerName : (body.playerName || '探险家');
      const action = String(body.action || '');
      const botNames = [getBotName(), '牌九老九', '贪玩海豹'];

      let game = fourknifeEngine.getOrCreateSingleGame(pId, pName, botNames, getAffectionConfig());
      if (action === 'restart') {
        game = fourknifeEngine.createFourKnifeGame({
          ownerId: pId,
          ownerName: pName,
          mode: 'pve',
          entryFee: 100,
          stepBots: true,
          botNames,
          affConfig: getAffectionConfig()
        });
        fourknifeEngine.singleFourKnifeGames.set(pId, game);
      } else if (action === 'bot_step') {
        const resStep = fourknifeEngine.stepOneBot(game);
        if (!resStep.ok) {
          sendJson(res, 400, { ok: false, error: resStep.msg });
          return;
        }
        applyFourKnifeSettlementToProfiles(game);
      } else if (action === 'arrange') {
        const resArr = fourknifeEngine.arrangeHand(game, pId, body.f1, body.f2);
        if (!resArr.ok) {
          sendJson(res, 400, { ok: false, error: resArr.msg });
          return;
        }
        applyFourKnifeSettlementToProfiles(game);
      } else if (action === 'auto_arrange') {
        const resArr = fourknifeEngine.arrangeHand(game, pId, '智能');
        if (!resArr.ok) {
          sendJson(res, 400, { ok: false, error: resArr.msg });
          return;
        }
        applyFourKnifeSettlementToProfiles(game);
      } else if (['check', 'call', 'raise', 'allin', 'fold', '过牌', '跟注', '加注', '全押', '弃牌'].includes(action)) {
        const resBet = fourknifeEngine.placeBet(game, pId, action, body.amount);
        if (!resBet.ok) {
          sendJson(res, 400, { ok: false, error: resBet.msg });
          return;
        }
        applyFourKnifeSettlementToProfiles(game);
      } else if (action === 'next_round') {
        const resNr = fourknifeEngine.nextRound(game, pId);
        if (!resNr.ok) {
          sendJson(res, 400, { ok: false, error: resNr.msg });
          return;
        }
      }

      const clientState = fourknifeEngine.sanitizeForClient(game, pId);
      sendJson(res, 200, { ok: true, state: clientState });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return;
  }

  if(await require('./bounty_lobby').handle(req,res,pathname,parsedUrl,readJson,getSessionFromRequest,estateProfiles,webRooms,saveEstateDataToDisk,sendJson))return;
  // 12.3 Generic Single-Player Endpoints for 8 Web Games (Demon, FishingCard, Auction, DMD, Love, Alchemy, Tomb, Bounty)
  const handledWebGame = await webGamesRouter.handleSingle(
    req, res, pathname, parsedUrl, readJson,
    getSessionFromRequest, getBotName, getAffectionConfig,
    sendJson, estateProfiles, saveEstateDataToDisk
  );
  if (handledWebGame) return;

  // Existing image endpoints
  const imageMatch = req.method === 'GET' ? /^\/api\/image\/([a-f0-9]{24})(?:\?.*)?$/.exec(req.url) : null;
  if (imageMatch) {
    pruneRenderedImages();
    const entry = renderedImages.get(imageMatch[1]);
    if (!entry) sendJson(res, 404, { ok: false, error: 'image expired or not found' });
    else sendImage(res, entry.buffer, entry.mime || 'image/png');
    return;
  }
  if (req.method === 'POST' && pathname === '/api/render/web') {
    try {
      const start=performance.now(),view=await readJson(req),result=await webRenderDelivery.get(view);
      res.setHeader('X-Render-Cache',result.cache);
      res.setHeader('Server-Timing',`render;dur=${(performance.now()-start).toFixed(1)}`);
      if(result.sourceBytes)res.setHeader('X-Render-Source-Bytes',String(result.sourceBytes));
      sendImage(res,result.buffer,result.mime);
    }catch(error){sendJson(res,error.message==='request too large'?413:400,{ok:false,error:error.message});}
    return;
  }
  if (req.method === 'POST' && req.url === '/api/render') {
    try {
      const view = await readJson(req);
      const rendered = await renderView(view);
      const isBuffer = Buffer.isBuffer(rendered);
      const buffer = isBuffer ? rendered : rendered.buffer;
      const mime = isBuffer ? 'image/png' : (rendered.mime || 'image/png');
      const id = storeRenderedImage(buffer, mime);
      const base64 = buffer.toString('base64');
      sendJson(res, 200, { ok: true, mime, url: `/api/image/${id}`, base64, expiresIn: Math.floor(RENDER_TTL_MS / 1000) });
    } catch (error) {
      console.error('[Renderer API Error]', error);
      const status = error.message === 'request too large' ? 413 : (error.message === 'invalid json' ? 400 : 500);
      sendJson(res, status, { ok: false, error: error.message || String(error) });
    }
    return;
  }
  sendJson(res, 404, { ok: false, error: 'not found' });
}
const legacyReplayHttp=require('./legacy_bot_replay_http').withLegacyBotReplay({handle:handleHttpRequest,select:req=>{
  const route=new URL(req.url,'http://localhost').pathname,actorId=req.webGameSubject?.playerId;
  if(!actorId)return null;
  if(route==='/api/room/action'){
    const room=webRooms.get(String(req.webGameBody?.roomId));
    if(!room||!['blackjack','fourKnife'].includes(room.gameType)||!room.players.some(p=>p.id===actorId&&!p.isBot))return null;
    return {actorId,gameType:room.gameType,game:room.gameType==='blackjack'?room.bjGame:room.fkGame,
      engine:room.gameType==='blackjack'?blackjackEngine:fourknifeEngine,
      viewers:[...room.players,...(room.spectators||[])].filter(p=>!p.isBot).map(p=>p.id)};
  }
  const name=req.webGameSubject.playerName||'探险家';
  if(route==='/api/blackjack/single/action')return {actorId,gameType:'blackjack',engine:blackjackEngine,
    game:blackjackEngine.getOrCreateSingleGame(actorId,name,getBotName(),getAffectionConfig())};
  if(route==='/api/fourknife/single/action')return {actorId,gameType:'fourKnife',engine:fourknifeEngine,
    game:fourknifeEngine.getOrCreateSingleGame(actorId,name,[getBotName(),'牌九老九','贪玩海豹'],getAffectionConfig())};
  return null;
}});
const webGameHttp=require('./web_game_http').createWebGameHttp({engine:estateEngine,scope:webGameSaveScope,handle:legacyReplayHttp,
  after:()=>webGameEconomy.reconcile(webRooms,estateProfiles,webGameSettlementRuntime),send:sendJson,
  roomState:(id,viewer)=>{
    const room=webRooms.get(id);if(!room||!room.players.some(p=>p.id===viewer)&&!room.spectators.some(p=>p.id===viewer))return null;
    const extra=webGamesRouter.sanitizeRoomGame(room,viewer),safe=webGamesRouter.publicRoom(room),view=Object.values(extra)[0];if(view)safe.logs=view.logs||[];
    return {ok:true,room:safe,...extra,...(room.bjGame?{bjState:blackjackEngine.sanitizeForClient(room.bjGame,viewer)}:{}),...(room.fkGame?{fkState:fourknifeEngine.sanitizeForClient(room.fkGame,viewer)}:{})};
  }
});
const server = http.createServer(async (req, res) => {
  try{await webGuestIdentity.prepareGameIdentity(req,{guests:webGuests,getSession:getSessionFromRequest,readJson});}
  catch(error){sendJson(res,error.status||400,{ok:false,error:error.message});return;}
  res.once('finish',()=>{
    if(req.method!=='POST'||res.statusCode>=400)return;
    const route=new URL(req.url,'http://localhost').pathname,data=res.estateEventPayload;
    if(route.startsWith('/api/room/')) {
      realtimeEvents.publish('lobby').catch(error=>console.warn('[WS lobby]',error.message));
      const id=data?.room?.id || req.realtimeRoomId;if(id)realtimeEvents.publish('room:'+id,res.realtimeReplay||{}).catch(error=>console.warn('[WS room]',error.message));
    }
  });
  if(await webGameHttp(req,res))return;
  await handleHttpRequest(req,res);

});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`Affection renderer listening on http://${HOST}:${PORT}`);
  });
}


// ==================== 证券/外汇/股市 场景渲染 ====================
function drawSparkline(ctx, x, y, width, height, points, color = '#2de296') {
  if (!points || points.length < 2) return;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min || 1;

  ctx.save();
  ctx.beginPath();
  points.forEach((val, idx) => {
    const px = x + (idx / (points.length - 1)) * width;
    const py = y + height - ((val - min) / range) * height;
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.lineTo(x + width, y + height);
  ctx.lineTo(x, y + height);
  ctx.closePath();
  ctx.fillStyle = color === '#2de296' ? 'rgba(45, 226, 150, 0.12)' : 'rgba(239, 68, 68, 0.12)';
  ctx.fill();
  ctx.restore();
}

function drawExchangeHeader(ctx, title, subtitle, accent = '#38bdf8') {
  roundedRect(ctx, 40, 24, 1120, 76, 8);
  ctx.fillStyle = '#111827';
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 22px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(title, 64, 58);

  ctx.fillStyle = accent;
  ctx.font = '600 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
  ctx.fillText(subtitle, 64, 82);
}

function drawExchangeScene(ctx, view, accent = '#38bdf8') {
  const scene = view.exchangeScene || {};
  const mode = scene.mode || 'home';

  // Base backdrop
  ctx.fillStyle = '#0b0f19';
  ctx.fillRect(0, 0, 1200, 900);

  if (mode === 'home') {
    drawExchangeHeader(ctx, '🏛️ 骰娘虚拟证券交易所 · 大盘总览', '30秒极速Tick | 宏观奇闻与黑天鹅波动引擎 | 纯虚拟数据', accent);

    // News Marquee
    roundedRect(ctx, 40, 112, 1120, 38, 6);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
    ctx.fill();
    ctx.fillStyle = '#facc15';
    ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    const newsText = (scene.recentNews && scene.recentNews[0]) ? scene.recentNews[0].text : '全宇宙各大主权央行与财阀做市商已完成首轮流动性注资！';
    ctx.fillText('⚡ 突发快讯：' + newsText, 56, 136);

    // 4 Hot Cards (Left, 2x2)
    const picks = [
      { tag: '🔥 今日妖王', data: scene.hotPicks ? scene.hotPicks.monster : null, fallback: '赛博微电 (6001)', price: '88.50 币', chg: '+38.2%', col: '#2de296', pts: [70, 75, 80, 78, 88.5] },
      { tag: '📈 机构潜伏', data: scene.hotPicks ? scene.hotPicks.institutional : null, fallback: '密大制药 (6011)', price: '68.40 币', chg: '+4.1%', col: '#2de296', pts: [65, 66, 67, 68, 68.4] },
      { tag: '⚡ 即将 IPO', data: scene.hotPicks ? scene.hotPicks.upcomingIpo : null, fallback: '折叠快递 (8801)', price: '12.00 币', chg: '申购中', col: '#facc15', pts: [12, 12, 12, 12, 12] },
      { tag: '⚠️ 悬崖之花', data: scene.hotPicks ? scene.hotPicks.cliffFlower : null, fallback: '*ST 飞船 (6091)', price: '1.15 币', chg: '-42.0%', col: '#ef4444', pts: [2.5, 2.0, 1.6, 1.3, 1.15] }
    ];

    picks.forEach((c, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = 40 + col * 340;
      const y = 162 + row * 160;
      roundedRect(ctx, x, y, 320, 142, 8);
      ctx.fillStyle = '#1e293b';
      ctx.fill();
      ctx.strokeStyle = c.col;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = c.col;
      ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(c.tag, x + 16, y + 26);

      const name = c.data ? c.data.name + ' (' + c.data.code + ')' : c.fallback;
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(name, x + 16, y + 52);

      const price = c.data ? c.data.price + ' 币' : c.price;
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText('现价: ' + price, x + 16, y + 78);

      const chg = c.data ? (c.data.sector === 'IPO' ? '申购中' : (c.data.changePercent >= 0 ? '+' : '') + c.data.changePercent + '%') : c.chg;
      ctx.fillStyle = c.col;
      ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(chg, x + 16, y + 104);

      const pts = c.data && c.data.sparkline && c.data.sparkline.length > 1 ? c.data.sparkline : c.pts;
      drawSparkline(ctx, x + 180, y + 45, 120, 65, pts, c.col);
    });

    // Right Top: FX Movers
    roundedRect(ctx, 740, 162, 420, 302, 8);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('📊 外汇异动龙虎榜 (26大货币对)', 760, 192);

    const movers = (scene.topGainers && scene.topGainers.length)
      ? scene.topGainers.slice(0, 3).map(p => ({ code: p.code, name: p.name, price: p.currentPrice, chg: '+' + p.changePercent + '%', up: true }))
          .concat((scene.topLosers || []).slice(0, 2).map(p => ({ code: p.code, name: p.name, price: p.currentPrice, chg: p.changePercent + '%', up: false })))
      : [
          { code: 'MUC/ARK', name: '密大元/阿卡姆券', price: '1.2540', chg: '+5.2%', up: true },
          { code: 'TER/NEO', name: '泰拉星镑/新东京日元', price: '154.20', chg: '+3.8%', up: true },
          { code: 'DOP/MUC', name: '快乐巴胺/密大元', price: '0.0102', chg: '-18.4%', up: false }
        ];

    movers.forEach((m, idx) => {
      const my = 224 + idx * 44;
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '600 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(m.code + '  ' + m.name, 760, my);

      ctx.fillStyle = m.up ? '#2de296' : '#ef4444';
      ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(m.price + ' (' + m.chg + ')', 1030, my);
    });

    // Bottom HUD: Player Financials & Kurumi Sanity Monitor
    roundedRect(ctx, 40, 480, 1120, 375, 10);
    ctx.fillStyle = '#111827';
    ctx.fill();
    ctx.strokeStyle = '#6366f1';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const sanity = scene.sanity || { bpm: 62, status: '【心平气和】', emoji: '☕', desc: '双手离开键盘，正在细细品尝一杯红茶。' };
    const sanityBorder = sanity.bpm >= 140 ? '#ef4444' : (sanity.bpm >= 100 ? '#facc15' : '#2de296');
    roundedRect(ctx, 60, 502, 1080, 72, 8);
    ctx.fillStyle = sanity.bpm >= 140 ? 'rgba(239, 68, 68, 0.15)' : 'rgba(30, 41, 59, 0.6)';
    ctx.fill();
    ctx.strokeStyle = sanityBorder;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 18px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('🩺 交易员久留美心电图: ' + sanity.bpm + ' bpm  ' + sanity.emoji + ' ' + sanity.status, 85, 534);

    ctx.fillStyle = sanity.bpm >= 140 ? '#fca5a5' : '#94a3b8';
    ctx.font = '500 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('“' + sanity.desc + '”', 85, 558);

    const stats = [
      { label: '可用现金', val: (scene.coins || 0) + ' 币', color: '#f3c969' },
      { label: '穿仓赤字负债', val: (scene.debt ? '-' + scene.debt + ' 币 (冻结中)' : '0 币 (征信良好)'), color: scene.debt ? '#ef4444' : '#2de296' },
      { label: '在手合约持仓', val: (scene.positionsCount || 0) + ' 笔', color: '#38bdf8' },
      { label: '交易所状态', val: '正常连续交易', color: '#2de296' },
      { label: '风控警戒线', val: '30% 强平 / 穿仓追偿', color: '#f87171' }
    ];

    stats.forEach((s, idx) => {
      const sx = 65 + idx * 218;
      const sy = 590;
      roundedRect(ctx, sx, sy, 204, 75, 6);
      ctx.fillStyle = '#1f2937';
      ctx.fill();

      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(s.label, sx + 14, sy + 28);

      ctx.fillStyle = s.color;
      ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(s.val, sx + 14, sy + 54);
    });

    // Quick Command Guidance Table
    roundedRect(ctx, 60, 680, 1080, 120, 6);
    ctx.fillStyle = '#1e293b';
    ctx.fill();

    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('⚡ 快速操作指南（可点击下方按钮一键填充，或直接发送指令）', 80, 706);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('• 开立外汇：.证券 开仓 <货币对> <做多/做空> <杠杆倍数> <保证金>  （例：.证券 开仓 MUC/ARK 做多 10 1000）', 80, 732);
    ctx.fillText('• 止盈止损：.证券 平仓 全部  或  .证券 平仓 <持仓编号>', 80, 754);
    ctx.fillText('• 股票买卖：.证券 买入 <股票代码> <股数>  |  .证券 卖出 <股票代码> <股数>  |  .证券 打新 <代码> <金额>', 80, 776);

    ctx.fillStyle = '#64748b';
    ctx.font = '500 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('💡 输入「.证券 外汇 1」翻页查阅26大货币对  |  输入「.证券 股市 1」查阅全股票池  |  输入「.证券 教程」阅读新手风控指南', 64, 835);
    return;
  }

  if (mode === 'fx_list') {
    const page = scene.page || 1;
    const total = scene.totalPages || 4;
    drawExchangeHeader(ctx, `💱 虚拟外汇市场 · 26大货币对 (第 ${page}/${total} 页)`, '支持1x~10000x杠杆多空双向交易 | 30秒Tick极速刷新', accent);

    const pairs = scene.pairs || [];
    pairs.forEach((p, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = 50 + col * 555;
      const y = 120 + row * 165;

      roundedRect(ctx, x, y, 540, 150, 8);
      ctx.fillStyle = '#1e293b';
      ctx.fill();
      const isUp = (p.changePercent || 0) >= 0;
      ctx.strokeStyle = isUp ? 'rgba(45, 226, 150, 0.4)' : 'rgba(239, 68, 68, 0.4)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 18px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(p.code + '  ' + p.name, x + 20, y + 34);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText('点差: ' + p.spread + '  |  掉期息: ' + ((p.swap || 0) * 100).toFixed(3) + '%/tick', x + 20, y + 60);

      ctx.fillStyle = isUp ? '#2de296' : '#ef4444';
      ctx.font = '700 24px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(String(p.currentPrice), x + 20, y + 98);

      roundedRect(ctx, x + 20, y + 112, 100, 24, 4);
      ctx.fillStyle = isUp ? 'rgba(45, 226, 150, 0.2)' : 'rgba(239, 68, 68, 0.2)';
      ctx.fill();

      ctx.fillStyle = isUp ? '#2de296' : '#ef4444';
      ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText((isUp ? '+' : '') + (p.changePercent || 0) + '%', x + 30, y + 128);

      if (p.sparkline && p.sparkline.length > 1) {
        drawSparkline(ctx, x + 340, y + 45, 170, 75, p.sparkline, isUp ? '#2de296' : '#ef4444');
      }
    });

    roundedRect(ctx, 40, 810, 1120, 55, 6);
    ctx.fillStyle = '#111827';
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`◀ 第 ${page} / ${total} 页 ▶   输入「.证券 外汇 ${page < total ? page + 1 : 1}」翻页，或点击下方按钮快捷操作`, 64, 843);
    return;
  }

  if (mode === 'stock_list') {
    const page = scene.page || 1;
    const total = scene.totalPages || 4;
    drawExchangeHeader(ctx, `📈 虚拟股票大盘 · 行业精选 (第 ${page}/${total} 页)`, '30~50只动态股票 | 支持现货买卖、IPO申购与*ST破产退市', accent);

    const stocks = scene.stocks || [];
    stocks.forEach((s, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const x = 50 + col * 370;
      const y = 115 + row * 220;

      roundedRect(ctx, x, y, 355, 205, 8);
      ctx.fillStyle = '#1e293b';
      ctx.fill();
      const isUp = (s.changePercent || 0) >= 0;
      ctx.strokeStyle = s.isST ? '#ef4444' : (s.sector === 'IPO' ? '#facc15' : '#475569');
      ctx.lineWidth = s.isST || s.sector === 'IPO' ? 1.5 : 1;
      ctx.stroke();

      // Sector tag
      roundedRect(ctx, x + 16, y + 16, 56, 22, 4);
      ctx.fillStyle = s.isST ? 'rgba(239, 68, 68, 0.25)' : (s.sector === 'IPO' ? 'rgba(250, 204, 21, 0.25)' : 'rgba(56, 189, 248, 0.2)');
      ctx.fill();
      ctx.fillStyle = s.isST ? '#ef4444' : (s.sector === 'IPO' ? '#facc15' : '#38bdf8');
      ctx.font = '700 11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(s.sector, x + 24, y + 31);

      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(s.name + ' (' + s.code + ')', x + 82, y + 32);

      ctx.fillStyle = isUp ? '#2de296' : '#ef4444';
      ctx.font = '700 22px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(s.price.toFixed(2) + ' 币', x + 16, y + 70);

      ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText((isUp ? '+' : '') + (s.changePercent || 0) + '%', x + 16, y + 94);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText('市盈率: ' + (s.pe || 0) + '  |  每股收益: ' + (s.eps || 0), x + 16, y + 120);

      ctx.fillStyle = '#64748b';
      ctx.font = '500 11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      const desc = (s.desc || '').slice(0, 18);
      ctx.fillText(desc + (s.desc && s.desc.length > 18 ? '...' : ''), x + 16, y + 142);

      if (s.sparkline && s.sparkline.length > 1) {
        drawSparkline(ctx, x + 200, y + 60, 135, 75, s.sparkline, isUp ? '#2de296' : '#ef4444');
      }

      ctx.fillStyle = '#38bdf8';
      ctx.font = '600 11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`.证券 买入 ${s.code} 100`, x + 16, y + 185);
    });

    roundedRect(ctx, 40, 810, 1120, 55, 6);
    ctx.fillStyle = '#111827';
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`◀ 第 ${page} / ${total} 页 ▶   输入「.证券 股市 ${page < total ? page + 1 : 1}」翻页，输入「.证券 买入 <代码> <股数>」下单交易`, 64, 843);
    return;
  }

  if (mode === 'currency_card') {
    const c = scene.currency || {};
    drawExchangeHeader(ctx, `🏛️ 虚拟货币档案 · ${c.name} (${c.code})`, `${c.issuer} | 评级: ${c.rating}`, accent);

    roundedRect(ctx, 50, 120, 1100, 680, 10);
    ctx.fillStyle = '#111827';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Emblem box
    roundedRect(ctx, 80, 150, 150, 150, 10);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 48px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(c.code ? c.code.slice(0, 3) : 'FX', 105, 240);

    // Meta details
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 26px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(c.name + ' (' + (c.enName || '') + ')', 260, 190);

    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('【' + (c.tag || '主权外汇') + '】  发行机构: ' + (c.issuer || '未知央行'), 260, 225);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('信用评级: ' + (c.rating || 'A') + '    基准年化利率: ' + (((c.baseInterestRate || 0) * 100).toFixed(1)) + '%', 260, 260);
    ctx.fillText('波动评级: ' + '★'.repeat(c.volatilityRating || 3) + '☆'.repeat(5 - (c.volatilityRating || 3)), 260, 288);

    // Anchor reserve box
    roundedRect(ctx, 80, 330, 1040, 90, 8);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#facc15';
    ctx.stroke();

    ctx.fillStyle = '#facc15';
    ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('🛡️ 资产价值锚定物 (Anchor Reserves):', 105, 362);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '500 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(c.anchor || '全星系综合信贷担保', 105, 395);

    // Lore Description box
    roundedRect(ctx, 80, 445, 1040, 260, 8);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('📖 世界观设定背景与实操特征 (Lore & Market Dynamics):', 105, 480);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    const lines = [];
    let cur = '';
    const desc = c.desc || '';
    for (let i = 0; i < desc.length; i++) {
      cur += desc[i];
      if (cur.length >= 38) {
        lines.push(cur);
        cur = '';
      }
    }
    if (cur) lines.push(cur);

    lines.forEach((l, idx) => {
      ctx.fillText(l, 105, 520 + idx * 30);
    });

    ctx.fillStyle = '#64748b';
    ctx.font = '500 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('💡 输入「.证券 开仓 <包含此币的货币对> 做多/做空 10 1000」直接开立合约', 80, 830);
    return;
  }

  if (mode === 'position_hud') {
    drawExchangeHeader(ctx, `💼 交易员驾驶舱 · ${scene.name || '玩家'} 的持仓资产`, '维持保证金监控 | 实时多空浮盈浮亏 | 穿仓风控', accent);

    const sanity = scene.sanity || { bpm: 62, status: '【心平气和】', emoji: '☕', desc: '双手离开键盘，正在细细品尝一杯红茶。' };
    roundedRect(ctx, 40, 115, 1120, 80, 8);
    ctx.fillStyle = sanity.bpm >= 140 ? 'rgba(239, 68, 68, 0.18)' : 'rgba(30, 41, 59, 0.7)';
    ctx.fill();
    ctx.strokeStyle = sanity.bpm >= 140 ? '#ef4444' : '#38bdf8';
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 20px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`🩺 久留美心电图: ${sanity.bpm} bpm  ${sanity.emoji} ${sanity.status}`, 65, 150);

    ctx.fillStyle = sanity.bpm >= 140 ? '#fca5a5' : '#94a3b8';
    ctx.font = '500 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('“' + sanity.desc + '”', 65, 175);

    // Positions table
    roundedRect(ctx, 40, 210, 1120, 580, 10);
    ctx.fillStyle = '#111827';
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    const liquidatedList = scene.liquidatedList || [];
    const positions = scene.positions || [];

    if (liquidatedList.length > 0) {
      ctx.fillStyle = '#ef4444';
      ctx.font = '700 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`【🚨 强平处决记录 · 保证金耗尽 / 穿仓赤字 (${liquidatedList.length}笔)】`, 60, 240);

      liquidatedList.slice(0, 6).forEach((pos, idx) => {
        const py = 265 + idx * 75;
        roundedRect(ctx, 60, py, 1080, 65, 6);
        ctx.fillStyle = 'rgba(239, 68, 68, 0.12)';
        ctx.fill();
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        const isDeficit = (pos.equity < 0) || (pos.deficit && pos.deficit > 0);
        const defAmount = pos.deficit || Math.abs(pos.equity || 0);

        ctx.fillStyle = '#fca5a5';
        ctx.font = '700 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(`${isDeficit ? '💀 穿仓违约' : '💥 强制斩仓'}  ${pos.pair}  ${pos.direction === 'long' ? '🟢 做多' : '🔴 做空'} (${pos.leverage || 10}x)`, 80, py + 28);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '500 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(`保证金: ${pos.margin} 币 | 开仓价: ${pos.openPrice} | 处决清算价: ${pos.currentPrice || pos.openPrice}`, 80, py + 50);

        if (pos.sparkline && pos.sparkline.length > 1) {
          drawSparkline(ctx, 550, py + 12, 260, 42, pos.sparkline, '#ef4444');
        }

        ctx.fillStyle = '#ef4444';
        ctx.font = '700 18px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(isDeficit ? `穿仓 -${defAmount} 币` : `净值 ${pos.equity || 0} 币`, 850, py + 34);

        ctx.fillStyle = '#f87171';
        ctx.font = '600 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(isDeficit ? '已转入个人真实负债' : '维持保证金跌破30%强平', 850, py + 52);
      });
    } else if (!positions.length) {
      ctx.fillStyle = '#64748b';
      ctx.font = '500 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText('暂无任何活动外汇持仓，点击下方按钮或发送「.证券 开仓」建立新仓位。', 60, 285);
      ctx.fillText('若持有股票资产，请发送「.股票 持仓」查看专属股票走势折线图与盈亏看板。', 60, 315);
    } else {
      positions.slice(0, 6).forEach((pos, idx) => {
        const py = 265 + idx * 75;
        roundedRect(ctx, 60, py, 1080, 65, 6);
        ctx.fillStyle = '#1e293b';
        ctx.fill();
        const pnl = pos.pnl != null ? pos.pnl : (pos.unrealizedPnl || 0);
        const pnlUp = pnl >= 0;
        const pair = pos.pair || pos.symbol || '';
        const direction = pos.direction || pos.side || 'long';
        ctx.strokeStyle = pnlUp ? 'rgba(45, 226, 150, 0.4)' : 'rgba(239, 68, 68, 0.4)';
        ctx.stroke();

        ctx.fillStyle = '#f8fafc';
        ctx.font = '700 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(`#${pos.id}  ${pair}  ${direction === 'long' ? '🟢 做多' : '🔴 做空'} (${pos.leverage || 10}x)`, 80, py + 28);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '500 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        const chg = pos.changePercent != null ? ` (${pos.changePercent >= 0 ? '+' : ''}${pos.changePercent}%)` : '';
        ctx.fillText(`保证金: ${pos.margin} 币 | 开仓价: ${pos.openPrice} | 现价: ${pos.currentPrice || pos.openPrice}${chg}`, 80, py + 50);

        if (pos.sparkline && pos.sparkline.length > 1) {
          drawSparkline(ctx, 550, py + 12, 260, 42, pos.sparkline, pnlUp ? '#2de296' : '#ef4444');
        }

        ctx.fillStyle = pnlUp ? '#2de296' : '#ef4444';
        ctx.font = '700 18px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        const pnlSign = pnlUp ? '+' : '-';
        ctx.fillText(`${pnlSign}${Math.abs(pnl).toLocaleString('en-US')} 币`, 850, py + 34);

        const mlVal = pos.marginLevel != null ? (typeof pos.marginLevel === 'number' ? `${pos.marginLevel}%` : String(pos.marginLevel)) : '100%';
        const mlNum = parseFloat(mlVal) || 100;
        ctx.fillStyle = mlNum <= 50 ? '#ef4444' : (mlNum <= 80 ? '#facc15' : '#2de296');
        ctx.font = '600 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(`维持率: ${mlVal}`, 850, py + 52);
      });
    }

    roundedRect(ctx, 40, 810, 1120, 55, 6);
    ctx.fillStyle = '#111827';
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('💡 输入「.证券 平仓 全部」一键逃生平仓  |  输入「.股票 持仓」查看股票持仓折线图  |  输入「.证券 还款」偿还穿仓赤字', 64, 843);
    return;
  }

  if (mode === 'stock_holdings') {
    const totalMarketValue = scene.totalMarketValue != null ? scene.totalMarketValue : (scene.summary?.totalMarketVal ?? scene.summary?.totalMarketValue ?? 0);
    const totalCost = scene.totalCost != null ? scene.totalCost : (scene.summary?.totalCost ?? 0);
    const totalPnL = scene.totalPnL != null ? scene.totalPnL : (scene.summary?.totalPnL ?? scene.summary?.totalPnl ?? 0);
    let totalPnLPercent = scene.totalPnLPercent != null ? scene.totalPnLPercent : (scene.summary?.totalPnLPercent ?? scene.summary?.pnlRate ?? 0);
    if (typeof totalPnLPercent === 'string') totalPnLPercent = totalPnLPercent.replace(/^[+-]/, '').replace('%', '');
    const coins = scene.coins != null ? scene.coins : (scene.summary?.balance ?? scene.user?.coins ?? 0);
    const isTotalUp = Number(totalPnL) >= 0;
    const pnlColor = isTotalUp ? '#2de296' : '#ef4444';
    const pnlSign = isTotalUp ? '+' : '-';
    const userName = scene.name || scene.user?.name || '玩家';

    drawExchangeHeader(ctx, `💼 股票持仓驾驶舱 · ${userName} 的股票资产`, '现货股票投资组合 | 走势折线图 | 均价成本与实时盈亏监控', accent);

    // 4 Top Metric Cards (y: 115, height: 85)
    const metrics = [
      { label: '总持股市值', val: `${Number(totalMarketValue).toLocaleString('en-US')} 币`, col: '#38bdf8' },
      { label: '累计持仓成本', val: `${Number(totalCost).toLocaleString('en-US')} 币`, col: '#facc15' },
      { label: '浮动盈亏总计', val: `${pnlSign}${Math.abs(Number(totalPnL)).toLocaleString('en-US')} 币 (${pnlSign}${Math.abs(Number(totalPnLPercent))}%)`, col: pnlColor },
      { label: '可用现金余额', val: `${Number(coins).toLocaleString('en-US')} 币`, col: '#2de296' }
    ];

    metrics.forEach((m, idx) => {
      const mx = 40 + idx * 285;
      roundedRect(ctx, mx, 115, 265, 85, 8);
      ctx.fillStyle = '#111827';
      ctx.fill();
      ctx.strokeStyle = idx === 2 ? pnlColor : '#334155';
      ctx.lineWidth = idx === 2 ? 1.5 : 1;
      ctx.stroke();

      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(m.label, mx + 18, 142);

      ctx.fillStyle = m.col;
      ctx.font = '700 18px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(m.val, mx + 18, 175);
    });

    // Holdings list container (y: 215, height: 580)
    roundedRect(ctx, 40, 215, 1120, 580, 10);
    ctx.fillStyle = '#111827';
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1;
    ctx.stroke();

    const holdings = scene.holdings || [];
    if (!holdings.length) {
      // Empty state
      ctx.fillStyle = '#64748b';
      ctx.font = '700 22px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText('📭 当前未持有任何股票头寸', 430, 420);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText('发送「.股票」查看大盘股票池，发送「.股票 买入 <代码> <股数>」开始建仓交易', 320, 465);
      ctx.fillText('或发送「.股票 申购 <代码> <金额>」参与即将上市的新股IPO摇号', 360, 498);
    } else {
      ctx.fillStyle = '#38bdf8';
      ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`📊 持仓股票明细 (${holdings.length}只标的) · 走势折线图与浮动盈亏`, 65, 245);

      const maxItems = 5;
      holdings.slice(0, maxItems).forEach((h, idx) => {
        const hy = 260 + idx * 98;
        const currentPrice = Number(h.currentPrice || 0);
        const avgCost = Number(h.avgCost || 0);
        const shares = Number(h.shares || 0);
        const marketVal = h.marketVal != null ? Number(h.marketVal) : Math.floor(currentPrice * shares);
        const floatPnL = h.floatPnL != null ? Number(h.floatPnL) : (h.pnl != null ? Number(h.pnl) : marketVal - Math.floor(avgCost * shares));
        let floatPnLPercent = h.floatPnLPercent != null ? h.floatPnLPercent : (h.pnlRate != null ? h.pnlRate : (avgCost > 0 ? (((currentPrice - avgCost) / avgCost) * 100).toFixed(2) : '0.00'));
        if (typeof floatPnLPercent === 'string') floatPnLPercent = floatPnLPercent.replace(/^[+-]/, '').replace('%', '');

        const hUp = floatPnL >= 0;
        const hColor = hUp ? '#2de296' : '#ef4444';
        const hSign = hUp ? '+' : '-';
        const chgUp = (h.changePercent || 0) >= 0;
        const chgColor = chgUp ? '#2de296' : '#ef4444';

        roundedRect(ctx, 60, hy, 1080, 90, 8);
        ctx.fillStyle = '#1e293b';
        ctx.fill();
        ctx.strokeStyle = h.isST ? '#ef4444' : (hUp ? 'rgba(45, 226, 150, 0.35)' : 'rgba(239, 68, 68, 0.35)');
        ctx.lineWidth = 1;
        ctx.stroke();

        // 1. Left: Sector badge & Stock Name & Code
        roundedRect(ctx, 76, hy + 16, 50, 22, 4);
        ctx.fillStyle = h.isST ? 'rgba(239, 68, 68, 0.25)' : 'rgba(56, 189, 248, 0.2)';
        ctx.fill();
        ctx.fillStyle = h.isST ? '#ef4444' : '#38bdf8';
        ctx.font = '700 11px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(h.sector || '主板', 84, hy + 31);

        ctx.fillStyle = '#f8fafc';
        ctx.font = '700 18px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(`${h.name} (${h.code})`, 136, hy + 33);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '500 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(`现价: ${currentPrice.toFixed(2)} 币`, 76, hy + 62);

        ctx.fillStyle = chgColor;
        ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(`(${chgUp ? '+' : ''}${h.changePercent}%)`, 185, hy + 62);

        // 2. Center-Left: Holding Shares, Avg Cost & Total Market Value
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '600 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(`持仓: ${shares.toLocaleString('en-US')} 股`, 280, hy + 33);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '500 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(`成本: ${avgCost.toFixed(2)} 币`, 280, hy + 60);
        ctx.fillText(`市值: ${marketVal.toLocaleString('en-US')} 币`, 390, hy + 60);

        // 3. Center: Sparkline Trend Line Chart (折线图)
        if (h.sparkline && h.sparkline.length > 1) {
          drawSparkline(ctx, 530, hy + 18, 270, 56, h.sparkline, chgColor);

          ctx.fillStyle = '#64748b';
          ctx.font = '500 10px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
          ctx.fillText('走势折线图 (近20Tick)', 530, hy + 13);
        }

        // 4. Right: Floating PnL & Action hint
        ctx.fillStyle = hColor;
        ctx.font = '700 20px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        const absPnL = Math.abs(Number(floatPnL));
        const absPnLRate = Math.abs(Number(floatPnLPercent));
        ctx.fillText(`${hSign}${absPnL.toLocaleString('en-US')} 币`, 825, hy + 38);

        ctx.font = '600 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(`(${hSign}${absPnLRate}%)`, 825, hy + 62);

        // Action button badge on right edge
        roundedRect(ctx, 975, hy + 26, 140, 38, 6);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.15)';
        ctx.fill();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = '#38bdf8';
        ctx.font = '700 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
        ctx.fillText(`.股票 卖出 ${h.code}`, 988, hy + 50);
      });
    }

    // Bottom command bar
    roundedRect(ctx, 40, 810, 1120, 55, 6);
    ctx.fillStyle = '#111827';
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('💡 输入「.股票 卖出 <代码> <股数>」卖出变现  |  输入「.股票 买入 <代码> <股数>」买入建仓  |  输入「.股票」查看大盘', 64, 843);
    return;
  }

  if (mode === 'tutorial') {
    const ch = scene.chapter || 1;
    drawExchangeHeader(ctx, `📖 韭菜自救全书 · 第 ${ch}/4 章`, '全网最具现实教育意义的金融实战科普', accent);

    roundedRect(ctx, 50, 120, 1100, 680, 10);
    ctx.fillStyle = '#111827';
    ctx.fill();
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const titles = [
      '第一章：《FX外汇速成：如何用1000块撬动宇宙》',
      '第二章：《魔鬼的翅膀：杠杆机制与久留美式爆仓》',
      '第三章：《血色处决：跳空穿仓、真实负债与好感暴跌》',
      '第四章：《股市淘金术：IPO打新暴富与*ST退市废纸》'
    ];

    ctx.fillStyle = '#facc15';
    ctx.font = '700 22px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(titles[ch - 1] || titles[0], 80, 165);

    const contents = [
      [
        '• 什么是双向博弈？不仅看涨能赚钱，看跌同样能赚钱！做多(Long)在汇率上涨时获利，做空(Short)在汇率暴跌时大赚！',
        '• 基础货币与报价货币：以 MUC/ARK 为例，MUC是基础货币，ARK是计价货币。买入表示用ARK换取MUC。',
        '• 点差（Spread）：买入价(Ask)与卖出价(Bid)之间的极小差额，这是做市商撮合收取的正常交易成本。',
        '• 掉期利息（Swap）：持有高息货币（如年化18.5%的海珀元），每30秒Tick系统自动发放利息收益！'
      ],
      [
        '• 杠杆放大镜：1,000 保证金挂 100 倍杠杆 = 实际在市场上操作价值 100,000 币的巨额合约！',
        '• 顺风顺水：行情顺向波动 1%，你的本金直接翻倍（+100%收益率）！',
        '• 致命死扛：行情反向波动 1%，你的全部保证金瞬间烧光！',
        '• 维持保证金率：低于 80% 心律失常胃痛；跌破 30% 触发系统无情市价强平！',
        '• 严禁赌徒倍投摊平：亏损时加仓摊平只会让下一次微小震荡彻底毁灭所有头寸。'
      ],
      [
        '• 什么是跳空穿仓？当发生突发黑天鹅大事件时，汇率断崖式跳水，强平线直接被跳过！',
        '• 真实负债入账：穿仓产生的赤字负债绝不免除，直接记入个人档案负数！',
        '• 好感度毁灭性扣除：按穿仓金额的 5% 严厉重扣好感，触发骰娘绝情断交冷酷台词！',
        '• 借款信用锁死：只要有穿仓负债未清偿，立即冻结借款额度，禁止借一分钱！',
        '• 实业强制抵扣：在庄园卖菜、在工业流水线卖出的货款，优先扣押强制抵偿交易所负债！'
      ],
      [
        '• 现货股票 vs 外汇合约：股票属于资产所有权，无爆仓归零风险，适合中长线潜伏。',
        '• 抢购打新（IPO）：关注首页【⚡ 即将IPO】新股，申购冻资摇号，开盘首日最高可翻300%！',
        '• 警惕 *ST 死亡地雷：连续巨额亏损的公司会被戴帽 *ST，若无重组自救，将直接摘牌退市清算！',
        '• 破产清偿残值：退市股票直接作废，持股按微薄清偿残值结算，谨防踩雷变成废纸！'
      ]
    ];

    const currentLines = contents[ch - 1] || contents[0];
    currentLines.forEach((l, idx) => {
      ctx.fillStyle = '#f8fafc';
      ctx.font = '500 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(l, 80, 225 + idx * 80);
    });

    roundedRect(ctx, 40, 810, 1120, 55, 6);
    ctx.fillStyle = '#111827';
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`◀ 第 ${ch} / 4 章 ▶   输入「.证券 教程 ${ch < 4 ? ch + 1 : 1}」翻篇学习，敬畏市场，理性投资！`, 64, 843);
    return;
  }

  if (mode === 'stock_card') {
    const s = scene.stock || {};
    const holding = scene.holding || null;
    const isUp = (s.changePercent || 0) >= 0;
    const chgCol = isUp ? '#2de296' : '#ef4444';
    drawExchangeHeader(ctx, `📈 个股研报 · ${s.name || '上市公司'} (${s.code || ''})`, `所属板块: ${s.sector || '主板'} | 评级: ${s.isST ? '退市风险警示' : (s.sector === 'IPO' ? '新股申购' : '机构增持')}`, accent);

    // Left card: Quote & Fundamentals
    roundedRect(ctx, 40, 115, 420, 680, 10);
    ctx.fillStyle = '#111827';
    ctx.fill();
    ctx.strokeStyle = s.isST ? '#ef4444' : (s.sector === 'IPO' ? '#facc15' : '#38bdf8');
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Sector tag
    roundedRect(ctx, 65, 140, 70, 26, 4);
    ctx.fillStyle = s.isST ? 'rgba(239, 68, 68, 0.25)' : (s.sector === 'IPO' ? 'rgba(250, 204, 21, 0.25)' : 'rgba(56, 189, 248, 0.2)');
    ctx.fill();
    ctx.fillStyle = s.isST ? '#ef4444' : (s.sector === 'IPO' ? '#facc15' : '#38bdf8');
    ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(s.sector || '主板', 75, 158);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 24px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(s.name || '', 150, 160);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`代码: ${s.code || ''}`, 65, 200);

    ctx.fillStyle = chgCol;
    ctx.font = '700 36px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText((s.price ? s.price.toFixed(2) : '0.00') + ' 币', 65, 255);

    ctx.font = '700 18px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText((isUp ? '+' : '') + (s.changePercent || 0) + '%', 65, 290);

    // Fundamentals Box
    roundedRect(ctx, 65, 320, 370, 180, 8);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.stroke();

    const fundamentals = [
      { label: '市盈率 (P/E)', val: s.pe ? s.pe.toFixed(1) : '--' },
      { label: '每股收益 (EPS)', val: s.eps ? s.eps.toFixed(2) + ' 币' : '--' },
      { label: '发行价 / 锚定价', val: (s.issuePrice ? s.issuePrice.toFixed(2) : s.price ? s.price.toFixed(2) : '--') + ' 币' },
      { label: '板块热度评级', val: s.isST ? '⚠️ 极高风险' : '★ ★ ★ ★ ☆' }
    ];

    fundamentals.forEach((item, idx) => {
      const fy = 350 + idx * 38;
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(item.label, 85, fy);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(item.val, 300, fy);
    });

    if (s.sparkline && s.sparkline.length > 1) {
      drawSparkline(ctx, 65, 520, 370, 120, s.sparkline, chgCol);
    }

    ctx.fillStyle = '#38bdf8';
    ctx.font = '600 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`⚡ 快捷指令: .证券 买入 ${s.code || '6001'} 100`, 65, 760);

    // Right card: Player Holding & Corporate Profile
    roundedRect(ctx, 480, 115, 680, 680, 10);
    ctx.fillStyle = '#111827';
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.stroke();

    // Sub-card 1: Player Position Status
    roundedRect(ctx, 505, 140, 630, 140, 8);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = holding && holding.shares > 0 ? '#6366f1' : '#334155';
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('💼 我的持股现状 (Player Portfolio)', 525, 170);

    if (holding && holding.shares > 0) {
      const currentVal = Math.floor(holding.shares * (s.price || 0));
      const costVal = Math.floor(holding.shares * (holding.avgCost || 0));
      const floatPnL = currentVal - costVal;
      const floatPnLPercent = costVal > 0 ? ((floatPnL / costVal) * 100).toFixed(2) : 0;
      const pUp = floatPnL >= 0;

      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`持仓数量: ${holding.shares} 股   |   持仓均价: ${holding.avgCost} 币/股`, 525, 205);
      ctx.fillText(`持仓市值: ${currentVal} 币   |   投资成本: ${costVal} 币`, 525, 230);

      ctx.fillStyle = pUp ? '#2de296' : '#ef4444';
      ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(`浮动盈亏: ${pUp ? '+' : ''}${floatPnL} 币 (${pUp ? '+' : ''}${floatPnLPercent}%)`, 525, 258);
    } else {
      ctx.fillStyle = '#64748b';
      ctx.font = '500 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText('当前未持有该股票头寸。发送「.证券 买入 ' + (s.code || '6001') + ' <股数>」建仓。', 525, 215);
    }

    // Sub-card 2: Corporate Dossier & Lore
    roundedRect(ctx, 505, 305, 630, 465, 8);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('🏢 企业主营业务与基本面研报 (Corporate Dossier)', 525, 335);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    const sDesc = s.desc || '全星系高科技重工企业，具备先进的工业研发能力与稳定的现金流。';
    const dLines = wrapLine(ctx, sDesc, 590);
    dLines.slice(0, 6).forEach((line, i) => {
      ctx.fillText(line, 525, 370 + i * 26);
    });

    // Risk Warning box
    roundedRect(ctx, 525, 540, 590, 120, 6);
    ctx.fillStyle = s.isST ? 'rgba(239, 68, 68, 0.15)' : 'rgba(30, 41, 59, 0.8)';
    ctx.fill();
    ctx.strokeStyle = s.isST ? '#ef4444' : '#64748b';
    ctx.stroke();

    ctx.fillStyle = s.isST ? '#ef4444' : '#facc15';
    ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(s.isST ? '🚨 *ST 退市清算风险警示' : '💡 交易所投资风控提示', 545, 570);

    ctx.fillStyle = s.isST ? '#fca5a5' : '#94a3b8';
    ctx.font = '500 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    const riskText = s.isST
      ? '该股票已被冠以 *ST 警示！若无法通过资产重组实现盈利，将直接触发摘牌退市清算，持股市值将面临全额归零风险！'
      : '股票现货交易采用全额保证金机制，无强制平仓穿仓风险，适合中长线潜伏。入市有风险，投资需谨慎。';
    const rLines = wrapLine(ctx, riskText, 550);
    rLines.slice(0, 3).forEach((line, i) => {
      ctx.fillText(line, 545, 600 + i * 22);
    });

    ctx.fillStyle = '#64748b';
    ctx.font = '500 12px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('💡 输入「.证券 卖出 ' + (s.code || '6001') + ' <股数>」卖出变现  |  输入「.证券 股市」返回股票大盘', 525, 730);

    // Bottom Bar
    roundedRect(ctx, 40, 810, 1120, 55, 6);
    ctx.fillStyle = '#111827';
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText('💡 输入「.证券 买入 ' + (s.code || '6001') + ' 100」建仓  |  输入「.证券 卖出 ' + (s.code || '6001') + ' 全部」变现  |  输入「.证券 持仓」查看资产', 64, 843);
    return;
  }

  if (mode === 'trade_result') {
    const tType = scene.tradeType || 'fx_close';
    const isLiquidation = tType === 'fx_liquidation';
    const isDeficit = isLiquidation && ((scene.totalDeficit || 0) > 0 || scene.isDeficit);
    const evalData = scene.evaluation || (isLiquidation
      ? { badge: isDeficit ? '💀【绝情穿仓·倾家荡产】' : '💥【强制平仓·血本无归】', rating: isDeficit ? '💀' : 'E', comment: '持仓保证金跌破风控底线，系统强制平仓结算。' }
      : { badge: '✨【落袋为安】', rating: 'A', comment: '交易已顺利执行完成。' });
    const isWin = isLiquidation ? false : (tType === 'stock_buy' ? true : (tType === 'stock_sell' ? (scene.realizedPnL || 0) >= 0 : (scene.totalRealized || 0) >= 0));
    const heroColor = tType === 'stock_buy' ? '#38bdf8' : (isWin ? '#2de296' : '#ef4444');

    drawExchangeHeader(ctx, view.title || '交易战报 · 最终战果结算', view.subtitle || '操盘评价与收益核算', heroColor);

    // Top Evaluation Hero Banner
    roundedRect(ctx, 40, 115, 1120, 95, 10);
    ctx.fillStyle = '#111827';
    ctx.fill();
    ctx.strokeStyle = heroColor;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Rating Badge (Top Right)
    roundedRect(ctx, 1025, 125, 110, 75, 8);
    ctx.fillStyle = isWin ? 'rgba(45, 226, 150, 0.15)' : 'rgba(239, 68, 68, 0.15)';
    ctx.fill();
    ctx.strokeStyle = heroColor;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const ratingText = String(evalData.rating || (isDeficit ? '💀' : (isWin ? 'A' : 'E')));
    ctx.fillStyle = heroColor;
    ctx.font = ratingText.length > 2 ? '900 20px "Segoe UI Emoji", "Microsoft YaHei", sans-serif' : '900 32px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(ratingText, 1080, ratingText.length > 2 ? 168 : 172);
    ctx.textAlign = 'left';

    // Badge Title & Commentary
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 24px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(evalData.badge || '✨ 交易战报', 65, 150);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(`“${evalData.comment}”`, 65, 182);

    // 3 Metric Cards (y: 222 ~ 316)
    let card1 = { label: '初始投入', val: '0 币', col: '#38bdf8' };
    let card2 = { label: '结清返还', val: '0 币', col: '#facc15' };
    let card3 = { label: '实现战果', val: '0 币', col: heroColor };

    const fmt = (n) => Number(n || 0).toLocaleString('en-US');

    if (tType === 'fx_close') {
      const pnlSign = (scene.totalRealized || 0) >= 0 ? '+' : '';
      card1 = { label: '投入保证金', val: fmt(scene.totalMargin) + ' 币', col: '#38bdf8' };
      card2 = { label: '结清本息返还', val: fmt(scene.totalReturned) + ' 币', col: '#facc15' };
      card3 = { label: '最终战果 (净盈亏)', val: `${pnlSign}${fmt(scene.totalRealized)} 币 (${pnlSign}${scene.roiPercent || 0}%)`, col: heroColor };
    } else if (tType === 'fx_liquidation') {
      card1 = { label: '爆仓保证金', val: fmt(scene.totalMargin) + ' 币', col: '#38bdf8' };
      card2 = { label: isDeficit ? '结清残值 (穿仓归零)' : '结清残存返还', val: fmt(scene.totalReturned || 0) + ' 币', col: isDeficit ? '#94a3b8' : '#facc15' };
      card3 = {
        label: isDeficit ? '💀 跳空穿仓赤字' : '💥 强制平仓净亏',
        val: isDeficit ? `-${fmt(scene.totalDeficit)} 币 (-${scene.roiPercent || 100}%)` : `-${fmt(Math.abs(scene.totalLoss || scene.totalRealized || scene.totalMargin || 0))} 币 (-${scene.roiPercent || 100}%)`,
        col: '#ef4444'
      };
    } else if (tType === 'stock_sell') {
      const pnlSign = (scene.realizedPnL || 0) >= 0 ? '+' : '';
      card1 = { label: '初始持仓成本', val: fmt(scene.costBasis) + ' 币', col: '#38bdf8' };
      card2 = { label: '变现入账现金', val: fmt(scene.totalProceeds) + ' 币', col: '#facc15' };
      card3 = { label: '最终战果 (净盈亏)', val: `${pnlSign}${fmt(scene.realizedPnL)} 币 (${pnlSign}${scene.pnlPercent || 0}%)`, col: heroColor };
    } else if (tType === 'stock_buy') {
      card1 = { label: '成交单价', val: (scene.stock ? scene.stock.price : 0) + ' 币/股', col: '#38bdf8' };
      card2 = { label: '建仓总耗资', val: fmt(scene.totalCost) + ' 币', col: '#facc15' };
      card3 = { label: '摊薄后新均价', val: (scene.newAvgCost || 0) + ' 币/股', col: '#2de296' };
    }

    [card1, card2, card3].forEach((c, idx) => {
      const cx = 40 + idx * 385;
      roundedRect(ctx, cx, 222, 350, 94, 8);
      ctx.fillStyle = '#111827';
      ctx.fill();
      ctx.strokeStyle = idx === 2 && isLiquidation ? '#ef4444' : '#334155';
      ctx.lineWidth = idx === 2 && isLiquidation ? 1.5 : 1;
      ctx.stroke();

      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 13px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(c.label, cx + 20, 250);

      ctx.fillStyle = c.col;
      ctx.font = '700 22px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(c.val, cx + 20, 290);
    });

    // Detail Ledger Container (y: 328 ~ 796, height: 468)
    roundedRect(ctx, 40, 328, 1120, 468, 10);
    ctx.fillStyle = '#111827';
    ctx.fill();
    ctx.strokeStyle = isLiquidation ? (isDeficit ? 'rgba(239, 68, 68, 0.45)' : '#475569') : '#475569';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = isLiquidation ? '#f87171' : '#38bdf8';
    ctx.font = '700 16px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    ctx.fillText(isLiquidation ? '🚨 强平处决与损失明细 (Liquidation & Deficit Dossier)' : '📋 战果核算与执行明细 (Execution & Settlement Dossier)', 65, 358);

    const lines = view.lines || [];
    lines.forEach((l, idx) => {
      const ly = 376 + idx * 66;
      roundedRect(ctx, 65, ly, 1070, 54, 6);
      ctx.fillStyle = '#1e293b';
      ctx.fill();
      ctx.strokeStyle = isLiquidation
        ? (idx === 2 ? 'rgba(239, 68, 68, 0.7)' : (idx === 3 ? 'rgba(250, 204, 21, 0.4)' : '#334155'))
        : '#334155';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 15px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
      ctx.fillText(l, 85, ly + 33);
    });

    // Bottom Bar
    roundedRect(ctx, 40, 810, 1120, 55, 6);
    ctx.fillStyle = '#111827';
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 14px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
    const bottomHint = isLiquidation
      ? '💡 输入「.证券 还款」偿还穿仓赤字  |  输入「.证券 教程 3」查看穿仓风控与负债机制  |  输入「.证券」返回大厅'
      : '💡 输入「.证券 持仓」查阅在手资产  |  输入「.证券 股市」查阅股票行情  |  输入「.证券」返回交易大厅';
    ctx.fillText(bottomHint, 64, 843);
    return;
  }
}

const realtimeEvents=require('./realtime_events').createRealtime({server,
  authenticate:token=>getSessionFromRequest({url:'/api/realtime',headers:{'x-session-token':token}})||webGuests.verify(token),
  authorize:(subject,topic)=>{
    if(topic==='lobby')return true;
    if(topic==='estate')return !!subject && !subject.guest && estateProfiles.has(subject.playerId);
    if(!subject || !topic.startsWith('room:'))return false;
    const room=webRooms.get(topic.slice(5));
    return !!room && (room.players.some(p=>p.id===subject.playerId) || room.spectators.some(p=>p.id===subject.playerId));
  },
  read:(subject,topic,event)=>{
    if(topic==='estate'){
      const own=event.id===subject.playerId,replay=estateEngine.replayFor(subject.playerId,event),related=own||replay.length;
      return {...estateEngine.inspect(subject.playerId),event:{domain:related?event.domain||null:null,actorId:related?event.id:null,requestId:own?event.requestId:null,replay}};
    }
    if(topic==='lobby')return {ok:true,rooms:[...webRooms.values()].map(room=>({id:room.id,title:room.title,gameType:room.gameType,gameMode:room.gameMode,hostId:room.hostId,hostName:room.hostName,hasPassword:!!room.hasPassword,entryFee:room.entryFee||0,maxPlayers:room.maxPlayers,currentPlayers:room.players.length,spectatorsCount:room.spectators.length,turnTimeout:room.turnTimeout||30,status:room.status,createdAt:room.createdAt}))};
    const room=webRooms.get(topic.slice(5));if(!room)return {ok:false,error:'房间已关闭'};
    const id=subject.playerId,extra=webGamesRouter.sanitizeRoomGame(room,id),safe=webGamesRouter.publicRoom(room);
    const view=Object.values(extra)[0];if(view)safe.logs=view.logs || [];
    return {ok:true,room:safe,...extra,event:{actorId:event.actorId,gameType:event.gameType,replay:event.byViewer?.[id]||[]},...(room.bjGame?{bjState:blackjackEngine.sanitizeForClient(room.bjGame,id)}:{}),...(room.fkGame?{fkState:fourknifeEngine.sanitizeForClient(room.fkGame,id)}:{})};
  },
  execute:(subject,msg)=>{
    if(subject.guest)throw Error('游客只能参与练习房间，请登录后操作账户');
    if(['external','qqGame','account'].includes(msg.domain))throw Error('外部结算仅允许可信插件调用');
    return estateEngine.run(subject.playerId,msg.domain,msg.args,{requestId:msg.requestId});
  }
});
estateEngine.subscribe(event=>{
  if(event.domain==='recovery')for(const [token,session] of estateSessions)if(estateEngine.identityStatus(session.playerId)||(Number(session.identityEpoch)||0)!==estateEngine.sessionEpoch(session.playerId)){estateSessions.delete(token);realtimeEvents.revoke(token);}
  for(const owner of event.revokedOwners||[])for(const [token,session] of estateSessions)if(session.playerId===owner){estateSessions.delete(token);realtimeEvents.revoke(token);}
  for(const migration of event.migrations||[]){
    for(const [token,session] of estateSessions)if([migration.sourceId,migration.targetId].includes(session.playerId)){estateSessions.delete(token);realtimeEvents.revoke(token);}
    for(const [name,ticket] of estateTickets)if([migration.sourceId,migration.targetId].includes(ticket.playerId))estateTickets.delete(name);
  }
  if(event.migrations?.length)saveEstateSessionsToDisk();
  realtimeEvents.publish('estate',event).catch(error=>console.warn('[WS estate]',error.message));
  const changedRooms=[...new Set([...(event.renamedRooms||[]),...(event.restoredRooms||[])])];
  if(changedRooms.length){realtimeEvents.publish('lobby').catch(error=>console.warn('[WS lobby]',error.message));for(const roomId of changedRooms)realtimeEvents.publish('room:'+roomId,{}).catch(error=>console.warn('[WS room sync]',error.message));}
});
// Advance the original production/rental rules even when HTTP polling is idle.
// A tick also publishes changing public prices and countdowns as deltas.
let realtimeTickBusy=false;
const realtimeClockTimer=setInterval(async()=>{
  if(realtimeTickBusy)return;
  const viewers=realtimeEvents.subjects('estate');if(!viewers.length)return;
  realtimeTickBusy=true;
  try{for(const viewer of viewers)await estateEngine.run(viewer.playerId,null,[],{silentEvents:true});await realtimeEvents.publish('estate',{clock:true});}
  catch(error){console.warn('[WS clock]',error.message);}
  finally{realtimeTickBusy=false;}
},5000);
realtimeClockTimer.unref();server.on('close',()=>{clearInterval(realtimeClockTimer);clearInterval(estateFinanceTimer);});
module.exports = {
  webGuests,webRooms,webGameStore,
  renderView,
  normalizeView,
  normalizeFishingCardTable,
  drawFishingCardTable,
  drawFourKnifeTable,
  normalizeSlotScene,
  drawSlotSymbol,
  drawSlotFrame,
  renderSlotGif,
  normalizeCthulhudleScene,
  drawCthulhudleScene,
  drawEstateHubScene,
  drawFarmScene,
  drawRanchScene,
  drawEstateScene,
  drawMarketScene,
  drawSecurityScene,
  drawSeedStoreScene,
  drawCubStoreScene,
  drawBuildingStoreScene,
  drawStealRadarScene,
  drawWarehouseScene,
  drawIndustryWarehouseScene,
  normalizeHelpScene,
  drawHelpScene,
  drawIndustryPreviewFrame,
  renderIndustryPreviewGif,
  estateEngine, realtimeEvents,
  estateTickets,
  estateSessions,
  estateProfiles,
  executeEstateAction,
  drawExchangeScene,
  server
};
