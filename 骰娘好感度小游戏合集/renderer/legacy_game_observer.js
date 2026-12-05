'use strict';
// Listeners belong to a live engine instance, never to persisted game state.
function createGameObserver(){
  const listeners=new WeakMap();
  return {
    observeActions(game,listener){
      let set=listeners.get(game);if(!set)listeners.set(game,set=new Set());
      set.add(listener);
      return ()=>{set.delete(listener);if(!set.size)listeners.delete(game);};
    },
    emit(game,actor,action){
      if(actor?.isBot)for(const listener of [...(listeners.get(game)||[])])listener(actor,action);
    }
  };
}
module.exports={createGameObserver};
