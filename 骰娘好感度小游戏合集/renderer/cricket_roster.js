'use strict';

const catalog = require('./data/cthulhu_monsters.json');

// 七版属性表的典型值。范围、前摇和竞技场改编单独标记。
const attack = (name, skill, damage, options = {}) => ({name, skill, damage, reach: 1, windup: 3, ...options});
const rows = [
  [3, 21, 53, 75, 9, 88, 103, 1, 26, 2, '1d6', [
    attack('重拳', 50, '1d3+db'),
    attack('粉碎枪', 35, '5d6', {type: 'firearm', reach: 5, ranged: true, cooldown: 35})
  ]],
  [4, 20, 50, 40, 8, 160, 100, 1, 25, 0, '2d6', [
    attack('独眼碾压', 60, '2d6+db', {grapple: true, dot: '1d6', cooldown: 35})
  ], {large: true}],
  [7, 14, 68, 53, 5, 88, 53, 2, 35, 2, '1d6', [
    attack('爪击', 55, '1d6+db'),
    attack('俯冲', 55, '1d6+db', {reach: 2, windup: 6, area: 'line', size: 2, cooldown: 40, adaptation: true})
  ], {flight: 16}],
  [8, 35, 15, 10, 4, 175, 175, 3, 7, 0, '0', [
    attack('百面噬咬', 40, '1d6', {grapple: true, ticks: 25, cooldown: 35}),
    attack('千口吞咽', 45, '2d4', {reach: 1, windup: 5, area: 'circle', size: 1, cap: 3, cooldown: 50, adaptation: true})
  ], {large: true, ordinaryCap: 0, flameWeak: true}],
  [10, 12, 83, 48, 8, 65, 48, 1, 42, 0, '1d4', [
    attack('疾风缠身', 45, '1d6+db'),
    attack('乱流冲击', 40, '1d6+db', {reach: 2, windup: 4, area: 'line', size: 2, cooldown: 35, adaptation: true})
  ], {flight: 14, impaleMinimum: true}],
  [11, 46, 35, 88, 6, 260, 200, 3, 18, 5, '5d6', [
    attack('触手猛击', 75, '2d6'),
    attack('紧握汲取', 75, '2d6', {grapple: true, dot: '1d6', drainStrength: '2d6', cooldown: 45, adaptation: true}),
    attack('巨躯碾压', 80, 'db', {area: 'circle', size: 1, cap: 4, reach: 1, windup: 7, cooldown: 60, split: true, adaptation: true})
  ], {large: true, regen: 5, spellcaster: true, spellTheme: 'void'}],
  [12, 16, 105, 65, 12, 50, 35, 1, 52, 0, '0', [
    attack('冰冻之触', 45, '1d6+1d2', {type: 'supernatural', drainStrength: '1d6', cooldown: 25, adaptation: true})
  ], {flight: 25, ordinaryCap: 0, flameWeak: true, spellcaster: true, spellTheme: 'frost'}],
  [15, 13, 75, 75, 10, 50, 50, 1, 45, 0, '0', [
    attack('虚幻缠绕', 45, '1d4', {type: 'supernatural', grapple: true, ticks: 30, cooldown: 35}),
    attack('梦隙冲击', 50, '1d6', {type: 'supernatural', reach: 3, ranged: true, cooldown: 40, adaptation: true})
  ], {flight: 13, ordinaryCap: 0, spellcaster: true, spellTheme: 'void'}],
  [16, 78, 50, 105, 15, 350, 260, 4, 26, 10, '10d6', [
    attack('星眷重爪', 80, 'db'),
    attack('触手横扫', 75, '1d6+db', {reach: 2, windup: 5, area: 'line', size: 2, cap: 3, cooldown: 45, adaptation: true})
  ], {large: true, regen: 3, spellcaster: true, spellTheme: 'abyss'}],
  [20, 13, 50, 65, 8, 70, 50, 1, 25, 1, '1d4', [
    attack('爪击', 45, '1d6+db'),
    attack('标枪', 45, '1d8+db', {reach: 5, ranged: true, impale: true, cooldown: 30})
  ], {spellcaster: true, spellTheme: 'abyss'}],
  [21, 12, 65, 65, 8, 65, 65, 1, 30, 0, '0', [attack('格斗', 45, '1d3+db')]],
  [24, 18, 53, 35, 8, 95, 83, 2, 30, 3, '1d6', [
    attack('撕裂', 45, '1d8+db'),
    attack('抓握', 45, '0', {grapple: true, ticks: 20, cooldown: 40, usesRound: true, adaptation: true})
  ]],
  [26, 21, 65, 65, 7, 100, 100, 2, 32, 0, '2d6', [
    attack('触手猛击', 45, '1d6+db'),
    attack('深渊啃噬', 35, '1d6+2+db', {grapple: true, dot: '1d4', cooldown: 40})
  ], {ordinaryCap: 1, spellcaster: true, spellTheme: 'abyss'}],
  [28, 25, 83, 95, 8, 190, 110, 3, 40, 7, '3d6', [
    attack('触手横扫', 45, '1d6+db'),
    attack('紧勒挤压', 45, '1d6', {grapple: true, dot: '1d8', cooldown: 35, adaptation: true})
  ], {flight: 10, large: true, spellcaster: true, spellTheme: 'void'}],
  [29, 3, 80, 53, 11, 15, 35, 1, 40, 0, '0', [
    attack('灼热接触', 85, '2d6', {type: 'fire', drainPower: '1d10', cooldown: 20}),
    attack('炽焰团簇', 45, '6d6', {type: 'fire', reach: 3, windup: 5, area: 'circle', size: 1, cap: 4, cooldown: 45, adaptation: true})
  ], {flight: 11, ordinaryCap: 0, spellcaster: true, spellTheme: 'flame'}],
  [31, 37, 65, 70, 8, 250, 125, 3, 32, 0, '5d6', [
    attack('风蚀触手', 55, '1d8', {type: 'supernatural', adaptation: true}),
    attack('风击波', 50, 'db', {type: 'supernatural', reach: 4, windup: 5, area: 'line', size: 2, cap: 3, cooldown: 40, adaptation: true})
  ], {flight: 12, large: true, ordinaryCap: 1}],
  [32, 29, 80, 93, 8, 135, 135, 1, 40, 0, '3d6', [
    attack('异界重压', 75, '1d6+db', {type: 'supernatural', adaptation: true}),
    attack('星神震波', 60, '2d6', {type: 'supernatural', reach: 3, windup: 5, area: 'circle', size: 1, cap: 3, cooldown: 50, adaptation: true})
  ], {large: true, ordinaryCap: 1, spellcaster: true, spellTheme: 'void'}],
  [34, 20, 65, 15, 10, 113, 70, 2, 35, 0, '2d6', [
    attack('粗皮挥击', 45, '1d6+db'),
    attack('重砸', 40, '1d8+db', {windup: 4, cooldown: 35, adaptation: true})
  ]],
  [35, 13, 65, 65, 8, 83, 65, 3, 40, 0, '1d4', [
    attack('爪击', 40, '1d6+db'),
    attack('咬住不放', 40, '0', {grapple: true, dot: '1d4', cooldown: 40, exclusive: true})
  ], {rangedHalf: true}],
  [38, 27, 70, 75, 9, 155, 113, 4, 35, 9, '3d6', [
    attack('冰爪撕扯', 45, '1d6+db'),
    attack('寒角突刺', 65, '1d10+db', {reach: 2, windup: 4, cooldown: 35, adaptation: true})
  ], {large: true, spellcaster: true, spellTheme: 'frost'}],
  [41, 37, 15, 85, 8, 175, 123, 2, 15, 0, '4d6', [
    attack('长距伪足', 50, '2d6', {reach: 4, ranged: true, type: 'supernatural', adaptation: true}),
    attack('滚动碾压', 60, 'db', {reach: 2, windup: 6, area: 'circle', size: 1, cap: 3, cooldown: 50, adaptation: true})
  ], {large: true, ordinaryCap: 0, regen: 2, spellcaster: true, spellTheme: 'abyss'}],
  [43, 43, 53, 65, 10, 225, 143, 2, 26, 8, '5d6', [
    attack('巨口噬咬', 60, '1d10+db'),
    attack('钩爪撕扯', 40, '4d6'),
    attack('巨人践踏', 35, '1d6+db', {area: 'circle', size: 1, cap: 4, windup: 6, cooldown: 55, adaptation: true})
  ], {large: true}],
  [44, 22, 65, 33, 12, 135, 70, 2, 33, 3, '3d6', [
    attack('猛爪扑击', 40, '1d6+db'),
    attack('巨兽裂咬', 35, '2d8', {windup: 4, cooldown: 30})
  ], {large: true}],
  [46, 37, 40, 25, 6, 150, 140, 2, 20, 0, '3d6', [
    attack('藤鞭连抽', 45, '1d6+db'),
    attack('毒孢喷射', 45, '1d4', {reach: 3, ranged: true, poison: '1d8', cooldown: 35, adaptation: true})
  ], {large: true, impaleMinimum: true, flameWeak: true, regen: 1}],
  [53, 27, 83, 53, 6, 140, 88, 2, 40, 6, '3d6', [
    attack('剧毒噬咬', 45, '1d4+db', {poison: '1d6', cooldown: 30}),
    attack('投射蛛网', 60, '0', {reach: 4, ranged: true, grapple: true, ticks: 30, cooldown: 45, adaptation: true})
  ], {large: true, spellcaster: true, spellTheme: 'frost'}],
  [55, 39, 55, 100, 7, 200, 140, 2, 26, 8, '5d6', [
    attack('爬行爪击', 35, '1d6+db'),
    attack('涡旋爆裂', 50, '6d6', {type: 'electric', reach: 4, windup: 7, area: 'circle', size: 1, cap: 4, cooldown: 55, adaptation: true})
  ], {large: true, spellcaster: true, spellTheme: 'void'}],
  [58, 17, 65, 85, 8, 65, 70, 2, 35, 0, '0', [
    attack('射线触手', 45, '1d6+db'),
    attack('心灵冲击', 50, '1d8', {type: 'supernatural', reach: 4, ranged: true, cooldown: 35, adaptation: true})
  ], {bulletsHalf: true, rangedHalf: true, spellcaster: true, spellTheme: 'void'}],
  [59, 11, 70, 65, 7, 53, 53, 2, 35, 0, '0', [
    attack('钳击', 45, '1d6+db'),
    attack('抓举', 45, '1d6', {grapple: true, ticks: 10, cooldown: 40, usesRound: true, sizeLimited: true, adaptation: true})
  ], {flight: 13, impaleMinimum: true}],
  [63, 17, 50, 80, 7, 83, 65, 1, 25, 0, '1d6', [
    attack('月兽长矛', 45, '1d10+1+db', {reach: 2, impale: true}),
    attack('苦痛鞭笞', 45, '1d6', {reach: 3, ranged: true, grapple: true, ticks: 20, cooldown: 40, adaptation: true})
  ], {bulletsHalf: true, spellcaster: true, spellTheme: 'void'}],
  [64, 22, 85, 80, 10, 120, 130, 2, 42, 0, '2d6', [
    attack('拟态重击', 70, '1d6+2+db'),
    attack('黏躯吞噬', 75, 'db', {grapple: true, dot: '1d6', cooldown: 40, adaptation: true})
  ], {ordinaryCap: 1, flameHalf: true, regen: 2, spellcaster: true, spellTheme: 'void'}],
  [65, 23, 30, 65, 6, 130, 120, 3, 20, 2, '2d6', [
    attack('四爪连撕', 60, '1d6+db'),
    attack('剧毒啃咬', 40, '1d8', {poison: '1d10', cooldown: 40})
  ], {spellcaster: true, spellTheme: 'rot'}],
  [66, 12, 65, 20, 6, 50, 50, 1, 35, 2, '0', [
    attack('角刺', 45, '1d4+db'),
    attack('擒抱', 45, '0', {grapple: true, ticks: 40, cooldown: 45, adaptation: true})
  ], {flight: 12}],
  [70, 28, 95, 70, 10, 140, 135, 2, 45, 7, '3d6', [
    attack('触手擒杀', 45, '2d6+db', {grapple: true, dot: '2d4', cooldown: 45}),
    attack('深渊撕扯', 50, '3d6')
  ], {large: true, spellcaster: true, spellTheme: 'abyss'}],
  [71, 31, 83, 85, 10, 203, 83, 2, 41, 0, '4d6', [
    attack('终焉触手', 75, '1d6+db', {grapple: true, ticks: 25, cooldown: 40}),
    attack('俯冲攫击', 70, '2d6+db', {reach: 3, windup: 5, area: 'line', size: 2, cooldown: 45, adaptation: true})
  ], {flight: 18, large: true, impaleMinimum: true, spellcaster: true, spellTheme: 'void'}],
  [77, 13, 53, 53, 6, 70, 53, 1, 26, 2, '1d4', [
    attack('凶猛撕咬', 50, '1d6+db'),
    attack('重棍猛击', 40, '1d8+db', {cooldown: 25})
  ]],
  [80, 11, 65, 83, 8, 53, 53, 1, 32, 1, '0', [
    attack('格斗', 50, '1d3+db'),
    attack('蛇咬', 35, '1d8', {poison: '1d8', cooldown: 35})
  ], {spellcaster: true, spellTheme: 'rot'}],
  [84, 31, 50, 15, 6, 170, 65, 1, 25, 9, '4d6', [
    attack('打击', 45, '1d6+db'),
    attack('噙咬', 45, '2d6', {grapple: true, dot: '1d6', cooldown: 45})
  ], {flight: 18, large: true}],
  [85, 63, 15, 35, 10, 315, 210, 2, 8, 0, '8d6', [
    attack('挥打', 70, 'db'),
    attack('吞噬', 80, 'db', {area: 'circle', size: 1, cap: 3, reach: 2, windup: 8, cooldown: 60, split: true, adaptation: true})
  ], {large: true, ordinaryCap: 1, flameHalf: true, regen: 2}],
  [86, 23, 53, 65, 10, 120, 155, 2, 30, 0, '1d6', [
    attack('拟态重殴', 65, '1d6+db'),
    attack('酸液吞噬', 70, 'db', {grapple: true, dot: '1d6', cooldown: 40, adaptation: true})
  ], {ordinaryCap: 1, spellcaster: true, spellTheme: 'void'}],
  [87, 20, 50, 45, 9, 110, 120, 2, 25, 0, '1d6', [
    attack('黏液拍击', 50, '1d6+db'),
    attack('酸蚀包裹', 45, 'db', {grapple: true, dot: '1d4', cooldown: 45})
  ], {ordinaryCap: 1, regen: 2}],
  [88, 30, 80, 70, 8, 220, 80, 5, 40, 0, '4d6', [
    attack('触手猛抽', 80, 'db'),
    attack('暗林攫取', 80, '0', {grapple: true, dot: '1d6', drainStrength: '1d10', cooldown: 45}),
    attack('恐怖践踏', 40, '2d6+db', {area: 'circle', size: 1, cap: 4, windup: 6, cooldown: 55, adaptation: true})
  ], {large: true, bulletsHalf: true, spellcaster: true, spellTheme: 'rot'}],
  [89, 19, 93, 65, 8, 93, 113, 2, 45, 3, '1d6', [
    attack('双栖爪击', 45, '1d6+db'),
    attack('吻管窒息', 40, '1d4', {grapple: true, dot: '1d6', cooldown: 40})
  ], {spellcaster: true, spellTheme: 'abyss'}],
  [91, 54, 75, 65, 10, 220, 160, 2, 38, 6, '4d6', [
    attack('风刃利爪', 60, '1d8+db'),
    attack('狂风冲击', 55, 'db', {type: 'electric', reach: 3, windup: 5, area: 'line', size: 2, cap: 3, cooldown: 45, adaptation: true})
  ], {flight: 16, large: true}],
  [92, 13, 50, 65, 8, 105, 40, 1, 40, 1, '1d6', [
    attack('幻影利爪', 50, '1d6+db', {type: 'supernatural', adaptation: true}),
    attack('隐袭撕咬', 35, '2d6+db', {type: 'supernatural', windup: 4, cooldown: 35, adaptation: true})
  ], {ordinaryCap: 0, spellcaster: true, spellTheme: 'void'}],
  [94, 45, 125, 50, 10, 275, 200, 2, 62, 0, '6d6', [
    attack('螯钳撕裂', 50, '2d8+db'),
    attack('异维团住', 40, '1d10', {grapple: true, dot: '1d6', cooldown: 45, adaptation: true})
  ], {flight: 14, large: true, ordinaryCap: 1, impaleMinimum: true, spellcaster: true, spellTheme: 'void'}],
  [95, 19, 40, 53, 8, 130, 65, 3, 25, 4, '2d6', [
    attack('击打', 45, '1d6+db'),
    attack('利爪缠绕', 45, '0', {grapple: true, dot: 'db', drainStrength: '3d10', cooldown: 50})
  ], {flight: 9, large: true, bulletsHalf: true, spellcaster: true, spellTheme: 'void'}],
  [99, 14, 55, 50, 8, 80, 80, 2, 28, 2, '1d4', [
    attack('畸变撕咬', 50, '1d6+db'),
    attack('黏躯缠绕', 45, '1d4', {grapple: true, ticks: 25, cooldown: 40})
  ], {regen: 1}],
  [100, 24, 53, 88, 7, 83, 153, 1, 26, 2, '1d4', [
    attack('爪击', 90, '1d6+db', {type: 'supernatural', adaptation: true}),
    attack('舌击', 90, '0', {reach: 2, drainPower: '3d6', cooldown: 35})
  ], {flight: 20, ordinaryCap: 0, regen: 4, spellcaster: true, spellTheme: 'void'}],
  [101, 42, 100, 80, 20, 210, 210, 2, 50, 4, '4d6', [
    attack('蓝脓利爪', 90, '1d6+db', {type: 'supernatural', poison: '2d6', adaptation: true}),
    attack('统主吞噬', 70, '1d4+db', {type: 'supernatural', grapple: true, dot: '1d6', drainStrength: '1d10', cooldown: 45}),
    attack('时空舌击', 90, '0', {reach: 2, drainPower: '3d6', cooldown: 35})
  ], {flight: 30, large: true, ordinaryCap: 0, regen: 8, spellcaster: true, spellTheme: 'void'}],
  [105, 31, 35, 35, 7, 165, 130, 2, 18, 6, '3d6', [
    attack('巨枝重砸', 50, '1d8+db'),
    attack('根须缠绕', 45, '1d4', {grapple: true, ticks: 25, cooldown: 40})
  ], {large: true, flameWeak: true}],
  [106, 12, 88, 35, 8, 53, 53, 1, 44, 2, '0', [
    attack('三尖鞭笞', 45, '1d6'),
    attack('毒刺喷射', 45, '1d4', {reach: 4, ranged: true, poison: '1d8', cooldown: 30, adaptation: true})
  ], {impaleMinimum: true}],
  [107, 16, 55, 45, 8, 105, 80, 2, 28, 3, '1d6', [
    attack('巨棒挥击', 50, '1d6+db'),
    attack('蛮力重锤', 45, '1d8+db', {windup: 4, cooldown: 30})
  ]],
  [110, 17, 65, 50, 8, 90, 85, 2, 32, 0, '1d4', [
    attack('钻掘撕扯', 45, '1d6+db'),
    attack('地底突袭', 50, '1d8', {windup: 4, cooldown: 35, adaptation: true})
  ], {bulletsHalf: true, rangedHalf: true, regen: 2}],
  [114, 11, 60, 40, 9, 75, 60, 3, 30, 2, '1d4', [
    attack('野蛮抓咬', 45, '1d6+db'),
    attack('投掷石矛', 45, '1d8+1d2', {reach: 4, ranged: true, impale: true, cooldown: 30})
  ]],
  [116, 36, 45, 65, 8, 180, 165, 2, 24, 3, '3d6', [
    attack('胶质压碎', 50, '1d8+db'),
    attack('看守抓取', 45, '1d6', {grapple: true, dot: '1d4', cooldown: 40})
  ], {large: true, flameHalf: true, regen: 1}],
  [124, 34, 45, 65, 7, 155, 165, 2, 22, 6, '2d6', [
    attack('螯刺穿击', 50, '1d8+db'),
    attack('虫颚撕咬', 45, '1d6+db', {impale: true})
  ], {large: true}],
  [128, 45, 50, 100, 7, 210, 130, 2, 25, 8, '6d6', [
    attack('螯爪粉碎', 45, 'db'),
    attack('闪电枪', 55, '3d10', {type: 'electric', reach: 5, ranged: true, windup: 4, cooldown: 35, adaptation: true})
  ], {large: true}],
  [132, 19, 53, 53, 8, 113, 88, 1, 26, 6, '2d6', [
    attack('星辰重拳', 45, '1d6+db'),
    attack('蓝色火焰枪', 40, '2d6+6', {type: 'fire', reach: 5, ranged: true, cooldown: 35})
  ], {electricWeak: true}],
  [133, 5, 85, 55, 10, 30, 40, 2, 42, 0, '0', [
    attack('群咬', 45, '1d4'),
    attack('暗丛偷袭', 45, '1d4+1', {cooldown: 25})
  ]],
  [138, 40, 100, 90, 9, 250, 250, 3, 50, 3, '4d6', [
    attack('触须挥击', 80, 'db'),
    attack('吞食攫握', 60, '2d6', {grapple: true, dot: '1d6', cooldown: 45})
  ], {flight: 12, large: true, spellcaster: true, spellTheme: 'void'}],
  [145, 45, 100, 50, 18, 150, 325, 2, 50, 9, '2d6', [
    attack('巨蜥撕咬', 80, '3d6+db'),
    attack('扫尾捆缚', 80, '2d6+db', {grapple: true, ticks: 25, cooldown: 40})
  ], {large: true, spellcaster: true, spellTheme: 'abyss'}],
  [146, 52, 60, 80, 6, 250, 225, 2, 30, 0, '6d6', [
    attack('暗影重击', 85, 'db'),
    attack('黑泥窒息之吻', 80, '1d6', {grapple: true, dot: '1d6', cooldown: 45})
  ], {large: true, ordinaryCap: 1, flameWeak: true, spellcaster: true, spellTheme: 'abyss'}],
  [149, 50, 45, 40, 5, 175, 125, 2, 25, 0, '6d6', [
    attack('漏斗云卷袭', 75, '2d6', {grapple: true, ticks: 25, cooldown: 40}),
    attack('体液吸取', 75, '2d8', {type: 'supernatural', drainStrength: '1d10', cooldown: 30, adaptation: true})
  ], {flight: 10, large: true, impaleMinimum: true, bulletsHalf: true}],
  [151, 36, 45, 35, 15, 225, 130, 2, 25, 5, '5d6', [
    attack('黑焰犄角', 55, '1d8+2+db', {type: 'fire'}),
    attack('暗焰烈环', 60, '2d6', {type: 'fire', area: 'circle', size: 1, cap: 3, windup: 4, cooldown: 40, adaptation: true})
  ], {flameHalf: true, spellcaster: true, spellTheme: 'flame'}],
  [159, 55, 100, 75, 10, 260, 250, 2, 70, 6, '6d6', [
    attack('深潜巨拳', 80, 'db'),
    attack('渊海啃咬', 60, '1d6+db', {windup: 4, cooldown: 30})
  ], {large: true, spellcaster: true, spellTheme: 'abyss'}],
  [165, 57, 200, 75, 16, 60, 175, 3, 75, 0, '0', [
    attack('青色焰旋', 55, '3d6', {type: 'fire', reach: 3, ranged: true, cooldown: 25}),
    attack('苍蓝焚触', 65, '2d8', {type: 'fire', windup: 4, area: 'circle', size: 1, cap: 3, cooldown: 45, adaptation: true})
  ], {flight: 28, large: true, ordinaryCap: 1, flameHalf: true, electricWeak: true, spellcaster: true, spellTheme: 'flame'}],
  [168, 58, 90, 75, 8, 220, 350, 3, 45, 1, '5d6', [
    attack('深境撕裂', 80, '2d6'),
    attack('缠绕吞噬', 75, '3d6', {grapple: true, dot: '2d6', cooldown: 45})
  ], {large: true, regen: 2, spellcaster: true, spellTheme: 'abyss'}],
  [171, 45, 75, 70, 8, 160, 220, 2, 38, 4, '3d6', [
    attack('腐蚀接触', 70, '1d8+db', {poison: '1d8', cooldown: 25}),
    attack('蛞蝓重压', 65, '3d6', {area: 'circle', size: 1, cap: 3, windup: 5, cooldown: 45, adaptation: true})
  ], {large: true, spellcaster: true, spellTheme: 'rot'}],
  [172, 65, 90, 75, 12, 200, 500, 3, 45, 10, '3d6', [
    attack('四爪猛击', 75, '3d6'),
    attack('北原寒角', 60, '3d6+1d6', {windup: 4, cooldown: 35})
  ], {large: true, spellcaster: true, spellTheme: 'frost'}],
  [174, 55, 80, 75, 8, 250, 325, 3, 40, 0, '5d6', [
    attack('触手猛击', 50, '2d6+2'),
    attack('玄石跃砸', 70, '5d6+6', {reach: 2, area: 'circle', size: 1, cap: 3, windup: 5, cooldown: 45, adaptation: true})
  ], {large: true, bulletsHalf: true, impaleMinimum: true, spellcaster: true, spellTheme: 'rot'}],
  [176, 48, 80, 70, 9, 185, 220, 2, 40, 4, '4d6', [
    attack('巨尾拍击', 70, '2d6+db'),
    attack('破甲尾刺', 65, '2d8', {type: 'supernatural', reach: 4, ranged: true, impale: true, cooldown: 30, adaptation: true})
  ], {large: true, spellcaster: true, spellTheme: 'void'}],
  [177, 33, 175, 75, 15, 175, 160, 2, 75, 10, '3d6', [
    attack('毒爪扑击', 80, '1d4+db', {poison: '1d8', cooldown: 25}),
    attack('猛兽撕咬', 70, '1d8+db')
  ], {large: true, spellcaster: true, spellTheme: 'rot'}],
  [178, 27, 85, 90, 10, 110, 160, 2, 42, 2, '2d6', [
    attack('秘法重击', 75, '2d6'),
    attack('寒雾侵袭', 70, '1d8', {type: 'supernatural', reach: 3, ranged: true, cooldown: 35})
  ], {spellcaster: true, spellTheme: 'void'}],
  [182, 32, 110, 100, 10, 100, 180, 2, 55, 0, '1d6', [
    attack('闪光长袍冲击', 85, '2d6', {type: 'supernatural', adaptation: true}),
    attack('秘法震荡', 75, '2d8', {type: 'supernatural', reach: 4, ranged: true, cooldown: 35})
  ], {spellcaster: true, spellTheme: 'void'}],
  [183, 60, 135, 120, 15, 125, 530, 4, 68, 0, '1d6', [
    attack('利刃黄袍', 90, '1d6+db'),
    attack('苍白面具亲吻', 85, '1d4', {grapple: true, drainPower: '2d6', cooldown: 40, adaptation: true})
  ], {spellcaster: true, spellTheme: 'void'}],
  [189, 30, 100, 100, 12, 155, 250, 2, 50, 0, '2d6', [
    attack('旧神圣拳', 70, '1d3+db'),
    attack('秘法光芒', 75, '2d6', {type: 'supernatural', reach: 4, ranged: true, cooldown: 35, adaptation: true})
  ], {flight: 20, regen: 2, spellcaster: true, spellTheme: 'flame'}],
  [194, 33, 75, 70, 15, 175, 250, 2, 40, 6, '2d6', [
    attack('圣炎拳击', 85, '1d3+db'),
    attack('爆炎轰击', 80, '3d6', {type: 'fire', reach: 4, area: 'circle', size: 1, cap: 3, windup: 5, cooldown: 40, adaptation: true})
  ], {flameHalf: true, spellcaster: true, spellTheme: 'flame'}],
  [199, 61, 120, 90, 10, 150, 250, 3, 60, 8, '5d6', [
    attack('钩爪穿刺', 80, '2d6+1d6'),
    attack('掠夺之吻', 70, '2d6', {grapple: true, drainPower: '2d6', cooldown: 45, adaptation: true})
  ], {large: true, regen: 1, spellcaster: true, spellTheme: 'void'}],
  [205, 58, 100, 80, 16, 175, 380, 3, 50, 0, '4d6', [
    attack('暗影锤击', 80, '3d6'),
    attack('终末吞没', 70, 'db', {type: 'supernatural', windup: 5, area: 'circle', size: 1, cap: 3, cooldown: 45, adaptation: true})
  ], {large: true, bulletsHalf: true, spellcaster: true, spellTheme: 'rot'}],
  [206, 55, 40, 75, 6, 200, 400, 3, 25, 0, '3d6', [
    attack('脓触鞭打', 70, '3d6'),
    attack('枯萎攫握', 70, '1d8', {grapple: true, drainPower: '2d6', cooldown: 40})
  ], {large: true, bulletsHalf: true, spellcaster: true, spellTheme: 'rot'}],
  [209, 31, 100, 110, 12, 210, 220, 1, 60, 4, '3d6', [
    attack('渊邃战矛', 85, '3d6'),
    attack('古老圣光束', 85, '4d6', {type: 'supernatural', reach: 5, ranged: true, windup: 4, cooldown: 35, adaptation: true})
  ], {regen: 2, spellcaster: true, spellTheme: 'void'}],
  [212, 17, 130, 120, 11, 80, 105, 1, 60, 0, '1d4', [
    attack('万貌秘击', 80, '1d6+db', {type: 'supernatural', drainPower: '1d6'}),
    attack('混沌戏法', 85, '2d6', {type: 'supernatural', reach: 4, ranged: true, cooldown: 30, adaptation: true})
  ], {spellcaster: true, spellTheme: 'void'}],
  [215, 30, 90, 90, 8, 140, 205, 1, 45, 2, '2d6', [
    attack('墓主死触', 80, '2d6+db', {type: 'supernatural', poison: '1d10', cooldown: 20, adaptation: true})
  ], {bulletsHalf: true, spellcaster: true, spellTheme: 'rot'}],
  [219, 85, 110, 100, 10, 360, 350, 2, 55, 5, '8d6', [
    attack('毁灭巨爪', 75, 'db'),
    attack('狂狮践踏', 50, '4d6', {area: 'circle', size: 1, cap: 3, windup: 5, cooldown: 45, adaptation: true})
  ], {large: true, spellcaster: true, spellTheme: 'void'}],
  [220, 26, 100, 120, 9, 115, 175, 2, 50, 0, '1d6', [
    attack('巫宴秘触', 90, '1d6+db', {type: 'supernatural', drainPower: '1d6'})
  ], {spellcaster: true, spellTheme: 'void'}],
  [221, 15, 95, 120, 12, 60, 95, 1, 48, 0, '0', [
    attack('权杖能量冲击', 95, '2d10+4', {type: 'supernatural', reach: 5, ranged: true, cooldown: 25, adaptation: true})
  ], {regen: 1, bulletsHalf: true, spellcaster: true, spellTheme: 'void'}],
  [223, 39, 95, 110, 8, 155, 220, 3, 45, 0, '3d6', [
    attack('镰刀群斩', 75, '1d4+db'),
    attack('触须攫吻', 80, '1d6', {grapple: true, dot: '1d6', cooldown: 40, adaptation: true})
  ], {large: true, spellcaster: true, spellTheme: 'rot'}],
  [224, 70, 95, 110, 16, 400, 250, 2, 48, 0, '10d6', [
    attack('血舌巨爪', 80, 'db'),
    attack('狂嚎震波', 75, '3d6', {type: 'supernatural', area: 'circle', size: 1, cap: 4, reach: 2, windup: 6, cooldown: 50, adaptation: true})
  ], {large: true, spellcaster: true, spellTheme: 'void'}],
  [227, 70, 95, 115, 12, 380, 265, 2, 48, 10, '9d6', [
    attack('暗影附肢', 80, '4d6'),
    attack('黑暗攫握', 75, '3d6', {grapple: true, dot: '1d6', cooldown: 45})
  ], {large: true, spellcaster: true, spellTheme: 'void'}],
  [232, 86, 120, 110, 14, 300, 600, 3, 60, 0, '6d6', [
    attack('原质利爪', 90, '3d6'),
    attack('原生质倾轧', 85, 'db', {reach: 2, area: 'circle', size: 1, cap: 4, windup: 6, cooldown: 50, adaptation: true})
  ], {large: true, bulletsHalf: true, regen: 1, spellcaster: true, spellTheme: 'rot'}],
  [235, 90, 100, 90, 9, 200, 600, 2, 50, 10, '5d6', [
    attack('沉渊触须', 90, '2d6+1d6'),
    attack('巨尾横扫', 70, '3d6', {reach: 2, area: 'circle', size: 1, cap: 3, windup: 5, cooldown: 45, adaptation: true})
  ], {large: true, regen: 2, spellcaster: true, spellTheme: 'abyss'}]
];

const typicalPower = {
  3: 53, 4: 100, 7: 53, 8: 175, 10: 58, 11: 88, 12: 83, 15: 65, 16: 105, 20: 50, 21: 53, 23: 175, 24: 53,
  26: 83, 28: 53, 29: 65, 31: 83, 32: 80, 34: 53, 35: 65, 38: 105, 41: 85, 43: 53, 44: 53, 46: 50, 53: 70,
  55: 175, 58: 65, 59: 65, 63: 53, 64: 90, 65: 65, 66: 53, 70: 88, 71: 88, 77: 53, 80: 65, 84: 53,
  85: 53, 86: 65, 87: 53, 88: 90, 89: 53, 91: 80, 92: 80, 94: 175, 95: 175, 99: 60, 100: 123, 101: 210,
  105: 53, 106: 18, 107: 53, 110: 60, 114: 60, 116: 65, 124: 65, 128: 65, 132: 53, 133: 45, 138: 150,
  145: 120, 146: 125, 149: 80, 150: 200, 151: 110, 152: 200, 155: 180, 159: 150, 165: 100, 167: 160,
  168: 140, 171: 120, 172: 150, 173: 175, 174: 150, 176: 130, 177: 100, 178: 110, 182: 150, 183: 175,
  189: 190, 190: 180, 194: 150, 199: 150, 205: 125, 206: 200, 208: 190, 209: 200, 211: 180, 212: 250,
  213: 250, 215: 150, 219: 220, 220: 250, 221: 250, 223: 250, 224: 250, 227: 250, 232: 200, 235: 175
};

const favoriteArenas = {
  3: 'yuggoth-spire', 4: 'ulthar-sanctuary', 7: 'carcosa-mirror', 8: 'azathoth-court', 10: 'innsmouth-reef',
  11: 'azathoth-court', 12: 'kadath-frost', 15: 'carcosa-mirror', 16: 'rlyeh-pillars', 20: 'rlyeh-pillars',
  21: 'rlyeh-pillars', 23: 'kadath-frost', 24: 'azathoth-court', 26: 'rlyeh-pillars', 28: 'innsmouth-reef',
  29: 'cthugha-forge', 31: 'innsmouth-reef', 32: 'tindalos-angles', 34: 'ulthar-sanctuary', 35: 'ulthar-sanctuary',
  38: 'kadath-frost', 41: 'yuggoth-spire', 43: 'kadath-frost', 44: 'cthugha-forge', 46: 'yuggoth-spire',
  53: 'kadath-frost', 55: 'azathoth-court', 58: 'carcosa-mirror', 59: 'carcosa-mirror', 63: 'carcosa-mirror',
  64: 'azathoth-court', 65: 'yuggoth-spire', 66: 'kadath-frost', 70: 'innsmouth-reef', 71: 'innsmouth-reef',
  77: 'ulthar-sanctuary', 80: 'yuggoth-spire', 84: 'kadath-frost', 85: 'azathoth-court', 86: 'azathoth-court',
  87: 'azathoth-court', 88: 'yuggoth-spire', 89: 'rlyeh-pillars', 91: 'innsmouth-reef', 92: 'carcosa-mirror',
  94: 'tindalos-angles', 95: 'tindalos-angles', 99: 'kadath-frost', 100: 'tindalos-angles', 101: 'tindalos-angles',
  105: 'ulthar-sanctuary', 106: 'yuggoth-spire', 107: 'ulthar-sanctuary', 110: 'cthugha-forge', 114: 'kadath-frost',
  116: 'cthugha-forge', 124: 'yuggoth-spire', 128: 'yuggoth-spire', 132: 'cthugha-forge', 133: 'ulthar-sanctuary',
  138: 'tindalos-angles', 145: 'innsmouth-reef', 146: 'azathoth-court', 149: 'innsmouth-reef', 150: 'cthugha-forge',
  151: 'cthugha-forge', 152: 'rlyeh-pillars', 155: 'rlyeh-pillars', 159: 'rlyeh-pillars', 165: 'cthugha-forge',
  167: 'ulthar-sanctuary', 168: 'rlyeh-pillars', 171: 'innsmouth-reef', 172: 'kadath-frost', 173: 'azathoth-court',
  174: 'tindalos-angles', 176: 'cthugha-forge', 177: 'ulthar-sanctuary', 178: 'carcosa-mirror', 182: 'carcosa-mirror',
  183: 'carcosa-mirror', 189: 'ulthar-sanctuary', 190: 'kadath-frost', 194: 'cthugha-forge', 199: 'ulthar-sanctuary',
  205: 'ulthar-sanctuary', 206: 'yuggoth-spire', 208: 'innsmouth-reef', 209: 'tindalos-angles', 211: 'yuggoth-spire',
  212: 'tindalos-angles', 213: 'azathoth-court', 215: 'ulthar-sanctuary', 219: 'ulthar-sanctuary', 220: 'carcosa-mirror',
  221: 'carcosa-mirror', 223: 'cthugha-forge', 224: 'azathoth-court', 227: 'azathoth-court', 232: 'yuggoth-spire',
  235: 'rlyeh-pillars'
};

const bossRows = [
  [23, 420, 15, 35, 12, 600, 755, 3, 10, 12, '12d6', [
    attack('行星碾压', 85, '8d6', {area: 'circle', size: 1, cap: 5, windup: 5, cooldown: 22, adaptation: true}),
    attack('巨口酸液', 70, '4d6', {reach: 5, ranged: true, poison: '1d10', area: 'circle', size: 1, cap: 5, cooldown: 30})
  ], {large: true, flameHalf: true, regen: 3, isBoss: true}],
  [150, 260, 100, 105, 10, 400, 600, 4, 50, 10, '8d6', [
    attack('烈焰伪肢', 80, '4d6', {type: 'fire'}),
    attack('星焰炎爆', 75, '5d6', {type: 'fire', reach: 4, ranged: true, area: 'circle', size: 2, cap: 6, windup: 4, cooldown: 24, adaptation: true})
  ], {flight: 16, large: true, flameHalf: true, electricWeak: true, regen: 4, spellcaster: true, spellTheme: 'flame', isBoss: true}],
  [152, 260, 100, 115, 14, 700, 600, 3, 50, 12, '10d6', [
    attack('拉莱耶粉碎', 95, '6d6', {area: 'circle', size: 1, cap: 5, windup: 4, cooldown: 22}),
    attack('舀海攫握', 90, '4d6', {grapple: true, dot: '2d6', cooldown: 32})
  ], {flight: 12, large: true, regen: 5, spellcaster: true, spellTheme: 'abyss', isBoss: true}],
  [155, 240, 100, 95, 12, 190, 800, 5, 50, 10, '4d6', [
    attack('四重钩爪', 85, '3d6'),
    attack('深渊冲撞', 75, '4d6', {area: 'line', size: 2, cap: 5, windup: 4, cooldown: 25})
  ], {flight: 12, large: true, regen: 4, spellcaster: true, spellTheme: 'abyss', isBoss: true}],
  [167, 290, 40, 85, 6, 450, 400, 4, 20, 12, '8d6', [
    attack('异世触肢', 85, '4d6', {area: 'circle', size: 1, cap: 4, cooldown: 20}),
    attack('石化吞噬', 80, '3d6', {grapple: true, dot: '2d6', cooldown: 32})
  ], {large: true, regen: 5, spellcaster: true, spellTheme: 'abyss', isBoss: true}],
  [173, 520, 30, 90, 0, 150, 380, 5, 15, 2, '0', [
    attack('疯狂触手', 90, '2d6', {reach: 4, ranged: true}),
    attack('噩梦精神震波', 80, '3d6', {type: 'supernatural', reach: 4, area: 'circle', size: 2, cap: 6, windup: 4, cooldown: 22, adaptation: true})
  ], {large: true, regen: 4, spellcaster: true, spellTheme: 'void', isBoss: true}],
  [190, 250, 150, 100, 16, 250, 750, 4, 75, 10, '8d6', [
    attack('风行破甲爪', 85, '4d6', {type: 'supernatural'}),
    attack('极寒风暴', 80, '3d6', {type: 'supernatural', reach: 3, area: 'circle', size: 1, cap: 6, windup: 4, cooldown: 24, adaptation: true})
  ], {flight: 24, large: true, flameWeak: true, regen: 3, spellcaster: true, spellTheme: 'frost', isBoss: true}],
  [208, 270, 130, 95, 16, 200, 300, 4, 65, 12, '8d6', [
    attack('孪生利爪', 80, '5d6', {area: 'line', size: 1, cap: 3, cooldown: 18}),
    attack('黑绿黏质', 65, '2d6', {reach: 4, ranged: true, poison: '1d10', cooldown: 25})
  ], {flight: 10, large: true, regen: 3, spellcaster: true, spellTheme: 'abyss', isBoss: true}],
  [211, 320, 80, 90, 18, 450, 800, 5, 40, 4, '10d6', [
    attack('亵渎碾压', 90, '6d6'),
    attack('黑焰焰珥', 75, '4d6', {type: 'fire', reach: 4, ranged: true, area: 'circle', size: 1, cap: 5, windup: 4, cooldown: 22})
  ], {large: true, bulletsHalf: true, regen: 3, spellcaster: true, spellTheme: 'flame', isBoss: true}],
  [213, 340, 125, 85, 20, 750, 1000, 4, 60, 14, '10d6', [
    attack('八触挥打', 95, '4d6'),
    attack('五级地震', 90, '5d6', {reach: 2, area: 'circle', size: 2, cap: 6, windup: 5, cooldown: 25})
  ], {large: true, regen: 4, isBoss: true}]
];

const hydrate = ([id, hp, dex, int, mov, str, con, attacks, dodge, armor, db, skills, traits = {}]) => {
  const entry = catalog.find(row => row.id === id);
  if (!entry || !(hp > 0)) throw Error('斗蛐蛐怪物数据异常 ' + id);
  return {
    id,
    name: entry.name_cn,
    nameEn: entry.name_en || '',
    category: entry.category,
    source: entry.name_cn + '属性表',
    favoriteArena: favoriteArenas[id] || 'rlyeh-pillars',
    hp,
    dex,
    int,
    mov,
    str,
    con,
    pow: typicalPower[id] || 60,
    attacks,
    dodge,
    armor,
    db,
    skills,
    traits
  };
};

const roster = rows.map(hydrate);
const bossRoster = bossRows.map(hydrate);
const allMonsters = [...roster, ...bossRoster];
roster.bossRoster = bossRoster;
roster.allMonsters = allMonsters;

module.exports = roster;
