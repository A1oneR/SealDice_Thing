// Local synthetic probe. Run from the core's Go module with the plugin path.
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
 source, err := os.ReadFile(os.Args[1]); if err != nil { panic(err) }
 text := strings.ReplaceAll(string(source), "\r\n", "\n")
 program := ""
 for _, name := range []string{"int", "nowMs", "compactIndustrialSelfLots", "normalizeWarehouseLots", "ensureWarehouseLots", "syncWarehouseItem", "addWarehouseLot", "deductWarehouseStock"} {
  start := strings.Index(text, "  function " + name + "("); if start < 0 { panic(name) }
  end := strings.Index(text[start:], "\n  }\n"); if end < 0 { panic(name) }
  program += text[start:start+end+len("\n  }")] + "\n"
 }
 vm := goja.New()
 _, err = vm.RunString(program + `
const INDUSTRY_ITEMS=[{id:'iron_ore',name:'铁矿石'}],now=1791700000000;
const findIndustryItem=name=>INDUSTRY_ITEMS.find(item=>item.id===name||item.name===name);
const estate={warehouse:{'铁矿石':6843,'优质小麦':3},warehouseProduced:{'铁矿石':6843,'优质小麦':3},warehouseLots:{'铁矿石':[],'优质小麦':[]}};
for(let i=0;i<6843;i++)estate.warehouseLots['铁矿石'].push({source:'self',count:1,cost:0,storedAt:now-i*30000,protected:true});
for(let i=0;i<3;i++)estate.warehouseLots['优质小麦'].push({source:'self',count:1,cost:0,storedAt:now-i*3600000,protected:true});
function exercise(e){
 const foodValue=()=>JSON.stringify(e.warehouseLots['优质小麦'].map(l=>[l.source,l.count,l.cost,l.storedAt,l.protected]));
 const foodBefore=foodValue();
 ensureWarehouseLots(e,now);
 for(let i=0;i<100;i++)addWarehouseLot(e,'铁矿石',2,0,'self',true,now+i*30000);
 if(e.warehouseLots['铁矿石'].length!==1||e.warehouse['铁矿石']!==7043||e.warehouseProduced['铁矿石']!==7043||e.warehouseCosts['铁矿石']!==0)throw Error('Industrial inventory changed: '+JSON.stringify({lots:e.warehouseLots['铁矿石'],quantity:e.warehouse['铁矿石'],protected:e.warehouseProduced['铁矿石'],cost:e.warehouseCosts['铁矿石']}));
 if(foodBefore!==foodValue())throw Error('Food batch dates changed');
 const mixed=[{source:'self',count:1,cost:0,storedAt:now,protected:true},{source:'market',count:1,cost:7,storedAt:now+1,protected:false}];
 if(compactIndustrialSelfLots('铁矿石',mixed)!==mixed)throw Error('Mixed FIFO batches changed');
 if(deductWarehouseStock(e,'铁矿石',123)!==123||e.warehouse['铁矿石']!==6920||e.warehouseProduced['铁矿石']!==6920)throw Error('Input deduction changed');
 return JSON.stringify(e);
}
JSON.stringify(estate);`)
 if err != nil { panic(err) }
 initial, err := vm.RunString("JSON.stringify(estate)"); if err != nil { panic(err) }
 var foreign map[string]interface{}
 if err=json.Unmarshal([]byte(initial.String()), &foreign); err != nil { panic(err) }
 if err=vm.Set("foreignEstate", foreign); err != nil { panic(err) }
 nativeResult, err := vm.RunString("exercise(estate)"); if err != nil { panic(err) }
 foreignResult, err := vm.RunString("exercise(foreignEstate)"); if err != nil { panic(err) }
 var nativeValue, foreignValue interface{}
 if err=json.Unmarshal([]byte(nativeResult.String()), &nativeValue); err != nil { panic(err) }
 if err=json.Unmarshal([]byte(foreignResult.String()), &foreignValue); err != nil { panic(err) }
 equal:=reflect.DeepEqual(nativeValue,foreignValue)
 result,_:=json.Marshal(map[string]interface{}{"ok":equal,"engine":"goja","nativeAndGoMapEqual":equal,"inputIndustrialBatchRows":6843,"outputIndustrialBatchRows":1,"quantityAfter100Deposits":7043,"quantityAfterDeduction":6920,"perishableDatesUnchanged":true,"mixedFIFOPreserved":true,"liveDataUsed":false})
 fmt.Println(string(result));if !equal { os.Exit(1) }
}
