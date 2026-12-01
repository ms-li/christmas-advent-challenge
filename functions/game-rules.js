/* Shared by Classroom mode and the authoritative server. */
(function () {
"use strict";
const shuffle=(arr, random = Math.random)=>{arr=[...arr];for(let i=arr.length-1;i>0;i--){let j=Math.floor(random()*(i+1));[arr[i],arr[j]]=[arr[j],arr[i]]}return arr};
const DOOR_COUNT=24;
const SHAPES=["bauble","star","bell"];

function canAccept(state, task){
 const [mine,opponent]=[state.scores[state.turn],state.scores[1-state.turn]];
 if(task[5]==="transfer1")return opponent>=1;
 if(task[5]==="trade2")return mine>=1&&opponent>=2;
 return true;
}
function selectTask(state, bank, random = Math.random){
 const remaining=bank.filter(task=>task[0]===state.level&&!state.used.includes(task));
 if(!remaining.length)return null;

 // Prefer playable cards. If only transfers remain, their decline action
 // still lets the class complete the door without creating decorations.
 const eligible=remaining.filter(task=>canAccept(state, task));
 const candidates=eligible.length?eligible:remaining;
 const usedByCategory={};
 for(const task of state.used){
  const category=task[1];
  usedByCategory[category]=(usedByCategory[category]||0)+1;
 }
 const timesUsed=task=>usedByCategory[task[1]]||0;
 const min=Math.min(...candidates.map(timesUsed));
 return shuffle(candidates.filter(task=>timesUsed(task)===min), random)[0];
}

function syncScores(state){state.scores=[0,1].map(p=>state.ornaments.filter(o=>o.owner===p).length)}
function addOrnament(state, player, random = Math.random){
 const id=++state.nextOrnamentId;
 state.ornaments.push({id,owner:player,shape:SHAPES[Math.floor(random()*SHAPES.length)]});
 syncScores(state);
}
function giveOrnament(state, from, to, random = Math.random){
 const possible=state.ornaments.filter(o=>o.owner===from);
 if(!possible.length)return false;
 possible[Math.floor(random()*possible.length)].owner=to;
 syncScores(state);return true;
}
function exchangeOrnaments(state, player){
 const them=1-player;
 if(state.scores[player]<1||state.scores[them]<2)return false;
 const offered=state.ornaments.find(o=>o.owner===player);
 const received=state.ornaments.filter(o=>o.owner===them).slice(0,2);
 offered.owner=them;for(const o of received)o.owner=player;
 syncScores(state);return true;
}
function initialGame(level, random = Math.random) {
 return {
  level, turn:0, scores:[0,0], ornaments:[], nextOrnamentId:0,
  opened:[], used:[], numbers:shuffle(Array.from({length:DOOR_COUNT},(_,i)=>i+1), random),
  ended:false, active:null
 };
}

const allowed = {
 both:["accept","decline"],
 transfer1:["accept","decline"],
 trade2:["accept","decline"],
 opponentgift:["opponent","decline"],
 opponentchallenge:["opponent","award"],
 gamble:["award","gamble"]
};

function resolveReward(state, task, action, random = Math.random) {
 const special = task[5];
 if (!(allowed[special] ?? ["award","decline"]).includes(action)) return {valid:false};
 const player = state.turn;
 if (action === "accept" && !canAccept(state, task)) return {valid:false};
 let gamble = null;
 switch (action) {
  case "award": addOrnament(state, player, random); break;
  case "opponent": addOrnament(state, 1-player, random); break;
  case "accept":
   if (special === "both") {
    addOrnament(state, 0, random);
    addOrnament(state, 1, random);
   } else if (special === "transfer1") {
    giveOrnament(state, 1-player, player, random);
   } else {
    exchangeOrnaments(state, player);
   }
   break;
  case "gamble":
   gamble = random() < .5 ? 3 : 0;
   for (let i=0; i<gamble; i++) addOrnament(state, player, random);
   break;
 }
 return {valid:true, gamble};
}

const AdventRules = { DOOR_COUNT, initialGame, canAccept, selectTask, resolveReward, addOrnament };
if (typeof module === "object") module.exports = AdventRules;
else globalThis.AdventRules = AdventRules;
})();
