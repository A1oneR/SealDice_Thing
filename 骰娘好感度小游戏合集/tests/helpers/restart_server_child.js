'use strict';
// Test-only process: real production HTTP/WS server with a parent-selected
// scratch directory and port. State is changed exclusively through HTTP.
const {server}=require('../../renderer/server');
server.listen(Number(process.argv[2])||0,'127.0.0.1',()=>process.send({port:server.address().port}));
