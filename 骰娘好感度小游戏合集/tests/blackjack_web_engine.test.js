const assert = require('assert');
const { describe, it } = require('node:test');
const {
  createBlackjackGame,
  initRound,
  drawCard,
  playTrump,
  checkBotDecision,
  stepGame,
  sanitizeForClient,
  getOrCreateSingleGame
} = require('../renderer/blackjack_engine');

describe('生化危机7 21点 Web 引擎全面测试', () => {
  it('应当能正确初始化单机对局（初始2张牌，第1张暗牌，第2张明牌）', () => {
    const game = createBlackjackGame({ p1Id: 'user_1', p1Name: '玩家一', isSingle: true });
    assert.strictEqual(game.p1.hand.length, 2);
    assert.strictEqual(game.p2.hand.length, 2);
    assert.strictEqual(game.deck.length, 7); // 11 - 4 = 7
    assert.strictEqual(game.target, 21);
    assert.strictEqual(game.p1.hp, 5);
    assert.strictEqual(game.p2.hp, 5);
    assert.strictEqual(game.phase, 'playing');
  });

  it('应当能正常执行抽牌操作并检测爆牌', () => {
    const game = createBlackjackGame({ p1Id: 'user_1', p1Name: '玩家一', isSingle: true });
    const beforeCount = game.p1.hand.length;
    const res = drawCard(game, game.p1, 'normal');
    assert.strictEqual(res.ok, true);
    assert.strictEqual(game.p1.hand.length, beforeCount + 1);
  });

  it('打出王牌【挑战24点】应当改变全局目标点数', () => {
    const game = createBlackjackGame({ p1Id: 'user_1', p1Name: '玩家一', isSingle: true });
    game.p1.trumps = ['挑战24点'];
    const res = playTrump(game, game.p1, '挑战24点');
    assert.strictEqual(res.ok, true);
    assert.strictEqual(game.target, 24);
  });

  it('打出王牌【退回】应当退回上一张明牌并解除爆牌', () => {
    const game = createBlackjackGame({ p1Id: 'user_1', p1Name: '玩家一', isSingle: true });
    game.p1.hand = [10, 11]; // 21点
    game.p1.lastDrawn = 11;
    game.deck = [1, 2, 3];
    game.p1.trumps = ['退回'];
    const res = playTrump(game, game.p1, '退回');
    assert.strictEqual(res.ok, true);
    assert.strictEqual(game.p1.hand.length, 1);
    assert.strictEqual(game.p1.hand[0], 10);
  });

  it('AI 能够在玩家停牌后自动决策', () => {
    const game = createBlackjackGame({ p1Id: 'user_1', p1Name: '玩家一', isSingle: true });
    game.p1.stand = true;
    checkBotDecision(game);
    // AI 应当执行了某种动作（抽牌或停牌）
    assert.strictEqual(game.logs.length > 1, true);
  });

  it('双方停牌后应当自动完成比点结算并扣血', () => {
    const game = createBlackjackGame({ p1Id: 'user_1', p1Name: '玩家一', isSingle: true });
    game.p1.hand = [10, 9]; // 19点
    game.p1.stand = true;
    game.p2.hand = [10, 10]; // 20点
    game.p2.stand = true;
    stepGame(game);
    assert.strictEqual(game.phase, 'settled');
    assert.strictEqual(game.p1.hp, 4); // p1输，扣1血
    assert.strictEqual(game.p2.hp, 5);
  });

  it('暗牌脱敏：对手看玩家第1张牌应当为 null', () => {
    const game = createBlackjackGame({ p1Id: 'user_1', p1Name: '玩家一', isSingle: true });
    const viewForP2 = sanitizeForClient(game, 'bot_dice_girl');
    assert.strictEqual(viewForP2.p1.hand[0], null); // 对手看暗牌为 null
    assert.strictEqual(typeof viewForP2.p1.hand[1], 'number'); // 明牌可见

    const viewForP1 = sanitizeForClient(game, 'user_1');
    assert.strictEqual(typeof viewForP1.p1.hand[0], 'number'); // 自己看暗牌可见
  });

  it('护盾王牌应当能将1点基础电击伤害完全抵消至0', () => {
    const game = createBlackjackGame({ p1Id: 'user_1', p1Name: '玩家一', isSingle: true });
    game.p1.hand = [10, 8]; // 18点
    game.p1.stand = true;
    game.p1.trumps = ['护盾'];
    playTrump(game, game.p1, '护盾');
    game.p1.stand = true;
    game.p2.hand = [10, 10]; // 20点
    game.p2.stand = true;
    stepGame(game);
    assert.strictEqual(game.phase, 'settled');
    assert.strictEqual(game.roundResult.damage, 0); // 护盾抵消至0
    assert.strictEqual(game.p1.hp, 5); // 伤害抵消，血量不扣
  });

  it('对局进行中对手是否爆牌对玩家绝对保密（脱敏为 false）', () => {
    const game = createBlackjackGame({ p1Id: 'user_1', p1Name: '玩家一', isSingle: true });
    game.p2.hand = [10, 11, 5]; // 26点，已经爆牌
    game.p2.busted = true;
    const viewForP1 = sanitizeForClient(game, 'user_1');
    assert.strictEqual(viewForP1.p2.busted, false, '未结算前对手爆牌必须脱敏为 false');
  });

  it('对手抽到王牌时日志对玩家脱敏，绝不暴露具体王牌名称', () => {
    const game = createBlackjackGame({ p1Id: 'user_1', p1Name: '玩家一', isSingle: true });
    game.logs = [];
    game.logs.push({
      actorId: 'bot_dice_girl',
      selfText: '骰娘 抽到了 [7] (并获得王牌【护盾】)',
      publicText: '骰娘 抽到了 [7] (并获得了一张王牌)',
      text: '骰娘 抽到了 [7] (并获得了一张王牌)'
    });
    const viewForP1 = sanitizeForClient(game, 'user_1');
    assert.strictEqual(viewForP1.logs[0].includes('【护盾】'), false);
    assert.strictEqual(viewForP1.logs[0].includes('获得了一张王牌'), true);
  });

  it('单方爆牌绝不强制提前结算，爆牌方可打出【退回】王牌自救，双方均宣告停牌才结算', () => {
    const game = createBlackjackGame({ p1Id: 'user_1', p1Name: '玩家一', isSingle: true });
    game.p2.stand = true; // 对手先停牌了
    // 玩家摸牌导致爆牌
    game.p1.hand = [10, 5, 8]; // 23点爆牌
    game.p1.busted = true;
    game.p1.lastDrawn = 8;
    game.p1.trumps = ['退回'];

    // 此时玩家尚未停牌，stepGame 绝不能提前触发结算！
    stepGame(game);
    assert.strictEqual(game.phase, 'playing', '即使爆牌且对手已停牌，未宣布停牌前绝不能提前结算');

    // 玩家打出【退回】自救
    const trumpRes = playTrump(game, game.p1, '退回');
    assert.strictEqual(trumpRes.ok, true);
    assert.strictEqual(game.p1.busted, false, '打出退回后成功解除爆牌');
    assert.strictEqual(game.p1.hand.length, 2);

    // 原JS规则：成功出王牌取消旧停牌声明，双方须重新确认。
    assert.strictEqual(game.p2.stand, false);
    game.p1.stand = true;
    stepGame(game);
    assert.strictEqual(game.phase, 'playing');
    game.p2.stand = true;
    stepGame(game);
    assert.strictEqual(game.phase, 'settled', '双方均停牌后才进入结算');
  });

  it('终局分出胜负时正确计算双倍入场费回报与好感度结算', () => {
    const game = createBlackjackGame({ p1Id: 'user_1', p1Name: '玩家一', isSingle: true, entryFee: 200 });
    assert.strictEqual(game.entryFee, 200);

    // 制造一击致命的终局
    game.p1.hand = [10, 11]; // 21点
    game.p1.stand = true;
    game.p2.hand = [10, 5]; // 15点
    game.p2.hp = 1; // 仅剩1血
    game.p2.stand = true;

    stepGame(game);
    assert.strictEqual(game.phase, 'finished');
    assert.strictEqual(game.winner.id, 'user_1');
    assert.ok(game.settlement);
    assert.strictEqual(game.settlement.entryFee, 200);
    assert.strictEqual(game.settlement.prizePool, 400); // 双倍回报
    assert.strictEqual(game.settlement.p1Reward, 400);
    assert.strictEqual(game.settlement.p1AffectionDelta, 10); // 胜者好感+10
  });
});
