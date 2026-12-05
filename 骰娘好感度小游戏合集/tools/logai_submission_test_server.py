"""Local integration fixture: original Flask handlers, no AI/QQ/external IO."""
import json
import os
import sys
from flask import request, jsonify
from werkzeug.serving import make_server

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', '..', 'logai_server'))
from test_submission_ledger import Fixture

backend_source = None
if os.environ.get('AFF_TEST_BACKEND_SOURCE'):
    with open(os.environ['AFF_TEST_BACKEND_SOURCE'], encoding='utf-8-sig') as stream:
        backend_source = stream.read()
fixture = Fixture(sys.argv[1], backend_source=backend_source)
mode = {'result': 'done', 'cache_hit': False, 'reuse_on_generation': False, 'generated': 0}
def worker(job_id, *args):
    fixture.calls.append((job_id, args))
    cache_only = args[-1] is True
    if cache_only:
        fixture.jobs[job_id] = (dict(status='done', images=[b'cached-test-image'], analysis_reused=True)
                                if mode['cache_hit'] else dict(status='done', images=[], analysis_cache_miss=True))
        return
    if mode['reuse_on_generation']:
        fixture.jobs[job_id] = dict(status='done', images=[b'cached-test-image'], analysis_reused=True)
        return
    mode['generated'] += 1
    fixture.jobs[job_id] = dict(status=mode['result'], images=[b'test-only-image'], msg='test task failed' if mode['result']=='error' else '')
for name in ('background_process','background_file_process','background_generate_comic'):
    fixture.ns[name] = worker
fixture.ns['_request_comic_storyboard'] = lambda *a: ('story', 'appearance', [], [dict(page=1,prompt='original prompt')])

@fixture.app.route('/__test/control', methods=['POST'])
def control():
    body=request.get_json() or {}
    if 'analysis_cache' in body: fixture.api.analysis_text_cache = 'v1' if body['analysis_cache'] else None
    for name in ('cache_hit', 'reuse_on_generation'):
        if name in body: mode[name] = bool(body[name])
    if body.get('progress_phase'):
        import time
        for job in fixture.jobs.values():
            if job.get('status') == 'processing':
                job['progress_phase'] = body['progress_phase']
                job['created'] = time.time() - int(body.get('elapsed_seconds', 0))
    if body.get('result'): mode['result']=body['result']
    if body.get('cached'):
        fixture.jobs['existing-comic']=dict(status='done',images=[b'cached-test-image'],comic_pages=1)
        fixture.ns['_find_active_comic_by_hash']=lambda *a: ('existing-comic',fixture.jobs['existing-comic'])
    if body.get('complete'):
        while fixture.queue.items: fixture.queue.run()
    return jsonify(queued=len(fixture.queue.items),calls=len(fixture.calls),generated=mode['generated'])

server=make_server('127.0.0.1',0,fixture.app,threaded=True)
print(json.dumps(dict(port=server.server_port)),flush=True)
server.serve_forever()
