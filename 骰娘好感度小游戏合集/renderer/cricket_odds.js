'use strict';

const {parentPort,workerData}=require('node:worker_threads');
const {createCricketMatches}=require('./cricket_match');

try {
  const matches=createCricketMatches({profiles:new Map()});
  parentPort.postMessage({ok:true,value:matches.prepare(workerData.count,workerData.teams,workerData.previous,workerData.boss)});
} catch (error) {
  parentPort.postMessage({ok:false,error:error.message});
}
