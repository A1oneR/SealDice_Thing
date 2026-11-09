// ==UserScript==
// @name         COC守秘人伴侣天命生成器 (Keeper's Companion Attributes)
// @author       Air, Gemini 3.8 Flash
// @version      1.2.0
// @description  按《克苏鲁的呼唤：守秘人伴侣》(Keeper's Companion)第1章规则生成调查员属性，支持统一掷骰法(2D6+5)*5与480点预设数组，自动计算初始HP/MP/MOV，支持指令切换排版风格(.cokc style)与空行/分条输出，指令 .cokc [N]
// @timestamp    2026-11-09
// @license      MIT
// ==/UserScript==

/**
 * 《克苏鲁的呼唤：守秘人伴侣》(Call of Cthulhu: Keeper's Companion)
 * 第1章 调查员属性生成扩展新规：
 * 
 * 1. 统一掷骰法 (Unified Rolling Method)：
 *    - 8项基础属性（力量STR、体质CON、体型SIZ、敏捷DEX、外貌APP、智力INT、意志POW、教育EDU）
 *      统一投掷 (2D6+5) * 5，结果范围 35~85，平均值 60 点。
 *    - 投出 8 个数值后，玩家可自由分配至 8 项属性中。
 *    - 幸运 (LUK)：投掷 3D6 * 5，结果范围 15~90。
 *    - 初始状态：HP = (CON + SIZ) / 10（向下取整），MP = POW / 5（向下取整）。
 *    - 移动力 (MOV) 伴侣新规：基准 MOV = 7；若 STR > SIZ 则 +1；若 DEX > SIZ 则 +1。
 * 
 * 2. 480点特征预设数组表 (Table 1: Characteristic Spreads)：
 *    - 投掷 1D10 抽取伴侣官方预设的 480 点数组，单项上限 90，推荐下限 30。
 * 
 * 3. 排版输出风格 (Styles)：
 *    - spaced  (空行分段，默认推荐)：组与组之间空行分段，属性与衍生值分行，彻底解决手机端挤在一起难分辨的问题。
 *    - split   (分条独立)：每组天命单独作为一条消息逐条发送（最多5组，防止刷屏），一目了然。
 *    - card    (详细卡片)：单条消息完整展示每组的大卡片信息，组间以分割线隔离。
 *    - compact (紧凑隔行)：原单行紧凑模式，但在组与组之间插入空行隔离。
 */

// ============= 1. 注册 / 获取扩展 =============
let ext = seal.ext.find('coc_keepers_companion_tianming');
if (!ext) {
    ext = seal.ext.new('coc_keepers_companion_tianming', 'Air, Gemini 3.8 Flash', '1.2.0');
    seal.ext.register(ext);
}

// ============= 2. 配置项注册 =============
seal.ext.registerIntConfig(ext, 'maxTimes', 10, '单次天命最大允许生成的组数限制（1~20组）');
seal.ext.registerBoolConfig(ext, 'showPool', true, '是否在结果中展示便于自由分配的排序属性池');
seal.ext.registerBoolConfig(ext, 'showMov', true, '是否根据顺位预设计算展示伴侣版 MOV');
seal.ext.registerOptionConfig(
    ext,
    'defaultStyle',
    'spaced',
    ['spaced', 'split', 'card', 'compact'],
    '默认天命展示风格：spaced(空行分段，推荐) / split(分条独立) / card(详细卡片) / compact(紧凑隔行)'
);

// ============= 3. 伴侣 480 点预设数组表 (Table 1) =============
const KC_SPREAD_TABLE = [
    [40, 50, 55, 60, 60, 70, 70, 75], // 1
    [35, 50, 50, 60, 60, 75, 75, 75], // 2
    [50, 50, 55, 55, 60, 60, 70, 80], // 3
    [40, 45, 50, 50, 70, 70, 75, 80], // 4
    [30, 50, 55, 60, 60, 70, 75, 80], // 5
    [45, 45, 50, 50, 60, 70, 80, 80], // 6
    [40, 40, 45, 60, 60, 70, 80, 85], // 7
    [40, 40, 50, 50, 50, 80, 85, 85], // 8
    [30, 40, 50, 50, 70, 70, 80, 90], // 9
    [30, 35, 45, 50, 70, 75, 85, 90]  // 10
];

// ============= 4. 辅助骰子与衍生属性函数 =============
function rollD(sides) {
    return Math.floor(Math.random() * sides) + 1;
}

function rollDice(count, sides) {
    let sum = 0;
    for (let i = 0; i < count; i++) {
        sum += rollD(sides);
    }
    return sum;
}

/**
 * 伴侣统一掷骰法：(2D6 + 5) * 5
 */
function rollKCAttr() {
    return (rollDice(2, 6) + 5) * 5;
}

/**
 * 幸运掷骰：3D6 * 5
 */
function rollKCLuck() {
    return rollDice(3, 6) * 5;
}

/**
 * 伴侣新规 MOV 计算：基准 7；STR > SIZ 则 +1；DEX > SIZ 则 +1
 */
function calcKCMov(str, dex, siz) {
    let mov = 7;
    if (str > siz) mov += 1;
    if (dex > siz) mov += 1;
    return mov;
}

/**
 * 生成单组伴侣天命数据
 */
function generateOneSet() {
    const str = rollKCAttr();
    const dex = rollKCAttr();
    const pow = rollKCAttr();
    const con = rollKCAttr();
    const app = rollKCAttr();
    const edu = rollKCAttr();
    const siz = rollKCAttr();
    const int = rollKCAttr();
    const luk = rollKCLuck();

    // 衍生属性
    const hp = Math.floor((con + siz) / 10);
    const mp = Math.floor(pow / 5);
    const mov = calcKCMov(str, dex, siz);

    const attrs = [str, dex, pow, con, app, edu, siz, int];
    const totalWithoutLuck = attrs.reduce((a, b) => a + b, 0);
    const totalWithLuck = totalWithoutLuck + luk;

    // 自由分配池（从大到小排序）
    const sortedPool = [...attrs].sort((a, b) => b - a);

    return {
        str, dex, pow, con, app, edu, siz, int, luk,
        hp, mp, mov,
        totalWithoutLuck,
        totalWithLuck,
        sortedPool
    };
}

// ============= 5. 会话风格管理 =============
const STYLE_NAMES = {
    'spaced': '隔行分段（推荐）',
    'split': '分条独立（一条一条出）',
    'card': '详细卡片',
    'compact': '紧凑隔行'
};

function getChatKey(ctx) {
    if (ctx.isPrivate) {
        return 'user_' + (ctx.player ? ctx.player.userId : 'unknown');
    }
    return 'group_' + (ctx.group ? ctx.group.groupId : 'unknown');
}

function normalizeStyle(str) {
    if (!str) return null;
    const s = String(str).toLowerCase().trim();
    if (['spaced', 'space', '空行', '隔行', '分段', '宽松', '默认'].includes(s)) return 'spaced';
    if (['split', '分条', '单条', '一条一条', '独立', '多条'].includes(s)) return 'split';
    if (['card', '卡片', '详细', '完整', '大卡片'].includes(s)) return 'card';
    if (['compact', '紧凑', '单行', '行'].includes(s)) return 'compact';
    return null;
}

function getEffectiveStyle(ctx, overrideStyle) {
    if (overrideStyle) return overrideStyle;
    const key = 'style_' + getChatKey(ctx);
    try {
        const stored = ext.storageGet(key);
        if (stored && ['spaced', 'split', 'card', 'compact'].includes(stored)) {
            return stored;
        }
    } catch (e) {}

    let def = 'spaced';
    try {
        def = seal.ext.getOptionConfig(ext, 'defaultStyle') || 'spaced';
    } catch (e) {}
    return def;
}

function setChatStyle(ctx, style) {
    const key = 'style_' + getChatKey(ctx);
    try {
        ext.storageSet(key, style);
        return true;
    } catch (e) {
        return false;
    }
}

// ============= 6. 格式化输出函数 =============

/** 单组卡片详情格式 */
function formatSingleCard(data, title, showMov, showPool) {
    const lines = [
        title,
        `力量:${data.str}  敏捷:${data.dex}  意志:${data.pow}  体质:${data.con}`,
        `外貌:${data.app}  教育:${data.edu}  体型:${data.siz}  智力:${data.int}`,
        `幸运:${data.luk}  HP:${data.hp}  MP:${data.mp}${showMov ? `  MOV:${data.mov}` : ''}`,
        `合计: ${data.totalWithoutLuck}/${data.totalWithLuck} (不含幸运/含幸运)`
    ];
    if (showPool) {
        lines.push(`自由属性池: [${data.sortedPool.join(', ')}]`);
    }
    return lines.join('\n');
}

/** 格式化空行分段模式 (spaced) */
function formatSpaced(items, playerName, showMov, showPool) {
    const count = items.length;
    const lines = [
        `【守秘人伴侣】${playerName} 的调查员天命生成 (共 ${count} 组)：`
    ];

    for (let i = 0; i < count; i++) {
        const d = items[i];
        lines.push('');
        lines.push(`[第 ${i + 1} 组]`);
        lines.push(`力:${d.str}  敏:${d.dex}  意:${d.pow}  体:${d.con}  貌:${d.app}  教:${d.edu}  型:${d.siz}  智:${d.int}  运:${d.luk}`);
        let statsLine = `HP:${d.hp}  MP:${d.mp}`;
        if (showMov) statsLine += `  MOV:${d.mov}`;
        statsLine += `  |  计:${d.totalWithoutLuck}/${d.totalWithLuck} (不含运/含运)`;
        lines.push(statsLine);
        if (showPool) {
            lines.push(`属性池: [${d.sortedPool.join(', ')}]`);
        }
    }

    lines.push('');
    lines.push(`(提示：属性范围 35~85，均值 60；合计为【不含运/含运】；可任选一组或使用属性池自由分配)`);
    return lines.join('\n');
}

/** 格式化紧凑隔行模式 (compact) */
function formatCompact(items, playerName, showMov, showPool) {
    const count = items.length;
    const lines = [
        `【守秘人伴侣】${playerName} 的调查员天命生成 (共 ${count} 组)：`
    ];

    for (let i = 0; i < count; i++) {
        const d = items[i];
        lines.push('');
        let line = `@${i + 1} 力:${d.str} 敏:${d.dex} 意:${d.pow} 体:${d.con} 貌:${d.app} 教:${d.edu} 型:${d.siz} 智:${d.int} 运:${d.luk}`;
        line += ` | HP:${d.hp} MP:${d.mp}`;
        if (showMov) line += ` M:${d.mov}`;
        line += ` | 计:${d.totalWithoutLuck}/${d.totalWithLuck}`;
        if (showPool) line += ` | 池:[${d.sortedPool.join(',')}]`;
        lines.push(line);
    }

    lines.push('');
    lines.push(`(提示：属性范围 35~85，均值 60；合计为【不含运/含运】；可任选一组或使用属性池自由分配)`);
    return lines.join('\n');
}

/** 格式化详细大卡片模式 (card) */
function formatCardMode(items, playerName, showMov, showPool) {
    const count = items.length;
    const cardBlocks = [];

    for (let i = 0; i < count; i++) {
        const title = `【守秘人伴侣】${playerName} 的调查员天命 (#${i + 1}/${count})：`;
        cardBlocks.push(formatSingleCard(items[i], title, showMov, showPool));
    }

    return cardBlocks.join('\n\n--------------------\n\n');
}

// ============= 7. 创建指令 =============
const cmdCokc = seal.ext.newCmdItemInfo();
cmdCokc.name = 'cokc';
cmdCokc.help = `《克苏鲁的呼唤：守秘人伴侣》调查员天命生成指令：
.cokc [N] [风格] 生成 N 组伴侣统一掷骰天命（(2D6+5)*5，含HP/MP/MOV，不含运/含运）
.cokc style [风格] 查看或切换天命展示风格（spaced空行分段 / split分条独立 / card卡片 / compact紧凑）
.cokc 480        抽取伴侣官方表1 480点预设数组（1D10随机特征）
.cokc help       查看本帮助信息

可选排版风格：
• spaced  (空行)：组与组之间空行分段，清晰不挤（默认推荐）
• split   (分条)：每组单独发一条消息（一条一条出，最多5组）
• card    (卡片)：单条长消息完整大卡片格式展示
• compact (紧凑)：单行紧凑模式（带隔行）

示例：
• .cokc 3          使用当前风格投 3 组
• .cokc 3 分条     临时以分条独立消息投 3 组
• .cokc style 空行 永久切换本群/私聊为隔行分段风格
• .cokc 3 @玩家    为指定玩家代骰`;

cmdCokc.allowDelegate = true;
cmdCokc.disabledInPrivate = false;

cmdCokc.solve = (ctx, msg, cmdArgs) => {
    const arg1 = cmdArgs.getArgN(1);
    const arg2 = cmdArgs.getArgN(2);

    // 1. 帮助指令
    if (arg1 === 'help' || arg1 === '帮助') {
        const ret = seal.ext.newCmdExecuteResult(true);
        ret.showHelp = true;
        return ret;
    }

    // 2. 风格切换子指令 (.cokc style [风格] 或 .cokc 风格 [风格])
    if (arg1 === 'style' || arg1 === '风格') {
        if (!arg2) {
            const curStyle = getEffectiveStyle(ctx);
            const curName = STYLE_NAMES[curStyle] || curStyle;
            const reply = [
                `【守秘人伴侣】天命排版风格设置：`,
                `当前生效风格：【${curName}】(${curStyle})`,
                ``,
                `可用风格说明：`,
                `1. .cokc style spaced  (或 .cokc 风格 空行) - 【推荐】组间空行分段，属性与衍生值分行，彻底告别手机端拥挤`,
                `2. .cokc style split   (或 .cokc 风格 分条) - 每组单独作为一条消息独立发送（一条一条出，单次最多5组）`,
                `3. .cokc style card    (或 .cokc 风格 卡片) - 详细大卡片格式，组间以分割线隔离`,
                `4. .cokc style compact (或 .cokc 风格 紧凑) - 精炼单行紧凑格式（带空行隔离）`,
                ``,
                `说明：设置将保存在当前会话中。也可在投骰时临时指定，如：.cokc 3 分条`
            ];
            seal.replyToSender(ctx, msg, reply.join('\n'));
            return seal.ext.newCmdExecuteResult(true);
        }

        const targetStyle = normalizeStyle(arg2);
        if (!targetStyle) {
            seal.replyToSender(ctx, msg, `[提示] 未知的风格参数「${arg2}」。\n可用风格：spaced(空行分段), split(分条独立), card(详细卡片), compact(紧凑隔行)`);
            return seal.ext.newCmdExecuteResult(true);
        }

        setChatStyle(ctx, targetStyle);
        const styleName = STYLE_NAMES[targetStyle] || targetStyle;
        seal.replyToSender(ctx, msg, `【守秘人伴侣】当前会话天命输出风格已切换为：【${styleName}】(${targetStyle})`);
        return seal.ext.newCmdExecuteResult(true);
    }

    // 3. 目标代骰处理
    const targetCtx = seal.getCtxProxyFirst(ctx, cmdArgs);
    const playerName = targetCtx.player.name || '调查员';

    // 4. 480点预设数组分支 (.cokc 480 / .cokc array / .cokc 购点 / .cokc 预设)
    if (arg1 === '480' || arg1 === 'array' || arg1 === '购点' || arg1 === '预设') {
        const d10 = rollD(10);
        const spread = KC_SPREAD_TABLE[d10 - 1];
        const luk = rollKCLuck();
        const totalWithLuck = 480 + luk;

        const replyLines = [
            `【守秘人伴侣】${playerName} 的 480 点预设特征生成 (1D10 = ${d10})：`,
            `• 预设数值池：${spread.join(', ')}`,
            `• 幸运 (3D6*5)：${luk}`,
            `• 合计：480/${totalWithLuck} (不含幸运/含幸运)`,
            `• 规则提示：将预设数组的8个数值自由分配至【力量/敏捷/意志/体质/外貌/教育/体型/智力】；HP=(CON+SIZ)/10，MP=POW/5。`
        ];

        seal.replyToSender(ctx, msg, replyLines.join('\n'));
        return seal.ext.newCmdExecuteResult(true);
    }

    // 5. 解析数量 N 与临时排版风格 overrideStyle
    let count = 1;
    let overrideStyle = null;

    // 分析 arg1 和 arg2
    const parsed1 = parseInt(arg1, 10);
    const style1 = normalizeStyle(arg1);
    const parsed2 = parseInt(arg2, 10);
    const style2 = normalizeStyle(arg2);

    if (!isNaN(parsed1) && parsed1 > 0) {
        count = parsed1;
        if (style2) overrideStyle = style2;
    } else if (style1) {
        overrideStyle = style1;
        if (!isNaN(parsed2) && parsed2 > 0) {
            count = parsed2;
        }
    }

    // 读取配置项限制
    let maxLimit = 10;
    try {
        maxLimit = seal.ext.getIntConfig(ext, 'maxTimes') || 10;
    } catch (e) {}
    if (maxLimit <= 0) maxLimit = 10;
    if (maxLimit > 20) maxLimit = 20;

    if (count > maxLimit) {
        seal.replyToSender(ctx, msg, `[提示] 单次天命生成次数不能超过 ${maxLimit} 组（当前输入：${count}）`);
        count = maxLimit;
    }

    let showPool = true;
    let showMov = true;
    try {
        showPool = seal.ext.getBoolConfig(ext, 'showPool');
        showMov = seal.ext.getBoolConfig(ext, 'showMov');
    } catch (e) {}

    const effectiveStyle = getEffectiveStyle(ctx, overrideStyle);

    // 6. 单组生成且非分条模式
    if (count === 1 && effectiveStyle !== 'split') {
        const data = generateOneSet();
        const title = `【守秘人伴侣】${playerName} 的调查员天命生成：`;
        let cardText = formatSingleCard(data, title, showMov, showPool);
        if (showPool) {
            cardText += `\n(注：伴侣新规允许将8项(2D6+5)*5属性掷骰自由分配至任意属性)`;
        }
        seal.replyToSender(ctx, msg, cardText);
        return seal.ext.newCmdExecuteResult(true);
    }

    // 7. 多组生成：分条独立模式 (split)
    if (effectiveStyle === 'split') {
        // 为防群内刷屏与被风控，分条模式上限设定为 5 组
        const SPLIT_LIMIT = 5;
        let actualCount = count;
        if (actualCount > SPLIT_LIMIT) {
            seal.replyToSender(ctx, msg, `[提示] 为防刷屏与群风控，分条模式单次最多发送 ${SPLIT_LIMIT} 条消息（已为您发送前 ${SPLIT_LIMIT} 组）。`);
            actualCount = SPLIT_LIMIT;
        }

        for (let i = 1; i <= actualCount; i++) {
            const data = generateOneSet();
            const title = `【守秘人伴侣】${playerName} 的天命 (#${i}/${actualCount})：`;
            const lines = [
                title,
                `力:${data.str}  敏:${data.dex}  意:${data.pow}  体:${data.con}`,
                `貌:${data.app}  教:${data.edu}  型:${data.siz}  智:${data.int}`,
                `运:${data.luk}  HP:${data.hp}  MP:${data.mp}${showMov ? `  MOV:${data.mov}` : ''}`,
                `合计: ${data.totalWithoutLuck}/${data.totalWithLuck} (不含运/含运)`
            ];
            if (showPool) {
                lines.push(`属性池: [${data.sortedPool.join(', ')}]`);
            }
            seal.replyToSender(ctx, msg, lines.join('\n'));
        }
        return seal.ext.newCmdExecuteResult(true);
    }

    // 8. 多组生成：收集数据
    const items = [];
    for (let i = 0; i < count; i++) {
        items.push(generateOneSet());
    }

    // 9. 根据生效风格渲染
    let resultText = '';
    if (effectiveStyle === 'card') {
        resultText = formatCardMode(items, playerName, showMov, showPool);
    } else if (effectiveStyle === 'compact') {
        resultText = formatCompact(items, playerName, showMov, showPool);
    } else {
        // 默认 spaced (隔行分段)
        resultText = formatSpaced(items, playerName, showMov, showPool);
    }

    seal.replyToSender(ctx, msg, resultText);
    return seal.ext.newCmdExecuteResult(true);
};

// ============= 8. 注册指令别名 =============
ext.cmdMap['cokc'] = cmdCokc;
ext.cmdMap['伴侣天命'] = cmdCokc;
ext.cmdMap['coc伴侣'] = cmdCokc;

// ============= 9. 扩展生命周期日志 =============
ext.onLoad = () => {
    console.log(`[${ext.name}] 守秘人伴侣天命插件已成功加载 (v${ext.version})，指令: .cokc [N] [风格]`);
};
