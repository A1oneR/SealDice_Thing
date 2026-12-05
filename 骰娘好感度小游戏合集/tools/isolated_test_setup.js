'use strict';
// Each node:test worker uses a scratch directory, including older tests that do
// not set AFF_ESTATE_DATA_DIR. Never run them against developer saves.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'estate-regression-'+process.pid+'-'));
process.env.AFF_ESTATE_DATA_DIR=dir;
process.on('exit',()=>{try{fs.rmSync(dir,{recursive:true,force:true});}catch(_){}});
