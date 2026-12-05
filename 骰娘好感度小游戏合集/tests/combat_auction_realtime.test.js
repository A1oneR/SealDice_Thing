'use strict';
const test=require('node:test'),{runNaturalRealtime}=require('./helpers/natural_realtime_suite');
test('恶魔、竞拍、赏金双账户HTTP/WS自然终局与恢复',t=>runNaturalRealtime(t,['demon','auction','bounty']));
