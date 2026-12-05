'use strict';

// Only authenticated plugin calls can use this domain. Browsers cannot grant
// themselves assets or claim the dice-master exemption.
const operations = new Set(['model-consume','model-refund','prompt-consume','prompt-refund','comic-consume','comic-refund','reward','status','receipt-status']);
const isStorageKey = key => /^aff\.logai\.(?:comic\.v1:|receipt:)/.test(key);

async function command(runtime, profile, args, options) {
  if (!options.trustedPlugin) throw Error('外部结算仅允许可信插件调用');
  const [op, first, second, reason] = args;
  if (!operations.has(op)) throw Error('未知外部结算操作');
  const {api} = runtime;
  const ctx = {isPrivate:true,privilegeLevel:options.diceMaster ? 100 : 0,player:{userId:profile.id,name:profile.name}};
  const msg = {sender:{userId:profile.id,nickname:profile.name}};
  let result;
  switch (op) {
    case 'model-consume': result=api.consumeModelQuota(ctx,msg,first,options.requestId); break;
    case 'model-refund': result={ok:api.refundModelQuota(ctx,msg,first)}; break;
    case 'prompt-consume': result=api.consumePromptQuota(ctx,msg,options.requestId); break;
    case 'prompt-refund': result={ok:api.refundPromptQuota(ctx,msg,first)}; break;
    case 'comic-consume': result=api.consumeComicGeneration(ctx,msg,options.requestId); break;
    case 'comic-refund': result={ok:api.refundComicGeneration(ctx,msg,first)}; break;
    case 'reward': {
      result=api.rewardExternalRecord(ctx,msg,args,options.requestId);
      break;
    }
    case 'status': result={ok:true,...api.getStoreData(ctx,msg),comic:api.getComicGenerationStatus(ctx,msg)}; break;
    case 'receipt-status': result=api.getQuotaReceipt(ctx,msg,first); break;
  }
  Object.assign(profile,api.loadProfile(profile.id,profile.name));
  return {messages:[],view:null,result};
}
module.exports={command,operations,isStorageKey};
