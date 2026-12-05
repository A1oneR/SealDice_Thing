// Synthetic Goja negative control for raw incoming profile checkpoints.
package main

import (
	"encoding/json"
	"fmt"
	"os"
	"reflect"
	"strings"

	"github.com/dop251/goja"
)

func main(){
	read:=func(path string)string{data,err:=os.ReadFile(path);if err!=nil{panic(err)};return strings.ReplaceAll(string(data),"\r\n","\n")}
	source,baseline:=read(os.Args[1]),read(os.Args[2])
	function:=func(text,name string)string{start:=strings.Index(text,"  function "+name+"(");if start<0{panic(name)};end:=strings.Index(text[start:],"\n  }\n");if end<0{panic(name)};return text[start:start+end+len("\n  }")]}
	program:=""
	for _,name:=range []string{"emptyGameStats","getIndustryVeinAt","compactIndustrialSelfLots","profileStorageStringify"}{program+=function(source,name)+"\n"}
	program+=strings.Replace(function(baseline,"profileStorageStringify"),"function profileStorageStringify(","function previousWriter(",1)+"\n"
	vm:=goja.New()
	_,err:=vm.RunString(program+`
const INDUSTRY_ITEMS=[{id:'iron_plate',name:'铁板'}],GAME_NAMES={};
const input={id:'QQ:synthetic-checkpoint',coins:12364,affection:101,logaiModelQuotas:{model:3},logaiGenerationTransactions:{receipt:{refunded:false}},estate:{industry:{machines:{}},warehouse:{'铁板':7775},warehouseProduced:{'铁板':7775},warehouseLots:{'铁板':[]}},estateHoldings:[{estate:{industry:{machines:{}},warehouse:{'food':2},warehouseLots:{food:[{source:'self',count:1,cost:0,storedAt:1000,protected:true},{source:'self',count:1,cost:0,storedAt:2000,protected:true}]}}}]};
for(let i=0;i<7775;i++)input.estate.warehouseLots['铁板'].push({source:'self',count:1,cost:0,storedAt:1791700000000-i*30000,protected:true});
function inspect(value){
 const before=JSON.stringify(value),old=previousWriter(value),saved=profileStorageStringify(value),parsed=JSON.parse(saved);
 if(JSON.parse(old).estate.warehouseLots['铁板'].length!==7775)throw Error('Negative control did not reproduce');
 if(parsed.estate.warehouseLots['铁板'].length!==1||parsed.estate.warehouseLots['铁板'][0].count!==7775||parsed.estate.warehouse['铁板']!==7775)throw Error('Inventory changed');
 if(parsed.coins!==12364||parsed.logaiModelQuotas.model!==3||parsed.logaiGenerationTransactions.receipt.refunded!==false)throw Error('Balance/receipt changed');
 if(parsed.estateHoldings[0].estate.warehouseLots.food.length!==2)throw Error('Food batch dates lost');
 function equal(a,b){if(a===b)return true;if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(key=>Object.prototype.hasOwnProperty.call(b,key)&&equal(a[key],b[key]));}
 if(!equal(JSON.parse(JSON.stringify(value)),JSON.parse(before)))throw Error('Caller mutated');
 return JSON.stringify({oldBytes:old.length,newBytes:saved.length,saved:parsed});
}`);if err!=nil{panic(err)}
	initial,err:=vm.RunString("JSON.stringify(input)");if err!=nil{panic(err)}
	var foreign map[string]interface{};if err=json.Unmarshal([]byte(initial.String()),&foreign);err!=nil{panic(err)}
	if err=vm.Set("foreignInput",foreign);err!=nil{panic(err)}
	nativeResult,err:=vm.RunString("inspect(input)");if err!=nil{panic(err)}
	foreignResult,err:=vm.RunString("inspect(foreignInput)");if err!=nil{panic(err)}
	var native,foreignValue map[string]interface{}
	if err=json.Unmarshal([]byte(nativeResult.String()),&native);err!=nil{panic(err)}
	if err=json.Unmarshal([]byte(foreignResult.String()),&foreignValue);err!=nil{panic(err)}
	equal:=reflect.DeepEqual(native["saved"],foreignValue["saved"])
	output,_:=json.Marshal(map[string]interface{}{"ok":equal,"engine":"goja","nativeAndGoMapEqual":equal,"baselineRows":7775,"storedRows":1,"callerUnchanged":true,"oldCodeUnits":native["oldBytes"],"newCodeUnits":native["newBytes"],"liveDataUsed":false})
	fmt.Println(string(output));if !equal{os.Exit(1)}
}
