// Read a candidate into an in-memory BuntDB. Never open a persistent database.
package main

import (
 "crypto/sha256"
 "encoding/binary"
 "encoding/hex"
 "encoding/json"
 "fmt"
 "os"
 "github.com/tidwall/buntdb"
)

func run() error {
 if len(os.Args) != 2 { return fmt.Errorf("one candidate path required") }
 input, err := os.Open(os.Args[1]); if err != nil { return fmt.Errorf("cannot read candidate") }; defer input.Close()
 db, err := buntdb.Open(":memory:"); if err != nil { return err }; defer db.Close()
 if err = db.Load(input); err != nil { return fmt.Errorf("BuntDB rejected candidate") }
 fingerprint := sha256.New(); count := 0; var valueBytes uint64
 err = db.View(func(tx *buntdb.Tx) error {
  return tx.Ascend("", func(key, value string) bool {
   var size [8]byte
   binary.BigEndian.PutUint64(size[:], uint64(len(key))); fingerprint.Write(size[:]); fingerprint.Write([]byte(key))
   binary.BigEndian.PutUint64(size[:], uint64(len(value))); fingerprint.Write(size[:])
   sum := sha256.Sum256([]byte(value)); fingerprint.Write(sum[:])
   count++; valueBytes += uint64(len(value)); return true
  })
 }); if err != nil { return fmt.Errorf("cannot enumerate candidate") }
 return json.NewEncoder(os.Stdout).Encode(map[string]interface{}{"ok": true, "engine": "buntdb-1.3.2-memory-load", "keyCount":count, "valueBytes":valueBytes, "fingerprint":hex.EncodeToString(fingerprint.Sum(nil))})
}

func main() { if err := run(); err != nil { fmt.Fprintln(os.Stderr, err); os.Exit(2) } }
