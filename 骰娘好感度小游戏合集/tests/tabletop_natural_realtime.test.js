'use strict';
const test=require('node:test'),{runNaturalRealtime}=require('./helpers/natural_realtime_suite');
test('五种原规则桌游双账户HTTP/WS自然终局与恢复',t=>runNaturalRealtime(t,['alchemy','fishingCard','tomb','dmd','love']));
