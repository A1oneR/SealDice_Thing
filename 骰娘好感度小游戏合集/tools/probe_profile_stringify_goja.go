// Standalone local probe: go run this-file.go path/to/plugin.js
package main

import (
	"encoding/json"
	"fmt"
	"os"
	"reflect"
	"strings"

	"github.com/dop251/goja"
)

func main() {
	source, err := os.ReadFile(os.Args[1])
	if err != nil { panic(err) }
	text := strings.ReplaceAll(string(source), "\r\n", "\n")
	function := func(name string) string {
		start := strings.Index(text, "  function " + name + "(")
		if start < 0 { panic(name) }
		end := strings.Index(text[start:], "\n  }\n")
		if end < 0 { panic(name) }
		return text[start:start+end+len("\n  }")]
	}
	vm := goja.New()
	program := function("emptyGameStats") + "\n" + function("getIndustryVeinAt") + "\n" + function("profileStorageStringify") + `
const GAME_NAMES={poker:'',blackjack:'',fishing:'',work:'',auction:''};
const p={id:'QQ:local-probe',registered:true,coins:123,stats:{},estate:{industry:{machines:{},veinOverrides:{},veins:{},lastTick:123}}};
for(const game of Object.keys(GAME_NAMES))p.stats[game]=emptyGameStats();
for(let i=0;i<601;i++){const key=(i%30+1)+','+(Math.floor(i/30)+1);p.estate.industry.machines[key]={type:'conveyor',anchor:key,dir:'>',recipe:'',size:'1x1',isPart:false,w:1,h:1,accumSec:0,level:1,totalCost:0,burnRemainSec:0,filter:'',filterMode:'filter',filterTarget:'side',sideDir:'',horizDir:'>',vertDir:'v',outPortIdx:0,buffer:{},outBuffer:{},horizBuffer:{},vertBuffer:{},portFilters:{}};}
for(let y=1;y<=30;y++)for(let x=1;x<=30;x++)p.estate.industry.veins[x+','+y]=getIndustryVeinAt(p,x,y);
JSON.stringify({expanded:JSON.stringify(p),compact:profileStorageStringify(p)});`
	result, err := vm.RunString(program)
	if err != nil { panic(err) }
	var native map[string]string
	if err = json.Unmarshal([]byte(result.String()), &native); err != nil { panic(err) }
	var foreign map[string]interface{}
	if err = json.Unmarshal([]byte(native["expanded"]), &foreign); err != nil { panic(err) }
	if err = vm.Set("foreignProfile", foreign); err != nil { panic(err) }
	foreignResult, err := vm.RunString("profileStorageStringify(foreignProfile)")
	if err != nil { panic(err) }
	var nativeValue, foreignValue interface{}
	if err = json.Unmarshal([]byte(native["compact"]), &nativeValue); err != nil { panic(err) }
	if err = json.Unmarshal([]byte(foreignResult.String()), &foreignValue); err != nil { panic(err) }
	equal := reflect.DeepEqual(nativeValue, foreignValue)
	output := map[string]interface{}{"expandedBytes":len(native["expanded"]),"nativeCompactBytes":len(native["compact"]),"foreignMapCompactBytes":len(foreignResult.String()),"semanticEqual":equal,"liveDataUsed":false}
	encoded, _ := json.Marshal(output)
	fmt.Println(string(encoded))
	if len(os.Args)>2 && os.Args[2]=="--assert" && (!equal || len(foreignResult.String())>len(native["expanded"])/4) { os.Exit(1) }
}
