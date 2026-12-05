"""Import the complete local backend in a disposable cwd with network blocked."""
import contextlib
import importlib
import io
import json
import os
from pathlib import Path
import socket
import sys
import tempfile


def main():
    source = Path(__file__).resolve().parents[2] / 'logai_server'
    sys.path.insert(0, str(source))
    previous_cwd = os.getcwd()
    previous_connect = socket.socket.connect
    previous_create = socket.create_connection
    previous_env = os.environ.get('LOGAI_SUBMISSION_DIR')

    def blocked(*args, **kwargs):
        raise RuntimeError('External network is disabled during this import check')

    with tempfile.TemporaryDirectory(prefix='logai-import-') as directory:
        try:
            os.chdir(directory)
            os.environ['LOGAI_SUBMISSION_DIR'] = str(Path(directory) / 'submissions')
            socket.socket.connect = blocked
            socket.create_connection = blocked
            # Existing module warnings/configuration are deliberately not printed.
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                backend = importlib.import_module('logai_server2_13')
            routes = {rule.rule for rule in backend.app.url_map.iter_rules()}
            expected = ['/api/submit', '/api/submit_file', '/api/submit_comic',
                        '/api/test_comic_prompt', '/api/submission/capabilities',
                        '/api/submission/status', '/api/submission/cancel']
            with backend.app.test_client() as client:
                response = client.get('/api/submission/capabilities')
                capabilities = response.get_json()
            report = dict(routes={route: route in routes for route in expected},
                          capabilities=capabilities, network='disabled', data='temporary')
            assert all(report['routes'].values()), 'Expected backend route missing'
            assert response.status_code == 200
            assert capabilities.get('submissions') == 'v1'
            assert all(capabilities.get(key) for key in ('durable_results', 'cancel_tombstones', 'inline_prompts'))
            backend.executor.shutdown(wait=True)
            print(json.dumps(report, ensure_ascii=False))
        finally:
            os.chdir(previous_cwd)
            socket.socket.connect = previous_connect
            socket.create_connection = previous_create
            if previous_env is None:
                os.environ.pop('LOGAI_SUBMISSION_DIR', None)
            else:
                os.environ['LOGAI_SUBMISSION_DIR'] = previous_env


if __name__ == '__main__':
    main()
